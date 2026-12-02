import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import {
  AudioLines,
  Check,
  Copy,
  Loader2,
  MessagesSquare,
  PauseCircle,
  PlayCircle,
  Search,
  Send,
  UserCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePreferences } from "../preferences";
import { useSaas } from "../saas-context";
import { supabase } from "@/integrations/supabase/client";
import {
  fetchConversationMessagesFn,
  fetchConversationsFn,
  setConversationAiPausedFn,
} from "@/lib/saas.functions";
import { replyToTelegramChat } from "@/lib/integrations.functions";

export function ConversationsInboxModule() {
  const { t } = usePreferences();
  const { activeOrgId } = useSaas();
  const qc = useQueryClient();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [channelFilter, setChannelFilter] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [replyText, setReplyText] = useState("");
  const [replyAsVoice, setReplyAsVoice] = useState(false);
  const [sending, setSending] = useState(false);
  const [copied, setCopied] = useState(false);

  const { data: convoData, isLoading } = useQuery({
    queryKey: ["saas-conversations", activeOrgId],
    queryFn: () => fetchConversationsFn({ data: { organizationId: activeOrgId! } }),
    enabled: Boolean(activeOrgId),
    refetchInterval: 10_000,
  });

  const conversations = convoData?.conversations ?? [];
  const handoffs = convoData?.handoffs ?? [];

  const filtered = conversations.filter((c) => {
    if (channelFilter !== "all" && c.channel_type !== channelFilter) return false;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      (c.customer?.full_name ?? "").toLowerCase().includes(q) ||
      (c.customer?.telegram_username ?? "").toLowerCase().includes(q) ||
      (c.last_message_preview ?? "").toLowerCase().includes(q)
    );
  });

  const activeConvo = filtered.find((c) => c.id === selectedId) ?? filtered[0] ?? null;

  const { data: messages = [] } = useQuery({
    queryKey: ["saas-messages", activeOrgId, activeConvo?.id],
    queryFn: () =>
      fetchConversationMessagesFn({
        data: { organizationId: activeOrgId!, conversationId: activeConvo!.id },
      }),
    enabled: Boolean(activeOrgId && activeConvo?.id),
    refetchInterval: 6_000,
  });

  // Live Supabase Realtime subscription for new messages & handoffs
  useEffect(() => {
    if (!activeOrgId) return;
    const channel = supabase
      .channel(`org-inbox-${activeOrgId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `organization_id=eq.${activeOrgId}`,
        },
        () => {
          void qc.invalidateQueries({ queryKey: ["saas-conversations", activeOrgId] });
          if (activeConvo?.id) {
            void qc.invalidateQueries({ queryKey: ["saas-messages", activeOrgId, activeConvo.id] });
          }
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [activeOrgId, activeConvo?.id, qc]);

  async function toggleAiPause(paused: boolean) {
    if (!activeOrgId || !activeConvo) return;
    await setConversationAiPausedFn({
      data: { organizationId: activeOrgId, conversationId: activeConvo.id, paused },
    });
    await qc.invalidateQueries({ queryKey: ["saas-conversations", activeOrgId] });
  }

  async function handleHumanReply(e: FormEvent) {
    e.preventDefault();
    if (!activeConvo || !replyText.trim() || !activeOrgId) return;
    setSending(true);
    try {
      const chatIdNum = Number(activeConvo.external_thread_id);
      if (activeConvo.channel_type === "telegram" && !Number.isNaN(chatIdNum)) {
        await replyToTelegramChat({
          data: { chatId: chatIdNum, text: replyText.trim(), asVoice: replyAsVoice },
        });
      }
      // Also pause AI automatically on human intervention if not paused
      if (!activeConvo.ai_paused) {
        await setConversationAiPausedFn({
          data: { organizationId: activeOrgId, conversationId: activeConvo.id, paused: true },
        });
      }
      setReplyText("");
      await qc.invalidateQueries({ queryKey: ["saas-messages", activeOrgId, activeConvo.id] });
      await qc.invalidateQueries({ queryKey: ["saas-conversations", activeOrgId] });
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="space-y-5">
      {handoffs.filter((h) => h.status === "pending").length > 0 && (
        <div className="notice flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold">
            <UserCheck size={16} className="text-green-dark dark:text-green" />
            <span>
              {handoffs.filter((h) => h.status === "pending").length}{" "}
              {t(
                "ta suhbat jonli operator kutmoqda",
                "conversation(s) waiting for human operator",
                "диалог(ов) ждут оператора",
              )}
            </span>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              const firstPending = handoffs.find((h) => h.status === "pending");
              if (firstPending) setSelectedId(firstPending.conversation_id);
            }}
          >
            {t("Birinchisini ochish", "Open next handoff", "Открыть следующий")}
          </Button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex min-w-[200px] flex-1 items-center gap-2 rounded-md border bg-card px-3 py-2 sm:max-w-xs">
          <Search size={14} className="text-muted-foreground" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t(
              "Mijoz yoki xabar qidirish…",
              "Search customer or message…",
              "Поиск клиента или сообщения…",
            )}
            className="min-w-0 flex-1 bg-transparent text-xs outline-none"
          />
        </label>
        <div className="inline-flex flex-wrap rounded-md border bg-card p-0.5 text-[11px] font-semibold">
          {[
            { id: "all", label: t("Barchasi", "All", "Все") },
            { id: "telegram", label: "Telegram" },
            { id: "website_widget", label: t("Veb-vidjet", "Widget", "Виджет") },
            { id: "voice_call", label: t("Qo‘ng‘iroq", "Voice", "Звонки") },
          ].map((ch) => (
            <button
              key={ch.id}
              type="button"
              onClick={() => setChannelFilter(ch.id)}
              className={`rounded px-2.5 py-1.5 ${
                channelFilter === ch.id
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {ch.label}
            </button>
          ))}
        </div>
      </div>

      {isLoading ? (
        <div className="py-12 text-center text-xs text-muted-foreground">
          <Loader2 className="mx-auto animate-spin" size={18} />
        </div>
      ) : !activeConvo ? (
        <div className="empty-state">
          <MessagesSquare size={26} className="mb-3 text-muted-foreground" />
          <h3 className="text-sm font-bold">
            {t("Suhbatlar hali yo‘q", "No conversations yet", "Диалогов пока нет")}
          </h3>
          <p className="mt-1 max-w-md text-xs text-muted-foreground">
            {t(
              "Mijozlar Telegram bot, Veb-vidjet yoki Jonli qo‘ng‘iroq orqali yozgach, barcha muloqotlar shu yerda jonli ko‘rinadi.",
              "Once customers message via Telegram, Website Widget, or Voice Call, threads appear here with live updates.",
              "Как только клиенты напишут через Telegram, виджет или позвонят, диалоги появятся здесь.",
            )}
          </p>
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[300px_1fr]">
          <div className="max-h-[540px] space-y-2 overflow-y-auto pr-1">
            {filtered.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelectedId(c.id)}
                className={`metric w-full text-left ${
                  activeConvo.id === c.id ? "border-green-dark bg-accent/50" : ""
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-bold">
                    {c.customer?.full_name || "Mijoz"}
                  </span>
                  <span className="shrink-0 text-[10px] text-muted-foreground tabular-nums">
                    {c.message_count}
                  </span>
                </div>
                <div className="mt-0.5 flex items-center justify-between text-[10px] text-muted-foreground">
                  <span>{c.channel_type}</span>
                  {c.ai_paused && (
                    <span className="font-semibold text-amber-600 dark:text-amber-400">
                      {t("AI pauzada", "AI Paused", "ИИ на паузе")}
                    </span>
                  )}
                </div>
                <p className="mt-2 truncate text-xs text-muted-foreground">
                  {c.last_message_preview ?? ""}
                </p>
              </button>
            ))}
          </div>

          <div className="flex flex-col rounded-lg border bg-card">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
              <div>
                <div className="text-sm font-bold">
                  {activeConvo.customer?.full_name || "Mijoz"}
                </div>
                <div className="text-[11px] text-muted-foreground">
                  {activeConvo.channel_type}
                  {activeConvo.intent ? ` · intent: ${activeConvo.intent}` : ""}
                  {activeConvo.detected_language
                    ? ` · ${activeConvo.detected_language.toUpperCase()}`
                    : ""}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={activeConvo.ai_paused ? "default" : "outline"}
                  onClick={() => void toggleAiPause(!activeConvo.ai_paused)}
                >
                  {activeConvo.ai_paused ? <PlayCircle size={14} /> : <PauseCircle size={14} />}
                  {activeConvo.ai_paused
                    ? t("AI ni davom ettirish", "Resume AI", "Возобновить ИИ")
                    : t("Jonli o‘tkazish (AI pauza)", "Take over (Pause AI)", "Перехватить чат")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    const txt = messages.map((m) => `${m.sender_type}: ${m.content}`).join("\n");
                    void navigator.clipboard.writeText(txt).then(() => {
                      setCopied(true);
                      setTimeout(() => setCopied(false), 2000);
                    });
                  }}
                >
                  {copied ? <Check size={14} /> : <Copy size={14} />}
                </Button>
              </div>
            </div>

            <div
              className="flex-1 space-y-3 overflow-y-auto p-5"
              style={{ minHeight: 320, maxHeight: 460 }}
            >
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`rounded-lg px-3.5 py-2.5 text-xs leading-6 ${
                    m.sender_type === "customer"
                      ? "mr-auto max-w-[85%] border bg-background"
                      : "ml-auto max-w-[85%] bg-accent"
                  }`}
                >
                  <div className="mb-1 flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
                    <span className="font-semibold">
                      {m.sender_type === "customer"
                        ? activeConvo.customer?.full_name || "Mijoz"
                        : m.sender_type === "human_operator"
                          ? t("Operator", "Human Operator", "Оператор")
                          : "AI Employee"}
                    </span>
                    <span className="tabular-nums">
                      {new Date(m.created_at).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                      {m.latency_ms ? ` · ${(m.latency_ms / 1000).toFixed(1)}s` : ""}
                    </span>
                  </div>
                  <p className="whitespace-pre-wrap">{m.content}</p>
                  {Array.isArray(m.citations) && m.citations.length > 0 && (
                    <div className="mt-1.5 border-t pt-1 text-[10px] text-muted-foreground">
                      Sources:{" "}
                      {m.citations
                        .map((c) => c.title)
                        .filter(Boolean)
                        .join(", ")}
                    </div>
                  )}
                </div>
              ))}
            </div>

            <form onSubmit={(e) => void handleHumanReply(e)} className="flex gap-2 border-t p-4">
              <input
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder={t(
                  "Operator javobini yozing…",
                  "Send a human operator reply…",
                  "Отправить ответ оператора…",
                )}
                className="min-w-0 flex-1 rounded-md border bg-background px-3 py-2 text-xs outline-none"
              />
              <Button
                type="button"
                size="sm"
                variant={replyAsVoice ? "default" : "outline"}
                onClick={() => setReplyAsVoice((v) => !v)}
                title={t("Ovozli yuborish", "Send as voice", "Голосовое сообщение")}
              >
                <AudioLines size={14} />
              </Button>
              <Button type="submit" size="sm" disabled={sending || !replyText.trim()}>
                {sending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
              </Button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
