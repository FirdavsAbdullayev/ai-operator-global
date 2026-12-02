import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  Bot,
  Check,
  Copy,
  Download,
  Loader2,
  Mic,
  MicOff,
  Moon,
  Pause,
  Phone,
  PhoneIncoming,
  PhoneOff,
  Play,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Sun,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePreferences, type Language } from "./preferences";
import { useAuth } from "@/lib/auth-context";
import {
  base64Pcm16ToFloat32,
  downsampleTo16k,
  floatToPcm16Base64,
  mergeTranscriptChunk,
  VoiceActivityGate,
  type NoiseFilterMode,
} from "@/lib/voice-audio";

type CallStatus = "idle" | "connecting" | "active" | "ended" | "error";
type VoicePersona = "Zephyr" | "Kore" | "Puck" | "Aoede";
type MicMode = "handsfree" | "ptt";

interface TranscriptLine {
  id: string;
  role: "user" | "assistant";
  text: string;
}

interface CallSummaryData {
  topic: string;
  customerIntent: string;
  summary: string;
  nextStep: string;
}

export interface OrgCallInfo {
  operatorName: string;
  organizationName: string;
  organizationType?: string | null;
  workingHours: string | null;
  address?: string | null;
  humanContact: string | null;
  welcomeMessage?: string | null;
  knowledgeCount?: number;
  knowledgeTitles?: string[];
}

interface VoiceCallScreenProps {
  initialOrgInfo?: OrgCallInfo | undefined;
  initialOrgId?: string | undefined;
  isTelegramParam?: boolean | undefined;
}

const VOICE_PERSONAS: Array<{
  id: VoicePersona;
  label: string;
  hint: [string, string, string];
}> = [
  { id: "Zephyr", label: "Zephyr", hint: ["Yumshoq", "Warm", "Тёплый"] },
  { id: "Kore", label: "Kore", hint: ["Sokin", "Calm", "Спокойный"] },
  { id: "Puck", label: "Puck", hint: ["Tetik", "Upbeat", "Бодрый"] },
  { id: "Aoede", label: "Aoede", hint: ["Samimiy", "Natural", "Естественный"] },
];

const BAR_COUNT = 16;
const INITIAL_BARS = Array.from({ length: BAR_COUNT }, () => 0.16);
const ECHO_TAIL_MS = 380;

function createAudioContext(preferredSampleRate: number): AudioContext {
  try {
    return new AudioContext({ sampleRate: preferredSampleRate });
  } catch {
    return new AudioContext();
  }
}

type TelegramWebAppLike = {
  initData?: string;
  colorScheme?: "light" | "dark";
  ready?: () => void;
  expand?: () => void;
  close?: () => void;
  disableVerticalSwipes?: () => void;
  HapticFeedback?: {
    impactOccurred?: (style: "light" | "medium" | "heavy") => void;
  };
  initDataUnsafe?: {
    user?: { first_name?: string; last_name?: string; username?: string };
  };
};

function getTelegramWebApp(): TelegramWebAppLike | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as { Telegram?: { WebApp?: TelegramWebAppLike } }).Telegram?.WebApp;
}

function getTelegramCallerName(): string {
  const u = getTelegramWebApp()?.initDataUnsafe?.user;
  if (!u) return "Jonli qo‘ng‘iroq";
  const full = [u.first_name, u.last_name].filter(Boolean).join(" ").trim();
  return full || (u.username ? `@${u.username}` : "Telegram Mijoz");
}

function readAnalyserBars(analyser: AnalyserNode | null, buf: Uint8Array<ArrayBuffer>): number[] {
  if (!analyser) return INITIAL_BARS;
  analyser.getByteFrequencyData(buf);
  const usableBins = Math.max(BAR_COUNT, Math.floor(buf.length * 0.75));
  const step = Math.max(1, Math.floor(usableBins / BAR_COUNT));
  const bars: number[] = [];
  for (let i = 0; i < BAR_COUNT; i++) {
    let sum = 0;
    for (let j = 0; j < step; j++) {
      sum += buf[i * step + j] ?? 0;
    }
    const norm = sum / (step * 255);
    bars.push(Math.max(0.16, Math.min(1, 0.16 + norm * 1.45)));
  }
  return bars;
}

function formatOrgType(
  orgType: string | null | undefined,
  t: (uz: string, en: string, ru: string) => string,
): string | null {
  switch ((orgType ?? "").trim().toLowerCase()) {
    case "education":
      return t("O‘quv markazi", "Education center", "Учебный центр");
    case "medical":
      return t("Tibbiyot markazi", "Medical center", "Медицинский центр");
    case "company":
      return t("Kompaniya", "Company", "Компания");
    default:
      return orgType?.trim() || null;
  }
}

export function VoiceCallScreen({
  initialOrgInfo,
  initialOrgId,
  isTelegramParam = false,
}: VoiceCallScreenProps) {
  const { t, language, apiLanguage, setLanguage, dark, toggleTheme } = usePreferences();
  const { user } = useAuth();
  const navigate = useNavigate();

  const [status, setStatus] = useState<CallStatus>("idle");
  const [muted, setMuted] = useState(false);
  const [held, setHeld] = useState(false);
  const [speakerOff, setSpeakerOff] = useState(false);
  const [selectedVoice, setSelectedVoice] = useState<VoicePersona>("Zephyr");
  const [previewLoadingVoice, setPreviewLoadingVoice] = useState<VoicePersona | null>(null);
  const [micMode, setMicMode] = useState<MicMode>("handsfree");
  const [pttPressed, setPttPressed] = useState(false);
  const [noiseMode, setNoiseMode] = useState<NoiseFilterMode>("strict");
  const [turnGuard, setTurnGuard] = useState(true);
  const [voiceDetected, setVoiceDetected] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [orgInfo, setOrgInfo] = useState<OrgCallInfo>(
    initialOrgInfo ?? {
      operatorName: "AI Operator",
      organizationName: "Tashkilot",
      workingHours: null,
      humanContact: null,
    },
  );
  const [inTelegramApp, setInTelegramApp] = useState(isTelegramParam);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lines, setLines] = useState<TranscriptLine[]>([]);
  const [speaking, setSpeaking] = useState(false);
  const [bars, setBars] = useState<number[]>(INITIAL_BARS);
  const [copied, setCopied] = useState(false);
  const [callInput, setCallInput] = useState("");
  const [sendingText, setSendingText] = useState(false);

  // Post-call summary state
  const [summary, setSummary] = useState<CallSummaryData | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(false);

  // Human callback request form state
  const [showCallbackForm, setShowCallbackForm] = useState(false);
  const [callbackPhone, setCallbackPhone] = useState("");
  const [callbackNote, setCallbackNote] = useState("");
  const [callbackSending, setCallbackSending] = useState(false);
  const [callbackSent, setCallbackSent] = useState(false);
  const [callbackError, setCallbackError] = useState<string | null>(null);

  const sessionIdRef = useRef<string | null>(null);
  const orgIdRef = useRef<string | undefined>(initialOrgId);
  const mutedRef = useRef(false);
  const heldRef = useRef(false);
  const micModeRef = useRef<MicMode>("handsfree");
  const pttPressedRef = useRef(false);
  const noiseModeRef = useRef<NoiseFilterMode>("strict");
  const turnGuardRef = useRef(true);
  const voiceDetectedRef = useRef(false);
  const speakerOffRef = useRef(false);
  const speakingRef = useRef(false);
  const lastAiSpeechEndedAtRef = useRef(0);
  const activeRef = useRef(false);
  const callReadyRef = useRef(false);
  const sendingAudioRef = useRef(false);
  const linesRef = useRef<TranscriptLine[]>([]);
  const summaryRequestedRef = useRef(false);
  const eventSourceRef = useRef<EventSource | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const micAnalyserRef = useRef<AnalyserNode | null>(null);
  const outAnalyserRef = useRef<AnalyserNode | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const highpassRef = useRef<BiquadFilterNode | null>(null);
  const lowpassRef = useRef<BiquadFilterNode | null>(null);
  const silentGainRef = useRef<GainNode | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const vadGateRef = useRef(new VoiceActivityGate());
  const nextStartTimeRef = useRef(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const pcmQueueRef = useRef<Float32Array[]>([]);
  const flushTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const rafRef = useRef<number | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    linesRef.current = lines;
  }, [lines]);

  useEffect(() => {
    const tg = getTelegramWebApp();
    if (tg?.initData || isTelegramParam) {
      setInTelegramApp(true);
    }
    tg?.ready?.();
    tg?.expand?.();
    tg?.disableVerticalSwipes?.();

    return () => {
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
        previewAudioRef.current = null;
      }
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = null;
      }
      void endCall(true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isTelegramParam]);

  useEffect(() => {
    const urlOrg =
      initialOrgId ||
      (typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("org")?.trim() || undefined
        : undefined);
    const resolvedOrg = urlOrg || user?.id || undefined;
    orgIdRef.current = resolvedOrg;

    let cancelled = false;
    const infoUrl = resolvedOrg
      ? `/api/voice-call?info=1&org=${encodeURIComponent(resolvedOrg)}`
      : "/api/voice-call?info=1";

    void fetch(infoUrl)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: ({ ok?: boolean } & Partial<OrgCallInfo>) | null) => {
        if (cancelled || !data?.ok) return;
        setOrgInfo({
          operatorName: data.operatorName || "AI Operator",
          organizationName: data.organizationName || "Tashkilot",
          organizationType: data.organizationType ?? null,
          workingHours: data.workingHours ?? null,
          address: data.address ?? null,
          humanContact: data.humanContact ?? null,
          welcomeMessage: data.welcomeMessage ?? null,
          knowledgeCount: data.knowledgeCount ?? 0,
          knowledgeTitles: Array.isArray(data.knowledgeTitles) ? data.knowledgeTitles : [],
        });
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [initialOrgId, user?.id]);

  useEffect(() => {
    if (status !== "active" || held) return;
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [status, held]);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [lines.length, summary]);

  useEffect(() => {
    if (status !== "active" || held) {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      setBars(INITIAL_BARS);
      return;
    }

    const micBuf = new Uint8Array(new ArrayBuffer(32));
    const outBuf = new Uint8Array(new ArrayBuffer(32));
    let lastTick = 0;

    const tick = (now: number) => {
      if (now - lastTick >= 42) {
        lastTick = now;
        const micSuppressed =
          mutedRef.current ||
          (micModeRef.current === "ptt" && !pttPressedRef.current) ||
          (noiseModeRef.current !== "open" && !voiceDetectedRef.current);
        const analyser = speakingRef.current
          ? outAnalyserRef.current
          : micSuppressed
            ? null
            : micAnalyserRef.current;
        const buf = speakingRef.current ? outBuf : micBuf;
        setBars(readAnalyserBars(analyser, buf));
      }
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [status, held]);

  function stopVoiceSample() {
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current = null;
    }
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
  }

  async function previewPersonaVoice(persona: VoicePersona) {
    setSelectedVoice(persona);
    stopVoiceSample();
    setPreviewLoadingVoice(persona);
    try {
      const sampleText =
        language === "ru"
          ? `Здравствуйте! Я ${orgInfo.operatorName} компании ${orgInfo.organizationName}.`
          : language === "en"
            ? `Hello! I am ${orgInfo.operatorName} from ${orgInfo.organizationName}.`
            : `Assalomu alaykum! Men ${orgInfo.organizationName}ning AI operatori ${orgInfo.operatorName}.`;

      const res = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: sampleText,
          style: "friendly",
          voiceName: persona,
        }),
      });
      if (!res.ok) return;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      previewUrlRef.current = url;
      previewAudioRef.current = audio;
      audio.onended = () => stopVoiceSample();
      await audio.play();
    } catch {
      // Ignore sample playback restrictions
    } finally {
      setPreviewLoadingVoice(null);
    }
  }

  function clearAudioPlayback() {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // Ignore already stopped source
      }
    }
    activeSourcesRef.current.clear();
    nextStartTimeRef.current = 0;
    if (speakingRef.current) {
      lastAiSpeechEndedAtRef.current = performance.now();
    }
    speakingRef.current = false;
    setSpeaking(false);
  }

  function playPcm24kChunk(base64: string) {
    if (speakerOffRef.current || heldRef.current) return;
    const ctx = outputCtxRef.current;
    if (!ctx) return;
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }

    const samples = base64Pcm16ToFloat32(base64);
    if (samples.length === 0) return;

    const buffer = ctx.createBuffer(1, samples.length, 24000);
    buffer.getChannelData(0).set(samples);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    if (outAnalyserRef.current) {
      source.connect(outAnalyserRef.current);
    } else {
      source.connect(ctx.destination);
    }

    const now = ctx.currentTime;
    const baseline = nextStartTimeRef.current;
    const startAt = baseline < now + 0.015 || !Number.isFinite(baseline) ? now + 0.025 : baseline;
    nextStartTimeRef.current = startAt + buffer.duration;

    activeSourcesRef.current.add(source);
    speakingRef.current = true;
    setSpeaking(true);
    source.onended = () => {
      activeSourcesRef.current.delete(source);
      if (activeSourcesRef.current.size === 0) {
        lastAiSpeechEndedAtRef.current = performance.now();
        speakingRef.current = false;
        setSpeaking(false);
      }
    };
    source.start(startAt);
  }

  function appendTranscript(role: "user" | "assistant", chunk: string) {
    if (!chunk) return;
    setLines((prev) => {
      const last = prev[prev.length - 1];
      if (last && last.role === role) {
        const copy = [...prev];
        copy[copy.length - 1] = {
          ...last,
          text: mergeTranscriptChunk(last.text, chunk),
        };
        return copy;
      }
      return [
        ...prev.slice(-24),
        { id: `${Date.now()}-${Math.random()}`, role, text: chunk.trimStart() },
      ];
    });
  }

  async function flushQueuedAudio() {
    const sid = sessionIdRef.current;
    if (
      !activeRef.current ||
      heldRef.current ||
      !sid ||
      sendingAudioRef.current ||
      pcmQueueRef.current.length === 0
    ) {
      return;
    }

    if (pcmQueueRef.current.length > 16) {
      pcmQueueRef.current.splice(0, pcmQueueRef.current.length - 16);
    }

    const chunks = pcmQueueRef.current.splice(0, pcmQueueRef.current.length);
    let totalLen = 0;
    for (const c of chunks) totalLen += c.length;
    const merged = new Float32Array(totalLen);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.length;
    }

    sendingAudioRef.current = true;
    try {
      const base64 = floatToPcm16Base64(merged);
      await fetch("/api/voice-call", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "audio", sessionId: sid, audio: base64 }),
      });
    } catch {
      // Drop transient chunk failure without blocking call
    } finally {
      sendingAudioRef.current = false;
    }
  }

  async function generatePostCallSummary(transcriptLines: TranscriptLine[]) {
    if (transcriptLines.length === 0 || summaryRequestedRef.current) return;
    summaryRequestedRef.current = true;
    setSummaryLoading(true);
    try {
      const res = await fetch("/api/voice-call", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "summary",
          organizationName: orgInfo.organizationName,
          language: apiLanguage,
          transcript: transcriptLines.map((l) => ({ role: l.role, text: l.text })),
        }),
      });
      const data = (await res.json()) as { ok?: boolean; summary?: CallSummaryData };
      if (res.ok && data.ok && data.summary) {
        setSummary(data.summary);
      }
    } catch {
      // Non-blocking optional summary
    } finally {
      setSummaryLoading(false);
    }
  }

  async function startCall() {
    if (status === "connecting" || status === "active") return;
    stopVoiceSample();
    getTelegramWebApp()?.HapticFeedback?.impactOccurred?.("medium");
    setErrorMsg(null);
    setLines([]);
    linesRef.current = [];
    setSummary(null);
    summaryRequestedRef.current = false;
    setSeconds(0);
    setHeld(false);
    heldRef.current = false;
    setCopied(false);
    vadGateRef.current.reset();
    voiceDetectedRef.current = false;
    setVoiceDetected(false);
    lastAiSpeechEndedAtRef.current = 0;
    callReadyRef.current = false;
    setStatus("connecting");

    try {
      const micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: false,
          channelCount: 1,
        },
      });
      micStreamRef.current = micStream;

      const inputCtx = createAudioContext(16000);
      const outputCtx = createAudioContext(24000);
      await Promise.all([inputCtx.resume(), outputCtx.resume()]);
      inputCtxRef.current = inputCtx;
      outputCtxRef.current = outputCtx;

      const outAnalyser = outputCtx.createAnalyser();
      outAnalyser.fftSize = 64;
      outAnalyser.smoothingTimeConstant = 0.7;
      outAnalyser.connect(outputCtx.destination);
      outAnalyserRef.current = outAnalyser;

      const micAnalyser = inputCtx.createAnalyser();
      micAnalyser.fftSize = 64;
      micAnalyser.smoothingTimeConstant = 0.72;
      micAnalyserRef.current = micAnalyser;

      const res = await fetch("/api/voice-call", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "start",
          callerName: getTelegramCallerName(),
          language: apiLanguage,
          voiceName: selectedVoice,
          noiseMode: noiseModeRef.current,
          turnGuard: turnGuardRef.current,
          ...(orgIdRef.current ? { organizationId: orgIdRef.current } : {}),
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        sessionId?: string;
        operatorName?: string;
        organizationName?: string;
        error?: string;
      };

      if (!res.ok || !data.ok || !data.sessionId) {
        throw new Error(
          data.error ||
            t(
              "Qo‘ng‘iroqni ulab bo‘lmadi.",
              "Failed to connect call.",
              "Не удалось подключить звонок.",
            ),
        );
      }

      sessionIdRef.current = data.sessionId;
      activeRef.current = true;
      if (data.operatorName || data.organizationName) {
        setOrgInfo((prev) => ({
          ...prev,
          operatorName: data.operatorName || prev.operatorName,
          organizationName: data.organizationName || prev.organizationName,
        }));
      }

      const es = new EventSource(`/api/voice-call?sessionId=${encodeURIComponent(data.sessionId)}`);
      eventSourceRef.current = es;

      es.onopen = () => {
        callReadyRef.current = true;
      };

      es.onmessage = (event) => {
        try {
          const evt = JSON.parse(event.data) as
            | { type: "ready" }
            | { type: "audio"; data: string }
            | { type: "inputTranscript"; text: string }
            | { type: "outputTranscript"; text: string }
            | { type: "interrupted" }
            | { type: "error"; error: string }
            | { type: "closed" };

          if (evt.type === "ready") {
            callReadyRef.current = true;
            setStatus("active");
          } else if (evt.type === "audio") {
            callReadyRef.current = true;
            playPcm24kChunk(evt.data);
          } else if (evt.type === "inputTranscript") {
            appendTranscript("user", evt.text);
          } else if (evt.type === "outputTranscript") {
            appendTranscript("assistant", evt.text);
          } else if (evt.type === "interrupted") {
            clearAudioPlayback();
          } else if (evt.type === "error") {
            setErrorMsg(evt.error);
          } else if (evt.type === "closed") {
            void endCall(false);
          }
        } catch {
          // Ignore malformed event chunk
        }
      };

      es.onerror = () => {
        if (activeRef.current) {
          setErrorMsg(
            t(
              "Aloqa uzildi. Qayta qo‘ng‘iroq qiling.",
              "Connection dropped. Please call again.",
              "Соединение прервано. Позвоните ещё раз.",
            ),
          );
          void endCall(false);
        }
      };

      const source = inputCtx.createMediaStreamSource(micStream);
      const highpass = inputCtx.createBiquadFilter();
      highpass.type = "highpass";
      highpass.frequency.value = 110;
      highpass.Q.value = 0.707;

      const lowpass = inputCtx.createBiquadFilter();
      lowpass.type = "lowpass";
      lowpass.frequency.value = 6800;
      lowpass.Q.value = 0.707;

      const processor = inputCtx.createScriptProcessor(2048, 1, 1);
      const silentGain = inputCtx.createGain();
      silentGain.gain.value = 0;

      sourceNodeRef.current = source;
      highpassRef.current = highpass;
      lowpassRef.current = lowpass;
      processorRef.current = processor;
      silentGainRef.current = silentGain;

      source.connect(highpass);
      highpass.connect(lowpass);
      lowpass.connect(micAnalyser);
      micAnalyser.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(inputCtx.destination);

      processor.onaudioprocess = (e) => {
        if (e.outputBuffer.numberOfChannels > 0) {
          e.outputBuffer.getChannelData(0).fill(0);
        }

        if (
          !activeRef.current ||
          !callReadyRef.current ||
          mutedRef.current ||
          heldRef.current ||
          (micModeRef.current === "ptt" && !pttPressedRef.current)
        ) {
          if (voiceDetectedRef.current) {
            voiceDetectedRef.current = false;
            setVoiceDetected(false);
          }
          return;
        }

        const raw = e.inputBuffer.getChannelData(0);
        const downsampled = downsampleTo16k(raw, inputCtx.sampleRate);
        const aiSpeakingOrEchoTail =
          speakingRef.current ||
          (lastAiSpeechEndedAtRef.current > 0 &&
            performance.now() - lastAiSpeechEndedAtRef.current < ECHO_TAIL_MS);

        const gate = vadGateRef.current.processFrame(downsampled, {
          mode: noiseModeRef.current,
          turnGuard: turnGuardRef.current,
          aiSpeakingOrEchoTail,
          forceOpen: micModeRef.current === "ptt" && pttPressedRef.current,
        });

        if (gate.isSpeech !== voiceDetectedRef.current) {
          voiceDetectedRef.current = gate.isSpeech;
          setVoiceDetected(gate.isSpeech);
        }

        if (gate.shouldSend && gate.samples.length > 0) {
          pcmQueueRef.current.push(new Float32Array(gate.samples));
        }
      };

      flushTimerRef.current = setInterval(() => {
        void flushQueuedAudio();
      }, 105);

      setStatus("active");
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : t(
              "Mikrofonga ruxsat berilmadi.",
              "Microphone access denied.",
              "Доступ к микрофону запрещён.",
            ),
      );
      setStatus("error");
      await endCall(true);
    }
  }

  async function endCall(silent = false) {
    if (!silent) {
      getTelegramWebApp()?.HapticFeedback?.impactOccurred?.("light");
    }
    const hadSession = activeRef.current;
    activeRef.current = false;
    callReadyRef.current = false;
    sendingAudioRef.current = false;
    heldRef.current = false;
    setHeld(false);
    pttPressedRef.current = false;
    setPttPressed(false);
    voiceDetectedRef.current = false;
    setVoiceDetected(false);
    vadGateRef.current.reset();
    lastAiSpeechEndedAtRef.current = 0;
    const sid = sessionIdRef.current;
    sessionIdRef.current = null;

    if (flushTimerRef.current) {
      clearInterval(flushTimerRef.current);
      flushTimerRef.current = null;
    }
    pcmQueueRef.current = [];

    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }

    if (processorRef.current) {
      processorRef.current.onaudioprocess = null;
      processorRef.current.disconnect();
      processorRef.current = null;
    }
    if (silentGainRef.current) {
      silentGainRef.current.disconnect();
      silentGainRef.current = null;
    }
    if (lowpassRef.current) {
      lowpassRef.current.disconnect();
      lowpassRef.current = null;
    }
    if (highpassRef.current) {
      highpassRef.current.disconnect();
      highpassRef.current = null;
    }
    if (sourceNodeRef.current) {
      sourceNodeRef.current.disconnect();
      sourceNodeRef.current = null;
    }
    if (micStreamRef.current) {
      for (const track of micStreamRef.current.getTracks()) track.stop();
      micStreamRef.current = null;
    }
    micAnalyserRef.current = null;
    outAnalyserRef.current = null;
    if (inputCtxRef.current) {
      void inputCtxRef.current.close().catch(() => {});
      inputCtxRef.current = null;
    }
    clearAudioPlayback();
    if (outputCtxRef.current) {
      void outputCtxRef.current.close().catch(() => {});
      outputCtxRef.current = null;
    }

    if (sid) {
      void fetch("/api/voice-call", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "stop", sessionId: sid }),
      }).catch(() => {});
    }

    if (!silent) {
      setStatus("ended");
      if (hadSession && linesRef.current.length > 0) {
        void generatePostCallSummary(linesRef.current);
      }
    }
  }

  function interruptAiSpeech() {
    const sid = sessionIdRef.current;
    clearAudioPlayback();
    lastAiSpeechEndedAtRef.current = 0;
    pcmQueueRef.current = [];
    if (!sid || !activeRef.current) return;
    getTelegramWebApp()?.HapticFeedback?.impactOccurred?.("light");
    void fetch("/api/voice-call", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "interrupt", sessionId: sid }),
    }).catch(() => {});
  }

  function toggleMute() {
    getTelegramWebApp()?.HapticFeedback?.impactOccurred?.("light");
    const next = !mutedRef.current;
    mutedRef.current = next;
    setMuted(next);
    if (next) {
      pcmQueueRef.current = [];
      vadGateRef.current.reset();
      voiceDetectedRef.current = false;
      setVoiceDetected(false);
    }
  }

  function toggleHold() {
    const sid = sessionIdRef.current;
    if (!sid || !activeRef.current) return;
    getTelegramWebApp()?.HapticFeedback?.impactOccurred?.("light");
    const next = !heldRef.current;
    heldRef.current = next;
    setHeld(next);
    if (next) {
      pcmQueueRef.current = [];
      vadGateRef.current.reset();
      voiceDetectedRef.current = false;
      setVoiceDetected(false);
      clearAudioPlayback();
    }
    void fetch("/api/voice-call", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "hold", sessionId: sid, held: next }),
    }).catch(() => {});
  }

  function toggleSpeaker() {
    getTelegramWebApp()?.HapticFeedback?.impactOccurred?.("light");
    const next = !speakerOffRef.current;
    speakerOffRef.current = next;
    setSpeakerOff(next);
    if (next) clearAudioPlayback();
  }

  function changeMicMode(mode: MicMode) {
    micModeRef.current = mode;
    setMicMode(mode);
    vadGateRef.current.reset();
    voiceDetectedRef.current = false;
    setVoiceDetected(false);
    if (mode === "handsfree") {
      pttPressedRef.current = false;
      setPttPressed(false);
    }
  }

  function changeNoiseMode(mode: NoiseFilterMode) {
    noiseModeRef.current = mode;
    setNoiseMode(mode);
    vadGateRef.current.reset();
    voiceDetectedRef.current = false;
    setVoiceDetected(false);
  }

  function toggleTurnGuard() {
    const next = !turnGuardRef.current;
    turnGuardRef.current = next;
    setTurnGuard(next);
  }

  function setPushToTalk(active: boolean) {
    if (active && speakingRef.current) {
      interruptAiSpeech();
    }
    pttPressedRef.current = active;
    setPttPressed(active);
  }

  function buildTranscriptPlaintext(): string {
    const body = lines
      .map((line) => {
        const prefix = line.role === "user" ? t("Siz", "You", "Вы") : orgInfo.operatorName;
        return `${prefix}: ${line.text}`;
      })
      .join("\n");

    if (!summary) return body;
    return `${orgInfo.organizationName} (${orgInfo.operatorName})\n\n${body}\n\n---\n${t("Mavzu", "Topic", "Тема")}: ${summary.topic}\n${t("Maqsad", "Intent", "Запрос")}: ${summary.customerIntent}\n${t("Xulosa", "Summary", "Резюме")}: ${summary.summary}${summary.nextStep ? `\n${t("Keyingi qadam", "Next step", "Следующий шаг")}: ${summary.nextStep}` : ""}`;
  }

  async function handleCopyTranscript() {
    if (lines.length === 0) return;
    try {
      await navigator.clipboard.writeText(buildTranscriptPlaintext());
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard permission errors inside strict webviews
    }
  }

  function handleDownloadTranscript() {
    if (lines.length === 0) return;
    const content = buildTranscriptPlaintext();
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ai-operator-call-${new Date().toISOString().slice(0, 10)}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function sendInCallQuestion(rawText: string) {
    const clean = rawText.trim();
    const sid = sessionIdRef.current;
    if (!clean || !sid || !activeRef.current || sendingText) return;
    if (heldRef.current) toggleHold();
    if (speakingRef.current) interruptAiSpeech();
    getTelegramWebApp()?.HapticFeedback?.impactOccurred?.("light");
    setSendingText(true);
    setCallInput("");
    try {
      await fetch("/api/voice-call", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "text", sessionId: sid, text: clean }),
      });
    } catch {
      setCallInput(clean);
    } finally {
      setSendingText(false);
    }
  }

  async function handleSubmitCallback(e: FormEvent) {
    e.preventDefault();
    const cleanPhone = callbackPhone.trim();
    if (cleanPhone.length < 7 || callbackSending) return;
    setCallbackError(null);
    setCallbackSending(true);
    try {
      const res = await fetch("/api/voice-call", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "callback",
          callerName: getTelegramCallerName(),
          phone: cleanPhone,
          ...(callbackNote.trim() ? { note: callbackNote.trim() } : {}),
        }),
      });
      if (!res.ok) {
        throw new Error(
          t(
            "So‘rovni yuborishda xatolik yuz berdi.",
            "Failed to submit callback request.",
            "Не удалось отправить запрос.",
          ),
        );
      }
      setCallbackSent(true);
      setCallbackPhone("");
      setCallbackNote("");
    } catch (err) {
      setCallbackError(
        err instanceof Error
          ? err.message
          : t("Xatolik yuz berdi.", "Request failed.", "Ошибка запроса."),
      );
    } finally {
      setCallbackSending(false);
    }
  }

  async function handleCloseMiniApp() {
    if (status === "active" || status === "connecting") {
      await endCall(true);
    }
    const tg = getTelegramWebApp();
    if (tg?.close) {
      tg.close();
      return;
    }
    void navigate({ to: "/" });
  }

  const mm = String(Math.floor(seconds / 60)).padStart(2, "0");
  const ss = String(seconds % 60).padStart(2, "0");

  const langs: Array<{ id: Language; label: string }> = [
    { id: "uz", label: "O‘zbek" },
    { id: "ru", label: "Русский" },
    { id: "en", label: "English" },
  ];

  const orgTypeLabel = formatOrgType(orgInfo.organizationType, t);
  const metadataLine = [
    orgInfo.operatorName,
    orgTypeLabel,
    orgInfo.workingHours,
    orgInfo.humanContact,
  ]
    .filter(Boolean)
    .join(" · ");

  const averageLevel = bars.reduce((acc, v) => acc + v, 0) / bars.length;
  const orbScale = status === "active" && !held ? 1 + (averageLevel - 0.16) * 0.14 : 1;

  const welcomePreview =
    orgInfo.welcomeMessage ||
    t(
      `Assalomu alaykum! ${orgInfo.organizationName}ga xush kelibsiz. Kurslar, narxlar, manzil yoki ish vaqti bo‘yicha savolingizni ovozli qo‘ng‘iroqda bemalol bering.`,
      `Hello! Welcome to ${orgInfo.organizationName}. Feel free to ask about services, pricing, location, or working hours on this live call.`,
      `Здравствуйте! Добро пожаловать в ${orgInfo.organizationName}. Вы можете задать любой вопрос об услугах, ценах, адресе или графике работы.`,
    );

  const samplePrompts = [
    t(
      `${orgInfo.organizationName}da xizmatlar va narxlar qanday?`,
      `What services and prices does ${orgInfo.organizationName} offer?`,
      `Какие услуги и цены в ${orgInfo.organizationName}?`,
    ),
    t("Qayerda joylashgansiz, manzilni ayting", "Where are you located?", "Подскажите ваш адрес"),
    t(
      "Qabul vaqtlari soat nechchigacha?",
      "What are your working hours?",
      "До скольких вы работаете?",
    ),
  ];

  const knowledgeTopics = orgInfo.knowledgeTitles?.filter(Boolean) ?? [];

  const inCallQuickTopics = [
    ...knowledgeTopics.slice(0, 3).map((title) => ({
      label: title,
      prompt: t(
        `${orgInfo.organizationName}da "${title}" bo‘yicha batafsil ma’lumot bering.`,
        `Tell me about "${title}" at ${orgInfo.organizationName}.`,
        `Расскажите подробнее о "${title}" в ${orgInfo.organizationName}.`,
      ),
    })),
    ...(knowledgeTopics.length === 0
      ? [
          {
            label: t("Kurs narxlari", "Course prices", "Цены на курсы"),
            prompt: t(
              `${orgInfo.organizationName}da kurs narxlari qancha?`,
              `What are the course prices at ${orgInfo.organizationName}?`,
              `Сколько стоят курсы в ${orgInfo.organizationName}?`,
            ),
          },
        ]
      : []),
    {
      label: t("Manzil", "Address", "Адрес"),
      prompt: t("Manzilingiz qayerda joylashgan?", "Where are you located?", "Где вы находитесь?"),
    },
    {
      label: t("Ish vaqti", "Working hours", "График работы"),
      prompt: t(
        "Ish vaqtingiz soat nechchidan nechchigacha?",
        "What are your working hours?",
        "Какой у вас график работы?",
      ),
    },
  ];

  return (
    <div className="flex min-h-[100dvh] flex-col bg-background text-foreground">
      <header className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
        {inTelegramApp ? (
          <button
            type="button"
            onClick={() => void handleCloseMiniApp()}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold text-muted-foreground transition-colors hover:bg-card hover:text-foreground whitespace-nowrap shrink-0"
          >
            <X size={17} />
            {t("Yopish", "Close", "Закрыть")}
          </button>
        ) : (
          <Link
            to="/telegram"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold text-muted-foreground transition-colors hover:bg-card hover:text-foreground whitespace-nowrap shrink-0"
          >
            <ArrowLeft size={17} />
            {t("Orqaga", "Back", "Назад")}
          </Link>
        )}

        <div className="flex items-center gap-2 shrink-0">
          <div className="inline-flex rounded-lg border bg-card p-1 text-xs font-semibold">
            {langs.map((item) => (
              <button
                key={item.id}
                type="button"
                disabled={status === "active" || status === "connecting"}
                onClick={() => setLanguage(item.id)}
                className={`min-h-[34px] whitespace-nowrap rounded-md px-2.5 py-1 transition-colors disabled:opacity-60 ${
                  language === item.id
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={t("Mavzuni almashtirish", "Switch theme", "Сменить тему")}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border bg-card text-muted-foreground transition-colors hover:text-foreground"
          >
            {dark ? <Sun size={17} /> : <Moon size={17} />}
          </button>
        </div>
      </header>

      <main className="mx-auto grid w-full max-w-5xl flex-1 grid-cols-1 gap-5 px-4 pb-6 pt-2 sm:px-6 lg:grid-cols-12 lg:items-stretch lg:gap-8 lg:py-8">
        <section className="flex flex-col items-center justify-between rounded-2xl border bg-card px-5 py-6 text-center sm:px-8 sm:py-8 lg:col-span-5 anim-fade-up">
          <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground tabular-nums">
            {status === "active" && !held && <span className="status-dot" />}
            <span>
              {status === "active"
                ? held
                  ? `${mm}:${ss} · ${t("Kutish", "On hold", "Удержание")}`
                  : `${mm}:${ss}`
                : status === "connecting"
                  ? t("Ulanmoqda…", "Connecting…", "Соединение…")
                  : status === "ended"
                    ? t("Qo‘ng‘iroq yakunlandi", "Call ended", "Звонок завершён")
                    : t("Jonli ovozli qo‘ng‘iroq", "Live voice call", "Голосовой звонок")}
            </span>
          </div>

          <div className="my-5 flex w-full flex-col items-center">
            <div
              className={`relative grid h-28 w-28 place-items-center rounded-full border-2 transition-transform duration-100 sm:h-32 sm:w-32 ${
                status === "active" && !held
                  ? speaking
                    ? "border-green-dark bg-accent"
                    : "border-green-dark/80 bg-accent/60"
                  : "border-border bg-background"
              }`}
              style={{ transform: `scale(${orbScale.toFixed(3)})` }}
            >
              {status === "active" && !held && (
                <>
                  <span className="call-orb-ring" aria-hidden="true" />
                  <span className="call-ripple" aria-hidden="true" />
                  {speaking && <span className="call-ripple-delayed" aria-hidden="true" />}
                </>
              )}
              <Bot size={42} className="text-green-dark dark:text-green" />
            </div>

            <div className="mt-5 flex h-8 items-end justify-center gap-1.5" aria-hidden="true">
              {bars.map((val, idx) => (
                <span
                  key={idx}
                  className={`h-7 w-1 origin-bottom rounded-full transition-transform duration-75 ${
                    status === "active" && !held
                      ? speaking
                        ? "bg-green-dark dark:bg-green"
                        : muted || (micMode === "ptt" && !pttPressed)
                          ? "bg-muted-foreground/35"
                          : "bg-green-dark/80 dark:bg-green/80"
                      : "bg-border"
                  }`}
                  style={{
                    transform: `scaleY(${val.toFixed(2)})`,
                  }}
                />
              ))}
            </div>

            <h1 className="mt-4 max-w-sm text-balance text-xl font-bold tracking-tight sm:text-2xl">
              {orgInfo.organizationName}
            </h1>

            {metadataLine && (
              <p className="mt-1.5 max-w-sm text-xs font-medium text-muted-foreground tabular-nums">
                {metadataLine}
              </p>
            )}

            {orgInfo.address && (
              <p className="mt-1 max-w-sm text-xs text-muted-foreground">{orgInfo.address}</p>
            )}

            {/* Voice Persona Picker before call */}
            {status !== "active" && status !== "connecting" && (
              <div className="mt-4 w-full max-w-xs">
                <p className="mb-1.5 text-[11px] font-semibold text-muted-foreground">
                  {t("AI ovozi", "AI voice", "Голос AI")}
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  {VOICE_PERSONAS.map((v) => {
                    const active = selectedVoice === v.id;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => void previewPersonaVoice(v.id)}
                        className={`flex min-h-[38px] items-center justify-between gap-1 rounded-lg border px-2.5 py-1.5 text-left text-xs transition-colors ${
                          active
                            ? "border-green-dark bg-accent font-semibold text-foreground"
                            : "bg-background text-muted-foreground hover:border-green-dark/50 hover:text-foreground"
                        }`}
                      >
                        <span className="truncate">
                          {v.label} · {t(v.hint[0], v.hint[1], v.hint[2])}
                        </span>
                        {previewLoadingVoice === v.id ? (
                          <Loader2 size={12} className="shrink-0 animate-spin" />
                        ) : (
                          <Volume2 size={12} className="shrink-0 opacity-75" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Hands-free vs Push-to-Talk Mode Switch */}
            <div className="mt-3 inline-flex rounded-lg border bg-background p-0.5 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => changeMicMode("handsfree")}
                className={`min-h-[32px] whitespace-nowrap rounded-md px-2.5 py-1 transition-colors ${
                  micMode === "handsfree"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {t("Erkin muloqot", "Hands-free", "Свободно")}
              </button>
              <button
                type="button"
                onClick={() => changeMicMode("ptt")}
                className={`min-h-[32px] whitespace-nowrap rounded-md px-2.5 py-1 transition-colors ${
                  micMode === "ptt"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {t("Bosib gapirish", "Push to talk", "Удерживая")}
              </button>
            </div>

            {/* Noise Filter & Turn-Taking Guard */}
            <div className="mt-2.5 flex w-full max-w-xs flex-col items-center gap-2">
              <div className="inline-flex w-full items-center justify-between gap-1 rounded-lg border bg-background p-0.5 text-[11px] font-semibold">
                <span className="flex items-center gap-1 px-2 text-muted-foreground">
                  <ShieldCheck size={12} className="text-green-dark dark:text-green" />
                  {t("Shovqin", "Noise", "Шум")}
                </span>
                <div className="flex items-center gap-0.5">
                  {(
                    [
                      { id: "strict", label: t("Kuchli", "Strong", "Сильный") },
                      { id: "balanced", label: t("O‘rta", "Balanced", "Средний") },
                      { id: "open", label: t("Ochiq", "Off", "Выкл") },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => changeNoiseMode(item.id)}
                      className={`min-h-[28px] whitespace-nowrap rounded-md px-2 py-0.5 transition-colors ${
                        noiseMode === item.id
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={toggleTurnGuard}
                className={`inline-flex min-h-[30px] w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  turnGuard
                    ? "border-green-dark/50 bg-accent text-foreground"
                    : "bg-background text-muted-foreground hover:text-foreground"
                }`}
              >
                <span>
                  {t(
                    "AI gapirganda shovqinni bloklash",
                    "Echo & simultaneous-reply guard",
                    "Защита от эха и перебивания",
                  )}
                </span>
                <span
                  className={
                    turnGuard ? "text-green-dark dark:text-green" : "text-muted-foreground"
                  }
                >
                  {turnGuard ? t("Yoqilgan", "On", "Вкл") : t("O‘chiq", "Off", "Выкл")}
                </span>
              </button>
            </div>

            <p className="mt-3 max-w-xs text-xs leading-5 text-muted-foreground">
              {status === "idle"
                ? t(
                    "Qo‘ng‘iroq tugmasini bosing — o‘zbek tili, shevalar, rus va ingliz tilida jonli gaplashadi.",
                    "Press Call to speak live in Uzbek, regional dialects, Russian, or English.",
                    "Нажмите «Позвонить» для живого разговора на узбекском, русском или английском.",
                  )
                : status === "connecting"
                  ? t(
                      "Mikrofon va ovozli kanal ulanmoqda…",
                      "Connecting microphone and voice line…",
                      "Подключение микрофона и голосовой линии…",
                    )
                  : status === "active"
                    ? held
                      ? t(
                          "Qo‘ng‘iroq kutish rejimida (ovoz pauza qilingan)",
                          "Call on hold (audio paused)",
                          "Звонок на удержании (звук на паузе)",
                        )
                      : speaking
                        ? t("Operator gapirmoqda…", "Operator speaking…", "Оператор говорит…")
                        : muted
                          ? t("Mikrofon o‘chirilgan", "Microphone muted", "Микрофон выключен")
                          : micMode === "ptt" && !pttPressed
                            ? t(
                                "Gapirish uchun quyidagi tugmani bosib turing",
                                "Hold the Push-to-Talk button to speak",
                                "Удерживайте кнопку ниже, чтобы говорить",
                              )
                            : voiceDetected
                              ? t(
                                  "Ovozingiz aniq eshitilmoqda…",
                                  "Voice detected, listening…",
                                  "Ваш голос слышно…",
                                )
                              : noiseMode === "open"
                                ? t("Sizni eshitmoqda…", "Listening…", "Слушает вас…")
                                : t(
                                    "Fon shovqini filtrlanmoqda — mikrofonga gapiring",
                                    "Noise filter active — speak clearly",
                                    "Фильтр шума активен — говорите",
                                  )
                    : t(
                        "Qayta bog‘lanish uchun qo‘ng‘iroq tugmasini bosing.",
                        "Press Call again to reconnect.",
                        "Нажмите кнопку, чтобы позвонить снова.",
                      )}
            </p>

            {errorMsg && (
              <p className="mt-3 w-full rounded-xl border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-xs font-semibold text-foreground">
                {errorMsg}
              </p>
            )}
          </div>

          <div className="w-full space-y-3 pt-2">
            {status === "active" && speaking && !held && (
              <button
                type="button"
                onClick={interruptAiSpeech}
                className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-border bg-background text-xs font-bold text-foreground transition-colors hover:border-green-dark hover:bg-accent"
              >
                <Square size={13} />
                {t(
                  "AI gapini to‘xtatib gapirish",
                  "Stop AI & speak now",
                  "Остановить AI и сказать",
                )}
              </button>
            )}

            {status === "active" && micMode === "ptt" && !muted && !held && (
              <button
                type="button"
                onPointerDown={() => setPushToTalk(true)}
                onPointerUp={() => setPushToTalk(false)}
                onPointerLeave={() => setPushToTalk(false)}
                onPointerCancel={() => setPushToTalk(false)}
                className={`flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border text-xs font-bold transition-colors select-none ${
                  pttPressed
                    ? "border-green-dark bg-green text-ink"
                    : "border-green-dark/40 bg-accent text-foreground hover:border-green-dark"
                }`}
              >
                <Mic size={16} />
                {pttPressed
                  ? t("Gapirmoqdasiz…", "Speaking…", "Вы говорите…")
                  : t(
                      "Gapirish uchun bosib turing",
                      "Hold to speak",
                      "Удерживайте, чтобы говорить",
                    )}
              </button>
            )}

            <div className="flex w-full items-center justify-center gap-3">
              {status === "active" || status === "connecting" ? (
                <>
                  <Button
                    type="button"
                    variant={muted ? "secondary" : "outline"}
                    size="icon"
                    className="h-12 w-12 shrink-0 rounded-full sm:h-14 sm:w-14"
                    onClick={toggleMute}
                    aria-label={t("Mikrofon", "Mute microphone", "Микрофон")}
                  >
                    {muted ? <MicOff size={20} /> : <Mic size={20} />}
                  </Button>

                  <Button
                    type="button"
                    variant={held ? "default" : "outline"}
                    size="icon"
                    disabled={status !== "active"}
                    className="h-12 w-12 shrink-0 rounded-full sm:h-14 sm:w-14"
                    onClick={toggleHold}
                    aria-label={
                      held
                        ? t("Davom ettirish", "Resume call", "Продолжить")
                        : t("Kutish rejimi", "Hold call", "Удержание")
                    }
                  >
                    {held ? <Play size={20} /> : <Pause size={20} />}
                  </Button>

                  <button
                    type="button"
                    onClick={() => void endCall(false)}
                    aria-label={t("Qo‘ng‘iroqni yakunlash", "End call", "Завершить звонок")}
                    className="inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-red-600 text-white transition-transform hover:bg-red-700 active:scale-95 sm:h-16 sm:w-16 dark:bg-red-600 dark:hover:bg-red-500"
                  >
                    {status === "connecting" ? (
                      <Loader2 size={22} className="animate-spin" />
                    ) : (
                      <PhoneOff size={22} />
                    )}
                  </button>

                  <Button
                    type="button"
                    variant={speakerOff ? "secondary" : "outline"}
                    size="icon"
                    className="h-12 w-12 shrink-0 rounded-full sm:h-14 sm:w-14"
                    onClick={toggleSpeaker}
                    aria-label={t("Dinamik", "Toggle speaker", "Динамик")}
                  >
                    {speakerOff ? <VolumeX size={20} /> : <Volume2 size={20} />}
                  </Button>
                </>
              ) : (
                <Button
                  type="button"
                  size="lg"
                  className="h-14 w-full shrink-0 whitespace-nowrap rounded-full px-8 text-sm font-semibold sm:w-auto sm:min-w-[230px]"
                  onClick={() => void startCall()}
                >
                  {status === "ended" || status === "error" ? (
                    <RotateCcw size={18} />
                  ) : (
                    <Phone size={19} />
                  )}
                  {status === "ended" || status === "error"
                    ? t("Qayta qo‘ng‘iroq", "Call again", "Позвонить снова")
                    : t("Qo‘ng‘iroq qilish", "Start call", "Позвонить")}
                </Button>
              )}
            </div>
          </div>
        </section>

        <section className="flex flex-col overflow-hidden rounded-2xl border bg-card lg:col-span-7 anim-fade-up anim-delay-1">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-3.5">
            <div className="flex items-center gap-2">
              <h2 className="text-xs font-semibold text-muted-foreground">
                {t("Jonli suhbat matni", "Live transcript", "Текст разговора")}
              </h2>
              {lines.length > 0 && (
                <span className="text-xs font-semibold text-muted-foreground tabular-nums">
                  · {lines.length}
                </span>
              )}
            </div>

            <div className="flex items-center gap-3">
              {lines.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={handleDownloadTranscript}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md px-2 text-xs font-semibold text-muted-foreground hover:text-foreground whitespace-nowrap shrink-0"
                  >
                    <Download size={14} />
                    .txt
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopyTranscript()}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md px-2 text-xs font-semibold text-green-dark hover:underline dark:text-green whitespace-nowrap shrink-0"
                  >
                    {copied ? <Check size={14} /> : <Copy size={14} />}
                    {copied
                      ? t("Nusxalandi", "Copied", "Скопировано")
                      : t("Nusxalash", "Copy", "Копировать")}
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  setCallbackSent(false);
                  setCallbackError(null);
                  setShowCallbackForm((v) => !v);
                }}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border bg-background px-2.5 text-xs font-semibold text-foreground hover:border-green-dark whitespace-nowrap shrink-0"
              >
                <PhoneIncoming size={13} className="text-green-dark dark:text-green" />
                {t("Qayta qo‘ng‘iroq", "Callback", "Обратный звонок")}
              </button>
            </div>
          </div>

          <div className="flex flex-1 flex-col justify-between p-5">
            {showCallbackForm && (
              <div className="mb-4 rounded-xl border bg-background p-4 anim-fade-up">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold">
                    {t(
                      "Inson operatordan qayta qo‘ng‘iroq so‘rash",
                      "Request a human operator callback",
                      "Заказать звонок живого оператора",
                    )}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setShowCallbackForm(false)}
                    className="text-xs text-muted-foreground hover:text-foreground"
                  >
                    <X size={15} />
                  </button>
                </div>
                {callbackSent ? (
                  <p className="text-xs font-semibold text-green-dark dark:text-green">
                    {t(
                      "So‘rovingiz qabul qilindi! Operatorimiz tez orada bog‘lanadi.",
                      "Request received! A human operator will call you back soon.",
                      "Запрос принят! Оператор скоро свяжется с вами.",
                    )}
                  </p>
                ) : (
                  <form
                    onSubmit={(e) => void handleSubmitCallback(e)}
                    className="grid gap-2.5 sm:grid-cols-2"
                  >
                    <input
                      type="tel"
                      required
                      value={callbackPhone}
                      onChange={(e) => setCallbackPhone(e.target.value)}
                      placeholder="+998 90 123 45 67"
                      className="min-h-[40px] rounded-lg border bg-card px-3 text-xs outline-none focus:border-green-dark"
                    />
                    <input
                      type="text"
                      value={callbackNote}
                      onChange={(e) => setCallbackNote(e.target.value)}
                      placeholder={t(
                        "Qisqa izoh (ixtiyoriy)…",
                        "Short note (optional)…",
                        "Комментарий (необязательно)…",
                      )}
                      className="min-h-[40px] rounded-lg border bg-card px-3 text-xs outline-none focus:border-green-dark"
                    />
                    <div className="flex items-center justify-between gap-2 sm:col-span-2">
                      {callbackError ? (
                        <span className="text-xs font-semibold">{callbackError}</span>
                      ) : (
                        <span className="text-[11px] text-muted-foreground">
                          {orgInfo.humanContact
                            ? `${t("Aloqa", "Contact", "Контакт")}: ${orgInfo.humanContact}`
                            : ""}
                        </span>
                      )}
                      <Button
                        type="submit"
                        size="sm"
                        disabled={callbackSending || !callbackPhone.trim()}
                      >
                        {callbackSending && <Loader2 size={13} className="animate-spin" />}
                        {t("Yuborish", "Submit", "Отправить")}
                      </Button>
                    </div>
                  </form>
                )}
              </div>
            )}

            {lines.length === 0 ? (
              <div className="space-y-5">
                <div className="rounded-xl border bg-background p-4 text-sm leading-6">
                  <span className="font-bold">{orgInfo.operatorName}: </span>
                  <span className="text-foreground">{welcomePreview}</span>
                </div>

                {knowledgeTopics.length > 0 && (
                  <div className="border-t pt-4">
                    <p className="text-xs font-semibold text-muted-foreground">
                      {t(
                        `${orgInfo.organizationName} bo‘yicha ma’lumotlar`,
                        `Topics covered for ${orgInfo.organizationName}`,
                        `Доступные темы о ${orgInfo.organizationName}`,
                      )}
                    </p>
                    <p className="mt-1.5 text-sm font-medium text-foreground">
                      {knowledgeTopics.join(" · ")}
                    </p>
                  </div>
                )}

                <div className="border-t pt-4">
                  <p className="mb-2 text-xs font-semibold text-muted-foreground">
                    {t("So‘rab ko‘rishingiz mumkin", "Example questions", "Примеры вопросов")}
                  </p>
                  <ul className="space-y-1.5 text-sm text-muted-foreground">
                    {samplePrompts.map((p) => (
                      <li key={p}>“{p}”</li>
                    ))}
                  </ul>
                </div>
              </div>
            ) : (
              <div className="max-h-[300px] space-y-3 overflow-y-auto pr-1 lg:max-h-[360px]">
                {lines.map((line) => (
                  <div
                    key={line.id}
                    className={`anim-bubble rounded-2xl px-4 py-2.5 text-sm leading-6 ${
                      line.role === "user"
                        ? "ml-auto max-w-[85%] rounded-tr-sm bg-accent"
                        : "mr-auto max-w-[88%] rounded-tl-sm border bg-background"
                    }`}
                  >
                    <span className="font-bold">
                      {line.role === "user"
                        ? t("Siz: ", "You: ", "Вы: ")
                        : `${orgInfo.operatorName}: `}
                    </span>
                    <span className="text-foreground">{line.text}</span>
                  </div>
                ))}

                {summaryLoading && (
                  <div className="flex items-center gap-2 rounded-xl border bg-background p-3 text-xs text-muted-foreground">
                    <Loader2 size={14} className="animate-spin text-green-dark" />
                    {t(
                      "Qo‘ng‘iroq xulosasi tayyorlanmoqda…",
                      "Generating AI call summary…",
                      "Формирование резюме звонка…",
                    )}
                  </div>
                )}

                {summary && (
                  <div className="rounded-xl border border-green-dark/35 bg-accent/50 p-4 text-xs leading-6 anim-fade-up">
                    <div className="mb-2 flex items-center gap-1.5 font-bold text-green-dark dark:text-green">
                      <Sparkles size={14} />
                      {t("AI qo‘ng‘iroq xulosasi", "AI call summary", "AI-резюме звонка")}
                    </div>
                    <p>
                      <span className="font-semibold">{t("Mavzu", "Topic", "Тема")}: </span>
                      {summary.topic}
                    </p>
                    <p>
                      <span className="font-semibold">{t("Maqsad", "Intent", "Запрос")}: </span>
                      {summary.customerIntent}
                    </p>
                    <p className="mt-1 text-muted-foreground">{summary.summary}</p>
                    {summary.nextStep && (
                      <p className="mt-1 font-medium">
                        <span className="font-semibold">
                          {t("Keyingi qadam", "Next step", "Следующий шаг")}:{" "}
                        </span>
                        {summary.nextStep}
                      </p>
                    )}
                  </div>
                )}

                <div ref={transcriptEndRef} />
              </div>
            )}

            {status === "active" && (
              <div className="mt-4 border-t pt-4">
                <div className="mb-2.5 flex flex-wrap gap-1.5">
                  {inCallQuickTopics.map((q) => (
                    <button
                      key={q.label}
                      type="button"
                      disabled={sendingText}
                      onClick={() => void sendInCallQuestion(q.prompt)}
                      className="min-h-[36px] whitespace-nowrap rounded-lg border bg-background px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:bg-accent disabled:opacity-50"
                    >
                      {q.label}
                    </button>
                  ))}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void sendInCallQuestion(callInput);
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    type="text"
                    value={callInput}
                    onChange={(e) => setCallInput(e.target.value)}
                    placeholder={t(
                      "Yoki savolni yozing — AI ovozda javob beradi…",
                      "Or type a question — AI answers aloud…",
                      "Или напишите вопрос — AI ответит голосом…",
                    )}
                    className="min-h-[44px] flex-1 rounded-xl border bg-background px-3.5 text-sm outline-none transition-colors focus:border-green-dark"
                  />
                  <Button
                    type="submit"
                    size="icon"
                    disabled={!callInput.trim() || sendingText}
                    className="h-11 w-11 shrink-0 rounded-xl"
                    aria-label={t("Yuborish", "Send", "Отправить")}
                  >
                    <Send size={17} />
                  </Button>
                </form>
              </div>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
