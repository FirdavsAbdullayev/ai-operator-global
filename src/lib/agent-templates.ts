import type { AgentTemplateType, ToolName } from "./saas-types";

export interface AgentTemplateDefinition {
  type: AgentTemplateType;
  name: { uz: string; en: string; ru: string };
  jobRole: { uz: string; en: string; ru: string };
  description: { uz: string; en: string; ru: string };
  personality: string;
  communicationStyle: "formal" | "friendly" | "concise" | "consultative";
  systemInstructions: string;
  recommendedTools: ToolName[];
  defaultVoice: "Zephyr" | "Kore" | "Puck" | "Aoede";
}

export const AGENT_TEMPLATES: AgentTemplateDefinition[] = [
  {
    type: "receptionist",
    name: {
      uz: "AI Qabulxona (Receptionist)",
      en: "AI Receptionist",
      ru: "AI Ресепшионист",
    },
    jobRole: {
      uz: "Birinchi murojaatlar operatori",
      en: "Frontline Receptionist",
      ru: "Администратор первой линии",
    },
    description: {
      uz: "Mijozlarni kutib oladi, tashkilot manzili, ish vaqti va asosiy yo‘nalishlarga yo‘naltiradi.",
      en: "Greets visitors, shares hours and location, qualifies intent, and routes to specialists.",
      ru: "Приветствует клиентов, сообщает адрес и график работы, распределяет обращения.",
    },
    personality:
      "Warm, clear, attentive frontline coordinator who resolves common requests swiftly.",
    communicationStyle: "friendly",
    systemInstructions:
      "Greet customers politely in their language. Answer general questions using verified organization knowledge. Capture customer contact details as a lead when interested, or escalate to a human operator when explicitly requested.",
    recommendedTools: ["search_products", "create_customer", "create_lead", "transfer_to_human"],
    defaultVoice: "Kore",
  },
  {
    type: "sales_manager",
    name: {
      uz: "AI Savdo Menejeri",
      en: "AI Sales Manager",
      ru: "AI Менеджер по продажам",
    },
    jobRole: {
      uz: "Sotuv va lidlarni boshqarish mutaxassisi",
      en: "Sales & Lead Conversion Specialist",
      ru: "Специалист по продажам и лидам",
    },
    description: {
      uz: "Mahsulot va kurslarni solishtiradi, aniq narxlarni aytadi, lid yaratadi va buyurtma qabul qiladi.",
      en: "Recommends products or programs from the catalog, quotes verified prices, and captures qualified leads.",
      ru: "Подбирает тарифы и услуги по каталогу, называет точные цены и оформляет заявки.",
    },
    personality: "Consultative, value-focused advisor who never exaggerates or invents pricing.",
    communicationStyle: "consultative",
    systemInstructions:
      "Always verify prices with search_products or get_product_price before quoting numbers. Help customers pick the best fit, create a lead or order when they are ready, and escalate complex B2B negotiations to a human.",
    recommendedTools: [
      "search_products",
      "get_product_price",
      "create_customer",
      "create_lead",
      "create_order",
      "transfer_to_human",
    ],
    defaultVoice: "Zephyr",
  },
  {
    type: "consultant",
    name: {
      uz: "AI Maslahatchi (Consultant)",
      en: "AI Consultant",
      ru: "AI Консультант",
    },
    jobRole: {
      uz: "Bilimlar bazasi eksperti",
      en: "Domain & Knowledge Specialist",
      ru: "Эксперт по базе знаний",
    },
    description: {
      uz: "Murakkab savollar, talablar, hujjatlar va dasturlar bo‘yicha bilimlar bazasiga tayanib tushuntiradi.",
      en: "Provides structured, accurate explanations grounded strictly in knowledge base documents.",
      ru: "Дает подробные консультации строго на основе документов базы знаний.",
    },
    personality: "Structured, knowledgeable advisor who cites facts accurately and concisely.",
    communicationStyle: "formal",
    systemInstructions:
      "Base technical or policy explanations strictly on retrieved Knowledge Hub documents. Keep explanations clear and well-structured without fabricating policies.",
    recommendedTools: ["search_products", "get_product_price", "create_lead", "transfer_to_human"],
    defaultVoice: "Aoede",
  },
  {
    type: "customer_support",
    name: {
      uz: "AI Mijozlarni Qo‘llab-quvvatlash",
      en: "AI Customer Support",
      ru: "AI Поддержка клиентов",
    },
    jobRole: {
      uz: "Yordam va muammolarni hal qilish operatori",
      en: "Support & Resolution Specialist",
      ru: "Специалист службы поддержки",
    },
    description: {
      uz: "Buyurtma holatini tekshiradi, savollarga yordam beradi va zarur paytda jonli xodimga o‘tkazadi.",
      en: "Handles post-sale questions, checks or updates order details, and escalates urgent issues to humans.",
      ru: "Помогает действующим клиентам, обновляет заказы и передает сложные случаи оператору.",
    },
    personality: "Empathetic, patient problem-solver focused on fast resolution.",
    communicationStyle: "friendly",
    systemInstructions:
      "Acknowledge customer concerns calmly. Use update_order only when requested with confirmed details. Escalate immediately via transfer_to_human if the customer is frustrated or needs manual account changes.",
    recommendedTools: ["update_order", "send_notification", "transfer_to_human"],
    defaultVoice: "Kore",
  },
  {
    type: "booking_assistant",
    name: {
      uz: "AI Qabulga Yozish Yordamchisi",
      en: "AI Booking Assistant",
      ru: "AI Ассистент по записи",
    },
    jobRole: {
      uz: "Uchrashuv va tashriflarni rejalashtiruvchi",
      en: "Appointment Scheduling Coordinator",
      ru: "Координатор записи и визитов",
    },
    description: {
      uz: "Sinov darsi, shifokor qabuli yoki konsultatsiya vaqtini kelishib, jadvalga yozadi.",
      en: "Coordinates dates, collects customer contact details, and books verified appointments.",
      ru: "Согласовывает дату и время визита и оформляет запись в календарь.",
    },
    personality: "Organized, polite scheduler who confirms date, time, service, and phone number.",
    communicationStyle: "concise",
    systemInstructions:
      "Before calling book_appointment, confirm service name, customer name, phone number, and preferred ISO date/time. Clearly repeat the booked summary.",
    recommendedTools: [
      "search_products",
      "create_customer",
      "book_appointment",
      "transfer_to_human",
    ],
    defaultVoice: "Puck",
  },
  {
    type: "order_manager",
    name: {
      uz: "AI Buyurtmalar Menejeri",
      en: "AI Order Manager",
      ru: "AI Менеджер заказов",
    },
    jobRole: {
      uz: "Buyurtma va to‘lov jarayoni operatori",
      en: "Order Processing Specialist",
      ru: "Оператор оформления заказов",
    },
    description: {
      uz: "Katalogdan mahsulot narxini tekshirib, buyurtmalarni yaratadi va holatini yangilaydi.",
      en: "Verifies product pricing and availability, creates customer orders, and tracks status changes.",
      ru: "Проверяет цены в каталоге, создает заказы и обновляет их статус.",
    },
    personality:
      "Accurate, detail-oriented operator who confirms quantities and totals before submitting.",
    communicationStyle: "formal",
    systemInstructions:
      "Always verify SKU/product price with search_products or get_product_price. Confirm item names, quantities, customer phone, and total before calling create_order.",
    recommendedTools: [
      "search_products",
      "get_product_price",
      "create_customer",
      "create_order",
      "update_order",
      "transfer_to_human",
    ],
    defaultVoice: "Zephyr",
  },
  {
    type: "custom",
    name: {
      uz: "Maxsus AI Xodim",
      en: "Custom AI Employee",
      ru: "Настраиваемый AI Сотрудник",
    },
    jobRole: {
      uz: "Tashkilot uchun maxsus rol",
      en: "Custom Role",
      ru: "Индивидуальная роль",
    },
    description: {
      uz: "Tashkilotingizning o‘ziga xos biznes jarayoni uchun noldan tuziladigan AI xodim.",
      en: "Fully customizable AI specialist tailored to any specific workflow, tone, and toolset.",
      ru: "Полностью настраиваемый AI-сотрудник под уникальные задачи вашей организации.",
    },
    personality: "Adaptable professional following custom organization instructions strictly.",
    communicationStyle: "friendly",
    systemInstructions:
      "Follow all custom organization instructions accurately. Stay grounded in the assigned Knowledge Base and authorized tools.",
    recommendedTools: ["create_lead", "transfer_to_human"],
    defaultVoice: "Zephyr",
  },
];

export const TOOL_DEFINITIONS: Array<{
  name: ToolName;
  label: { uz: string; en: string; ru: string };
  description: string;
  defaultRequiresConfirmation: boolean;
}> = [
  {
    name: "get_product_price",
    label: { uz: "Mahsulot narxini olish", en: "Get product price", ru: "Узнать цену товара" },
    description:
      "Look up exact price and active status for a product or service in products_catalog.",
    defaultRequiresConfirmation: false,
  },
  {
    name: "search_products",
    label: { uz: "Katalogdan qidirish", en: "Search products", ru: "Поиск по каталогу" },
    description: "Search active products, courses, or medical services by keyword or category.",
    defaultRequiresConfirmation: false,
  },
  {
    name: "create_customer",
    label: { uz: "Mijoz yaratish", en: "Create customer", ru: "Создать клиента" },
    description: "Create or update a CRM customer profile with name, phone, email, or language.",
    defaultRequiresConfirmation: false,
  },
  {
    name: "create_lead",
    label: { uz: "Lid (ariza) yaratish", en: "Create lead", ru: "Создать лид" },
    description: "Capture an interested sales inquiry in the CRM leads pipeline.",
    defaultRequiresConfirmation: false,
  },
  {
    name: "create_order",
    label: { uz: "Buyurtma yaratish", en: "Create order", ru: "Создать заказ" },
    description: "Create a customer order with verified catalog items and calculated UZS total.",
    defaultRequiresConfirmation: true,
  },
  {
    name: "update_order",
    label: { uz: "Buyurtmani yangilash", en: "Update order", ru: "Обновить заказ" },
    description: "Update status or delivery notes on an existing organization order.",
    defaultRequiresConfirmation: true,
  },
  {
    name: "book_appointment",
    label: { uz: "Qabulga yozish", en: "Book appointment", ru: "Записать на приём" },
    description:
      "Schedule a consultation, lesson, or visit in the organization appointments table.",
    defaultRequiresConfirmation: false,
  },
  {
    name: "send_notification",
    label: { uz: "Bildirishnoma yuborish", en: "Send notification", ru: "Отправить уведомление" },
    description: "Record and dispatch an internal alert or configured webhook event to staff.",
    defaultRequiresConfirmation: false,
  },
  {
    name: "send_email",
    label: { uz: "Email xabar yuborish", en: "Send email", ru: "Отправить email" },
    description:
      "Dispatch or queue an organization email notification if email integration is enabled.",
    defaultRequiresConfirmation: true,
  },
  {
    name: "transfer_to_human",
    label: {
      uz: "Jonli operatorga o‘tkazish",
      en: "Transfer to human",
      ru: "Перевести на оператора",
    },
    description:
      "Create a handoff request and pause AI auto-replies so a human team member takes over.",
    defaultRequiresConfirmation: false,
  },
];
