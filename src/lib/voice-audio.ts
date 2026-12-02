export type NoiseFilterMode = "strict" | "balanced" | "open";

export interface VoiceGateConfig {
  mode: NoiseFilterMode;
  turnGuard: boolean;
  sampleRate: number;
}

export interface VoiceGateResult {
  shouldSend: boolean;
  isSpeech: boolean;
  isSilenceTail: boolean;
  samples: Float32Array;
  rms: number;
  noiseFloor: number;
}

const NOISE_TOKEN_RE =
  /^(?:\s|\[(?:noise|inaudible|music|silence|applause|laughter)\]|\((?:noise|inaudible|music)\)|<(?:noise|inaudible)>)+$/i;

export function isNoiseTranscriptToken(text: string): boolean {
  if (!text || !text.trim()) return true;
  return NOISE_TOKEN_RE.test(text);
}

export function mergeTranscriptChunk(existing: string, incoming: string): string {
  if (!incoming) return existing;
  if (!existing) return incoming.trimStart();

  const endsWithSpaceOrPunct = /[\s\-—–("'‘“]$/.test(existing);
  const startsWithSpaceOrPunct = /^[\s.,!?;:)'"’”]/.test(incoming);
  const endsWithSentencePunct = /[.!?…]$/.test(existing);
  const startsWithUpper = /^[A-ZА-ЯЁO‘G‘]/.test(incoming);

  const needsSpace =
    !endsWithSpaceOrPunct &&
    !startsWithSpaceOrPunct &&
    (endsWithSentencePunct || (incoming.length > 1 && startsWithUpper));

  return `${existing}${needsSpace ? " " : ""}${incoming}`;
}

/**
 * Downsamples mono PCM audio from `sourceRate` to 16 kHz.
 * Uses box-averaging anti-aliasing when decimation ratio >= 2 to prevent
 * high-frequency room hiss from aliasing into the speech band.
 */
export function downsampleTo16k(input: Float32Array, sourceRate: number): Float32Array {
  if (sourceRate === 16000 || input.length === 0) return input;
  const ratio = sourceRate / 16000;
  const targetLen = Math.max(1, Math.floor(input.length / ratio));
  const out = new Float32Array(targetLen);

  if (ratio >= 2) {
    const halfWin = Math.floor(ratio / 2);
    for (let i = 0; i < targetLen; i++) {
      const center = Math.floor(i * ratio);
      const start = Math.max(0, center - halfWin);
      const end = Math.min(input.length, center + halfWin + 1);
      let sum = 0;
      for (let j = start; j < end; j++) {
        sum += input[j] ?? 0;
      }
      out[i] = sum / Math.max(1, end - start);
    }
    return out;
  }

  for (let i = 0; i < targetLen; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = input[idx] ?? 0;
    const s1 = input[Math.min(idx + 1, input.length - 1)] ?? s0;
    out[i] = s0 + (s1 - s0) * frac;
  }
  return out;
}

export function floatToPcm16Base64(samples: Float32Array): string {
  const bytes = new Uint8Array(samples.length * 2);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i] ?? 0));
    view.setInt16(i * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
  }
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function base64Pcm16ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const byteLen = binary.length;
  const bytes = new Uint8Array(byteLen);
  for (let i = 0; i < byteLen; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const sampleCount = Math.floor(byteLen / 2);
  const float32 = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    float32[i] = view.getInt16(i * 2, true) / 32768;
  }
  return float32;
}

export function computeFrameMetrics(samples: Float32Array): {
  rms: number;
  peak: number;
  zcr: number;
} {
  if (samples.length === 0) return { rms: 0, peak: 0, zcr: 0 };
  let sumSq = 0;
  let peak = 0;
  let zeroCrossings = 0;
  let prev = samples[0] ?? 0;

  for (let i = 0; i < samples.length; i++) {
    const s = samples[i] ?? 0;
    sumSq += s * s;
    const abs = s < 0 ? -s : s;
    if (abs > peak) peak = abs;
    if (i > 0 && ((prev >= 0 && s < 0) || (prev < 0 && s >= 0))) {
      zeroCrossings++;
    }
    prev = s;
  }

  return {
    rms: Math.sqrt(sumSq / samples.length),
    peak,
    zcr: samples.length > 1 ? zeroCrossings / (samples.length - 1) : 0,
  };
}

function applySpeechMakeupGain(samples: Float32Array, peak: number): Float32Array {
  if (peak <= 0.001 || peak >= 0.28) return samples;
  const targetPeak = 0.45;
  const gain = Math.min(2.2, targetPeak / peak);
  if (gain <= 1.08) return samples;
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const scaled = (samples[i] ?? 0) * gain;
    out[i] = Math.max(-0.96, Math.min(0.96, scaled));
  }
  return out;
}

/**
 * Adaptive Voice Activity Detection (VAD) & Echo-Turn Gate.
 * Filters out steady ambient noise, distant background chatter, sharp non-speech clicks,
 * and AI speaker echo, while preserving the beginning of words via a 2-frame pre-roll buffer.
 */
export class VoiceActivityGate {
  private noiseFloor = 0.008;
  private gateOpen = false;
  private attackFrames = 0;
  private lastSpeechAt = 0;
  private silenceTailRemainingMs = 0;
  private preRoll: Float32Array[] = [];

  reset(): void {
    this.noiseFloor = 0.008;
    this.gateOpen = false;
    this.attackFrames = 0;
    this.lastSpeechAt = 0;
    this.silenceTailRemainingMs = 0;
    this.preRoll = [];
  }

  processFrame(
    samples16k: Float32Array,
    opts: {
      mode: NoiseFilterMode;
      turnGuard: boolean;
      aiSpeakingOrEchoTail: boolean;
      forceOpen?: boolean;
      nowMs?: number;
    },
  ): VoiceGateResult {
    const nowMs = opts.nowMs ?? Date.now();
    const frameMs = Math.max(20, (samples16k.length / 16000) * 1000);
    const { rms, peak, zcr } = computeFrameMetrics(samples16k);

    // Push-to-talk held down bypasses background gating (still applies gentle speech gain)
    if (opts.forceOpen) {
      this.gateOpen = true;
      this.lastSpeechAt = nowMs;
      this.silenceTailRemainingMs = 700;
      return {
        shouldSend: true,
        isSpeech: true,
        isSilenceTail: false,
        samples: applySpeechMakeupGain(samples16k, peak),
        rms,
        noiseFloor: this.noiseFloor,
      };
    }

    // While AI is speaking (or during the 350ms room echo tail), suppress mic if turnGuard is enabled
    if (opts.aiSpeakingOrEchoTail && opts.turnGuard) {
      const wasOpen = this.gateOpen;
      this.gateOpen = false;
      this.attackFrames = 0;
      this.preRoll = [];
      if (wasOpen) {
        this.silenceTailRemainingMs = 600;
      }
      if (this.silenceTailRemainingMs > 0) {
        this.silenceTailRemainingMs = Math.max(0, this.silenceTailRemainingMs - frameMs);
        return {
          shouldSend: true,
          isSpeech: false,
          isSilenceTail: true,
          samples: new Float32Array(samples16k.length),
          rms,
          noiseFloor: this.noiseFloor,
        };
      }
      return {
        shouldSend: false,
        isSpeech: false,
        isSilenceTail: false,
        samples: new Float32Array(0),
        rms,
        noiseFloor: this.noiseFloor,
      };
    }

    if (opts.mode === "open") {
      return {
        shouldSend: true,
        isSpeech: rms > 0.008,
        isSilenceTail: false,
        samples: samples16k,
        rms,
        noiseFloor: this.noiseFloor,
      };
    }

    const strict = opts.mode === "strict";
    const openThreshold = opts.aiSpeakingOrEchoTail
      ? Math.max(0.075, this.noiseFloor * 6.0)
      : strict
        ? Math.max(0.023, this.noiseFloor * 3.1)
        : Math.max(0.014, this.noiseFloor * 2.3);
    const sustainThreshold = strict
      ? Math.max(0.014, this.noiseFloor * 2.0)
      : Math.max(0.009, this.noiseFloor * 1.6);
    const requiredAttackFrames = opts.aiSpeakingOrEchoTail ? 3 : strict ? 2 : 1;
    const hangoverMs = strict ? 620 : 750;

    // Reject obvious non-speech electronic hiss or sub-bass thumps unless amplitude is high
    const speechBandPlausible = zcr >= 0.008 && zcr <= 0.56;
    const aboveOpen = rms >= openThreshold && (speechBandPlausible || rms >= openThreshold * 1.8);
    const aboveSustain = rms >= sustainThreshold && speechBandPlausible;

    if (!this.gateOpen) {
      this.preRoll.push(samples16k);
      if (this.preRoll.length > 2) this.preRoll.shift();

      if (aboveOpen) {
        this.attackFrames++;
        if (this.attackFrames >= requiredAttackFrames) {
          this.gateOpen = true;
          this.lastSpeechAt = nowMs;
          this.silenceTailRemainingMs = 750;

          const buffered = this.preRoll.splice(0, this.preRoll.length);
          let totalLen = 0;
          for (const b of buffered) totalLen += b.length;
          const merged = new Float32Array(totalLen);
          let offset = 0;
          for (const b of buffered) {
            merged.set(b, offset);
            offset += b.length;
          }
          return {
            shouldSend: true,
            isSpeech: true,
            isSilenceTail: false,
            samples: applySpeechMakeupGain(merged, peak),
            rms,
            noiseFloor: this.noiseFloor,
          };
        }
      } else {
        this.attackFrames = 0;
        // Adapt ambient noise floor slowly during non-speech quiet/steady ambient frames
        if (!opts.aiSpeakingOrEchoTail && rms < this.noiseFloor * 2.4) {
          this.noiseFloor = Math.max(0.003, Math.min(0.045, this.noiseFloor * 0.94 + rms * 0.06));
        }
      }

      if (this.silenceTailRemainingMs > 0) {
        this.silenceTailRemainingMs = Math.max(0, this.silenceTailRemainingMs - frameMs);
        return {
          shouldSend: true,
          isSpeech: false,
          isSilenceTail: true,
          samples: new Float32Array(samples16k.length),
          rms,
          noiseFloor: this.noiseFloor,
        };
      }

      return {
        shouldSend: false,
        isSpeech: false,
        isSilenceTail: false,
        samples: new Float32Array(0),
        rms,
        noiseFloor: this.noiseFloor,
      };
    }

    // Gate is currently open
    if (aboveSustain) {
      this.lastSpeechAt = nowMs;
      return {
        shouldSend: true,
        isSpeech: true,
        isSilenceTail: false,
        samples: applySpeechMakeupGain(samples16k, peak),
        rms,
        noiseFloor: this.noiseFloor,
      };
    }

    if (nowMs - this.lastSpeechAt <= hangoverMs) {
      return {
        shouldSend: true,
        isSpeech: true,
        isSilenceTail: false,
        samples: samples16k,
        rms,
        noiseFloor: this.noiseFloor,
      };
    }

    // Hangover expired -> close gate and start sending brief pure digital silence tail
    this.gateOpen = false;
    this.attackFrames = 0;
    this.preRoll = [];
    this.silenceTailRemainingMs = Math.max(0, 700 - frameMs);
    return {
      shouldSend: true,
      isSpeech: false,
      isSilenceTail: true,
      samples: new Float32Array(samples16k.length),
      rms,
      noiseFloor: this.noiseFloor,
    };
  }
}
