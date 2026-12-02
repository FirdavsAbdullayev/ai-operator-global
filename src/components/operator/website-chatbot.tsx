import { Link } from "@tanstack/react-router";
import {
  Bot,
  Check,
  Copy,
  Loader2,
  MessageSquare,
  Mic,
  Phone,
  RotateCcw,
  Send,
  ShieldCheck,
  Square,
  Volume2,
  X,
} from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { usePreferences } from "./preferences";

type ChatbotRole = "guide" | "operator" | "sales" | "analyst";
type ChatbotMode = "fast" | "balanced" | "deep";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error("Audio encoding failed"));
    reader.readAsDataURL(blob);
  });
}

function pickSupportedAudioMime(): string {
  if (typeof MediaRecorder === "undefined") return "audio/webm";
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return "audio/webm";
}

function ChatbotPanel({
  variant,
  onClose,
}: {
  variant: "hero" | "floating";
  onClose?: () => void;
}) {
  const { t, apiLanguage } = usePreferences();
  const [role, setRole] = useState<ChatbotRole>("guide");
  const [mode, setMode] = useState<ChatbotMode>("balanced");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Voice recording state
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  // TTS playback state
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [ttsLoadingId, setTtsLoadingId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const scrollBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = scrollBoxRef.current;
    if (el && messages.length > 0) {
      el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    }
  }, [messages, loading]);

  useEffect(() => {
    return () => {
      stopPlayback();
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        recorderRef.current.stop();
      }
      if (micStreamRef.current) {
        for (const track of micStreamRef.current.getTracks()) track.stop();
      }
    };
  }, []);

  function stopPlayback() {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    setPlayingId(null);
  }

  async function sendMessage(rawText: string, baseMessages?: ChatMessage[]) {
    const trimmed = rawText.trim();
    if (!trimmed || loading) return;
    setErrorMsg(null);

    const prior = baseMessages ?? messages;
    const historySnapshot = prior.slice(-8).map((m) => ({ role: m.role, text: m.text }));
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      role: "user",
      text: trimmed,
    };

    setMessages([...prior, userMsg]);
    if (!baseMessages) {
      setInput("");
    }
    setLoading(true);

    const assistantId = `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    let addedAssistant = false;

    try {
      const res = await fetch("/api/operator-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: trimmed,
          role,
          mode,
          useActiveProfile: true,
          history: historySnapshot,
          language: apiLanguage,
        }),
      });

      if (!res.ok || !res.body) {
        const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(
          errBody?.error ||
            t(
              "AI javobini olishda xatolik yuz berdi.",
              "Could not reach Gemini AI.",
              "Не удалось получить ответ ИИ.",
            ),
        );
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          const clean = line.trim();
          if (!clean.startsWith("data:")) continue;
          const jsonStr = clean.slice(5).trim();
          if (!jsonStr) continue;
          const evt = JSON.parse(jsonStr) as
            { type: "delta"; text: string } | { type: "done" } | { type: "error"; error: string };

          if (evt.type === "delta" && evt.text) {
            if (!addedAssistant) {
              addedAssistant = true;
              setMessages((prev) => [
                ...prev,
                { id: assistantId, role: "assistant", text: evt.text },
              ]);
            } else {
              setMessages((prev) =>
                prev.map((m) => (m.id === assistantId ? { ...m, text: m.text + evt.text } : m)),
              );
            }
          } else if (evt.type === "error") {
            setErrorMsg(evt.error);
          }
        }
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : t("AI javobini olib bo‘lmadi.", "AI request failed.", "Ошибка ответа ИИ."),
      );
    } finally {
      setLoading(false);
    }
  }

  async function toggleRecording() {
    if (loading || transcribing) return;

    if (recording && recorderRef.current) {
      recorderRef.current.stop();
      setRecording(false);
      return;
    }

    setErrorMsg(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: false,
          channelCount: 1,
        },
      });
      micStreamRef.current = stream;
      const mimeType = pickSupportedAudioMime();
      const recorder = new MediaRecorder(stream, { mimeType });
      recorderRef.current = recorder;
      audioChunksRef.current = [];

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };

      recorder.onstop = () => {
        for (const track of stream.getTracks()) track.stop();
        micStreamRef.current = null;
        const chunks = audioChunksRef.current;
        audioChunksRef.current = [];
        if (chunks.length === 0) return;

        const blob = new Blob(chunks, { type: mimeType });
        setTranscribing(true);
        void (async () => {
          try {
            const base64 = await blobToBase64(blob);
            const res = await fetch("/api/transcribe", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ audio: base64, mimeType }),
            });
            const data = (await res.json()) as { ok?: boolean; text?: string; error?: string };
            if (!res.ok || !data.ok || !data.text) {
              throw new Error(
                data.error ||
                  t(
                    "Ovozni matnga o‘girib bo‘lmadi.",
                    "Could not transcribe voice note.",
                    "Не удалось распознать голос.",
                  ),
              );
            }
            await sendMessage(data.text);
          } catch (err) {
            setErrorMsg(
              err instanceof Error
                ? err.message
                : t(
                    "Ovozni aniqlashda xatolik.",
                    "Voice transcription failed.",
                    "Ошибка распознавания речи.",
                  ),
            );
          } finally {
            setTranscribing(false);
          }
        })();
      };

      recorder.start();
      setRecording(true);
    } catch {
      setErrorMsg(
        t(
          "Mikrofonga ruxsat berilmadi.",
          "Microphone access was denied.",
          "Доступ к микрофону запрещён.",
        ),
      );
      setRecording(false);
    }
  }

  async function handlePlayTts(msg: ChatMessage) {
    if (playingId === msg.id) {
      stopPlayback();
      return;
    }
    stopPlayback();
    setTtsLoadingId(msg.id);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: msg.text, style: "friendly", voiceName: "Zephyr" }),
      });
      if (!res.ok) {
        throw new Error(
          t("Ovoz yaratib bo‘lmadi.", "Speech playback unavailable.", "Озвучка недоступна."),
        );
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audioUrlRef.current = url;
      audioRef.current = audio;
      setPlayingId(msg.id);
      audio.onended = () => stopPlayback();
      audio.onerror = () => stopPlayback();
      await audio.play();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Audio error");
      stopPlayback();
    } finally {
      setTtsLoadingId(null);
    }
  }

  async function handleCopy(msg: ChatMessage) {
    try {
      await navigator.clipboard.writeText(msg.text);
      setCopiedId(msg.id);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // Ignore clipboard failures
    }
  }

  function handleRetry(idx: number) {
    const prevUser = [...messages]
      .slice(0, idx)
      .reverse()
      .find((m) => m.role === "user");
    if (!prevUser || loading) return;
    const truncated = messages.slice(0, Math.max(0, idx - 1));
    void sendMessage(prevUser.text, truncated);
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void sendMessage(input);
  }

  const roles: Array<{ id: ChatbotRole; label: string }> = [
    { id: "guide", label: t("Sayt gid", "Guide", "Гид") },
    { id: "operator", label: t("Operator", "Support", "Оператор") },
    { id: "sales", label: t("Maslahatchi", "Advisor", "Советник") },
    { id: "analyst", label: t("Tahlilchi", "Analyst", "Аналитик") },
  ];

  const modes: Array<{ id: ChatbotMode; label: string }> = [
    { id: "fast", label: t("Tezkor", "Fast", "Быстро") },
    { id: "balanced", label: t("Aniqlik", "Balanced", "Баланс") },
    { id: "deep", label: t("Chuqur", "Deep", "Глубоко") },
  ];

  const quickPrompts = [
    t(
      "Kurs narxlari nechpul bo‘votti?",
      "What are your course prices right now?",
      "Сколько сейчас стоят ваши курсы?",
    ),
    t(
      "AI Operator saytida qanday imkoniyatlar bor?",
      "What features does AI Operator offer?",
      "Какие возможности есть в AI Operator?",
    ),
    t(
      "Manzil va ish vaqtingizni ayting",
      "Share your address and working hours",
      "Подскажите адрес и график работы",
    ),
  ];

  const isHero = variant === "hero";

  return (
    <div
      className={
        isHero
          ? "operator-preview text-left"
          : "flex flex-col overflow-hidden rounded-xl border bg-card text-foreground shadow-xl"
      }
      role="region"
      aria-label={t("Jonli AI Chatbot", "Live AI Chatbot", "Живой AI-чатбот")}
    >
      {/* Header */}
      <div
        className={`flex items-center gap-2.5 border-b px-4 py-3 ${
          isHero ? "bg-paper text-ink" : "bg-card text-foreground"
        }`}
      >
        <span className="brand-mark">
          <Bot size={19} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-sm font-bold leading-tight">
            <span className="truncate">AI Operator</span>
            <span className="status-dot" />
          </div>
          <p
            className={`mt-0.5 truncate text-[11px] font-medium ${
              isHero ? "text-green-dark" : "text-muted-foreground"
            }`}
          >
            {t(
              "Jonli AI suhbat · 12 sheva",
              "Live AI chat · 3 languages",
              "Живой AI-чат · 3 языка",
            )}
          </p>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => {
                stopPlayback();
                setMessages([]);
                setErrorMsg(null);
              }}
              aria-label={t("Suhbatni tozalash", "Clear chat", "Очистить чат")}
              title={t("Yangi suhbat", "New chat", "Новый чат")}
              className={`inline-flex h-8 w-8 items-center justify-center rounded-md transition-colors ${
                isHero
                  ? "text-ink/60 hover:bg-ink/5 hover:text-ink"
                  : "text-muted-foreground hover:bg-secondary hover:text-foreground"
              }`}
            >
              <RotateCcw size={14} />
            </button>
          )}
          <Link
            to="/call"
            className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md bg-green px-2.5 text-[11px] font-bold text-ink transition-opacity hover:opacity-90"
          >
            <Phone size={12} />
            {t("Qo‘ng‘iroq", "Call", "Звонок")}
          </Link>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label={t("Yopish", "Close", "Закрыть")}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            >
              <X size={15} />
            </button>
          )}
        </div>
      </div>

      {/* Role + Mode controls */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2 ${
          isHero ? "bg-paper/95 text-ink" : "bg-background/60"
        }`}
      >
        <div className="flex flex-wrap items-center gap-1">
          {roles.map((r) => (
            <button
              key={r.id}
              type="button"
              disabled={loading}
              onClick={() => setRole(r.id)}
              className={`whitespace-nowrap rounded-md px-2 py-1 text-[11px] font-semibold transition-colors ${
                role === r.id
                  ? isHero
                    ? "bg-ink text-paper"
                    : "bg-primary text-primary-foreground"
                  : isHero
                    ? "text-ink/65 hover:bg-ink/8 hover:text-ink"
                    : "text-muted-foreground hover:bg-secondary hover:text-foreground"
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1">
          {modes.map((m) => (
            <button
              key={m.id}
              type="button"
              disabled={loading}
              onClick={() => setMode(m.id)}
              className={`whitespace-nowrap rounded-md px-1.5 py-0.5 text-[10px] font-semibold transition-colors ${
                mode === m.id
                  ? "bg-green/25 text-green-dark dark:text-green"
                  : isHero
                    ? "text-ink/55 hover:text-ink"
                    : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {/* Scrollable conversation stream */}
      <div
        ref={scrollBoxRef}
        className={`space-y-2.5 overflow-y-auto px-4 py-3 ${
          isHero
            ? "h-[245px] bg-paper text-ink"
            : "h-[300px] bg-background text-foreground sm:h-[330px]"
        }`}
      >
        {messages.length === 0 ? (
          <div className="space-y-2.5">
            <div className="flex items-start gap-2">
              <Bot
                size={17}
                className={`mt-1.5 shrink-0 ${
                  isHero ? "text-green-dark" : "text-green-dark dark:text-green"
                }`}
              />
              <div
                className={`rounded-xl rounded-tl-none px-3 py-2 text-xs leading-5 ${
                  isHero ? "bg-ink/5 text-ink" : "border bg-card text-foreground"
                }`}
              >
                {t(
                  "Assalomu alaykum! Savolingizni yozing yoki ovozda ayting — o‘zbek shevalari, rus va ingliz tillarida javob beraman.",
                  "Hello! Type or speak your question — I answer from your active organization knowledge and explain AI Operator features.",
                  "Здравствуйте! Напишите или задайте вопрос голосом — отвечу на узбекском, русском или английском.",
                )}
              </div>
            </div>

            <div className="grid gap-1.5 pt-1">
              {quickPrompts.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={loading}
                  onClick={() => void sendMessage(prompt)}
                  className={`rounded-lg border px-3 py-2 text-left text-[11px] font-medium transition-colors ${
                    isHero
                      ? "border-ink/12 bg-paper text-ink/85 hover:border-green-dark hover:bg-green/10"
                      : "border-border bg-card text-foreground hover:border-green-dark hover:bg-accent"
                  }`}
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg, idx) => (
            <div
              key={msg.id}
              className={`anim-bubble rounded-xl px-3 py-2 text-xs leading-5 ${
                msg.role === "user"
                  ? isHero
                    ? "ml-auto max-w-[85%] rounded-tr-none bg-green/20 text-ink"
                    : "ml-auto max-w-[85%] rounded-tr-none bg-accent text-foreground"
                  : isHero
                    ? "mr-auto max-w-[92%] rounded-tl-none bg-ink/6 text-ink"
                    : "mr-auto max-w-[92%] rounded-tl-none border bg-card text-foreground"
              }`}
            >
              <p className="whitespace-pre-wrap">{msg.text}</p>
              {msg.role === "assistant" && msg.text.trim() && (
                <div
                  className={`mt-1.5 flex items-center gap-3 border-t pt-1.5 text-[10px] font-semibold ${
                    isHero ? "border-ink/10" : "border-border"
                  }`}
                >
                  <button
                    type="button"
                    disabled={ttsLoadingId !== null && ttsLoadingId !== msg.id}
                    onClick={() => void handlePlayTts(msg)}
                    className={`inline-flex items-center gap-1 hover:underline ${
                      isHero ? "text-green-dark" : "text-green-dark dark:text-green"
                    }`}
                  >
                    {ttsLoadingId === msg.id ? (
                      <Loader2 size={11} className="animate-spin" />
                    ) : (
                      <Volume2 size={11} />
                    )}
                    {playingId === msg.id
                      ? t("To‘xtatish", "Stop", "Стоп")
                      : t("Tinglash", "Listen", "Слушать")}
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleCopy(msg)}
                    className={`inline-flex items-center gap-1 hover:underline ${
                      isHero ? "text-ink/65" : "text-muted-foreground"
                    }`}
                  >
                    {copiedId === msg.id ? <Check size={11} /> : <Copy size={11} />}
                    {copiedId === msg.id
                      ? t("Nusxalandi", "Copied", "Скопировано")
                      : t("Nusxalash", "Copy", "Копировать")}
                  </button>

                  {!loading && (
                    <button
                      type="button"
                      onClick={() => handleRetry(idx)}
                      className={`inline-flex items-center gap-1 hover:underline ${
                        isHero ? "text-ink/65" : "text-muted-foreground"
                      }`}
                    >
                      <RotateCcw size={10} />
                      {t("Qayta", "Retry", "Повтор")}
                    </button>
                  )}
                </div>
              )}
            </div>
          ))
        )}

        {(loading && messages[messages.length - 1]?.role !== "assistant") || transcribing ? (
          <div
            className={`flex items-center gap-2 text-xs ${
              isHero ? "text-ink/70" : "text-muted-foreground"
            }`}
          >
            <Loader2 size={13} className="animate-spin" />
            {transcribing
              ? t("Ovoz aniqlanmoqda…", "Transcribing voice…", "Распознавание речи…")
              : t("Javob yozilmoqda…", "Thinking…", "Печатает ответ…")}
          </div>
        ) : null}

        {errorMsg && (
          <p className="rounded-lg border border-red-500/35 bg-red-500/10 px-2.5 py-1.5 text-[11px] font-semibold">
            {errorMsg}
          </p>
        )}
      </div>

      {/* Composer */}
      <form
        onSubmit={handleSubmit}
        className={`flex items-center gap-1.5 border-t px-3 py-2.5 ${
          isHero ? "border-ink/10 bg-paper text-ink" : "bg-card"
        }`}
      >
        <button
          type="button"
          onClick={() => void toggleRecording()}
          disabled={loading || transcribing}
          aria-label={
            recording
              ? t("Yozuvni to‘xtatish", "Stop recording", "Остановить запись")
              : t("Ovozli savol", "Voice input", "Голосовой ввод")
          }
          className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition-colors ${
            recording
              ? "border-red-600 bg-red-600 text-white"
              : isHero
                ? "border-ink/15 bg-paper text-ink/80 hover:border-green-dark hover:text-green-dark"
                : "border-border bg-background text-muted-foreground hover:border-green-dark hover:text-foreground"
          }`}
        >
          {recording ? <Square size={14} /> : <Mic size={15} />}
        </button>

        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={recording || transcribing}
          placeholder={
            recording
              ? t("Gapiring…", "Listening…", "Говорите…")
              : t("Savol yozing (shevada ham)…", "Ask anything…", "Напишите вопрос…")
          }
          className={`h-9 min-w-0 flex-1 rounded-lg border px-3 text-xs outline-none transition-colors focus:border-green-dark ${
            isHero
              ? "border-ink/15 bg-paper text-ink placeholder:text-ink/45"
              : "border-border bg-background text-foreground placeholder:text-muted-foreground"
          }`}
        />

        <button
          type="submit"
          disabled={!input.trim() || loading || recording || transcribing}
          aria-label={t("Yuborish", "Send", "Отправить")}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-green text-ink transition-opacity hover:opacity-90 disabled:opacity-45"
        >
          <Send size={14} />
        </button>
      </form>

      {/* Subtle Grounding Footer */}
      {isHero && (
        <div className="preview-footer bg-paper">
          <span className="flex items-center gap-1.5">
            <ShieldCheck size={13} />
            {t(
              "Jonli Gemini AI + bilimlar bazasi",
              "Live Gemini AI + knowledge base",
              "Живой Gemini AI + база знаний",
            )}
          </span>
          <div className="flex h-4 items-center gap-0.5 text-green-dark" aria-hidden="true">
            <span className="voice-bar h-2" />
            <span className="voice-bar h-3.5" />
            <span className="voice-bar h-2.5" />
            <span className="voice-bar h-3.5" />
          </div>
        </div>
      )}
    </div>
  );
}

export function HeroWebsiteChatbot() {
  return <ChatbotPanel variant="hero" />;
}

export function FloatingWebsiteChatbot() {
  const { t } = usePreferences();
  const [open, setOpen] = useState(false);

  return (
    <div className="fixed bottom-4 right-4 z-50 sm:bottom-6 sm:right-6">
      {open ? (
        <div className="w-[min(390px,calc(100vw-24px))] anim-fade-up">
          <ChatbotPanel variant="floating" onClose={() => setOpen(false)} />
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex h-12 items-center gap-2.5 whitespace-nowrap rounded-full border border-green-dark/30 bg-hero px-4 text-xs font-bold text-hero-foreground shadow-lg transition-transform hover:-translate-y-0.5 active:scale-95"
        >
          <span className="status-dot" />
          <MessageSquare size={16} className="text-green" />
          <span>{t("AI yordamchi", "Ask AI", "Спросить AI")}</span>
        </button>
      )}
    </div>
  );
}
