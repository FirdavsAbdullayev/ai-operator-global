export type OrgRole = "owner" | "admin" | "manager" | "operator" | "viewer";

export type AgentTemplateType =
  | "receptionist"
  | "sales_manager"
  | "consultant"
  | "customer_support"
  | "booking_assistant"
  | "order_manager"
  | "custom";

export type AiProviderName = "gemini" | "openai" | "anthropic";

export type ChannelType = "telegram" | "website_widget" | "voice_call" | "whatsapp" | "instagram";

export type LeadStatus = "new" | "contacted" | "qualified" | "proposal" | "won" | "lost";

export type OrderStatus =
  "pending" | "confirmed" | "processing" | "completed" | "cancelled" | "refunded";

export type AppointmentStatus = "scheduled" | "confirmed" | "completed" | "cancelled" | "no_show";

export type ToolName =
  | "get_product_price"
  | "search_products"
  | "create_order"
  | "update_order"
  | "create_customer"
  | "create_lead"
  | "book_appointment"
  | "send_notification"
  | "send_email"
  | "transfer_to_human";

export interface DatabaseSchemaStatus {
  ready: boolean;
  checkedAt: string;
  projectId: string | null;
  appliedTables: string[];
  missingTables: string[];
  message: string | null;
}

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonObject | JsonValue[];
export type JsonObject = { [key: string]: JsonValue };

export interface PlanRecord {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  price_uzs: number;
  price_usd: number;
  billing_interval: "month" | "year";
  max_agents: number;
  max_members: number;
  max_knowledge_sources: number;
  max_monthly_messages: number;
  max_voice_minutes: number;
  features: JsonObject;
  is_active: boolean;
  sort_order: number;
}

export interface OrganizationRecord {
  id: string;
  name: string;
  slug: string;
  organization_type: string;
  industry: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  address: string | null;
  timezone: string;
  default_language: "uz" | "ru" | "en";
  working_hours: string | null;
  currency: "UZS" | "USD";
  status: "active" | "suspended" | "trial" | "cancelled";
  onboarding_step: number;
  onboarding_completed: boolean;
  logo_url: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface OrganizationSettingsRecord {
  id: string;
  organization_id: string;
  default_ai_provider: AiProviderName;
  default_ai_model: string;
  allow_agent_collaboration: boolean;
  max_delegation_depth: number;
  handoff_auto_pause_ai: boolean;
  human_escalation_contact: string | null;
  widget_primary_color: string;
  widget_welcome_title: string | null;
  metadata: JsonObject;
}

export interface OrganizationMembership {
  organization: OrganizationRecord;
  role: OrgRole;
  settings: OrganizationSettingsRecord | null;
  subscription: {
    id: string;
    status: string;
    plan: PlanRecord | null;
    current_period_start: string;
    current_period_end: string;
  } | null;
}

export interface OrganizationMemberRecord {
  id: string;
  organization_id: string;
  user_id: string;
  email: string | null;
  full_name: string | null;
  role: OrgRole;
  status: "active" | "suspended" | "removed";
  joined_at: string;
}

export interface InvitationRecord {
  id: string;
  organization_id: string;
  email: string;
  role: OrgRole;
  token: string;
  status: "pending" | "accepted" | "revoked" | "expired";
  expires_at: string;
  created_at: string;
}

export interface AiAgentRecord {
  id: string;
  organization_id: string;
  name: string;
  slug: string;
  avatar_url: string | null;
  description: string | null;
  template_type: AgentTemplateType;
  job_role: string;
  personality: string;
  communication_style: "formal" | "friendly" | "concise" | "consultative";
  system_instructions: string;
  languages: string[];
  default_language: "uz" | "ru" | "en";
  ai_provider: AiProviderName;
  ai_model: string;
  voice_name: "Zephyr" | "Kore" | "Puck" | "Aoede";
  voice_enabled: boolean;
  working_hours: JsonObject | null;
  fallback_behavior: string;
  escalation_rules: JsonObject;
  is_orchestrator_default: boolean;
  status: "active" | "paused" | "draft" | "archived";
  max_tokens_per_turn: number;
  timeout_ms: number;
  version: number;
  created_at: string;
  updated_at: string;
  tools?: AgentToolRecord[];
  knowledge_base_ids?: string[];
}

export interface AgentToolRecord {
  id: string;
  organization_id: string;
  agent_id: string;
  tool_name: ToolName;
  description: string;
  input_schema: JsonObject;
  is_enabled: boolean;
  requires_confirmation: boolean;
  allowed_roles: string[];
}

export interface AgentExecutionRecord {
  id: string;
  organization_id: string;
  conversation_id: string | null;
  agent_id: string | null;
  parent_execution_id: string | null;
  intent: string | null;
  detected_language: string | null;
  provider: string;
  model: string;
  input_tokens: number;
  output_tokens: number;
  latency_ms: number | null;
  tool_calls: JsonValue[];
  delegation_depth: number;
  status: "success" | "failed" | "timeout" | "escalated";
  error_message: string | null;
  created_at: string;
}

export interface CustomerRecord {
  id: string;
  organization_id: string;
  full_name: string;
  phone: string | null;
  email: string | null;
  telegram_username: string | null;
  telegram_chat_id: number | null;
  preferred_language: "uz" | "ru" | "en";
  avatar_url: string | null;
  metadata: JsonObject;
  first_seen_at: string;
  last_seen_at: string;
  created_at: string;
  tags?: string[];
}

export interface ConversationRecord {
  id: string;
  organization_id: string;
  customer_id: string;
  channel_id: string | null;
  channel_type: ChannelType;
  external_thread_id: string | null;
  assigned_agent_id: string | null;
  assigned_user_id: string | null;
  status: "open" | "waiting_human" | "resolved" | "closed";
  ai_paused: boolean;
  detected_language: string | null;
  intent: string | null;
  message_count: number;
  ai_reply_count: number;
  last_message_preview: string | null;
  last_message_at: string;
  created_at: string;
  customer?: CustomerRecord | null;
}

export interface MessageRecord {
  id: string;
  organization_id: string;
  conversation_id: string;
  sender_type: "customer" | "ai_agent" | "human_operator" | "system";
  sender_id: string | null;
  agent_id: string | null;
  content: string;
  content_type: "text" | "voice" | "call_transcript" | "tool_event" | "system";
  audio_storage_path: string | null;
  language: string | null;
  latency_ms: number | null;
  tokens_used: number | null;
  citations: Array<{ source_id?: string; title?: string; similarity?: number }>;
  tool_calls: JsonValue[];
  created_at: string;
}

export interface HandoffRequestRecord {
  id: string;
  organization_id: string;
  conversation_id: string;
  customer_id: string | null;
  reason: string;
  priority: "low" | "normal" | "high" | "urgent";
  status: "pending" | "claimed" | "resolved" | "dismissed";
  claimed_by: string | null;
  created_at: string;
}

export interface ProductCatalogRecord {
  id: string;
  organization_id: string;
  sku: string | null;
  name: string;
  category: string | null;
  description: string | null;
  price_uzs: number;
  price_usd: number | null;
  stock_qty: number | null;
  is_active: boolean;
  metadata: JsonObject;
  created_at: string;
}

export interface LeadRecord {
  id: string;
  organization_id: string;
  customer_id: string | null;
  conversation_id: string | null;
  title: string;
  contact_name: string | null;
  contact_phone: string | null;
  source_channel: string | null;
  status: LeadStatus;
  estimated_value_uzs: number;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface OrderRecord {
  id: string;
  organization_id: string;
  customer_id: string | null;
  conversation_id: string | null;
  order_number: string;
  items: Array<{ name: string; qty: number; unit_price_uzs: number }>;
  total_uzs: number;
  status: OrderStatus;
  payment_status: "unpaid" | "pending" | "paid" | "refunded";
  notes: string | null;
  created_at: string;
}

export interface AppointmentRecord {
  id: string;
  organization_id: string;
  customer_id: string | null;
  conversation_id: string | null;
  service_name: string;
  customer_name: string;
  customer_phone: string | null;
  scheduled_at: string;
  duration_minutes: number;
  status: AppointmentStatus;
  notes: string | null;
  created_at: string;
}

export interface KnowledgeBaseRecord {
  id: string;
  organization_id: string;
  name: string;
  description: string | null;
  is_default: boolean;
  created_at: string;
}

export interface KnowledgeSourceRecord {
  id: string;
  organization_id: string;
  knowledge_base_id: string;
  title: string;
  source_type: "manual" | "faq" | "txt" | "pdf" | "docx" | "csv" | "json" | "url";
  raw_content: string;
  source_url: string | null;
  storage_path: string | null;
  version: number;
  chunk_count: number;
  embedding_status: "pending" | "indexed" | "failed";
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

export interface KnowledgeSearchHit {
  id: string;
  source_id: string;
  knowledge_base_id: string;
  source_title: string;
  content: string;
  similarity: number;
}

export interface ChannelRecord {
  id: string;
  organization_id: string;
  channel_type: ChannelType;
  display_name: string;
  external_handle: string | null;
  status: "connected" | "disconnected" | "pending" | "error";
  config: JsonObject;
  webhook_url: string | null;
  last_event_at: string | null;
  last_error: string | null;
  has_credentials?: boolean;
  created_at: string;
}

export interface AutomationNodeDraft {
  id?: string;
  node_type: "trigger" | "condition" | "action" | "delay";
  action_type: string;
  config: JsonObject;
  sort_order: number;
}

export interface AutomationWorkflowRecord {
  id: string;
  organization_id: string;
  name: string;
  description: string | null;
  trigger_type:
    | "message_received"
    | "keyword_match"
    | "lead_created"
    | "order_created"
    | "appointment_booked"
    | "handoff_requested"
    | "scheduled";
  trigger_config: JsonObject;
  is_active: boolean;
  execution_count: number;
  last_executed_at: string | null;
  created_at: string;
  nodes?: AutomationNodeDraft[];
}

export interface AutomationExecutionRecord {
  id: string;
  organization_id: string;
  workflow_id: string;
  status: "success" | "failed" | "skipped";
  trigger_payload: JsonObject;
  step_logs: JsonValue[];
  error_message: string | null;
  created_at: string;
}

export interface UsageSummary {
  month: string;
  messagesUsed: number;
  voiceMinutesUsed: number;
  tokensUsed: number;
  costUsd: number;
  agentsCount: number;
  membersCount: number;
  knowledgeSourcesCount: number;
}

export interface BillingSnapshot {
  plans: PlanRecord[];
  subscription: OrganizationMembership["subscription"];
  usage: UsageSummary;
  payments: Array<{
    id: string;
    provider: string;
    amount_uzs: number;
    currency: string;
    status: string;
    created_at: string;
  }>;
  invoices: Array<{
    id: string;
    invoice_number: string;
    amount_uzs: number;
    status: string;
    issued_at: string;
  }>;
  providersConfigured: {
    payme: boolean;
    click: boolean;
    stripe: boolean;
  };
}

export interface AnalyticsSnapshot {
  rangeDays: number;
  totalConversations: number;
  totalMessages: number;
  totalCustomers: number;
  aiResolutionRate: number;
  handoffCount: number;
  avgLatencyMs: number | null;
  totalTokens: number;
  estimatedCostUsd: number;
  totalVoiceMinutes: number;
  leadsCount: number;
  wonLeadsCount: number;
  ordersCount: number;
  ordersRevenueUzs: number;
  appointmentsCount: number;
  dailySeries: Array<{
    date: string;
    conversations: number;
    messages: number;
    aiReplies: number;
    leads: number;
  }>;
  channelBreakdown: Array<{ channel: string; conversations: number }>;
  agentBreakdown: Array<{
    agentId: string;
    agentName: string;
    executions: number;
    avgLatencyMs: number;
    tokens: number;
  }>;
}

export interface AuditLogRecord {
  id: string;
  organization_id: string | null;
  actor_user_id: string | null;
  action: string;
  resource_type: string;
  resource_id: string | null;
  details: JsonObject;
  created_at: string;
}

export interface ErrorLogRecord {
  id: string;
  organization_id: string | null;
  source: string;
  severity: "info" | "warning" | "error" | "critical";
  message: string;
  context: JsonObject;
  created_at: string;
}

export interface WorkspaceBootstrapData {
  schema: DatabaseSchemaStatus;
  user: {
    id: string;
    email: string | null;
    fullName: string | null;
  };
  isSuperAdmin: boolean;
  memberships: OrganizationMembership[];
  activeOrganizationId: string | null;
  activeRole: OrgRole | null;
}
