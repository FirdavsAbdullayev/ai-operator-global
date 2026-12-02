import type { PlanRecord } from "./saas-types";

// Preserved legacy export for existing landing cards & baseline unit tests.
export const initialPlans = [
  {
    id: "free",
    name: "Free",
    price: 0,
    features: [
      ["1 ta Telegram bot", "1 Telegram bot", "1 Telegram-бот"],
      ["Asosiy AI Operator", "Basic AI Operator", "Базовый AI Оператор"],
      ["Asosiy bilimlar bazasi", "Basic knowledge base", "Базовая база знаний"],
      ["O‘zbek va rus tillari", "Uzbek and Russian", "Узбекский и русский"],
      ["Asosiy analitika", "Basic analytics", "Базовая аналитика"],
    ],
  },
  {
    id: "pro",
    name: "Pro",
    price: 149000,
    features: [
      ["1 ta Telegram bot", "1 Telegram bot", "1 Telegram-бот"],
      ["Kengaytirilgan bilimlar bazasi", "Expanded knowledge base", "Расширенная база знаний"],
      ["Ovozli xabarlar", "Voice messages", "Голосовые сообщения"],
      ["Uch tilda muloqot", "Three-language support", "Поддержка трёх языков"],
      ["Batafsil analitika", "Advanced analytics", "Подробная аналитика"],
      ["Ustuvor yordam", "Priority support", "Приоритетная поддержка"],
    ],
  },
  {
    id: "business",
    name: "Business",
    price: 399000,
    features: [
      ["1 ta maxsus Telegram bot", "1 dedicated Telegram bot", "1 отдельный Telegram-бот"],
      ["Yuqoriroq foydalanish limitlari", "Higher usage limits", "Повышенные лимиты"],
      ["Kengaytirilgan AI sozlamalari", "Advanced AI settings", "Расширенные настройки ИИ"],
      ["Ovozli muloqot", "Voice communication", "Голосовое общение"],
      ["Bir nechta xodim", "Multiple employees", "Несколько сотрудников"],
      ["Ustuvor yordam", "Priority support", "Приоритетная поддержка"],
    ],
  },
] as const;

export const activationPhone = "+998902610605";

export const saasPlanCatalog: PlanRecord[] = [
  {
    id: "00000000-0000-0000-0000-000000000101",
    slug: "free",
    name: "Free",
    description: "Start testing your first AI employee with core knowledge base and Telegram chat.",
    price_uzs: 0,
    price_usd: 0,
    billing_interval: "month",
    max_agents: 1,
    max_members: 2,
    max_knowledge_sources: 5,
    max_monthly_messages: 300,
    max_voice_minutes: 15,
    features: {
      channels: ["telegram", "website_widget"],
      rag: true,
      voice_calls: true,
      automations: false,
    },
    is_active: true,
    sort_order: 1,
  },
  {
    id: "00000000-0000-0000-0000-000000000102",
    slug: "starter",
    name: "Starter",
    description: "For small teams deploying multilingual AI Receptionist & Sales support.",
    price_uzs: 79000,
    price_usd: 7,
    billing_interval: "month",
    max_agents: 2,
    max_members: 5,
    max_knowledge_sources: 25,
    max_monthly_messages: 2000,
    max_voice_minutes: 60,
    features: {
      channels: ["telegram", "website_widget", "voice_call"],
      rag: true,
      voice_calls: true,
      automations: true,
    },
    is_active: true,
    sort_order: 2,
  },
  {
    id: "00000000-0000-0000-0000-000000000103",
    slug: "professional",
    name: "Professional",
    description:
      "Multi-agent workforce with RAG citations, AI tools, voice calls, and CRM workflows.",
    price_uzs: 149000,
    price_usd: 12,
    billing_interval: "month",
    max_agents: 5,
    max_members: 15,
    max_knowledge_sources: 100,
    max_monthly_messages: 10000,
    max_voice_minutes: 300,
    features: {
      channels: ["telegram", "website_widget", "voice_call", "whatsapp", "instagram"],
      rag: true,
      voice_calls: true,
      automations: true,
      multi_agent: true,
    },
    is_active: true,
    sort_order: 3,
  },
  {
    id: "00000000-0000-0000-0000-000000000104",
    slug: "business",
    name: "Business",
    description: "High-volume multi-department AI operations, custom webhooks, and RBAC.",
    price_uzs: 399000,
    price_usd: 32,
    billing_interval: "month",
    max_agents: 15,
    max_members: 50,
    max_knowledge_sources: 500,
    max_monthly_messages: 50000,
    max_voice_minutes: 1200,
    features: {
      channels: ["telegram", "website_widget", "voice_call", "whatsapp", "instagram"],
      rag: true,
      voice_calls: true,
      automations: true,
      multi_agent: true,
      webhooks: true,
    },
    is_active: true,
    sort_order: 4,
  },
  {
    id: "00000000-0000-0000-0000-000000000105",
    slug: "enterprise",
    name: "Enterprise",
    description: "Dedicated limits, multi-provider AI routing, audit compliance, and priority SLA.",
    price_uzs: 1290000,
    price_usd: 99,
    billing_interval: "month",
    max_agents: 100,
    max_members: 500,
    max_knowledge_sources: 5000,
    max_monthly_messages: 250000,
    max_voice_minutes: 6000,
    features: {
      channels: ["telegram", "website_widget", "voice_call", "whatsapp", "instagram"],
      rag: true,
      voice_calls: true,
      automations: true,
      multi_agent: true,
      webhooks: true,
      sla: true,
    },
    is_active: true,
    sort_order: 5,
  },
];

export function formatPlanPrice(
  priceUzs: number,
  currency: "UZS" | "USD" = "UZS",
  priceUsd?: number,
): string {
  if (priceUzs === 0) return currency === "USD" ? "$0" : "0 UZS";
  if (currency === "USD") {
    return `$${priceUsd ?? Math.round(priceUzs / 12800)}`;
  }
  return `${new Intl.NumberFormat("uz-UZ").format(priceUzs).replace(/,/g, " ")} UZS`;
}
