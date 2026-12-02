import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import {
  Check,
  Copy,
  CreditCard,
  Download,
  Loader2,
  Plus,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePreferences } from "../preferences";
import { useSaas } from "../saas-context";
import {
  acceptInvitationFn,
  deleteOrganizationFn,
  exportOrganizationFn,
  fetchAuditLogsFn,
  fetchBillingFn,
  fetchOrganizationTeamFn,
  fetchSuperAdminOverviewFn,
  inviteMemberFn,
  requestPlanInvoiceFn,
  revokeInvitationFn,
  runLegacyBackfillFn,
  superAdminUpdateOrgFn,
  updateMemberRoleFn,
  updateOrganizationFn,
} from "@/lib/saas.functions";
import { activationPhone, formatPlanPrice } from "@/lib/operator-plans";
import type { OrgRole } from "@/lib/saas-types";

export function TeamRolesModule() {
  const { t } = usePreferences();
  const { activeOrgId, refreshBootstrap } = useSaas();
  const qc = useQueryClient();

  const { data: team, isLoading } = useQuery({
    queryKey: ["saas-team", activeOrgId],
    queryFn: () => fetchOrganizationTeamFn({ data: { organizationId: activeOrgId! } }),
    enabled: Boolean(activeOrgId),
  });

  const [email, setEmail] = useState("");
  const [role, setRole] = useState<OrgRole>("operator");
  const [joinToken, setJoinToken] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  async function handleInvite(e: FormEvent) {
    e.preventDefault();
    if (!activeOrgId || !email.trim()) return;
    setMsg(null);
    try {
      await inviteMemberFn({
        data: { organizationId: activeOrgId, email: email.trim(), role },
      });
      setEmail("");
      setMsg(t("Taklifnoma yaratildi.", "Invitation created.", "Приглашение создано."));
      await qc.invalidateQueries({ queryKey: ["saas-team", activeOrgId] });
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Could not invite user.");
    }
  }

  async function handleAcceptToken(e: FormEvent) {
    e.preventDefault();
    if (!joinToken.trim()) return;
    setMsg(null);
    try {
      await acceptInvitationFn({ data: { token: joinToken.trim() } });
      setJoinToken("");
      await refreshBootstrap();
      setMsg(
        t("Tashkilotga qo‘shildingiz!", "Joined organization!", "Вы присоединились к организации!"),
      );
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Invalid invitation token.");
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-2">
        <form
          onSubmit={(e) => void handleInvite(e)}
          className="rounded-lg border bg-card p-5 space-y-3"
        >
          <h3 className="text-sm font-bold flex items-center gap-2">
            <Users size={16} />
            {t("Xodim taklif qilish", "Invite Team Member", "Пригласить сотрудника")}
          </h3>
          <div className="grid gap-3 sm:grid-cols-3">
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              placeholder="colleague@company.uz"
              className="rounded border bg-background px-3 py-2 text-xs sm:col-span-2"
            />
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as OrgRole)}
              className="rounded border bg-background px-2.5 py-2 text-xs"
            >
              <option value="admin">Admin</option>
              <option value="manager">Manager</option>
              <option value="operator">Operator</option>
              <option value="viewer">Viewer</option>
            </select>
          </div>
          <Button type="submit" size="sm">
            <Plus size={14} />
            {t("Taklif yuborish", "Create Invite", "Создать приглашение")}
          </Button>
        </form>

        <form
          onSubmit={(e) => void handleAcceptToken(e)}
          className="rounded-lg border bg-card p-5 space-y-3"
        >
          <h3 className="text-sm font-bold">
            {t(
              "Taklif kodi bilan tashkilotga qo‘shilish",
              "Join Organization with Token",
              "Войти по коду приглашения",
            )}
          </h3>
          <div className="flex gap-2">
            <input
              value={joinToken}
              onChange={(e) => setJoinToken(e.target.value)}
              placeholder={t(
                "Taklif tokenini kiriting…",
                "Paste invitation token…",
                "Вставьте токен…",
              )}
              className="flex-1 rounded border bg-background px-3 py-2 text-xs"
            />
            <Button type="submit" size="sm" variant="outline">
              {t("Qo‘shilish", "Join", "Войти")}
            </Button>
          </div>
          {msg && <p className="text-xs font-semibold text-green-dark dark:text-green">{msg}</p>}
        </form>
      </div>

      <div className="rounded-lg border bg-card p-5 space-y-4">
        <h3 className="text-sm font-bold">
          {t("Jamoa a’zolari", "Organization Members", "Участники организации")}
        </h3>
        {isLoading ? (
          <Loader2 className="animate-spin" size={16} />
        ) : (
          <div className="divide-y text-xs">
            {(team?.members ?? []).map((m) => (
              <div key={m.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <div className="font-semibold">{m.full_name || m.email || m.user_id}</div>
                  <div className="text-[11px] text-muted-foreground">{m.email}</div>
                </div>
                <select
                  value={m.role}
                  disabled={m.role === "owner"}
                  onChange={async (e) => {
                    await updateMemberRoleFn({
                      data: {
                        organizationId: activeOrgId!,
                        memberId: m.id,
                        role: e.target.value as OrgRole,
                      },
                    });
                    await qc.invalidateQueries({ queryKey: ["saas-team", activeOrgId] });
                  }}
                  className="rounded border bg-background px-2 py-1 text-xs"
                >
                  <option value="owner">Owner</option>
                  <option value="admin">Admin</option>
                  <option value="manager">Manager</option>
                  <option value="operator">Operator</option>
                  <option value="viewer">Viewer</option>
                </select>
              </div>
            ))}
          </div>
        )}

        {(team?.invitations.filter((i) => i.status === "pending").length ?? 0) > 0 && (
          <div className="border-t pt-4 space-y-2">
            <h4 className="text-xs font-bold uppercase text-muted-foreground">
              Pending Invitations
            </h4>
            {team!.invitations
              .filter((i) => i.status === "pending")
              .map((inv) => (
                <div
                  key={inv.id}
                  className="flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <span>
                    {inv.email} · <strong>{inv.role}</strong>
                  </span>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        void navigator.clipboard.writeText(inv.token).then(() => {
                          setCopiedId(inv.id);
                          setTimeout(() => setCopiedId(null), 2000);
                        });
                      }}
                    >
                      {copiedId === inv.id ? <Check size={12} /> : <Copy size={12} />}
                      Token
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={async () => {
                        await revokeInvitationFn({
                          data: { organizationId: activeOrgId!, invitationId: inv.id },
                        });
                        await qc.invalidateQueries({ queryKey: ["saas-team", activeOrgId] });
                      }}
                    >
                      Revoke
                    </Button>
                  </div>
                </div>
              ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function BillingUsageModule() {
  const { t } = usePreferences();
  const { activeOrgId, activeMembership } = useSaas();
  const qc = useQueryClient();
  const { data: billing, isLoading } = useQuery({
    queryKey: ["saas-billing", activeOrgId],
    queryFn: () => fetchBillingFn({ data: { organizationId: activeOrgId! } }),
    enabled: Boolean(activeOrgId),
  });
  const [invoiceNotice, setInvoiceNotice] = useState<string | null>(null);

  if (isLoading || !billing) {
    return <Loader2 className="mx-auto my-12 animate-spin" size={20} />;
  }

  const activePlan = billing.subscription?.plan;
  const currency = activeMembership?.organization.currency ?? "UZS";

  return (
    <div className="space-y-6">
      <div className="notice flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs leading-6">
          <div className="font-bold text-sm">
            {t("To‘lov tizimlari holati", "Payment Gateway Status", "Статус платежных шлюзов")}
          </div>
          <div className="text-muted-foreground">
            Payme: {billing.providersConfigured.payme ? "Configured" : "Not configured"} · Click:{" "}
            {billing.providersConfigured.click ? "Configured" : "Not configured"} · Stripe:{" "}
            {billing.providersConfigured.stripe ? "Configured" : "Not configured"} —{" "}
            {t(
              `Pullik tariflar uchun hisob-faktura yarating yoki administrator bilan bog‘laning (${activationPhone}).`,
              `Generate a real invoice below or contact billing support (${activationPhone}). Paid subscriptions are never simulated.`,
              `Создайте счет ниже или свяжитесь с поддержкой (${activationPhone}).`,
            )}
          </div>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="metric">
          <div className="text-[11px] text-muted-foreground">
            {t("Oylik xabarlar", "Monthly Messages", "Сообщения за месяц")}
          </div>
          <div className="mt-1 text-xl font-extrabold tabular-nums">
            {billing.usage.messagesUsed} / {activePlan?.max_monthly_messages ?? 300}
          </div>
        </div>
        <div className="metric">
          <div className="text-[11px] text-muted-foreground">
            {t("Ovozli daqiqalar", "Voice Minutes", "Голосовые минуты")}
          </div>
          <div className="mt-1 text-xl font-extrabold tabular-nums">
            {billing.usage.voiceMinutesUsed} / {activePlan?.max_voice_minutes ?? 15}
          </div>
        </div>
        <div className="metric">
          <div className="text-[11px] text-muted-foreground">
            {t("AI Xodimlar", "AI Employees", "AI Сотрудники")}
          </div>
          <div className="mt-1 text-xl font-extrabold tabular-nums">
            {billing.usage.agentsCount} / {activePlan?.max_agents ?? 1}
          </div>
        </div>
        <div className="metric">
          <div className="text-[11px] text-muted-foreground">
            {t("Jamoa a’zolari", "Team Members", "Участники")}
          </div>
          <div className="mt-1 text-xl font-extrabold tabular-nums">
            {billing.usage.membersCount} / {activePlan?.max_members ?? 2}
          </div>
        </div>
      </div>

      {invoiceNotice && (
        <div className="rounded border border-green-dark bg-accent/40 p-3 text-xs font-semibold">
          {invoiceNotice}
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-3 lg:grid-cols-5">
        {billing.plans.map((p) => {
          const isCurrent = activePlan?.slug === p.slug;
          return (
            <div
              key={p.id}
              className={`pricing-card flex flex-col justify-between ${isCurrent ? "featured" : ""}`}
            >
              <div>
                <div className="text-sm font-bold">{p.name}</div>
                <div className="mt-3 text-xl font-extrabold tabular-nums">
                  {formatPlanPrice(p.price_uzs, currency, p.price_usd)}
                </div>
                <div className="mt-3 space-y-1 text-[11px] text-muted-foreground tabular-nums">
                  <div>{p.max_agents} AI agents</div>
                  <div>{p.max_monthly_messages.toLocaleString()} msgs/mo</div>
                  <div>{p.max_voice_minutes} voice min/mo</div>
                  <div>{p.max_knowledge_sources} KB docs</div>
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                className="mt-4 w-full"
                variant={isCurrent ? "outline" : "default"}
                disabled={isCurrent}
                onClick={async () => {
                  const inv = await requestPlanInvoiceFn({
                    data: { organizationId: activeOrgId!, planSlug: p.slug },
                  });
                  setInvoiceNotice(
                    p.price_uzs === 0
                      ? "Free plan activated."
                      : `Invoice ${inv.invoiceNumber} issued (${formatPlanPrice(inv.amountUzs)}). Complete payment via administrator or configured gateway webhook.`,
                  );
                  await qc.invalidateQueries({ queryKey: ["saas-billing", activeOrgId] });
                }}
              >
                <CreditCard size={13} />
                {isCurrent
                  ? t("Joriy tarif", "Current", "Текущий")
                  : p.price_uzs === 0
                    ? t("Tanlash", "Activate Free", "Выбрать")
                    : t("Hisob-faktura olish", "Request Invoice", "Запросить счёт")}
              </Button>
            </div>
          );
        })}
      </div>

      {billing.invoices.length > 0 && (
        <div className="rounded-lg border bg-card p-5 space-y-3">
          <h3 className="text-sm font-bold">{t("Hisob-fakturalar", "Invoices", "Счета")}</h3>
          <div className="divide-y text-xs">
            {billing.invoices.map((inv) => (
              <div key={inv.id} className="flex items-center justify-between py-2.5 tabular-nums">
                <span className="font-mono font-semibold">{inv.invoice_number}</span>
                <span>{formatPlanPrice(inv.amount_uzs)}</span>
                <span className="uppercase text-muted-foreground">{inv.status}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function OrganizationSettingsModule() {
  const { t } = usePreferences();
  const { activeMembership, activeOrgId, refreshBootstrap } = useSaas();
  const org = activeMembership?.organization;
  const settings = activeMembership?.settings;

  const [name, setName] = useState(org?.name ?? "");
  const [phone, setPhone] = useState(org?.phone ?? "");
  const [address, setAddress] = useState(org?.address ?? "");
  const [hours, setHours] = useState(org?.working_hours ?? "");
  const [currency, setCurrency] = useState<"UZS" | "USD">(org?.currency ?? "UZS");
  const [escalationContact, setEscalationContact] = useState(
    settings?.human_escalation_contact ?? "",
  );
  const [allowCollab, setAllowCollab] = useState(settings?.allow_agent_collaboration ?? true);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!activeOrgId) return;
    setSaving(true);
    setSavedMsg(null);
    try {
      await updateOrganizationFn({
        data: {
          organizationId: activeOrgId,
          patch: {
            name: name.trim(),
            phone: phone.trim() || null,
            address: address.trim() || null,
            working_hours: hours.trim() || null,
            currency,
          },
          settingsPatch: {
            human_escalation_contact: escalationContact.trim() || null,
            allow_agent_collaboration: allowCollab,
          },
        },
      });
      await refreshBootstrap();
      setSavedMsg(t("Sozlamalar saqlandi.", "Settings saved.", "Настройки сохранены."));
    } finally {
      setSaving(false);
    }
  }

  async function handleExport() {
    if (!activeOrgId) return;
    const json = await exportOrganizationFn({ data: { organizationId: activeOrgId } });
    const blob = new Blob([JSON.stringify(json, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ai-operator-export-${activeOrgId.slice(0, 8)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <form
        onSubmit={(e) => void handleSave(e)}
        className="rounded-lg border bg-card p-5 space-y-4"
      >
        <h3 className="text-sm font-bold flex items-center gap-2">
          <Settings size={16} />
          {t("Tashkilot sozlamalari", "Organization Settings", "Настройки организации")}
        </h3>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="form-field">
            <span>{t("Nomi", "Name", "Название")}</span>
            <input value={name} onChange={(e) => setName(e.target.value)} required />
          </label>
          <label className="form-field">
            <span>{t("Telefon", "Phone", "Телефон")}</span>
            <input value={phone} onChange={(e) => setPhone(e.target.value)} />
          </label>
          <label className="form-field">
            <span>{t("Manzil", "Address", "Адрес")}</span>
            <input value={address} onChange={(e) => setAddress(e.target.value)} />
          </label>
          <label className="form-field">
            <span>{t("Ish vaqti", "Working hours", "Режим работы")}</span>
            <input value={hours} onChange={(e) => setHours(e.target.value)} />
          </label>
          <label className="form-field">
            <span>{t("Valyuta", "Currency", "Валюта")}</span>
            <select value={currency} onChange={(e) => setCurrency(e.target.value as "UZS" | "USD")}>
              <option value="UZS">UZS</option>
              <option value="USD">USD</option>
            </select>
          </label>
          <label className="form-field">
            <span>{t("Operator aloqasi", "Escalation contact", "Контакт оператора")}</span>
            <input
              value={escalationContact}
              onChange={(e) => setEscalationContact(e.target.value)}
            />
          </label>
        </div>

        <label className="flex items-center gap-2 text-xs">
          <input
            type="checkbox"
            checked={allowCollab}
            onChange={(e) => setAllowCollab(e.target.checked)}
          />
          {t(
            "AI xodimlar o‘zaro hamkorligini yoqish",
            "Allow multi-agent Orchestrator collaboration",
            "Разрешить совместную работу AI-агентов",
          )}
        </label>

        {savedMsg && (
          <p className="text-xs font-semibold text-green-dark dark:text-green">{savedMsg}</p>
        )}

        <Button type="submit" disabled={saving}>
          {saving && <Loader2 size={14} className="animate-spin" />}
          {t("Saqlash", "Save Settings", "Сохранить")}
        </Button>
      </form>

      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border bg-card p-5">
        <div>
          <h4 className="text-sm font-bold">
            {t(
              "Ma’lumotlarni eksport qilish va O‘chirish",
              "Data Export & Danger Zone",
              "Экспорт данных и удаление",
            )}
          </h4>
          <p className="text-xs text-muted-foreground">
            {t(
              "Tashkilotning barcha ma’lumotlarini JSON shaklida yuklab oling yoki tashkilotni o‘chiring.",
              "Download a complete JSON export of organization data or permanently delete the organization.",
              "Скачайте полный экспорт данных в JSON или удалите организацию.",
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => void handleExport()}>
            <Download size={14} />
            {t("JSON Eksport", "Export Data", "Экспорт JSON")}
          </Button>
          {!confirmDelete ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setConfirmDelete(true)}
            >
              <Trash2 size={14} />
              {t("Tashkilotni o‘chirish", "Delete Organization", "Удалить")}
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              onClick={async () => {
                await deleteOrganizationFn({ data: { organizationId: activeOrgId! } });
                await refreshBootstrap();
                setConfirmDelete(false);
              }}
            >
              {t("Tasdiqlayman, o‘chirilsin", "Confirm Permanent Delete", "Подтвердить удаление")}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

export function AuditLogsModule() {
  const { activeOrgId } = useSaas();
  const { data: logs = [], isLoading } = useQuery({
    queryKey: ["saas-audit", activeOrgId],
    queryFn: () => fetchAuditLogsFn({ data: { organizationId: activeOrgId! } }),
    enabled: Boolean(activeOrgId),
  });

  if (isLoading) return <Loader2 className="mx-auto my-10 animate-spin" size={20} />;

  return (
    <div className="overflow-x-auto rounded-lg border bg-card">
      <table className="w-full text-left text-xs">
        <thead className="border-b bg-secondary/40 text-[11px] uppercase text-muted-foreground">
          <tr>
            <th className="px-4 py-3">Action</th>
            <th className="px-4 py-3">Resource</th>
            <th className="px-4 py-3">Time</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {logs.map((l) => (
            <tr key={l.id}>
              <td className="px-4 py-2.5 font-mono font-semibold">{l.action}</td>
              <td className="px-4 py-2.5 text-muted-foreground">{l.resource_type}</td>
              <td className="px-4 py-2.5 tabular-nums text-muted-foreground">
                {new Date(l.created_at).toLocaleString()}
              </td>
            </tr>
          ))}
          {logs.length === 0 && (
            <tr>
              <td colSpan={3} className="px-4 py-6 text-center text-muted-foreground">
                No audit events yet.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export function SuperAdminConsoleModule() {
  const { t } = usePreferences();
  const { bootstrap } = useSaas();
  const qc = useQueryClient();

  const { data, isLoading, error } = useQuery({
    queryKey: ["saas-super-admin"],
    queryFn: () => fetchSuperAdminOverviewFn(),
    enabled: Boolean(bootstrap?.isSuperAdmin),
  });

  const [backfillMsg, setBackfillMsg] = useState<string | null>(null);

  if (!bootstrap?.isSuperAdmin) {
    return (
      <div className="empty-state">
        <ShieldCheck size={28} className="mb-3 text-muted-foreground" />
        <h3 className="text-sm font-bold">
          {t(
            "Super Admin ruxsati talab etiladi",
            "Super Admin Access Required",
            "Требуется доступ Super Admin",
          )}
        </h3>
        <p className="mt-1 max-w-md text-xs text-muted-foreground">
          {t(
            "Bu panel faqat super_admins jadvalidagi yoki SUPER_ADMIN_EMAILS muhit o‘zgaruvchisidagi vakolatli hisoblar uchun ochiq.",
            "Restricted strictly to verified users listed in the super_admins table or SUPER_ADMIN_EMAILS server environment variable.",
            "Доступно только пользователям из таблицы super_admins или переменной SUPER_ADMIN_EMAILS.",
          )}
        </p>
      </div>
    );
  }

  if (isLoading) return <Loader2 className="mx-auto my-12 animate-spin" size={20} />;
  if (error || !data) {
    return (
      <div className="notice flex items-center gap-2 text-xs">
        <ShieldAlert size={16} />
        <span>
          {error instanceof Error ? error.message : "Could not load Super Admin console."}
        </span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-bold">Super Admin Console</h2>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={async () => {
            const res = await runLegacyBackfillFn();
            setBackfillMsg(`Backfilled ${res.migrated} legacy user(s).`);
            await qc.invalidateQueries({ queryKey: ["saas-super-admin"] });
          }}
        >
          Run Legacy User Backfill
        </Button>
      </div>

      {backfillMsg && (
        <p className="text-xs font-semibold text-green-dark dark:text-green">{backfillMsg}</p>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="metric">
          <div className="text-[11px] text-muted-foreground">Organizations</div>
          <div className="mt-1 text-2xl font-extrabold tabular-nums">
            {data.totals.organizations}
          </div>
        </div>
        <div className="metric">
          <div className="text-[11px] text-muted-foreground">Active AI Agents</div>
          <div className="mt-1 text-2xl font-extrabold tabular-nums">
            {data.totals.activeAgents}
          </div>
        </div>
        <div className="metric">
          <div className="text-[11px] text-muted-foreground">Total Conversations</div>
          <div className="mt-1 text-2xl font-extrabold tabular-nums">
            {data.totals.conversations}
          </div>
        </div>
        <div className="metric">
          <div className="text-[11px] text-muted-foreground">Total Customers</div>
          <div className="mt-1 text-2xl font-extrabold tabular-nums">{data.totals.customers}</div>
        </div>
      </div>

      <div className="overflow-x-auto rounded-lg border bg-card">
        <table className="w-full text-left text-xs">
          <thead className="border-b bg-secondary/40 text-[11px] uppercase text-muted-foreground">
            <tr>
              <th className="px-4 py-3">Organization</th>
              <th className="px-4 py-3">Plan</th>
              <th className="px-4 py-3">Members / Agents</th>
              <th className="px-4 py-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {data.organizations.map((org) => (
              <tr key={org.id}>
                <td className="px-4 py-3 font-semibold">
                  <div>{org.name}</div>
                  <div className="text-[10px] text-muted-foreground">{org.email || org.slug}</div>
                </td>
                <td className="px-4 py-3">
                  <select
                    value={org.planName.toLowerCase()}
                    onChange={async (e) => {
                      await superAdminUpdateOrgFn({
                        data: { targetOrganizationId: org.id, planSlug: e.target.value },
                      });
                      await qc.invalidateQueries({ queryKey: ["saas-super-admin"] });
                    }}
                    className="rounded border bg-background px-2 py-1 text-xs"
                  >
                    {data.plans.map((p) => (
                      <option key={p.id} value={p.slug}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="px-4 py-3 tabular-nums">
                  {org.memberCount} members · {org.agentCount} agents
                </td>
                <td className="px-4 py-3">
                  <select
                    value={org.status}
                    onChange={async (e) => {
                      await superAdminUpdateOrgFn({
                        data: {
                          targetOrganizationId: org.id,
                          status: e.target.value as typeof org.status,
                        },
                      });
                      await qc.invalidateQueries({ queryKey: ["saas-super-admin"] });
                    }}
                    className="rounded border bg-background px-2 py-1 text-xs"
                  >
                    <option value="active">active</option>
                    <option value="trial">trial</option>
                    <option value="suspended">suspended</option>
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
