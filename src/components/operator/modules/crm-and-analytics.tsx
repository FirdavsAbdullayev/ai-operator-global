import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Calendar,
  ChartNoAxesCombined,
  Loader2,
  Package,
  Plus,
  ShoppingBag,
  Target,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePreferences } from "../preferences";
import { useSaas } from "../saas-context";
import {
  createManualLeadFn,
  deleteProductCatalogFn,
  fetchAnalyticsFn,
  fetchCrmSnapshotFn,
  saveProductCatalogFn,
  updateAppointmentStatusFn,
  updateLeadStatusFn,
  updateOrderStatusFn,
} from "@/lib/saas.functions";
import { formatPlanPrice } from "@/lib/operator-plans";
import type { AppointmentRecord, LeadRecord, OrderRecord } from "@/lib/saas-types";

export function CustomersModule() {
  const { t } = usePreferences();
  const { activeOrgId } = useSaas();
  const { data: crm, isLoading } = useQuery({
    queryKey: ["saas-crm", activeOrgId],
    queryFn: () => fetchCrmSnapshotFn({ data: { organizationId: activeOrgId! } }),
    enabled: Boolean(activeOrgId),
  });

  if (isLoading) {
    return <Loader2 className="mx-auto my-12 animate-spin text-muted-foreground" size={20} />;
  }

  const customers = crm?.customers ?? [];
  if (customers.length === 0) {
    return (
      <div className="empty-state">
        <Users size={26} className="mb-3 text-muted-foreground" />
        <h3 className="text-sm font-bold">
          {t("Hali mijozlar yo‘q", "No customers yet", "Клиентов пока нет")}
        </h3>
        <p className="mt-1 text-xs text-muted-foreground">
          {t(
            "Telegram, Veb-vidjet yoki Qo‘ng‘iroq orqali murojaat qilgan mijozlar avtomatik CRM bazasiga qo‘shiladi.",
            "Customers contacting you via Telegram, Web Widget, or Voice Call are added automatically.",
            "Клиенты добавляются автоматически при обращении через любой канал.",
          )}
        </p>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-lg border bg-card">
      <table className="w-full text-left text-xs">
        <thead className="border-b bg-secondary/40 text-[11px] uppercase text-muted-foreground">
          <tr>
            <th className="px-4 py-3">{t("Mijoz", "Customer", "Клиент")}</th>
            <th className="px-4 py-3">{t("Aloqa", "Contact", "Контакт")}</th>
            <th className="px-4 py-3">{t("Til", "Language", "Язык")}</th>
            <th className="px-4 py-3">{t("Oxirgi faollik", "Last seen", "Последний визит")}</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {customers.map((c) => (
            <tr key={c.id}>
              <td className="px-4 py-3 font-semibold">
                <div>{c.full_name}</div>
                {c.telegram_username && (
                  <div className="text-[10px] text-muted-foreground">@{c.telegram_username}</div>
                )}
              </td>
              <td className="px-4 py-3 text-muted-foreground">{c.phone || c.email || "—"}</td>
              <td className="px-4 py-3 uppercase">{c.preferred_language}</td>
              <td className="px-4 py-3 text-muted-foreground tabular-nums">
                {new Date(c.last_seen_at).toLocaleString()}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const LEAD_STAGES: LeadRecord["status"][] = [
  "new",
  "contacted",
  "qualified",
  "proposal",
  "won",
  "lost",
];

export function LeadsPipelineModule() {
  const { t } = usePreferences();
  const { activeOrgId } = useSaas();
  const qc = useQueryClient();
  const { data: crm, isLoading } = useQuery({
    queryKey: ["saas-crm", activeOrgId],
    queryFn: () => fetchCrmSnapshotFn({ data: { organizationId: activeOrgId! } }),
    enabled: Boolean(activeOrgId),
  });

  const [title, setTitle] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [valueUzs, setValueUzs] = useState("0");

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (!activeOrgId || !title.trim()) return;
    await createManualLeadFn({
      data: {
        organizationId: activeOrgId,
        title: title.trim(),
        contact_name: contactName.trim(),
        contact_phone: contactPhone.trim(),
        estimated_value_uzs: Number(valueUzs) || 0,
      },
    });
    setTitle("");
    setContactName("");
    setContactPhone("");
    await qc.invalidateQueries({ queryKey: ["saas-crm", activeOrgId] });
  }

  return (
    <div className="space-y-6">
      <form
        onSubmit={(e) => void handleCreate(e)}
        className="grid gap-3 rounded-lg border bg-card p-4 sm:grid-cols-5"
      >
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          required
          placeholder={t("Lid nomi (masalan: IELTS kurs)", "Lead title…", "Название лида…")}
          className="rounded border bg-background px-3 py-2 text-xs sm:col-span-2"
        />
        <input
          value={contactName}
          onChange={(e) => setContactName(e.target.value)}
          placeholder={t("Mijoz ismi", "Contact name", "Имя клиента")}
          className="rounded border bg-background px-3 py-2 text-xs"
        />
        <input
          value={contactPhone}
          onChange={(e) => setContactPhone(e.target.value)}
          placeholder="+998 90 ..."
          className="rounded border bg-background px-3 py-2 text-xs"
        />
        <Button type="submit" size="sm">
          <Plus size={14} />
          {t("Lid qo‘shish", "Add Lead", "Добавить лид")}
        </Button>
      </form>

      {isLoading ? (
        <Loader2 className="mx-auto animate-spin" size={20} />
      ) : (
        <div className="grid gap-4 md:grid-cols-3 lg:grid-cols-6">
          {LEAD_STAGES.map((stage) => {
            const stageLeads = (crm?.leads ?? []).filter((l) => l.status === stage);
            return (
              <div key={stage} className="rounded-lg border bg-card p-3 space-y-2.5">
                <div className="flex items-center justify-between border-b pb-2 text-xs font-bold uppercase">
                  <span>{stage}</span>
                  <span className="tabular-nums text-muted-foreground">{stageLeads.length}</span>
                </div>
                {stageLeads.map((l) => (
                  <div
                    key={l.id}
                    className="rounded border bg-background p-2.5 text-xs space-y-1.5"
                  >
                    <div className="font-semibold">{l.title}</div>
                    {l.contact_name && (
                      <div className="text-[11px] text-muted-foreground">{l.contact_name}</div>
                    )}
                    {l.contact_phone && (
                      <div className="text-[11px] text-muted-foreground tabular-nums">
                        {l.contact_phone}
                      </div>
                    )}
                    <select
                      value={l.status}
                      onChange={async (e) => {
                        await updateLeadStatusFn({
                          data: {
                            organizationId: activeOrgId!,
                            leadId: l.id,
                            status: e.target.value as LeadRecord["status"],
                          },
                        });
                        await qc.invalidateQueries({ queryKey: ["saas-crm", activeOrgId] });
                      }}
                      className="w-full rounded border bg-card px-1.5 py-1 text-[10px]"
                    >
                      {LEAD_STAGES.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function OrdersAndCatalogModule() {
  const { t } = usePreferences();
  const { activeOrgId } = useSaas();
  const qc = useQueryClient();
  const { data: crm, isLoading } = useQuery({
    queryKey: ["saas-crm", activeOrgId],
    queryFn: () => fetchCrmSnapshotFn({ data: { organizationId: activeOrgId! } }),
    enabled: Boolean(activeOrgId),
  });

  const [prodName, setProdName] = useState("");
  const [prodCategory, setProdCategory] = useState("");
  const [prodPrice, setProdPrice] = useState("");

  async function handleAddProduct(e: FormEvent) {
    e.preventDefault();
    if (!activeOrgId || !prodName.trim()) return;
    await saveProductCatalogFn({
      data: {
        organizationId: activeOrgId,
        name: prodName.trim(),
        category: prodCategory.trim() || null,
        price_uzs: Number(prodPrice) || 0,
      },
    });
    setProdName("");
    setProdCategory("");
    setProdPrice("");
    await qc.invalidateQueries({ queryKey: ["saas-crm", activeOrgId] });
  }

  return (
    <div className="space-y-8">
      <div className="rounded-lg border bg-card p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold flex items-center gap-2">
            <Package size={16} />
            {t(
              "Mahsulot va Xizmatlar Katalogi",
              "Products & Services Catalog",
              "Каталог товаров и услуг",
            )}
          </h2>
          <span className="text-xs text-muted-foreground">
            {t(
              "AI xodimlar aniq narxlarni shu katalogdan oladi",
              "AI tools verify prices from this catalog",
              "AI-агенты берут точные цены отсюда",
            )}
          </span>
        </div>

        <form onSubmit={(e) => void handleAddProduct(e)} className="grid gap-3 sm:grid-cols-4">
          <input
            value={prodName}
            onChange={(e) => setProdName(e.target.value)}
            required
            placeholder={t("Nomi (masalan: General English)", "Product / service name", "Название")}
            className="rounded border bg-background px-3 py-2 text-xs"
          />
          <input
            value={prodCategory}
            onChange={(e) => setProdCategory(e.target.value)}
            placeholder={t("Bo‘lim", "Category", "Категория")}
            className="rounded border bg-background px-3 py-2 text-xs"
          />
          <input
            type="number"
            min={0}
            value={prodPrice}
            onChange={(e) => setProdPrice(e.target.value)}
            required
            placeholder={t("Narxi (UZS)", "Price (UZS)", "Цена (UZS)")}
            className="rounded border bg-background px-3 py-2 text-xs"
          />
          <Button type="submit" size="sm">
            <Plus size={14} />
            {t("Katalogga qo‘shish", "Add Item", "Добавить")}
          </Button>
        </form>

        {(crm?.products.length ?? 0) > 0 && (
          <div className="overflow-x-auto border rounded-md">
            <table className="w-full text-left text-xs">
              <thead className="border-b bg-secondary/40 text-[11px] uppercase text-muted-foreground">
                <tr>
                  <th className="px-3 py-2">{t("Nomi", "Name", "Название")}</th>
                  <th className="px-3 py-2">{t("Bo‘lim", "Category", "Категория")}</th>
                  <th className="px-3 py-2">{t("Narxi", "Price", "Цена")}</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y">
                {crm!.products.map((p) => (
                  <tr key={p.id}>
                    <td className="px-3 py-2 font-semibold">{p.name}</td>
                    <td className="px-3 py-2 text-muted-foreground">{p.category || "—"}</td>
                    <td className="px-3 py-2 tabular-nums">{formatPlanPrice(p.price_uzs)}</td>
                    <td className="px-3 py-2 text-right">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={async () => {
                          await deleteProductCatalogFn({
                            data: { organizationId: activeOrgId!, id: p.id },
                          });
                          await qc.invalidateQueries({ queryKey: ["saas-crm", activeOrgId] });
                        }}
                      >
                        {t("O‘chirish", "Delete", "Удалить")}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="rounded-lg border bg-card p-5 space-y-4">
        <h2 className="text-sm font-bold flex items-center gap-2">
          <ShoppingBag size={16} />
          {t("Buyurtmalar", "Customer Orders", "Заказы")} ({crm?.orders.length ?? 0})
        </h2>
        {isLoading ? (
          <Loader2 className="animate-spin" size={16} />
        ) : (crm?.orders.length ?? 0) === 0 ? (
          <p className="text-xs text-muted-foreground">No orders created yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b text-[11px] uppercase text-muted-foreground">
                <tr>
                  <th className="px-3 py-2">#</th>
                  <th className="px-3 py-2">{t("Tarkibi", "Items", "Позиции")}</th>
                  <th className="px-3 py-2">{t("Summa", "Total", "Сумма")}</th>
                  <th className="px-3 py-2">{t("Holat", "Status", "Статус")}</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {crm!.orders.map((o) => (
                  <tr key={o.id}>
                    <td className="px-3 py-2 font-mono">{o.order_number}</td>
                    <td className="px-3 py-2">
                      {o.items.map((i) => `${i.name} ×${i.qty}`).join(", ")}
                    </td>
                    <td className="px-3 py-2 tabular-nums">{formatPlanPrice(o.total_uzs)}</td>
                    <td className="px-3 py-2">
                      <select
                        value={o.status}
                        onChange={async (e) => {
                          await updateOrderStatusFn({
                            data: {
                              organizationId: activeOrgId!,
                              orderId: o.id,
                              status: e.target.value as OrderRecord["status"],
                            },
                          });
                          await qc.invalidateQueries({ queryKey: ["saas-crm", activeOrgId] });
                        }}
                        className="rounded border bg-background px-2 py-1 text-xs"
                      >
                        {["pending", "confirmed", "processing", "completed", "cancelled"].map(
                          (s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ),
                        )}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export function AppointmentsModule() {
  const { t } = usePreferences();
  const { activeOrgId } = useSaas();
  const qc = useQueryClient();
  const { data: crm, isLoading } = useQuery({
    queryKey: ["saas-crm", activeOrgId],
    queryFn: () => fetchCrmSnapshotFn({ data: { organizationId: activeOrgId! } }),
    enabled: Boolean(activeOrgId),
  });

  if (isLoading) return <Loader2 className="mx-auto my-10 animate-spin" size={20} />;

  const list = crm?.appointments ?? [];
  if (list.length === 0) {
    return (
      <div className="empty-state">
        <Calendar size={26} className="mb-3 text-muted-foreground" />
        <h3 className="text-sm font-bold">
          {t("Hali qabullar yo‘q", "No appointments scheduled", "Записей пока нет")}
        </h3>
        <p className="mt-1 text-xs text-muted-foreground">
          {t(
            "AI Booking Assistant mijozlarni yozganida jadval shu yerda ko‘rinadi.",
            "Bookings created by AI Booking Assistant appear here automatically.",
            "Записи, созданные AI-ассистентом, появятся здесь.",
          )}
        </p>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-lg border bg-card">
      <table className="w-full text-left text-xs">
        <thead className="border-b bg-secondary/40 text-[11px] uppercase text-muted-foreground">
          <tr>
            <th className="px-4 py-3">{t("Mijoz", "Customer", "Клиент")}</th>
            <th className="px-4 py-3">{t("Xizmat", "Service", "Услуга")}</th>
            <th className="px-4 py-3">{t("Vaqt", "Scheduled", "Время")}</th>
            <th className="px-4 py-3">{t("Holat", "Status", "Статус")}</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {list.map((a) => (
            <tr key={a.id}>
              <td className="px-4 py-3 font-semibold">
                <div>{a.customer_name}</div>
                {a.customer_phone && (
                  <div className="text-[10px] text-muted-foreground">{a.customer_phone}</div>
                )}
              </td>
              <td className="px-4 py-3">{a.service_name}</td>
              <td className="px-4 py-3 tabular-nums">
                {new Date(a.scheduled_at).toLocaleString()}
              </td>
              <td className="px-4 py-3">
                <select
                  value={a.status}
                  onChange={async (e) => {
                    await updateAppointmentStatusFn({
                      data: {
                        organizationId: activeOrgId!,
                        appointmentId: a.id,
                        status: e.target.value as AppointmentRecord["status"],
                      },
                    });
                    await qc.invalidateQueries({ queryKey: ["saas-crm", activeOrgId] });
                  }}
                  className="rounded border bg-background px-2 py-1 text-xs"
                >
                  {["scheduled", "confirmed", "completed", "cancelled", "no_show"].map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function RealAnalyticsModule() {
  const { t } = usePreferences();
  const { activeOrgId } = useSaas();
  const [rangeDays, setRangeDays] = useState(30);

  const { data: analytics, isLoading } = useQuery({
    queryKey: ["saas-analytics", activeOrgId, rangeDays],
    queryFn: () => fetchAnalyticsFn({ data: { organizationId: activeOrgId!, rangeDays } }),
    enabled: Boolean(activeOrgId),
  });

  if (isLoading) return <Loader2 className="mx-auto my-12 animate-spin" size={20} />;

  if (!analytics || (analytics.totalConversations === 0 && analytics.leadsCount === 0)) {
    return (
      <div className="empty-state">
        <ChartNoAxesCombined size={26} className="mb-3 text-muted-foreground" />
        <h3 className="text-sm font-bold">
          {t(
            "Analitika uchun haqiqiy ma’lumotlar kutilmoqda",
            "Waiting for real usage metrics",
            "Ожидание реальных данных",
          )}
        </h3>
        <p className="mt-1 max-w-md text-xs text-muted-foreground">
          {t(
            "Hech qanday sun’iy grafik ko‘rsatilmaydi. Mijozlar suhbatlari va AI bajarilishlari bazaga tushgach jonli grafiklar chiziladi.",
            "No synthetic or demo numbers are shown. Live charts render automatically as conversations and executions occur.",
            "Демо-цифры не используются — графики строятся только по реальным обращениям и отчетам базы.",
          )}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-bold">
          {t("Haqiqiy DB Analitika", "Real Database Analytics", "Реальная аналитика из БД")}
        </h2>
        <div className="inline-flex rounded-md border bg-card p-0.5 text-xs">
          {[7, 14, 30, 90].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setRangeDays(d)}
              className={`rounded px-2.5 py-1 font-semibold tabular-nums ${
                rangeDays === d ? "bg-primary text-primary-foreground" : "text-muted-foreground"
              }`}
            >
              {d}d
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="metric">
          <div className="text-[11px] text-muted-foreground">
            {t("Jami suhbatlar", "Conversations", "Диалоги")}
          </div>
          <div className="mt-1 text-2xl font-extrabold tabular-nums">
            {analytics.totalConversations}
          </div>
        </div>
        <div className="metric">
          <div className="text-[11px] text-muted-foreground">
            {t("O‘rtacha javob", "Avg latency", "Ср. задержка")}
          </div>
          <div className="mt-1 text-2xl font-extrabold tabular-nums">
            {analytics.avgLatencyMs ? `${(analytics.avgLatencyMs / 1000).toFixed(2)}s` : "—"}
          </div>
        </div>
        <div className="metric">
          <div className="text-[11px] text-muted-foreground">
            {t("Tokenlar / Xarajat", "Tokens / Est. Cost", "Токены / Стоимость")}
          </div>
          <div className="mt-1 text-2xl font-extrabold tabular-nums">
            {analytics.totalTokens.toLocaleString()}
          </div>
          <div className="text-[11px] text-muted-foreground tabular-nums">
            ${analytics.estimatedCostUsd.toFixed(4)}
          </div>
        </div>
        <div className="metric">
          <div className="text-[11px] text-muted-foreground">
            {t("Buyurtma tushumi", "Order revenue", "Выручка")}
          </div>
          <div className="mt-1 text-2xl font-extrabold tabular-nums">
            {formatPlanPrice(analytics.ordersRevenueUzs)}
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-lg border bg-card p-5">
          <h3 className="mb-4 text-xs font-bold uppercase text-muted-foreground">
            {t("Kunlik dinamika", "Daily Activity", "Активность по дням")}
          </h3>
          <div style={{ width: "100%", height: 240 }}>
            <ResponsiveContainer>
              <AreaChart data={analytics.dailySeries}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                <XAxis dataKey="date" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 10 }} />
                <Tooltip />
                <Area
                  type="monotone"
                  dataKey="messages"
                  stroke="#16a34a"
                  fill="#22c55e"
                  fillOpacity={0.2}
                />
                <Area
                  type="monotone"
                  dataKey="leads"
                  stroke="#0284c7"
                  fill="#38bdf8"
                  fillOpacity={0.15}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-lg border bg-card p-5">
          <h3 className="mb-4 text-xs font-bold uppercase text-muted-foreground">
            {t("Kanallar kesimi", "Conversations by Channel", "По каналам")}
          </h3>
          <div style={{ width: "100%", height: 240 }}>
            <ResponsiveContainer>
              <BarChart data={analytics.channelBreakdown}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                <XAxis dataKey="channel" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 10 }} />
                <Tooltip />
                <Bar dataKey="conversations" fill="#16a34a" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
}
