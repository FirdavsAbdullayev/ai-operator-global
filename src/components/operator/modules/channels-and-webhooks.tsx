import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  Check,
  Code2,
  Copy,
  Globe,
  Loader2,
  Mic,
  Phone,
  Play,
  RefreshCw,
  Send,
  Square,
  Volume2,
  Webhook,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePreferences } from "../preferences";
import { useSaas } from "../saas-context";
import { fetchChannelsFn, saveChannelFn } from "@/lib/saas.functions";
import {
  controlTelegramBot,
  fetchIntegrationStatus,
  fetchTelegramActivity,
  replyToTelegramChat,
} from "@/lib/integrations.functions";

export function ChannelsHubModule() {
  const { t } = usePreferences();
  const { activeMembership, activeOrgId } = useSaas();
  const qc = useQueryClient();

  const { data: status, refetch: refetchStatus } = useQuery({
    queryKey: ["integration-status"],
    queryFn: () => fetchIntegrationStatus(),
    refetchInterval: 15_000,
  });

  const { data: tgActivity, refetch: refetchTg } = useQuery({
    queryKey: ["telegram-activity"],
    queryFn: () => fetchTelegramActivity(),
    refetchInterval: 6_000,
  });

  const { data: channels = [] } = useQuery({
    queryKey: ["saas-channels", activeOrgId],
    queryFn: () => fetchChannelsFn({ data: { organizationId: activeOrgId! } }),
    enabled: Boolean(activeOrgId),
  });

  const [newTgHandle, setNewTgHandle] = useState("");
  const [newTgToken, setNewTgToken] = useState("");
  const [callUrlInput, setCallUrlInput] = useState("");
  const [webhookInput, setWebhookInput] = useState("");
  const [copiedWidget, setCopiedWidget] = useState(false);
  const [saving, setSaving] = useState(false);
  const [botBusy, setBotBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [botFeedback, setBotFeedback] = useState<string | null>(null);
  const [selectedChatId, setSelectedChatId] = useState<number | null>(null);
  const [replyText, setReplyText] = useState("");
  const [replyAsVoice, setReplyAsVoice] = useState(false);
  const [sendingReply, setSendingReply] = useState(false);
  const autoUrlRegisteredRef = useRef(false);

  const browserOrigin = typeof window !== "undefined" ? window.location.origin : "";
  const isHttpsBrowser =
    browserOrigin.startsWith("https://") && !browserOrigin.includes("localhost");

  useEffect(() => {
    if (
      !autoUrlRegisteredRef.current &&
      isHttpsBrowser &&
      tgActivity &&
      !tgActivity.runtime.callAppUrl
    ) {
      autoUrlRegisteredRef.current = true;
      void controlTelegramBot({
        data: { action: "set_call_url", callUrl: browserOrigin },
      })
        .then(() => refetchTg())
        .catch(() => {});
    }
  }, [browserOrigin, isHttpsBrowser, refetchTg, tgActivity]);

  const conversations = tgActivity?.conversations ?? [];
  const activeChat =
    conversations.find((c) => c.chatId === selectedChatId) ?? conversations[0] ?? null;

  const origin = browserOrigin || "https://your-domain.com";
  const widgetSnippet = activeOrgId
    ? `<script src="${origin}/api/widget-script?org=${activeOrgId}" async></script>`
    : "";

  async function runBotAction(
    payload: {
      action:
        | "start_polling"
        | "stop_polling"
        | "set_webhook"
        | "clear_webhook"
        | "refresh_profile"
        | "set_call_url"
        | "set_voice_mode";
      webhookUrl?: string;
      callUrl?: string;
      voiceMode?: "voice_only" | "always";
    },
    successMessage: string,
  ) {
    setBotBusy(true);
    setBotFeedback(null);
    try {
      const res = await controlTelegramBot({ data: payload });
      if ("ok" in res && !res.ok) {
        setBotFeedback(
          ("error" in res && typeof res.error === "string" && res.error) ||
            t("Amal bajarilmadi.", "Operation failed.", "Операция не выполнена."),
        );
      } else {
        setBotFeedback(successMessage);
      }
      await Promise.all([refetchTg(), refetchStatus()]);
    } catch (err) {
      setBotFeedback(err instanceof Error ? err.message : "Telegram bot action failed.");
    } finally {
      setBotBusy(false);
    }
  }

  async function handleSaveTelegramChannel(e: FormEvent) {
    e.preventDefault();
    if (!activeOrgId || !newTgHandle.trim()) return;
    setSaving(true);
    setMsg(null);
    try {
      await saveChannelFn({
        data: {
          organizationId: activeOrgId,
          channel_type: "telegram",
          display_name: `@${newTgHandle.trim().replace(/^@/, "")}`,
          external_handle: newTgHandle.trim().replace(/^@/, ""),
          ...(newTgToken.trim() ? { bot_token: newTgToken.trim() } : {}),
          status: newTgToken.trim() ? "connected" : "pending",
        },
      });
      setNewTgHandle("");
      setNewTgToken("");
      setMsg(t("Telegram kanali saqlandi.", "Telegram channel saved.", "Telegram-канал сохранен."));
      await qc.invalidateQueries({ queryKey: ["saas-channels", activeOrgId] });
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Could not save Telegram channel.");
    } finally {
      setSaving(false);
    }
  }

  async function handleSendHumanReply(e: FormEvent) {
    e.preventDefault();
    if (!activeChat || !replyText.trim() || sendingReply) return;
    setSendingReply(true);
    try {
      const res = await replyToTelegramChat({
        data: { chatId: activeChat.chatId, text: replyText.trim(), asVoice: replyAsVoice },
      });
      if (res.ok) {
        setReplyText("");
        await refetchTg();
      } else {
        setBotFeedback(res.error ?? "Failed to send reply.");
      }
    } finally {
      setSendingReply(false);
    }
  }

  const runtime = tgActivity?.runtime;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-lg border bg-card p-5 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold flex items-center gap-2">
                <Send size={15} />
                {t("Telegram Bot Boshqaruvi", "Telegram Bot Runtime", "Управление Telegram-ботом")}
              </h3>
              <p className="mt-1 text-xs text-muted-foreground">
                {status?.telegram.botUsername ? (
                  <a
                    href={`https://t.me/${status.telegram.botUsername}`}
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold text-green-dark underline dark:text-green"
                  >
                    @{status.telegram.botUsername}
                  </a>
                ) : (
                  "Primary bot"
                )}
                {status?.telegramGlobal?.botUsername
                  ? ` · Global: @${status.telegramGlobal.botUsername}`
                  : ""}
              </p>
            </div>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                status?.telegram.connected && (runtime?.running || runtime?.mode === "webhook")
                  ? "bg-green/15 text-green-dark dark:text-green"
                  : "bg-destructive/15 text-destructive"
              }`}
            >
              {status?.telegram.connected
                ? runtime?.running
                  ? t("Polling faol", "Polling active", "Активен")
                  : runtime?.mode === "webhook"
                    ? "Webhook active"
                    : t("To‘xtatilgan", "Stopped", "Остановлен")
                : t("Ulanmagan", "Offline", "Отключен")}
            </span>
          </div>

          <div className="grid grid-cols-4 gap-2 rounded-md border bg-background p-2.5 text-center text-xs">
            <div>
              <div className="font-bold">{tgActivity?.stats.totalCustomers ?? 0}</div>
              <div className="text-[10px] text-muted-foreground">
                {t("Mijoz", "Users", "Клиенты")}
              </div>
            </div>
            <div>
              <div className="font-bold">{tgActivity?.stats.messagesToday ?? 0}</div>
              <div className="text-[10px] text-muted-foreground">
                {t("Bugun", "Today", "Сегодня")}
              </div>
            </div>
            <div>
              <div className="font-bold">{tgActivity?.stats.aiResponses ?? 0}</div>
              <div className="text-[10px] text-muted-foreground">AI</div>
            </div>
            <div>
              <div className="font-bold">
                {tgActivity?.stats.avgLatencyMs ? `${tgActivity.stats.avgLatencyMs}ms` : "—"}
              </div>
              <div className="text-[10px] text-muted-foreground">
                {t("Tezlik", "Latency", "Отклик")}
              </div>
            </div>
          </div>

          {runtime?.lastError && (
            <div className="flex items-start gap-2 rounded border border-destructive/40 bg-destructive/10 p-2.5 text-xs text-destructive">
              <AlertTriangle size={14} className="mt-0.5 shrink-0" />
              <span>{runtime.lastError}</span>
            </div>
          )}

          {botFeedback && (
            <p className="text-xs font-semibold text-green-dark dark:text-green">{botFeedback}</p>
          )}

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              disabled={botBusy}
              onClick={() =>
                void runBotAction(
                  { action: "start_polling" },
                  t("Telegram bot yoqildi!", "Telegram polling started!", "Бот запущен!"),
                )
              }
            >
              {botBusy ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />}
              {t("Botni yoqish", "Start Polling", "Запустить")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={botBusy || !runtime?.running}
              onClick={() =>
                void runBotAction(
                  { action: "stop_polling" },
                  t("Polling to‘xtatildi.", "Polling stopped.", "Остановлен."),
                )
              }
            >
              <Square size={12} />
              {t("To‘xtatish", "Stop", "Стоп")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={botBusy}
              onClick={() =>
                void runBotAction(
                  { action: "refresh_profile" },
                  t(
                    "Menyu va profil yangilandi.",
                    "Bot menu & profile refreshed.",
                    "Меню обновлено.",
                  ),
                )
              }
            >
              <RefreshCw size={12} />
              {t("Menyuni yangilash", "Refresh Menu", "Меню")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant={runtime?.voiceReplyMode === "always" ? "default" : "outline"}
              disabled={botBusy}
              onClick={() =>
                void runBotAction(
                  {
                    action: "set_voice_mode",
                    voiceMode: runtime?.voiceReplyMode === "always" ? "voice_only" : "always",
                  },
                  runtime?.voiceReplyMode === "always"
                    ? t("Rejim: Ovozga ovoz", "Mode: Reply voice to voice", "Режим: голос на голос")
                    : t(
                        "Rejim: Har doim ovozli",
                        "Mode: Always voice replies",
                        "Режим: всегда голос",
                      ),
                )
              }
            >
              <Volume2 size={13} />
              {runtime?.voiceReplyMode === "always"
                ? t("Ovoz: Har doim", "Voice: Always", "Голос: Всегда")
                : t("Ovoz: Avto", "Voice: Auto", "Голос: Авто")}
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link to="/call">
                <Phone size={13} />
                {t("Qo‘ng‘iroq oynasi", "Voice Call App", "Окно звонка")}
              </Link>
            </Button>
          </div>

          <div className="space-y-2 pt-1">
            <div className="flex gap-2">
              <input
                value={callUrlInput}
                onChange={(e) => setCallUrlInput(e.target.value)}
                placeholder={runtime?.callAppUrl || "https://your-app-https-url.com"}
                className="min-w-0 flex-1 rounded border bg-background px-2.5 py-1.5 text-xs"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={botBusy}
                onClick={() =>
                  void runBotAction(
                    {
                      action: "set_call_url",
                      callUrl: callUrlInput.trim() || (isHttpsBrowser ? browserOrigin : ""),
                    },
                    t(
                      "Jonli qo‘ng‘iroq URL ulandi!",
                      "Live call URL connected!",
                      "URL звонка подключен!",
                    ),
                  )
                }
              >
                {callUrlInput.trim() || !isHttpsBrowser
                  ? t("Call URL", "Set Call URL", "Указать URL")
                  : t("Joriy HTTPS ni ulash", "Use Current HTTPS", "Текущий HTTPS")}
              </Button>
            </div>
            {runtime?.callAppUrl && (
              <p className="truncate text-[11px] text-muted-foreground">
                /call Mini App: <span className="font-mono">{runtime.callAppUrl}</span>
              </p>
            )}

            <div className="flex gap-2">
              <input
                value={webhookInput}
                onChange={(e) => setWebhookInput(e.target.value)}
                placeholder={
                  runtime?.webhookUrl ||
                  (isHttpsBrowser
                    ? `${browserOrigin}/api/telegram-webhook`
                    : "https://.../api/telegram-webhook")
                }
                className="min-w-0 flex-1 rounded border bg-background px-2.5 py-1.5 text-xs"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={botBusy}
                onClick={() =>
                  void runBotAction(
                    {
                      action: "set_webhook",
                      webhookUrl:
                        webhookInput.trim() ||
                        (isHttpsBrowser ? `${browserOrigin}/api/telegram-webhook` : ""),
                    },
                    t("Webhook ulandi!", "Webhook configured!", "Webhook настроен!"),
                  )
                }
              >
                Webhook
              </Button>
              {runtime?.webhookUrl && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={botBusy}
                  onClick={() =>
                    void runBotAction(
                      { action: "clear_webhook" },
                      t(
                        "Webhook o‘chirildi, polling yoqildi.",
                        "Webhook cleared, polling active.",
                        "Webhook отключен.",
                      ),
                    )
                  }
                >
                  Clear
                </Button>
              )}
            </div>
          </div>
        </div>

        <div className="rounded-lg border bg-card p-5 space-y-4">
          <div>
            <h3 className="text-sm font-bold flex items-center gap-2">
              <Code2 size={15} />
              {t("Veb-sayt Chat Vidjeti", "Embeddable Website Chat Widget", "Виджет для сайта")}
            </h3>
            <p className="mt-1 text-xs text-muted-foreground">
              {t(
                "Ushbu kodni istalgan saytning </body> tegi oldiga joylashtiring — tashkilotingiz AI xodimlari darhol ishlaydi.",
                "Paste this snippet before </body> on any external website to connect visitors directly to your AI Workforce.",
                "Вставьте этот код перед </body> на любом сайте для подключения AI-оператора.",
              )}
            </p>
          </div>
          <pre className="overflow-x-auto rounded border bg-background p-3 text-[11px]">
            {widgetSnippet ||
              "Apply Supabase migration or select organization to generate embed script"}
          </pre>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!widgetSnippet}
            onClick={() => {
              void navigator.clipboard.writeText(widgetSnippet).then(() => {
                setCopiedWidget(true);
                setTimeout(() => setCopiedWidget(false), 2000);
              });
            }}
          >
            {copiedWidget ? <Check size={14} /> : <Copy size={14} />}
            {copiedWidget
              ? t("Nusxalandi", "Copied", "Скопировано")
              : t("Kodni nusxalash", "Copy Embed Code", "Копировать код")}
          </Button>
        </div>
      </div>

      {/* Live Telegram Monitor & Quick Reply (works even before DB migration) */}
      <div className="rounded-lg border bg-card p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold flex items-center gap-2">
            <Mic size={15} />
            {t("Jonli Telegram Suhbatlari", "Live Telegram Feed", "Живые чаты Telegram")}
          </h3>
          <span className="text-[11px] text-muted-foreground">
            {conversations.length} {t("suhbat", "chats", "чатов")}
          </span>
        </div>

        {conversations.length === 0 ? (
          <p className="text-xs text-muted-foreground py-3">
            {t(
              "Hali bu sessiyada Telegram xabarlari kelmadi. Botga (@oxford_lc_up_bot) Telegramda matn yoki ovozli xabar yuborib sinab ko‘ring — bu yerda jonli ko‘rinadi.",
              "No Telegram messages captured in this session yet. Send a text or voice message to @oxford_lc_up_bot on Telegram to see it live here.",
              "Пока нет сообщений в этой сессии. Напишите или отправьте голосовое сообщение боту @oxford_lc_up_bot в Telegram.",
            )}
          </p>
        ) : (
          <div className="grid gap-4 md:grid-cols-[240px_1fr]">
            <div className="divide-y rounded border bg-background max-h-72 overflow-y-auto">
              {conversations.map((c) => (
                <button
                  key={c.chatId}
                  type="button"
                  onClick={() => setSelectedChatId(c.chatId)}
                  className={`w-full px-3 py-2 text-left text-xs transition hover:bg-accent ${
                    activeChat?.chatId === c.chatId ? "bg-accent font-semibold" : ""
                  }`}
                >
                  <div className="truncate">{c.customerName}</div>
                  <div className="truncate text-[10px] text-muted-foreground">
                    {c.messages[c.messages.length - 1]?.text ?? ""}
                  </div>
                </button>
              ))}
            </div>

            {activeChat && (
              <div className="flex flex-col rounded border bg-background p-3 space-y-3">
                <div className="max-h-52 overflow-y-auto space-y-2 text-xs">
                  {activeChat.messages.map((m) => (
                    <div
                      key={m.id}
                      className={`rounded p-2 ${
                        m.role === "user"
                          ? "bg-muted text-foreground"
                          : "bg-green/10 text-foreground"
                      }`}
                    >
                      <span className="font-bold uppercase text-[10px] mr-1.5">
                        {m.role === "user"
                          ? activeChat.customerName
                          : m.role === "human"
                            ? "Operator"
                            : "AI"}
                        :
                      </span>
                      {m.text}
                    </div>
                  ))}
                </div>
                <form
                  onSubmit={(e) => void handleSendHumanReply(e)}
                  className="flex flex-wrap gap-2"
                >
                  <input
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder={t(
                      "Telegram mijozga javob yozing…",
                      "Reply directly to Telegram user…",
                      "Ответить пользователю в Telegram…",
                    )}
                    className="min-w-0 flex-1 rounded border bg-card px-2.5 py-1.5 text-xs"
                  />
                  <label className="flex items-center gap-1.5 text-[11px] px-2">
                    <input
                      type="checkbox"
                      checked={replyAsVoice}
                      onChange={(e) => setReplyAsVoice(e.target.checked)}
                    />
                    {t("Ovozli", "Voice", "Голос")}
                  </label>
                  <Button type="submit" size="sm" disabled={sendingReply || !replyText.trim()}>
                    {sendingReply && <Loader2 size={12} className="animate-spin" />}
                    {t("Yuborish", "Send", "Отправить")}
                  </Button>
                </form>
              </div>
            )}
          </div>
        )}
      </div>

      {activeOrgId && (
        <div className="grid gap-6 lg:grid-cols-2">
          <form
            onSubmit={(e) => void handleSaveTelegramChannel(e)}
            className="rounded-lg border bg-card p-5 space-y-3"
          >
            <h3 className="text-sm font-bold">
              {t(
                "Tashkilotga Telegram bot biriktirish",
                "Connect Organization Telegram Bot",
                "Подключить Telegram-бот организации",
              )}
            </h3>
            <label className="form-field">
              <span>Bot Username</span>
              <input
                value={newTgHandle}
                onChange={(e) => setNewTgHandle(e.target.value)}
                required
                placeholder="@my_company_bot"
              />
            </label>
            <label className="form-field">
              <span>BotFather Token (encrypted server-side)</span>
              <input
                type="password"
                value={newTgToken}
                onChange={(e) => setNewTgToken(e.target.value)}
                placeholder="123456:ABC..."
              />
            </label>
            {msg && <p className="text-xs font-semibold text-green-dark dark:text-green">{msg}</p>}
            <Button type="submit" size="sm" disabled={saving}>
              {saving && <Loader2 size={14} className="animate-spin" />}
              {t("Botni saqlash", "Save Channel", "Сохранить канал")}
            </Button>
          </form>

          <div className="rounded-lg border bg-card p-5 space-y-3">
            <h3 className="text-sm font-bold flex items-center gap-2">
              <Globe size={15} />
              {t("Barcha ulangan kanallar", "Organization Channels", "Каналы организации")}
            </h3>
            <div className="divide-y text-xs">
              {channels.map((ch) => (
                <div key={ch.id} className="flex items-center justify-between py-2.5">
                  <div>
                    <div className="font-semibold">{ch.display_name}</div>
                    <div className="text-[11px] text-muted-foreground">{ch.channel_type}</div>
                  </div>
                  <span className="font-semibold uppercase text-[10px] text-muted-foreground">
                    {ch.status}
                  </span>
                </div>
              ))}
              {channels.length === 0 && (
                <p className="py-3 text-xs text-muted-foreground">
                  {t(
                    "WhatsApp va Instagram kanallari faqat haqiqiy Meta API tokenlari kiritilganda faollashadi.",
                    "WhatsApp Business & Instagram Direct remain disconnected until real Meta webhook credentials are supplied.",
                    "WhatsApp и Instagram остаются неактивными до ввода реальных ключей Meta API.",
                  )}
                </p>
              )}
            </div>
            <div className="pt-2 text-[11px] text-muted-foreground">
              {t("Tashkilot:", "Organization:", "Организация:")}{" "}
              {activeMembership?.organization.name}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function WebhooksApiModule() {
  const { t } = usePreferences();
  const { activeOrgId } = useSaas();
  const origin = typeof window !== "undefined" ? window.location.origin : "https://your-domain.com";

  const endpoints = [
    {
      name: "Telegram Webhook",
      url: `${origin}/api/telegram-webhook`,
      note: "Header: x-telegram-bot-api-secret-token",
    },
    {
      name: "Website Widget API",
      url: `${origin}/api/widget`,
      note: `GET ?org=${activeOrgId ?? "ORG_ID"} · POST JSON`,
    },
    {
      name: "Widget Embed Script",
      url: `${origin}/api/widget-script?org=${activeOrgId ?? "ORG_ID"}`,
      note: "<script async>",
    },
    {
      name: "Voice Call Live SSE",
      url: `${origin}/api/voice-call`,
      note: "POST start/audio/text/stop · GET SSE stream",
    },
  ];

  return (
    <div className="rounded-lg border bg-card p-5 space-y-4">
      <div>
        <h2 className="text-base font-bold flex items-center gap-2">
          <Webhook size={17} />
          {t("API va Webhook nuqtalari", "API & Webhook Endpoints", "API и Webhooks")}
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">
          {t(
            "Tashqi tizimlar va Edge Functions bilan integratsiya uchun faol server nuqtalari.",
            "Production API routes & Supabase Edge Functions endpoints for external integrations.",
            "Рабочие серверные маршруты и Edge Functions для внешних интеграций.",
          )}
        </p>
      </div>
      <div className="divide-y text-xs">
        {endpoints.map((ep) => (
          <div key={ep.name} className="flex flex-wrap items-center justify-between gap-2 py-3">
            <div>
              <div className="font-bold">{ep.name}</div>
              <div className="text-[11px] text-muted-foreground">{ep.note}</div>
            </div>
            <code className="rounded bg-background px-2.5 py-1 text-[11px]">{ep.url}</code>
          </div>
        ))}
      </div>
    </div>
  );
}
