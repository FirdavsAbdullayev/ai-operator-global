import { describe, expect, it } from "vitest";
import {
  base64Pcm16ToFloat32,
  downsampleTo16k,
  floatToPcm16Base64,
  isNoiseTranscriptToken,
  mergeTranscriptChunk,
  VoiceActivityGate,
} from "./voice-audio";

function makeSineFrame(length: number, amplitude: number, freqHz = 300, sampleRate = 16000) {
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    out[i] = amplitude * Math.sin((2 * Math.PI * freqHz * i) / sampleRate);
  }
  return out;
}

describe("voice-audio utilities", () => {
  it("blocks steady background noise and single transient spikes in strict mode", () => {
    const gate = new VoiceActivityGate();
    const quietRoom = makeSineFrame(1024, 0.012, 220);

    for (let i = 0; i < 5; i++) {
      const res = gate.processFrame(quietRoom, {
        mode: "strict",
        turnGuard: true,
        aiSpeakingOrEchoTail: false,
        nowMs: i * 64,
      });
      expect(res.shouldSend).toBe(false);
      expect(res.isSpeech).toBe(false);
    }

    // Single sudden clap/click must not open strict 2-frame attack gate
    const clap = makeSineFrame(1024, 0.08, 400);
    const spikeRes = gate.processFrame(clap, {
      mode: "strict",
      turnGuard: true,
      aiSpeakingOrEchoTail: false,
      nowMs: 400,
    });
    expect(spikeRes.shouldSend).toBe(false);
    expect(spikeRes.isSpeech).toBe(false);
  });

  it("opens on sustained foreground speech with pre-roll and emits clean silence tail afterward", () => {
    const gate = new VoiceActivityGate();
    const speech = makeSineFrame(1024, 0.09, 320);

    const frame1 = gate.processFrame(speech, {
      mode: "strict",
      turnGuard: true,
      aiSpeakingOrEchoTail: false,
      nowMs: 100,
    });
    expect(frame1.shouldSend).toBe(false);

    // Second consecutive speech frame opens gate and includes pre-roll
    const frame2 = gate.processFrame(speech, {
      mode: "strict",
      turnGuard: true,
      aiSpeakingOrEchoTail: false,
      nowMs: 164,
    });
    expect(frame2.shouldSend).toBe(true);
    expect(frame2.isSpeech).toBe(true);
    expect(frame2.samples.length).toBe(2048);

    // Silence after hangover triggers digital zero silence tail so Live VAD commits turn
    const silence = new Float32Array(1024);
    const tail = gate.processFrame(silence, {
      mode: "strict",
      turnGuard: true,
      aiSpeakingOrEchoTail: false,
      nowMs: 1200,
    });
    expect(tail.shouldSend).toBe(true);
    expect(tail.isSpeech).toBe(false);
    expect(tail.isSilenceTail).toBe(true);
    expect(tail.samples.every((s) => s === 0)).toBe(true);
  });

  it("suppresses microphone audio while AI is speaking when turnGuard is enabled", () => {
    const gate = new VoiceActivityGate();
    const loudVoiceOrEcho = makeSineFrame(1024, 0.12, 350);

    const suppressed = gate.processFrame(loudVoiceOrEcho, {
      mode: "strict",
      turnGuard: true,
      aiSpeakingOrEchoTail: true,
      nowMs: 500,
    });
    expect(suppressed.shouldSend).toBe(false);
    expect(suppressed.isSpeech).toBe(false);
  });

  it("downsamples 48kHz to 16kHz and roundtrips PCM16 base64", () => {
    const src = makeSineFrame(3072, 0.25, 440, 48000);
    const down = downsampleTo16k(src, 48000);
    expect(down.length).toBe(1024);

    const encoded = floatToPcm16Base64(down);
    const decoded = base64Pcm16ToFloat32(encoded);
    expect(decoded.length).toBe(1024);
    expect(Math.abs((decoded[10] ?? 0) - (down[10] ?? 0))).toBeLessThan(0.001);
  });

  it("filters noise-only transcript tokens and merges chunks cleanly", () => {
    expect(isNoiseTranscriptToken("[noise]")).toBe(true);
    expect(isNoiseTranscriptToken("  <inaudible> ")).toBe(true);
    expect(isNoiseTranscriptToken("Kurs narxi qancha?")).toBe(false);

    expect(mergeTranscriptChunk("Salom.", "Narxi qancha?")).toBe("Salom. Narxi qancha?");
    expect(mergeTranscriptChunk("Assalomu", " alaykum")).toBe("Assalomu alaykum");
  });
});
