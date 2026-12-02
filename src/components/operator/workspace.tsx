import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import {
  BookOpen,
  Bot,
  Building2,
  Calendar,
  ChartNoAxesCombined,
  CircleHelp,
  CreditCard,
  FileText,
  Globe,
  LayoutDashboard,
  Loader2,
  LockKeyhole,
  LogOut,
  Menu,
  MessagesSquare,
  Phone,
  Plus,
  Send,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Target,
  Users,
  Webhook,
  Workflow,
  Wrench,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { PreferenceControls, usePreferences } from "./preferences";
import { Brand } from "./public";
import { DatabaseMigrationBanner, useSaas } from "./saas-context";
import { useAuth } from "@/lib/auth-context";
import { createOrganizationFn } from "@/lib/saas.functions";
import { fetchIntegrationStatus } from "@/lib/integrations.functions";
import { OnboardingWizardModule, OverviewDashboardModule } from "./modules/overview-and-onboarding";
import { AiEmployeesModule, AiToolsMatrixModule } from "./modules/ai-employees-and-tools";
import { ConversationsInboxModule } from "./modules/conversations-inbox";
import { AutomationsBuilderModule, KnowledgeHubModule } from "./modules/knowledge-and-automations";
import {
  AppointmentsModule,
  CustomersModule,
  LeadsPipelineModule,
  OrdersAndCatalogModule,
  RealAnalyticsModule,
} from "./modules/crm-and-analytics";
import { ChannelsHubModule, WebhooksApiModule } from "./modules/channels-and-webhooks";
import {
  AuditLogsModule,
  BillingUsageModule,
  OrganizationSettingsModule,
  SuperAdminConsoleModule,
  TeamRolesModule,
} from "./modules/admin-team-billing-settings";

export type WorkspacePage =
  | "dashboard"
  | "onboarding"
  | "operator"
  | "agents"
  | "knowledge"
  | "tools"
  | "automations"
  | "telegram"
  | "channels"
  | "webhooks"
  | "conversations"
  | "customers"
  | "leads"
  | "orders"
  | "appointments"
  | "analytics"
  | "team"
  | "billing"
  | "settings"
  | "audit"
  | "support"
  | "admin";

export function Workspace({ page }: { page: WorkspacePage }) {
  const { t, apiLanguage } = usePreferences();
  const { user, signOut } = useAuth();
  const {
    bootstrap,
    loading: saasLoading,
    activeMembership,
    activeOrgId,
    activeRole,
    switchOrganization,
    refreshBootstrap,
  } = useSaas();
  const navigate = useNavigate();

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [creatingOrg, setCreatingOrg] = useState(false);
  const [newOrgName, setNewOrgName] = useState("");
  const [savingOrg, setSavingOrg] = useState(false);

  const { data: status } = useQuery({
    queryKey: ["integration-status"],
    queryFn: () => fetchIntegrationStatus(),
  });

  const navGroups: Array<{
    group: string;
    items: Array<{
      id: WorkspacePage;
      aliases?: WorkspacePage[];
      to: string;
      label: string;
      icon: typeof Bot;
    }>;
  }> = [
    {
      group: t("ASOSIY", "MAIN", "ГЛАВНОЕ"),
      items: [
        {
          id: "dashboard",
          to: "/dashboard",
          label: t("Umumiy ko‘rinish", "Overview", "Обзор"),
          icon: LayoutDashboard,
        },
        {
          id: "onboarding",
          to: "/onboarding",
          label: t("Ishga tushirish (8 qadam)", "Setup Wizard", "Мастер запуска"),
          icon: Sparkles,
        },
        {
          id: "conversations",
          to: "/conversations",
          label: t("Suhbatlar", "Conversations", "Диалоги"),
          icon: MessagesSquare,
        },
      ],
    },
    {
      group: t("AI BOSHQARUV", "AI MANAGEMENT", "AI УПРАВЛЕНИЕ"),
      items: [
        {
          id: "agents",
          aliases: ["operator"],
          to: "/agents",
          label: t("AI Xodimlar", "AI Employees", "AI Сотрудники"),
          icon: Bot,
        },
        {
          id: "knowledge",
          to: "/knowledge",
          label: t("Bilimlar Markazi", "Knowledge Hub", "База знаний"),
          icon: BookOpen,
        },
        {
          id: "tools",
          to: "/tools",
          label: t("AI Vositalar", "Tools & Actions", "Инструменты"),
          icon: Wrench,
        },
        {
          id: "automations",
          to: "/automations",
          label: t("Avtomatlashtirish", "Automations", "Автоматизации"),
          icon: Workflow,
        },
      ],
    },
    {
      group: t("BIZNES VA CRM", "BUSINESS", "БИЗНЕС И CRM"),
      items: [
        {
          id: "customers",
          to: "/customers",
          label: t("Mijozlar", "Customers", "Клиенты"),
          icon: Users,
        },
        {
          id: "leads",
          to: "/leads",
          label: t("Lidlar voronkasi", "Leads Pipeline", "Воронка лидов"),
          icon: Target,
        },
        {
          id: "orders",
          to: "/orders",
          label: t("Buyurtmalar va Katalog", "Orders & Catalog", "Заказы и каталог"),
          icon: ShoppingBag,
        },
        {
          id: "appointments",
          to: "/appointments",
          label: t("Qabullar", "Appointments", "Записи"),
          icon: Calendar,
        },
        {
          id: "analytics",
          to: "/analytics",
          label: t("Analitika", "Analytics", "Аналитика"),
          icon: ChartNoAxesCombined,
        },
      ],
    },
    {
      group: t("INTEGRATSIYA", "INTEGRATIONS", "ИНТЕГРАЦИИ"),
      items: [
        {
          id: "channels",
          aliases: ["telegram"],
          to: "/channels",
          label: t("Kanallar", "Channels", "Каналы"),
          icon: Send,
        },
        {
          id: "webhooks",
          to: "/webhooks",
          label: t("API va Webhooks", "API & Webhooks", "API и Webhooks"),
          icon: Webhook,
        },
      ],
    },
    {
      group: t("MA’MURIYAT", "ADMINISTRATION", "АДМИНИСТРИРОВАНИЕ"),
      items: [
        {
          id: "team",
          to: "/team",
          label: t("Jamoa va Rollar", "Team & Roles", "Команда и роли"),
          icon: Users,
        },
        {
          id: "billing",
          to: "/billing",
          label: t("Obuna va Limitlar", "Billing & Usage", "Тариф и лимиты"),
          icon: CreditCard,
        },
        {
          id: "settings",
          to: "/settings",
          label: t("Sozlamalar", "Settings", "Настройки"),
          icon: Settings,
        },
        {
          id: "audit",
          to: "/audit",
          label: t("Audit jurnali", "Audit Logs", "Журнал аудита"),
          icon: FileText,
        },
        {
          id: "support",
          to: "/support",
          label: t("Yordam va Holat", "Support & Status", "Поддержка"),
          icon: CircleHelp,
        },
        ...(bootstrap?.isSuperAdmin
          ? [{ id: "admin" as const, to: "/admin", label: "Super Admin", icon: ShieldCheck }]
          : []),
      ],
    },
  ];

  const titles: Record<WorkspacePage, string> = {
    dashboard: t("Umumiy ko‘rinish", "Overview", "Обзор"),
    onboarding: t("8-qadamli ishga tushirish", "8-Step Onboarding", "Мастер запуска"),
    operator: t("AI Xodimlar", "AI Employees", "AI Сотрудники"),
    agents: t("AI Xodimlar", "AI Employees", "AI Сотрудники"),
    knowledge: t("Bilimlar Markazi (RAG)", "Knowledge Hub", "База знаний"),
    tools: t("AI Vositalar va Ruxsatlar", "AI Tools & Permissions", "Инструменты и права"),
    automations: t("Avtomatlashtirish Oqimlari", "Automations", "Автоматизации"),
    telegram: t("Kanallar va Telegram", "Channels & Telegram", "Каналы и Telegram"),
    channels: t("Kanallar Markazi", "Channels Hub", "Каналы связи"),
    webhooks: t("API va Webhooks", "API & Webhooks", "API и Webhooks"),
    conversations: t("Suhbatlar Markazi", "Unified Inbox", "Диалоги"),
    customers: t("Mijozlar", "Customers", "Клиенты"),
    leads: t("Lidlar Voronkasi", "Leads Pipeline", "Лиды"),
    orders: t("Buyurtmalar va Katalog", "Orders & Catalog", "Заказы и каталог"),
    appointments: t("Qabullar Jadvali", "Appointments", "Записи"),
    analytics: t("Real Analitika", "Real Analytics", "Аналитика"),
    team: t("Jamoa va Rollar", "Team & Roles", "Команда и роли"),
    billing: t("Obuna va Foydalanish", "Billing & Usage", "Тарифы и лимиты"),
    settings: t("Tashkilot Sozlamalari", "Organization Settings", "Настройки"),
    audit: t("Audit Jurnali", "Audit Logs", "Журнал аудита"),
    support: t("Yordam va Tizim Holati", "Support & System Status", "Поддержка и статус"),
    admin: "Super Admin Console",
  };

  async function handleCreateOrg(e: FormEvent) {
    e.preventDefault();
    if (!newOrgName.trim()) return;
    setSavingOrg(true);
    try {
      const created = await createOrganizationFn({
        data: { name: newOrgName.trim(), defaultLanguage: apiLanguage },
      });
      setNewOrgName("");
      setCreatingOrg(false);
      await refreshBootstrap();
      switchOrganization(created.id);
    } finally {
      setSavingOrg(false);
    }
  }

  return (
    <div className="workspace">
      <aside className={`sidebar ${drawerOpen ? "open" : ""}`}>
        <div className="mb-6 flex items-center justify-between">
          <Brand />
          <Button
            variant="ghost"
            size="icon"
            className="md:hidden"
            onClick={() => setDrawerOpen(false)}
          >
            <X size={16} />
          </Button>
        </div>

        <nav className="flex-1 space-y-5">
          {navGroups.map((grp) => (
            <div key={grp.group} className="space-y-1">
              <div className="px-3 text-[10px] font-bold tracking-wider text-muted-foreground">
                {grp.group}
              </div>
              {grp.items.map((item) => {
                const isActive = item.id === page || Boolean(item.aliases?.includes(page));
                const Icon = item.icon;
                return (
                  <Link
                    key={item.id}
                    to={item.to}
                    onClick={() => setDrawerOpen(false)}
                    className={`sidebar-link ${isActive ? "active" : ""}`}
                  >
                    <Icon size={15} />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="mt-6 border-t pt-4">
          <Button asChild variant="outline" size="sm" className="w-full justify-start">
            <Link to="/call">
              <Phone size={14} />
              {t("Jonli qo‘ng‘iroq (/call)", "Live Voice Call (/call)", "Голосовой звонок")}
            </Link>
          </Button>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        <header className="workspace-top">
          <div className="flex min-w-0 items-center gap-3">
            <Button
              variant="ghost"
              size="icon"
              className="md:hidden"
              onClick={() => setDrawerOpen(true)}
            >
              <Menu size={18} />
            </Button>

            {user && bootstrap && bootstrap.memberships.length > 0 && (
              <div className="flex items-center gap-2">
                <Building2 size={15} className="hidden text-muted-foreground sm:block" />
                <select
                  aria-label="Organization Switcher"
                  value={activeOrgId ?? ""}
                  onChange={(e) => switchOrganization(e.target.value)}
                  className="max-w-[190px] truncate rounded border bg-card px-2.5 py-1.5 text-xs font-bold outline-none"
                >
                  {bootstrap.memberships.map((m) => (
                    <option key={m.organization.id} value={m.organization.id}>
                      {m.organization.name} ({m.role})
                    </option>
                  ))}
                </select>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  title={t("Yangi tashkilot", "New organization", "Новая организация")}
                  onClick={() => setCreatingOrg((v) => !v)}
                >
                  <Plus size={14} />
                </Button>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {activeRole && (
              <span className="hidden text-[11px] font-semibold uppercase text-muted-foreground sm:inline">
                {activeRole}
              </span>
            )}
            <PreferenceControls />
            {user ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={async () => {
                  await signOut();
                  await navigate({ to: "/login" });
                }}
              >
                <LogOut size={14} />
                <span className="hidden sm:inline">{t("Chiqish", "Log out", "Выйти")}</span>
              </Button>
            ) : (
              <Button asChild size="sm">
                <Link to="/login">{t("Kirish", "Log in", "Войти")}</Link>
              </Button>
            )}
          </div>
        </header>

        {creatingOrg && (
          <form
            onSubmit={(e) => void handleCreateOrg(e)}
            className="border-b bg-accent/40 px-6 py-3 flex flex-wrap items-center gap-3"
          >
            <input
              value={newOrgName}
              onChange={(e) => setNewOrgName(e.target.value)}
              required
              placeholder={t(
                "Yangi tashkilot nomi…",
                "New organization name…",
                "Название новой организации…",
              )}
              className="rounded border bg-background px-3 py-1.5 text-xs outline-none sm:w-72"
            />
            <Button type="submit" size="sm" disabled={savingOrg}>
              {savingOrg && <Loader2 size={13} className="animate-spin" />}
              {t("Yaratish", "Create", "Создать")}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setCreatingOrg(false)}>
              {t("Bekor qilish", "Cancel", "Отмена")}
            </Button>
          </form>
        )}

        <main className="workspace-content space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1>{titles[page]}</h1>
              {activeMembership && (
                <p className="mt-1 text-xs text-muted-foreground">
                  {activeMembership.organization.name}
                  {activeMembership.subscription?.plan
                    ? ` · ${activeMembership.subscription.plan.name}`
                    : ""}
                </p>
              )}
            </div>
          </div>

          <DatabaseMigrationBanner />

          {!user ? (
            <div className="notice flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <LockKeyhole size={18} className="mt-0.5 text-green-dark dark:text-green" />
                <div>
                  <p className="text-sm font-bold">
                    {t(
                      "Ishchi kabinetga kirish talab etiladi",
                      "Sign in to access your AI Workforce workspace",
                      "Войдите для доступа к рабочему кабинету",
                    )}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {t(
                      "Barcha AI xodimlar, bilimlar bazasi, CRM va suhbatlar tashkilotingiz hisobida xavfsiz saqlanadi.",
                      "All AI employees, knowledge bases, CRM pipelines, and live chats are securely isolated to your organization.",
                      "Все AI-сотрудники, базы знаний и CRM изолированы внутри вашей организации.",
                    )}
                  </p>
                </div>
              </div>
              <div className="flex gap-2">
                <Button asChild size="sm" variant="outline">
                  <Link to="/login">{t("Kirish", "Log in", "Войти")}</Link>
                </Button>
                <Button asChild size="sm">
                  <Link to="/register">{t("Ro‘yxatdan o‘tish", "Sign up", "Регистрация")}</Link>
                </Button>
              </div>
            </div>
          ) : saasLoading && !bootstrap ? (
            <div className="py-16 text-center text-xs text-muted-foreground">
              <Loader2 className="mx-auto mb-2 animate-spin" size={20} />
              {t("Tashkilot yuklanmoqda…", "Loading workspace…", "Загрузка…")}
            </div>
          ) : (
            (page === "dashboard" && <OverviewDashboardModule />) ||
            (page === "onboarding" && <OnboardingWizardModule />) ||
            ((page === "operator" || page === "agents") && <AiEmployeesModule />) ||
            (page === "knowledge" && <KnowledgeHubModule />) ||
            (page === "tools" && <AiToolsMatrixModule />) ||
            (page === "automations" && <AutomationsBuilderModule />) ||
            (page === "conversations" && <ConversationsInboxModule />) ||
            (page === "customers" && <CustomersModule />) ||
            (page === "leads" && <LeadsPipelineModule />) ||
            (page === "orders" && <OrdersAndCatalogModule />) ||
            (page === "appointments" && <AppointmentsModule />) ||
            (page === "analytics" && <RealAnalyticsModule />) ||
            ((page === "telegram" || page === "channels") && <ChannelsHubModule />) ||
            (page === "webhooks" && <WebhooksApiModule />) ||
            (page === "team" && <TeamRolesModule />) ||
            (page === "billing" && <BillingUsageModule />) ||
            (page === "settings" && <OrganizationSettingsModule />) ||
            (page === "audit" && <AuditLogsModule />) ||
            (page === "admin" && <SuperAdminConsoleModule />) ||
            (page === "support" && (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div className="metric">
                  <div className="text-xs font-bold">Supabase</div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    {status?.supabase.connected ? "Connected" : "Offline"} ·{" "}
                    {bootstrap?.schema.ready
                      ? "46 tables & RLS active"
                      : `${bootstrap?.schema.missingTables.length ?? 19} migrations pending`}
                  </div>
                </div>
                <div className="metric">
                  <div className="text-xs font-bold">Gemini AI & Voice</div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    {status?.gemini.configured ? "API configured" : "Not configured"} ·{" "}
                    {status?.voice.model || "Standard"}
                  </div>
                </div>
                <div className="metric">
                  <div className="text-xs font-bold">Telegram Bots</div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    Primary: @{status?.telegram.botUsername || "—"} (
                    {status?.telegram.connected ? "Connected" : "Offline"})
                    <br />
                    Global: @{status?.telegramGlobal?.botUsername || "ai_operator_global_bot"} (
                    {status?.telegramGlobal?.connected ? "Connected" : "Offline"})
                  </div>
                </div>
                <div className="metric sm:col-span-2 lg:col-span-3">
                  <div className="flex items-center gap-2 text-xs font-bold">
                    <Globe size={14} />
                    {t("Texnik yordam", "Support", "Поддержка")}
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    +998 90 261 06 05 · Telegram & Web SaaS Platform 2.0
                  </p>
                </div>
              </div>
            ))
          )}
        </main>
      </div>
    </div>
  );
}
