import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import {
  ArrowRight,
  Bot,
  BookOpen,
  Check,
  CheckCircle2,
  Loader2,
  MessagesSquare,
  Phone,
  Send,
  Sparkles,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePreferences } from "../preferences";
import { useSaas } from "../saas-context";
import {
  fetchAnalyticsFn,
  fetchConversationsFn,
  ingestKnowledgeSourceFn,
  saveAiAgentFn,
  saveChannelFn,
  saveProductCatalogFn,
  testOrchestratorFn,
  updateOrganizationFn,
} from "@/lib/saas.functions";
import { AGENT_TEMPLATES } from "@/lib/agent-templates";
import type { AgentTemplateType } from "@/lib/saas-types";

export function OverviewDashboardModule() {
  const { t } = usePreferences();
  const { activeMembership, activeOrgId, bootstrap } = useSaas();

  const { data: analytics } = useQuery({
    queryKey: ["saas-analytics-overview", activeOrgId],
    queryFn: () => fetchAnalyticsFn({ data: { organizationId: activeOrgId!, rangeDays: 30 } }),
    enabled: Boolean(activeOrgId && bootstrap?.schema.ready),
  });

  const { data: convData } = useQuery({
    queryKey: ["saas-conversations-overview", activeOrgId],
    queryFn: () => fetchConversationsFn({ data: { organizationId: activeOrgId! } }),
    enabled: Boolean(activeOrgId && bootstrap?.schema.ready),
  });

  const org = activeMembership?.organization;
  const plan = activeMembership?.subscription?.plan;
  const convos = convData?.conversations ?? [];
  const pendingHandoffs = (convData?.handoffs ?? []).filter((h) => h.status === "pending").length;

  return (
    <div className="space-y-6">
      {org && !org.onboarding_completed && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-green-dark/40 bg-accent/50 p-5">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-bold">
              <Sparkles size={16} className="text-green-dark dark:text-green" />
              {t(
                "Tashkilotni ishga tushirish bosqichini yakunlang",
                "Complete your 8-step workspace launch wizard",
                "Завершите 8-шаговую настройку вашей организации",
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              {t(
                `Hozirgi qadam: ${org.onboarding_step} / 8. Bilimlar bazasi, AI xodimlar va kanallarni ulang.`,
                `Current progress: step ${org.onboarding_step} of 8. Configure your AI team, knowledge hub, and channels.`,
                `Текущий шаг: ${org.onboarding_step} из 8. Настройте AI-команду, базу знаний и каналы.`,
              )}
            </p>
          </div>
          <Button asChild size="sm">
            <Link to="/onboarding">
              {t("Sozlashni davom ettirish", "Continue setup", "Продолжить настройку")}
              <ArrowRight size={14} />
            </Link>
          </Button>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="metric">
          <div className="text-[11px] font-semibold text-muted-foreground">
            {t("Suhbatlar (30 kun)", "Conversations (30d)", "Диалоги (30 дн)")}
          </div>
          <div className="mt-2 text-2xl font-extrabold tabular-nums">
            {analytics?.totalConversations ?? 0}
          </div>
          <div className="mt-1 text-[11px] text-muted-foreground tabular-nums">
            {analytics?.totalMessages ?? 0} {t("xabar", "messages", "сообщений")}
          </div>
        </div>

        <div className="metric">
          <div className="text-[11px] font-semibold text-muted-foreground">
            {t("AI hal qilish darajasi", "AI resolution rate", "Доля решений ИИ")}
          </div>
          <div className="mt-2 text-2xl font-extrabold tabular-nums text-green-dark dark:text-green">
            {analytics ? `${analytics.aiResolutionRate}%` : "0%"}
          </div>
          <div className="mt-1 text-[11px] text-muted-foreground tabular-nums">
            {pendingHandoffs} {t("operator navbatida", "pending handoffs", "ждут оператора")}
          </div>
        </div>

        <div className="metric">
          <div className="text-[11px] font-semibold text-muted-foreground">
            {t("Lidlar va buyurtmalar", "Leads & Orders", "Лиды и заказы")}
          </div>
          <div className="mt-2 text-2xl font-extrabold tabular-nums">
            {(analytics?.leadsCount ?? 0) + (analytics?.ordersCount ?? 0)}
          </div>
          <div className="mt-1 text-[11px] text-muted-foreground tabular-nums">
            {analytics?.wonLeadsCount ?? 0} {t("yopildi", "won", "закрыто")} ·{" "}
            {analytics?.appointmentsCount ?? 0} {t("qabul", "bookings", "записей")}
          </div>
        </div>

        <div className="metric">
          <div className="text-[11px] font-semibold text-muted-foreground">
            {t("Joriy tarif", "Active plan", "Текущий тариф")}
          </div>
          <div className="mt-2 text-2xl font-extrabold">{plan?.name ?? "Free"}</div>
          <div className="mt-1 text-[11px] text-muted-foreground tabular-nums">
            {t("Limit:", "Quota:", "Лимит:")} {plan?.max_monthly_messages ?? 300}{" "}
            {t("xabar/oy", "msgs/mo", "сообщ./мес")}
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
        <div className="rounded-lg border bg-card p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-bold">
              {t("Oxirgi murojaatlar", "Recent conversations", "Последние обращения")}
            </h2>
            <Button asChild variant="ghost" size="sm">
              <Link to="/conversations">
                {t("Barchasi", "Open inbox", "Все")}
                <ArrowRight size={13} />
              </Link>
            </Button>
          </div>
          {convos.length === 0 ? (
            <div className="py-10 text-center text-xs text-muted-foreground">
              {t(
                "Mijozlar Telegram, veb-vidjet yoki ovozli qo‘ng‘iroq orqali murojaat qilgach bu yerda ko‘rinadi.",
                "Conversations appear here automatically once customers reach out on Telegram, Web Widget, or Voice Call.",
                "Диалоги появятся после первых обращений через Telegram, виджет или звонок.",
              )}
            </div>
          ) : (
            <div className="divide-y">
              {convos.slice(0, 6).map((c) => (
                <div key={c.id} className="flex items-center justify-between gap-3 py-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-semibold truncate">{c.customer?.full_name || "Mijoz"}</div>
                    <div className="truncate text-[11px] text-muted-foreground">
                      {c.last_message_preview || c.channel_type}
                    </div>
                  </div>
                  <div className="shrink-0 text-right text-[11px] text-muted-foreground tabular-nums">
                    <div>{c.channel_type}</div>
                    <div>
                      {new Date(c.last_message_at).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-lg border bg-card p-5 space-y-3">
          <h2 className="text-sm font-bold">
            {t("Tezkor amallar", "Quick actions", "Быстрые действия")}
          </h2>
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-1">
            <Button asChild variant="outline" className="justify-between">
              <Link to="/agents">
                <span className="flex items-center gap-2">
                  <Bot size={15} />
                  {t(
                    "AI xodimlarni boshqarish",
                    "Manage AI employees",
                    "Управление AI-сотрудниками",
                  )}
                </span>
                <ArrowRight size={14} />
              </Link>
            </Button>
            <Button asChild variant="outline" className="justify-between">
              <Link to="/knowledge">
                <span className="flex items-center gap-2">
                  <BookOpen size={15} />
                  {t(
                    "Bilimlar bazasiga hujjat qo‘shish",
                    "Add knowledge document",
                    "Добавить документ в базу",
                  )}
                </span>
                <ArrowRight size={14} />
              </Link>
            </Button>
            <Button asChild variant="outline" className="justify-between">
              <Link to="/channels">
                <span className="flex items-center gap-2">
                  <Send size={15} />
                  {t("Kanallar va Veb-vidjet", "Channels & Web Widget", "Каналы и Виджет")}
                </span>
                <ArrowRight size={14} />
              </Link>
            </Button>
            <Button asChild variant="outline" className="justify-between">
              <Link to="/call">
                <span className="flex items-center gap-2">
                  <Phone size={15} />
                  {t(
                    "Jonli ovozli qo‘ng‘iroqni sinash",
                    "Launch Live Voice Call",
                    "Тест голосового звонка",
                  )}
                </span>
                <ArrowRight size={14} />
              </Link>
            </Button>
            <Button asChild variant="outline" className="justify-between">
              <Link to="/team">
                <span className="flex items-center gap-2">
                  <Users size={15} />
                  {t("Jamoani taklif qilish", "Invite team members", "Пригласить команду")}
                </span>
                <ArrowRight size={14} />
              </Link>
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function OnboardingWizardModule() {
  const { t, apiLanguage } = usePreferences();
  const { activeMembership, activeOrgId, refreshBootstrap } = useSaas();
  const org = activeMembership?.organization;

  const [step, setStep] = useState<number>(Math.max(1, Math.min(8, org?.onboarding_step ?? 1)));
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Step 1: Organization info
  const [orgName, setOrgName] = useState(org?.name ?? "");
  const [orgType, setOrgType] = useState(org?.organization_type ?? "company");
  const [orgPhone, setOrgPhone] = useState(org?.phone ?? "");
  const [orgHours, setOrgHours] = useState(org?.working_hours ?? "09:00 – 18:00");
  const [orgAddress, setOrgAddress] = useState(org?.address ?? "");

  // Step 2: AI Employee
  const [templateType, setTemplateType] = useState<AgentTemplateType>("receptionist");
  const [agentName, setAgentName] = useState("AI Receptionist");
  const [agentInstructions, setAgentInstructions] = useState(
    AGENT_TEMPLATES[0]!.systemInstructions,
  );

  // Step 3: Knowledge document
  const [kbTitle, setKbTitle] = useState("");
  const [kbContent, setKbContent] = useState("");

  // Step 4: Catalog product
  const [prodName, setProdName] = useState("");
  const [prodPrice, setProdPrice] = useState("0");

  // Step 5: Channel
  const [tgHandle, setTgHandle] = useState("");
  const [tgToken, setTgToken] = useState("");

  // Step 6: Escalation
  const [escalationContact, setEscalationContact] = useState(org?.phone ?? "+998 90 261 06 05");

  // Step 7: Live sandbox
  const [sandboxMsg, setSandboxMsg] = useState("");
  const [sandboxReply, setSandboxReply] = useState<string | null>(null);

  if (!activeOrgId || !org) {
    return (
      <div className="empty-state">
        <MessagesSquare size={26} className="mb-3 text-muted-foreground" />
        <p className="text-sm font-bold">
          {t(
            "Tashkilot ma’lumotlari yuklanmoqda…",
            "Loading organization profile…",
            "Загрузка организации…",
          )}
        </p>
      </div>
    );
  }

  const STEP_TITLES = [
    t("1. Tashkilot profili", "1. Organization Profile", "1. Профиль организации"),
    t("2. Birinchi AI xodim", "2. First AI Employee", "2. Первый AI-сотрудник"),
    t("3. Bilimlar bazasi", "3. Knowledge Hub", "3. База знаний"),
    t("4. Xizmatlar katalogi", "4. Products & Pricing", "4. Каталог и цены"),
    t("5. Kanallarni ulash", "5. Connect Channels", "5. Подключение каналов"),
    t("6. Xavfsizlik qoidalari", "6. Tools & Guardrails", "6. Права и эскалация"),
    t("7. Jonli AI sinovi", "7. Live AI Test", "7. Тест ИИ"),
    t("8. Ishga tushirish", "8. Go Live", "8. Запуск"),
  ];

  async function saveStepProgress(nextStep: number, completed = false) {
    await updateOrganizationFn({
      data: {
        organizationId: activeOrgId!,
        patch: { onboarding_step: nextStep, onboarding_completed: completed },
      },
    });
    await refreshBootstrap();
  }

  async function handleStepSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setStatusMsg(null);
    try {
      if (step === 1) {
        await updateOrganizationFn({
          data: {
            organizationId: activeOrgId!,
            patch: {
              name: orgName.trim() || org!.name,
              organization_type: orgType,
              phone: orgPhone.trim() || null,
              working_hours: orgHours.trim() || null,
              address: orgAddress.trim() || null,
              onboarding_step: 2,
            },
          },
        });
        await refreshBootstrap();
        setStep(2);
      } else if (step === 2) {
        const tpl = AGENT_TEMPLATES.find((a) => a.type === templateType) ?? AGENT_TEMPLATES[0]!;
        await saveAiAgentFn({
          data: {
            organizationId: activeOrgId!,
            name: agentName.trim() || tpl.name.en,
            template_type: templateType,
            job_role: tpl.jobRole[apiLanguage],
            personality: tpl.personality,
            communication_style: tpl.communicationStyle,
            system_instructions: agentInstructions.trim() || tpl.systemInstructions,
            voice_name: tpl.defaultVoice,
            is_orchestrator_default: true,
            enabled_tools: tpl.recommendedTools,
          },
        });
        await saveStepProgress(3);
        setStep(3);
      } else if (step === 3) {
        if (kbTitle.trim() && kbContent.trim()) {
          await ingestKnowledgeSourceFn({
            data: {
              organizationId: activeOrgId!,
              title: kbTitle.trim(),
              sourceType: "manual",
              rawContent: kbContent.trim(),
            },
          });
        }
        await saveStepProgress(4);
        setStep(4);
      } else if (step === 4) {
        if (prodName.trim()) {
          await saveProductCatalogFn({
            data: {
              organizationId: activeOrgId!,
              name: prodName.trim(),
              price_uzs: Number(prodPrice) || 0,
              is_active: true,
            },
          });
        }
        await saveStepProgress(5);
        setStep(5);
      } else if (step === 5) {
        if (tgHandle.trim() || tgToken.trim()) {
          await saveChannelFn({
            data: {
              organizationId: activeOrgId!,
              channel_type: "telegram",
              display_name: tgHandle.trim()
                ? `@${tgHandle.trim().replace(/^@/, "")}`
                : "Telegram Bot",
              external_handle: tgHandle.trim().replace(/^@/, "") || null,
              ...(tgToken.trim() ? { bot_token: tgToken.trim() } : {}),
              status: tgToken.trim() ? "connected" : "pending",
            },
          });
        }
        await saveStepProgress(6);
        setStep(6);
      } else if (step === 6) {
        await updateOrganizationFn({
          data: {
            organizationId: activeOrgId!,
            patch: { onboarding_step: 7 },
            settingsPatch: {
              human_escalation_contact: escalationContact.trim() || null,
              handoff_auto_pause_ai: true,
            },
          },
        });
        await refreshBootstrap();
        setStep(7);
      } else if (step === 7) {
        await saveStepProgress(8);
        setStep(8);
      } else if (step === 8) {
        await saveStepProgress(8, true);
        setStatusMsg(
          t(
            "Tashkilotingiz muvaffaqiyatli ishga tushirildi!",
            "Your AI Workforce organization is live!",
            "Ваша организация успешно запущена!",
          ),
        );
      }
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : "Error saving onboarding step.");
    } finally {
      setSaving(false);
    }
  }

  async function runSandbox() {
    if (!sandboxMsg.trim()) return;
    setSaving(true);
    try {
      const res = await testOrchestratorFn({
        data: {
          organizationId: activeOrgId!,
          message: sandboxMsg.trim(),
          language: apiLanguage,
        },
      });
      setSandboxReply(res.reply);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
        {STEP_TITLES.map((title, idx) => {
          const n = idx + 1;
          const active = step === n;
          const done = step > n || org.onboarding_completed;
          return (
            <button
              key={n}
              type="button"
              onClick={() => setStep(n)}
              className={`rounded-md border px-2.5 py-2 text-left text-[11px] font-semibold transition-colors ${
                active
                  ? "border-green-dark bg-accent text-foreground"
                  : done
                    ? "bg-card text-green-dark dark:text-green"
                    : "bg-card text-muted-foreground"
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="truncate">{title}</span>
                {done && <Check size={12} className="shrink-0" />}
              </div>
            </button>
          );
        })}
      </div>

      <form
        onSubmit={(e) => void handleStepSubmit(e)}
        className="rounded-lg border bg-card p-6 space-y-5"
      >
        <div className="flex items-center justify-between border-b pb-3">
          <h2 className="text-base font-bold">{STEP_TITLES[step - 1]}</h2>
          <span className="text-xs text-muted-foreground tabular-nums">{step} / 8</span>
        </div>

        {step === 1 && (
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="form-field">
              <span>{t("Tashkilot nomi", "Organization name", "Название организации")}</span>
              <input value={orgName} onChange={(e) => setOrgName(e.target.value)} required />
            </label>
            <label className="form-field">
              <span>{t("Faoliyat turi", "Organization type", "Тип бизнеса")}</span>
              <select value={orgType} onChange={(e) => setOrgType(e.target.value)}>
                <option value="education">{t("Ta’lim markazi", "Education", "Образование")}</option>
                <option value="medical">
                  {t("Klinika / Tibbiyot", "Medical / Clinic", "Медицина")}
                </option>
                <option value="ecommerce">
                  {t("Savdo / E-commerce", "Retail / E-commerce", "Торговля")}
                </option>
                <option value="company">
                  {t("Xizmat ko‘rsatish / Kompaniya", "Service Company", "Компания")}
                </option>
              </select>
            </label>
            <label className="form-field">
              <span>{t("Telefon", "Phone", "Телефон")}</span>
              <input
                value={orgPhone}
                onChange={(e) => setOrgPhone(e.target.value)}
                placeholder="+998 90 ..."
              />
            </label>
            <label className="form-field">
              <span>{t("Ish vaqti", "Working hours", "Режим работы")}</span>
              <input value={orgHours} onChange={(e) => setOrgHours(e.target.value)} />
            </label>
            <label className="form-field sm:col-span-2">
              <span>{t("Manzil", "Address", "Адрес")}</span>
              <input value={orgAddress} onChange={(e) => setOrgAddress(e.target.value)} />
            </label>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              {AGENT_TEMPLATES.slice(0, 6).map((tpl) => (
                <button
                  key={tpl.type}
                  type="button"
                  onClick={() => {
                    setTemplateType(tpl.type);
                    setAgentName(tpl.name[apiLanguage]);
                    setAgentInstructions(tpl.systemInstructions);
                  }}
                  className={`rounded-md border p-3 text-left text-xs ${
                    templateType === tpl.type ? "border-green-dark bg-accent/60" : "bg-background"
                  }`}
                >
                  <div className="font-bold">{tpl.name[apiLanguage]}</div>
                  <div className="mt-1 text-[11px] text-muted-foreground">
                    {tpl.description[apiLanguage]}
                  </div>
                </button>
              ))}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="form-field">
                <span>{t("AI xodim ismi", "AI Employee name", "Имя AI-сотрудника")}</span>
                <input value={agentName} onChange={(e) => setAgentName(e.target.value)} required />
              </label>
              <label className="form-field sm:col-span-2">
                <span>{t("Tizim ko‘rsatmasi", "System instructions", "Системная инструкция")}</span>
                <textarea
                  rows={3}
                  value={agentInstructions}
                  onChange={(e) => setAgentInstructions(e.target.value)}
                />
              </label>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <p className="text-xs text-muted-foreground">
              {t(
                "Tashkilotingiz haqidagi dastlabki hujjat yoki tez-tez beriladigan savollarni qo‘shing (pgvector avtomatik indekslaydi).",
                "Add an initial FAQ or company policy document. It will be chunked and indexed with pgvector embeddings.",
                "Добавьте первый документ или FAQ — он будет проиндексирован через pgvector.",
              )}
            </p>
            <label className="form-field">
              <span>{t("Hujjat sarlavhasi", "Document title", "Заголовок")}</span>
              <input
                value={kbTitle}
                onChange={(e) => setKbTitle(e.target.value)}
                placeholder="Kurslar va narxlar"
              />
            </label>
            <label className="form-field">
              <span>{t("Matn", "Content", "Текст")}</span>
              <textarea
                rows={5}
                value={kbContent}
                onChange={(e) => setKbContent(e.target.value)}
                placeholder="Ingliz tili kursi oyiga 450 000 so‘m..."
              />
            </label>
          </div>
        )}

        {step === 4 && (
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="form-field">
              <span>
                {t(
                  "Birinchi xizmat yoki mahsulot",
                  "First product / service",
                  "Первый товар или услуга",
                )}
              </span>
              <input
                value={prodName}
                onChange={(e) => setProdName(e.target.value)}
                placeholder="IELTS Intensive"
              />
            </label>
            <label className="form-field">
              <span>{t("Narx (UZS)", "Price (UZS)", "Цена (UZS)")}</span>
              <input
                type="number"
                min={0}
                value={prodPrice}
                onChange={(e) => setProdPrice(e.target.value)}
              />
            </label>
          </div>
        )}

        {step === 5 && (
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="form-field">
              <span>
                {t("Telegram bot username", "Telegram bot username", "Username Telegram-бота")}
              </span>
              <input
                value={tgHandle}
                onChange={(e) => setTgHandle(e.target.value)}
                placeholder="@your_org_bot"
              />
            </label>
            <label className="form-field">
              <span>
                {t(
                  "BotFather Token (ixtiyoriy)",
                  "BotFather token (optional)",
                  "Токен BotFather (необязательно)",
                )}
              </span>
              <input
                type="password"
                value={tgToken}
                onChange={(e) => setTgToken(e.target.value)}
                placeholder="123456:ABC..."
              />
            </label>
          </div>
        )}

        {step === 6 && (
          <div className="space-y-3">
            <label className="form-field max-w-md">
              <span>
                {t(
                  "Jonli operatorga o‘tkazish telefoni",
                  "Human escalation contact",
                  "Контакт живого оператора",
                )}
              </span>
              <input
                value={escalationContact}
                onChange={(e) => setEscalationContact(e.target.value)}
              />
            </label>
            <p className="text-xs text-muted-foreground">
              {t(
                "Mijoz jonli operatorni so‘rasa, AI avtomatik javobni to‘xtatadi va xodimingizga so‘rov yuboradi.",
                "When transfer_to_human triggers, AI auto-replies pause automatically until your team resolves the handoff.",
                "При переводе на оператора AI автоматически ставится на паузу до ответа сотрудника.",
              )}
            </p>
          </div>
        )}

        {step === 7 && (
          <div className="space-y-4">
            <div className="flex gap-2">
              <input
                value={sandboxMsg}
                onChange={(e) => setSandboxMsg(e.target.value)}
                placeholder={t(
                  "Sinov savol yozing (masalan: Narxlar qancha?)",
                  "Ask a test question...",
                  "Введите тестовый вопрос...",
                )}
                className="flex-1 rounded-md border bg-background px-3 py-2 text-xs outline-none"
              />
              <Button
                type="button"
                variant="outline"
                onClick={() => void runSandbox()}
                disabled={saving}
              >
                {t("Sinash", "Run test", "Проверить")}
              </Button>
            </div>
            {sandboxReply && (
              <div className="rounded-md border bg-accent/40 p-3 text-xs leading-6">
                {sandboxReply}
              </div>
            )}
          </div>
        )}

        {step === 8 && (
          <div className="flex items-start gap-3 rounded-md border bg-accent/30 p-4">
            <CheckCircle2 className="mt-0.5 text-green-dark dark:text-green" size={20} />
            <div className="space-y-1 text-xs leading-6">
              <p className="font-bold text-sm">
                {t("Barcha bosqichlar tayyor!", "Ready to launch!", "Готово к запуску!")}
              </p>
              <p className="text-muted-foreground">
                {t(
                  "«Yakunlash» tugmasini bosing — barcha AI xodimlar, bilimlar bazasi, CRM va kanallar faol ishga tushadi.",
                  "Click Finish Setup to mark onboarding complete and unlock full workspace operations.",
                  "Нажмите «Завершить», чтобы перевести организацию в рабочий режим.",
                )}
              </p>
            </div>
          </div>
        )}

        {statusMsg && (
          <p className="text-xs font-semibold text-green-dark dark:text-green">{statusMsg}</p>
        )}

        <div className="flex items-center justify-between pt-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={step <= 1 || saving}
            onClick={() => setStep((s) => Math.max(1, s - 1))}
          >
            {t("Orqaga", "Back", "Назад")}
          </Button>
          <Button type="submit" size="sm" disabled={saving}>
            {saving && <Loader2 size={14} className="animate-spin" />}
            {step === 8
              ? t("Yakunlash", "Finish Setup", "Завершить")
              : t("Saqlash va keyingi", "Save & Continue", "Сохранить и далее")}
          </Button>
        </div>
      </form>
    </div>
  );
}
