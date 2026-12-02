-- AI Operator 2.0 — Phase 2 Foundation
-- 0001: Extensions, Utility Triggers, Organizations, Members, Settings, Invitations

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "vector";

-- Shared updated_at trigger function
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- 1. Organizations
CREATE TABLE IF NOT EXISTS public.organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(trim(name)) >= 2),
  slug text NOT NULL UNIQUE,
  org_type text NOT NULL DEFAULT 'company',
  logo_url text,
  primary_language text NOT NULL DEFAULT 'uz' CHECK (primary_language IN ('uz', 'uz_cyrl', 'ru', 'en')),
  timezone text NOT NULL DEFAULT 'Asia/Tashkent',
  currency text NOT NULL DEFAULT 'UZS' CHECK (currency IN ('UZS', 'USD', 'RUB', 'EUR')),
  phone text,
  address text,
  onboarding_completed boolean NOT NULL DEFAULT false,
  onboarding_step integer NOT NULL DEFAULT 1 CHECK (onboarding_step BETWEEN 1 AND 8),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'pending_activation', 'suspended')),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_organizations_created_by ON public.organizations(created_by);
CREATE INDEX IF NOT EXISTS idx_organizations_status ON public.organizations(status);

DROP TRIGGER IF EXISTS trg_organizations_updated_at ON public.organizations;
CREATE TRIGGER trg_organizations_updated_at
  BEFORE UPDATE ON public.organizations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 2. Organization Members (RBAC: owner, admin, manager, operator, viewer)
CREATE TABLE IF NOT EXISTS public.organization_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'operator' CHECK (role IN ('owner', 'admin', 'manager', 'operator', 'viewer')),
  display_name text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_org_members_org ON public.organization_members(organization_id);
CREATE INDEX IF NOT EXISTS idx_org_members_user ON public.organization_members(user_id);

DROP TRIGGER IF EXISTS trg_org_members_updated_at ON public.organization_members;
CREATE TRIGGER trg_org_members_updated_at
  BEFORE UPDATE ON public.organization_members
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 3. Organization Settings
CREATE TABLE IF NOT EXISTS public.organization_settings (
  organization_id uuid PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  default_language text NOT NULL DEFAULT 'uz' CHECK (default_language IN ('uz', 'uz_cyrl', 'ru', 'en')),
  supported_languages text[] NOT NULL DEFAULT ARRAY['uz', 'ru', 'en'],
  dialect_support_enabled boolean NOT NULL DEFAULT true,
  working_hours text NOT NULL DEFAULT '09:00 - 18:00',
  welcome_message text NOT NULL DEFAULT '',
  fallback_message text NOT NULL DEFAULT 'Iltimos, aniq ma''lumot uchun operatorimiz bilan bog''laning.',
  human_handoff_phone text,
  widget_config jsonb NOT NULL DEFAULT '{"themeColor":"#22c55e","position":"bottom-right","greeting":"Assalomu alaykum! Savolingizni yozing.","enabled":true}'::jsonb,
  voice_config jsonb NOT NULL DEFAULT '{"defaultVoice":"Zephyr","voiceReplyMode":"voice_only","callEnabled":true}'::jsonb,
  security_settings jsonb NOT NULL DEFAULT '{"requireToolConfirmation":true,"piiMasking":false}'::jsonb,
  notification_settings jsonb NOT NULL DEFAULT '{"handoffAlerts":true,"dailyDigest":false}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_org_settings_updated_at ON public.organization_settings;
CREATE TRIGGER trg_org_settings_updated_at
  BEFORE UPDATE ON public.organization_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 4. Organization Invitations
CREATE TABLE IF NOT EXISTS public.invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  email text NOT NULL,
  role text NOT NULL DEFAULT 'operator' CHECK (role IN ('admin', 'manager', 'operator', 'viewer')),
  token text NOT NULL UNIQUE DEFAULT encode(gen_random_bytes(24), 'hex'),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'revoked', 'expired')),
  invited_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
  accepted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_invitations_org ON public.invitations(organization_id);
CREATE INDEX IF NOT EXISTS idx_invitations_email ON public.invitations(lower(email));

DROP TRIGGER IF EXISTS trg_invitations_updated_at ON public.invitations;
CREATE TRIGGER trg_invitations_updated_at
  BEFORE UPDATE ON public.invitations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
-- AI Operator 2.0 — Phase 2 Foundation
-- 0002: AI Employees, Versions, Instructions, Tools, Permissions, Assignments, Executions

CREATE TABLE IF NOT EXISTS public.ai_agents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(trim(name)) >= 1),
  slug text NOT NULL,
  avatar_url text,
  description text NOT NULL DEFAULT '',
  role_type text NOT NULL DEFAULT 'receptionist' CHECK (
    role_type IN (
      'receptionist',
      'sales_manager',
      'consultant',
      'customer_support',
      'booking_assistant',
      'order_manager',
      'custom'
    )
  ),
  personality text NOT NULL DEFAULT 'friendly',
  language_settings jsonb NOT NULL DEFAULT '{"primary":"uz","supported":["uz","ru","en"],"dialects":true}'::jsonb,
  ai_provider text NOT NULL DEFAULT 'gemini' CHECK (ai_provider IN ('gemini', 'openai', 'anthropic')),
  ai_model text NOT NULL DEFAULT 'gemini-3.1-flash-lite',
  voice_settings jsonb NOT NULL DEFAULT '{"voiceName":"Zephyr","style":"friendly","ttsEnabled":true}'::jsonb,
  working_hours jsonb NOT NULL DEFAULT '{"alwaysOn":true,"schedule":"09:00-18:00"}'::jsonb,
  fallback_behavior text NOT NULL DEFAULT 'transfer_to_human' CHECK (
    fallback_behavior IN ('transfer_to_human', 'fallback_message', 'collect_callback')
  ),
  is_orchestrator boolean NOT NULL DEFAULT false,
  is_default boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'draft', 'archived')),
  max_executions_per_turn integer NOT NULL DEFAULT 3 CHECK (max_executions_per_turn BETWEEN 1 AND 8),
  timeout_ms integer NOT NULL DEFAULT 25000 CHECK (timeout_ms BETWEEN 3000 AND 60000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_ai_agents_org ON public.ai_agents(organization_id);
CREATE INDEX IF NOT EXISTS idx_ai_agents_status ON public.ai_agents(organization_id, status);

DROP TRIGGER IF EXISTS trg_ai_agents_updated_at ON public.ai_agents;
CREATE TRIGGER trg_ai_agents_updated_at
  BEFORE UPDATE ON public.ai_agents
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.agent_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  agent_id uuid NOT NULL REFERENCES public.ai_agents(id) ON DELETE CASCADE,
  version_number integer NOT NULL,
  snapshot jsonb NOT NULL,
  change_note text NOT NULL DEFAULT '',
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  is_published boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (agent_id, version_number)
);

CREATE INDEX IF NOT EXISTS idx_agent_versions_agent ON public.agent_versions(agent_id, version_number DESC);

CREATE TABLE IF NOT EXISTS public.agent_instructions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  agent_id uuid NOT NULL UNIQUE REFERENCES public.ai_agents(id) ON DELETE CASCADE,
  system_prompt text NOT NULL DEFAULT '',
  tone text NOT NULL DEFAULT 'Polite, concise, helpful',
  rules text[] NOT NULL DEFAULT ARRAY[]::text[],
  forbidden_topics text[] NOT NULL DEFAULT ARRAY[]::text[],
  sample_qa jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_agent_instructions_updated_at ON public.agent_instructions;
CREATE TRIGGER trg_agent_instructions_updated_at
  BEFORE UPDATE ON public.agent_instructions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.agent_tools (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  agent_id uuid NOT NULL REFERENCES public.ai_agents(id) ON DELETE CASCADE,
  tool_name text NOT NULL CHECK (
    tool_name IN (
      'get_product_price',
      'search_products',
      'create_order',
      'update_order',
      'create_customer',
      'create_lead',
      'book_appointment',
      'send_notification',
      'send_email',
      'transfer_to_human'
    )
  ),
  is_enabled boolean NOT NULL DEFAULT true,
  requires_confirmation boolean NOT NULL DEFAULT false,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (agent_id, tool_name)
);

CREATE INDEX IF NOT EXISTS idx_agent_tools_org ON public.agent_tools(organization_id, agent_id);

DROP TRIGGER IF EXISTS trg_agent_tools_updated_at ON public.agent_tools;
CREATE TRIGGER trg_agent_tools_updated_at
  BEFORE UPDATE ON public.agent_tools
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.agent_permissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  agent_id uuid NOT NULL UNIQUE REFERENCES public.ai_agents(id) ON DELETE CASCADE,
  can_access_crm boolean NOT NULL DEFAULT true,
  can_create_orders boolean NOT NULL DEFAULT false,
  can_book_appointments boolean NOT NULL DEFAULT true,
  can_transfer_human boolean NOT NULL DEFAULT true,
  can_read_knowledge boolean NOT NULL DEFAULT true,
  allowed_channels text[] NOT NULL DEFAULT ARRAY['telegram', 'website_widget', 'voice_web'],
  max_tokens_per_reply integer NOT NULL DEFAULT 1024 CHECK (max_tokens_per_reply BETWEEN 128 AND 8192),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_agent_permissions_updated_at ON public.agent_permissions;
CREATE TRIGGER trg_agent_permissions_updated_at
  BEFORE UPDATE ON public.agent_permissions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.agent_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  agent_id uuid NOT NULL REFERENCES public.ai_agents(id) ON DELETE CASCADE,
  channel_type text NOT NULL CHECK (channel_type IN ('telegram', 'website_widget', 'voice_web', 'whatsapp', 'instagram')),
  priority integer NOT NULL DEFAULT 10,
  routing_keywords text[] NOT NULL DEFAULT ARRAY[]::text[],
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_agent_assignments_org ON public.agent_assignments(organization_id, channel_type, is_active);

DROP TRIGGER IF EXISTS trg_agent_assignments_updated_at ON public.agent_assignments;
CREATE TRIGGER trg_agent_assignments_updated_at
  BEFORE UPDATE ON public.agent_assignments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.agent_executions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  agent_id uuid REFERENCES public.ai_agents(id) ON DELETE SET NULL,
  conversation_id uuid,
  orchestrator_trace_id uuid NOT NULL DEFAULT gen_random_uuid(),
  intent text,
  detected_language text,
  provider text NOT NULL DEFAULT 'gemini',
  model text NOT NULL DEFAULT 'gemini-3.1-flash-lite',
  status text NOT NULL DEFAULT 'completed' CHECK (status IN ('running', 'completed', 'failed', 'timeout', 'escalated')),
  input_tokens integer NOT NULL DEFAULT 0,
  output_tokens integer NOT NULL DEFAULT 0,
  latency_ms integer NOT NULL DEFAULT 0,
  cost_usd numeric(10, 6) NOT NULL DEFAULT 0,
  tool_calls jsonb NOT NULL DEFAULT '[]'::jsonb,
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_agent_executions_org_created ON public.agent_executions(organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_agent_executions_agent ON public.agent_executions(agent_id, created_at DESC);
-- AI Operator 2.0 — Phase 2 Foundation
-- 0003: Customers, Identities, Conversations, Messages, Handoff, CRM (Leads, Tags, Notes, Products, Orders, Appointments)

CREATE TABLE IF NOT EXISTS public.customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  full_name text NOT NULL DEFAULT 'Mijoz',
  phone text,
  email text,
  preferred_language text NOT NULL DEFAULT 'uz' CHECK (preferred_language IN ('uz', 'uz_cyrl', 'ru', 'en')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'lead', 'vip', 'blocked')),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_customers_org_seen ON public.customers(organization_id, last_seen_at DESC);
CREATE INDEX IF NOT EXISTS idx_customers_phone ON public.customers(organization_id, phone) WHERE phone IS NOT NULL;

DROP TRIGGER IF EXISTS trg_customers_updated_at ON public.customers;
CREATE TRIGGER trg_customers_updated_at
  BEFORE UPDATE ON public.customers
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.customer_identities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  channel_type text NOT NULL CHECK (channel_type IN ('telegram', 'website_widget', 'voice_web', 'whatsapp', 'instagram')),
  external_id text NOT NULL,
  username text,
  profile_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, channel_type, external_id)
);

CREATE INDEX IF NOT EXISTS idx_customer_identities_customer ON public.customer_identities(customer_id);

CREATE TABLE IF NOT EXISTS public.conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  channel_id uuid,
  channel_type text NOT NULL DEFAULT 'telegram' CHECK (channel_type IN ('telegram', 'website_widget', 'voice_web', 'whatsapp', 'instagram')),
  external_thread_id text,
  assigned_agent_id uuid REFERENCES public.ai_agents(id) ON DELETE SET NULL,
  assigned_member_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'pending', 'assigned', 'resolved', 'closed')),
  ai_paused boolean NOT NULL DEFAULT false,
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  subject text,
  language text NOT NULL DEFAULT 'uz',
  unread_count integer NOT NULL DEFAULT 0,
  last_message_at timestamptz NOT NULL DEFAULT now(),
  last_message_preview text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_conversations_org_recent ON public.conversations(organization_id, last_message_at DESC);
CREATE INDEX IF NOT EXISTS idx_conversations_org_status ON public.conversations(organization_id, status);
CREATE INDEX IF NOT EXISTS idx_conversations_external ON public.conversations(organization_id, channel_type, external_thread_id);

DROP TRIGGER IF EXISTS trg_conversations_updated_at ON public.conversations;
CREATE TRIGGER trg_conversations_updated_at
  BEFORE UPDATE ON public.conversations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  sender_type text NOT NULL CHECK (sender_type IN ('customer', 'ai', 'human', 'system')),
  sender_agent_id uuid REFERENCES public.ai_agents(id) ON DELETE SET NULL,
  sender_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  content_type text NOT NULL DEFAULT 'text' CHECK (
    content_type IN ('text', 'voice', 'audio', 'image', 'file', 'call_transcript', 'tool_event')
  ),
  content text NOT NULL DEFAULT '',
  audio_url text,
  transcript text,
  citations jsonb NOT NULL DEFAULT '[]'::jsonb,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  external_message_id text,
  latency_ms integer,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_messages_convo_time ON public.messages(conversation_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_messages_org_time ON public.messages(organization_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.conversation_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  assigned_to_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  assigned_by_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  assigned_agent_id uuid REFERENCES public.ai_agents(id) ON DELETE SET NULL,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_convo_assignments_convo ON public.conversation_assignments(conversation_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.conversation_summaries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  topic text NOT NULL DEFAULT '',
  customer_intent text NOT NULL DEFAULT '',
  summary text NOT NULL DEFAULT '',
  next_step text NOT NULL DEFAULT '',
  sentiment text DEFAULT 'neutral',
  created_by_agent_id uuid REFERENCES public.ai_agents(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_convo_summaries_convo ON public.conversation_summaries(conversation_id);

DROP TRIGGER IF EXISTS trg_convo_summaries_updated_at ON public.conversation_summaries;
CREATE TRIGGER trg_convo_summaries_updated_at
  BEFORE UPDATE ON public.conversation_summaries
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.handoff_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  requested_by_agent_id uuid REFERENCES public.ai_agents(id) ON DELETE SET NULL,
  assigned_member_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'resolved', 'cancelled')),
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_handoff_org_status ON public.handoff_requests(organization_id, status);

DROP TRIGGER IF EXISTS trg_handoff_updated_at ON public.handoff_requests;
CREATE TRIGGER trg_handoff_updated_at
  BEFORE UPDATE ON public.handoff_requests
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Products & Services Catalog for CRM + AI Tools (search_products, get_product_price)
CREATE TABLE IF NOT EXISTS public.products_catalog (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  sku text,
  name text NOT NULL,
  category text NOT NULL DEFAULT 'service',
  description text NOT NULL DEFAULT '',
  price numeric(14, 2) NOT NULL DEFAULT 0 CHECK (price >= 0),
  currency text NOT NULL DEFAULT 'UZS',
  in_stock boolean NOT NULL DEFAULT true,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_products_catalog_org ON public.products_catalog(organization_id, in_stock);

DROP TRIGGER IF EXISTS trg_products_catalog_updated_at ON public.products_catalog;
CREATE TRIGGER trg_products_catalog_updated_at
  BEFORE UPDATE ON public.products_catalog
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- CRM: Leads, Tags, Notes, Orders, Appointments
CREATE TABLE IF NOT EXISTS public.leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  conversation_id uuid REFERENCES public.conversations(id) ON DELETE SET NULL,
  title text NOT NULL,
  stage text NOT NULL DEFAULT 'new' CHECK (stage IN ('new', 'contacted', 'qualified', 'proposal', 'won', 'lost')),
  estimated_value numeric(14, 2) NOT NULL DEFAULT 0 CHECK (estimated_value >= 0),
  currency text NOT NULL DEFAULT 'UZS',
  source_channel text NOT NULL DEFAULT 'telegram',
  assigned_member_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  notes text NOT NULL DEFAULT '',
  expected_close_date date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_leads_org_stage ON public.leads(organization_id, stage);

DROP TRIGGER IF EXISTS trg_leads_updated_at ON public.leads;
CREATE TRIGGER trg_leads_updated_at
  BEFORE UPDATE ON public.leads
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.customer_tags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  tag text NOT NULL,
  color text NOT NULL DEFAULT 'slate',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (customer_id, tag)
);

CREATE INDEX IF NOT EXISTS idx_customer_tags_org ON public.customer_tags(organization_id, tag);

CREATE TABLE IF NOT EXISTS public.customer_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  author_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  note text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_customer_notes_customer ON public.customer_notes(customer_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_customer_notes_updated_at ON public.customer_notes;
CREATE TRIGGER trg_customer_notes_updated_at
  BEFORE UPDATE ON public.customer_notes
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  conversation_id uuid REFERENCES public.conversations(id) ON DELETE SET NULL,
  order_number text NOT NULL,
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  total_amount numeric(14, 2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  currency text NOT NULL DEFAULT 'UZS',
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'confirmed', 'processing', 'completed', 'cancelled')),
  notes text NOT NULL DEFAULT '',
  created_by_agent_id uuid REFERENCES public.ai_agents(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, order_number)
);

CREATE INDEX IF NOT EXISTS idx_orders_org_status ON public.orders(organization_id, status, created_at DESC);

DROP TRIGGER IF EXISTS trg_orders_updated_at ON public.orders;
CREATE TRIGGER trg_orders_updated_at
  BEFORE UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.appointments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  conversation_id uuid REFERENCES public.conversations(id) ON DELETE SET NULL,
  title text NOT NULL,
  scheduled_at timestamptz NOT NULL,
  duration_minutes integer NOT NULL DEFAULT 30 CHECK (duration_minutes BETWEEN 5 AND 480),
  location text,
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'confirmed', 'completed', 'cancelled', 'no_show')),
  reminder_sent boolean NOT NULL DEFAULT false,
  notes text NOT NULL DEFAULT '',
  created_by_agent_id uuid REFERENCES public.ai_agents(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_appointments_org_time ON public.appointments(organization_id, scheduled_at ASC);

DROP TRIGGER IF EXISTS trg_appointments_updated_at ON public.appointments;
CREATE TRIGGER trg_appointments_updated_at
  BEFORE UPDATE ON public.appointments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
-- AI Operator 2.0 — Phase 2 Foundation
-- 0004: Knowledge Hub (pgvector RAG), Channels, Encrypted Credentials, Webhooks, External Events

CREATE TABLE IF NOT EXISTS public.knowledge_bases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name text NOT NULL DEFAULT 'Asosiy bilimlar bazasi',
  description text NOT NULL DEFAULT '',
  is_default boolean NOT NULL DEFAULT true,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_knowledge_bases_org ON public.knowledge_bases(organization_id);

DROP TRIGGER IF EXISTS trg_knowledge_bases_updated_at ON public.knowledge_bases;
CREATE TRIGGER trg_knowledge_bases_updated_at
  BEFORE UPDATE ON public.knowledge_bases
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.knowledge_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  knowledge_base_id uuid NOT NULL REFERENCES public.knowledge_bases(id) ON DELETE CASCADE,
  title text NOT NULL,
  source_type text NOT NULL DEFAULT 'manual' CHECK (source_type IN ('manual', 'faq', 'pdf', 'docx', 'txt', 'csv', 'url')),
  file_path text,
  source_url text,
  raw_content text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'ready' CHECK (status IN ('pending', 'processing', 'ready', 'error')),
  version integer NOT NULL DEFAULT 1,
  chunk_count integer NOT NULL DEFAULT 0,
  byte_size integer NOT NULL DEFAULT 0,
  error_message text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_knowledge_sources_org_kb ON public.knowledge_sources(organization_id, knowledge_base_id);

DROP TRIGGER IF EXISTS trg_knowledge_sources_updated_at ON public.knowledge_sources;
CREATE TRIGGER trg_knowledge_sources_updated_at
  BEFORE UPDATE ON public.knowledge_sources
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.knowledge_chunks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  knowledge_base_id uuid NOT NULL REFERENCES public.knowledge_bases(id) ON DELETE CASCADE,
  source_id uuid NOT NULL REFERENCES public.knowledge_sources(id) ON DELETE CASCADE,
  chunk_index integer NOT NULL DEFAULT 0,
  title text NOT NULL DEFAULT '',
  content text NOT NULL,
  token_count integer NOT NULL DEFAULT 0,
  embedding vector(1536),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_knowledge_chunks_org ON public.knowledge_chunks(organization_id, knowledge_base_id);
CREATE INDEX IF NOT EXISTS idx_knowledge_chunks_source ON public.knowledge_chunks(source_id);
CREATE INDEX IF NOT EXISTS idx_knowledge_chunks_embedding_hnsw
  ON public.knowledge_chunks USING hnsw (embedding vector_cosine_ops);

CREATE TABLE IF NOT EXISTS public.knowledge_access (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  agent_id uuid NOT NULL REFERENCES public.ai_agents(id) ON DELETE CASCADE,
  knowledge_base_id uuid NOT NULL REFERENCES public.knowledge_bases(id) ON DELETE CASCADE,
  can_read boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (agent_id, knowledge_base_id)
);

-- pgvector semantic similarity search scoped strictly by organization_id
CREATE OR REPLACE FUNCTION public.match_knowledge_chunks(
  p_organization_id uuid,
  p_query_embedding vector(1536),
  p_knowledge_base_ids uuid[] DEFAULT NULL,
  p_match_count integer DEFAULT 6,
  p_similarity_threshold double precision DEFAULT 0.45
)
RETURNS TABLE (
  id uuid,
  source_id uuid,
  knowledge_base_id uuid,
  title text,
  content text,
  similarity double precision
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    kc.id,
    kc.source_id,
    kc.knowledge_base_id,
    kc.title,
    kc.content,
    1 - (kc.embedding <=> p_query_embedding) AS similarity
  FROM public.knowledge_chunks kc
  WHERE kc.organization_id = p_organization_id
    AND kc.embedding IS NOT NULL
    AND (p_knowledge_base_ids IS NULL OR kc.knowledge_base_id = ANY(p_knowledge_base_ids))
    AND 1 - (kc.embedding <=> p_query_embedding) >= p_similarity_threshold
  ORDER BY kc.embedding <=> p_query_embedding
  LIMIT GREATEST(1, LEAST(p_match_count, 20));
$$;

-- Integrations / Channels
CREATE TABLE IF NOT EXISTS public.channels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  channel_type text NOT NULL CHECK (channel_type IN ('telegram', 'website_widget', 'voice_web', 'whatsapp', 'instagram')),
  name text NOT NULL,
  identifier text,
  status text NOT NULL DEFAULT 'pending_config' CHECK (status IN ('connected', 'pending_config', 'error', 'disconnected')),
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  last_health_check_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_channels_org ON public.channels(organization_id, channel_type);
CREATE INDEX IF NOT EXISTS idx_channels_identifier ON public.channels(channel_type, identifier) WHERE identifier IS NOT NULL;

DROP TRIGGER IF EXISTS trg_channels_updated_at ON public.channels;
CREATE TRIGGER trg_channels_updated_at
  BEFORE UPDATE ON public.channels
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Credentials strictly isolated from browser/member reads
CREATE TABLE IF NOT EXISTS public.channel_credentials (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  channel_id uuid NOT NULL UNIQUE REFERENCES public.channels(id) ON DELETE CASCADE,
  encrypted_bot_token text,
  api_secret text,
  webhook_secret text,
  verify_token text,
  extra_secrets jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_channel_credentials_updated_at ON public.channel_credentials;
CREATE TRIGGER trg_channel_credentials_updated_at
  BEFORE UPDATE ON public.channel_credentials
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.channel_webhooks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  channel_id uuid NOT NULL UNIQUE REFERENCES public.channels(id) ON DELETE CASCADE,
  endpoint_url text,
  webhook_mode text NOT NULL DEFAULT 'polling' CHECK (webhook_mode IN ('webhook', 'polling', 'manual')),
  is_verified boolean NOT NULL DEFAULT false,
  last_delivery_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_channel_webhooks_updated_at ON public.channel_webhooks;
CREATE TRIGGER trg_channel_webhooks_updated_at
  BEFORE UPDATE ON public.channel_webhooks
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Idempotent external webhook event store
CREATE TABLE IF NOT EXISTS public.external_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  channel_id uuid REFERENCES public.channels(id) ON DELETE SET NULL,
  channel_type text NOT NULL,
  external_event_id text NOT NULL,
  event_type text NOT NULL DEFAULT 'message',
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'received' CHECK (status IN ('received', 'processed', 'duplicate', 'failed')),
  error_message text,
  processed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (channel_type, external_event_id)
);

CREATE INDEX IF NOT EXISTS idx_external_events_org ON public.external_events(organization_id, created_at DESC);

-- Add FK from conversations.channel_id to channels.id
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_conversations_channel'
  ) THEN
    ALTER TABLE public.conversations
      ADD CONSTRAINT fk_conversations_channel
      FOREIGN KEY (channel_id) REFERENCES public.channels(id) ON DELETE SET NULL;
  END IF;
END $$;
-- AI Operator 2.0 — Phase 2 Foundation
-- 0005: Automation Workflows, Billing & Subscriptions, Administration & Audit Logs

-- Automation
CREATE TABLE IF NOT EXISTS public.automation_workflows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  trigger_type text NOT NULL CHECK (
    trigger_type IN (
      'message_received',
      'new_customer',
      'keyword_match',
      'handoff_requested',
      'order_created',
      'appointment_booked',
      'schedule'
    )
  ),
  trigger_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_active boolean NOT NULL DEFAULT false,
  run_count integer NOT NULL DEFAULT 0,
  last_run_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_automation_workflows_org ON public.automation_workflows(organization_id, is_active);

DROP TRIGGER IF EXISTS trg_automation_workflows_updated_at ON public.automation_workflows;
CREATE TRIGGER trg_automation_workflows_updated_at
  BEFORE UPDATE ON public.automation_workflows
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.automation_nodes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  workflow_id uuid NOT NULL REFERENCES public.automation_workflows(id) ON DELETE CASCADE,
  node_key text NOT NULL,
  node_type text NOT NULL CHECK (
    node_type IN (
      'trigger',
      'condition',
      'ai_action',
      'send_message',
      'create_lead',
      'tag_customer',
      'notify_team',
      'delay',
      'webhook'
    )
  ),
  label text NOT NULL,
  position_x integer NOT NULL DEFAULT 0,
  position_y integer NOT NULL DEFAULT 0,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  next_node_keys text[] NOT NULL DEFAULT ARRAY[]::text[],
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workflow_id, node_key)
);

CREATE INDEX IF NOT EXISTS idx_automation_nodes_workflow ON public.automation_nodes(workflow_id, sort_order);

DROP TRIGGER IF EXISTS trg_automation_nodes_updated_at ON public.automation_nodes;
CREATE TRIGGER trg_automation_nodes_updated_at
  BEFORE UPDATE ON public.automation_nodes
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.automation_executions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  workflow_id uuid NOT NULL REFERENCES public.automation_workflows(id) ON DELETE CASCADE,
  conversation_id uuid REFERENCES public.conversations(id) ON DELETE SET NULL,
  customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('pending', 'running', 'completed', 'failed', 'retrying')),
  attempts integer NOT NULL DEFAULT 1,
  trace jsonb NOT NULL DEFAULT '[]'::jsonb,
  error_message text,
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_automation_exec_org ON public.automation_executions(organization_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.scheduled_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  workflow_id uuid REFERENCES public.automation_workflows(id) ON DELETE CASCADE,
  task_type text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  run_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'completed', 'failed', 'cancelled')),
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_scheduled_tasks_due ON public.scheduled_tasks(status, run_at) WHERE status = 'pending';

DROP TRIGGER IF EXISTS trg_scheduled_tasks_updated_at ON public.scheduled_tasks;
CREATE TRIGGER trg_scheduled_tasks_updated_at
  BEFORE UPDATE ON public.scheduled_tasks
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Billing & Subscriptions
CREATE TABLE IF NOT EXISTS public.plans (
  id text PRIMARY KEY,
  code text NOT NULL UNIQUE CHECK (code IN ('free', 'starter', 'professional', 'business', 'enterprise')),
  name text NOT NULL,
  price_uzs integer NOT NULL DEFAULT 0,
  price_usd numeric(10, 2) NOT NULL DEFAULT 0,
  monthly_messages_limit integer NOT NULL DEFAULT 300,
  monthly_tokens_limit integer NOT NULL DEFAULT 250000,
  monthly_voice_minutes_limit integer NOT NULL DEFAULT 15,
  max_agents integer NOT NULL DEFAULT 1,
  max_channels integer NOT NULL DEFAULT 2,
  max_knowledge_mb integer NOT NULL DEFAULT 10,
  max_members integer NOT NULL DEFAULT 2,
  features jsonb NOT NULL DEFAULT '[]'::jsonb,
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL UNIQUE REFERENCES public.organizations(id) ON DELETE CASCADE,
  plan_id text NOT NULL REFERENCES public.plans(id),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'trialing', 'past_due', 'cancelled', 'pending_activation')),
  billing_cycle text NOT NULL DEFAULT 'monthly' CHECK (billing_cycle IN ('monthly', 'yearly')),
  current_period_start timestamptz NOT NULL DEFAULT now(),
  current_period_end timestamptz NOT NULL DEFAULT (now() + interval '30 days'),
  cancel_at_period_end boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_subscriptions_updated_at ON public.subscriptions;
CREATE TRIGGER trg_subscriptions_updated_at
  BEFORE UPDATE ON public.subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  subscription_id uuid REFERENCES public.subscriptions(id) ON DELETE SET NULL,
  provider text NOT NULL CHECK (provider IN ('payme', 'click', 'stripe', 'manual_invoice')),
  external_transaction_id text,
  amount numeric(14, 2) NOT NULL CHECK (amount >= 0),
  currency text NOT NULL DEFAULT 'UZS',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'failed', 'refunded', 'cancelled')),
  raw_callback jsonb,
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payments_org ON public.payments(organization_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_provider_tx ON public.payments(provider, external_transaction_id) WHERE external_transaction_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_payments_updated_at ON public.payments;
CREATE TRIGGER trg_payments_updated_at
  BEFORE UPDATE ON public.payments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  subscription_id uuid REFERENCES public.subscriptions(id) ON DELETE SET NULL,
  payment_id uuid REFERENCES public.payments(id) ON DELETE SET NULL,
  invoice_number text NOT NULL UNIQUE,
  amount numeric(14, 2) NOT NULL CHECK (amount >= 0),
  currency text NOT NULL DEFAULT 'UZS',
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('draft', 'open', 'paid', 'void')),
  due_at timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_invoices_org ON public.invoices(organization_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.usage_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  period_month text NOT NULL, -- YYYY-MM
  metric_type text NOT NULL CHECK (metric_type IN ('messages', 'tokens', 'voice_minutes', 'knowledge_bytes', 'tool_calls')),
  quantity numeric(16, 4) NOT NULL DEFAULT 0,
  cost_usd numeric(12, 6) NOT NULL DEFAULT 0,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_usage_records_org_month ON public.usage_records(organization_id, period_month, metric_type);

-- Administration & Audit
CREATE TABLE IF NOT EXISTS public.super_admins (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL UNIQUE,
  granted_by text DEFAULT 'system',
  granted_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE,
  actor_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_type text NOT NULL DEFAULT 'user' CHECK (actor_type IN ('user', 'agent', 'system', 'webhook')),
  action text NOT NULL,
  resource_type text NOT NULL,
  resource_id text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip_address text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_org_time ON public.audit_logs(organization_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.system_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL DEFAULT '{}'::jsonb,
  description text NOT NULL DEFAULT '',
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_system_settings_updated_at ON public.system_settings;
CREATE TRIGGER trg_system_settings_updated_at
  BEFORE UPDATE ON public.system_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.provider_configs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('gemini', 'openai', 'anthropic')),
  is_enabled boolean NOT NULL DEFAULT false,
  default_model text NOT NULL DEFAULT '',
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, provider)
);

DROP TRIGGER IF EXISTS trg_provider_configs_updated_at ON public.provider_configs;
CREATE TRIGGER trg_provider_configs_updated_at
  BEFORE UPDATE ON public.provider_configs
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.error_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE,
  source text NOT NULL,
  severity text NOT NULL DEFAULT 'error' CHECK (severity IN ('info', 'warn', 'error', 'critical')),
  message text NOT NULL,
  stack_or_details jsonb NOT NULL DEFAULT '{}'::jsonb,
  resolved boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_error_logs_org_time ON public.error_logs(organization_id, created_at DESC);
-- AI Operator 2.0 — Phase 2 Foundation
-- 0006: Multi-Tenant Row Level Security (RLS), Helper Functions, Realtime Publication, Storage Policies

-- Helper security-definer predicates (never expose cross-tenant rows)
CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.super_admins sa
    WHERE sa.user_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.is_org_member(p_org_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_super_admin() OR EXISTS (
    SELECT 1 FROM public.organization_members om
    WHERE om.organization_id = p_org_id
      AND om.user_id = auth.uid()
      AND om.status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION public.has_org_role(p_org_id uuid, p_roles text[])
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_super_admin() OR EXISTS (
    SELECT 1 FROM public.organization_members om
    WHERE om.organization_id = p_org_id
      AND om.user_id = auth.uid()
      AND om.status = 'active'
      AND om.role = ANY(p_roles)
  );
$$;

-- Enable RLS across ALL public tables
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_agents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_instructions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_tools ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_executions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversation_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversation_summaries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.handoff_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products_catalog ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_tags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.knowledge_bases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.knowledge_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.knowledge_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.knowledge_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.channels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.channel_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.channel_webhooks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.external_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.automation_workflows ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.automation_nodes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.automation_executions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scheduled_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.usage_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.super_admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.provider_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.error_logs ENABLE ROW LEVEL SECURITY;

-- Organizations & Members policies
DROP POLICY IF EXISTS org_select ON public.organizations;
CREATE POLICY org_select ON public.organizations FOR SELECT
  USING (public.is_org_member(id));
DROP POLICY IF EXISTS org_insert ON public.organizations;
CREATE POLICY org_insert ON public.organizations FOR INSERT
  WITH CHECK (auth.uid() IS NOT NULL);
DROP POLICY IF EXISTS org_update ON public.organizations;
CREATE POLICY org_update ON public.organizations FOR UPDATE
  USING (public.has_org_role(id, ARRAY['owner', 'admin']));
DROP POLICY IF EXISTS org_delete ON public.organizations;
CREATE POLICY org_delete ON public.organizations FOR DELETE
  USING (public.has_org_role(id, ARRAY['owner']));

DROP POLICY IF EXISTS org_members_select ON public.organization_members;
CREATE POLICY org_members_select ON public.organization_members FOR SELECT
  USING (public.is_org_member(organization_id));
DROP POLICY IF EXISTS org_members_manage ON public.organization_members;
CREATE POLICY org_members_manage ON public.organization_members FOR ALL
  USING (public.has_org_role(organization_id, ARRAY['owner', 'admin']))
  WITH CHECK (public.has_org_role(organization_id, ARRAY['owner', 'admin']));

DROP POLICY IF EXISTS org_settings_select ON public.organization_settings;
CREATE POLICY org_settings_select ON public.organization_settings FOR SELECT
  USING (public.is_org_member(organization_id));
DROP POLICY IF EXISTS org_settings_manage ON public.organization_settings;
CREATE POLICY org_settings_manage ON public.organization_settings FOR ALL
  USING (public.has_org_role(organization_id, ARRAY['owner', 'admin', 'manager']))
  WITH CHECK (public.has_org_role(organization_id, ARRAY['owner', 'admin', 'manager']));

DROP POLICY IF EXISTS invitations_select ON public.invitations;
CREATE POLICY invitations_select ON public.invitations FOR SELECT
  USING (
    public.has_org_role(organization_id, ARRAY['owner', 'admin'])
    OR lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
DROP POLICY IF EXISTS invitations_manage ON public.invitations;
CREATE POLICY invitations_manage ON public.invitations FOR ALL
  USING (public.has_org_role(organization_id, ARRAY['owner', 'admin']))
  WITH CHECK (public.has_org_role(organization_id, ARRAY['owner', 'admin']));

-- Generic org-member read + manager/admin/owner write macro applied explicitly per table
DO $$
DECLARE
  tbl text;
  org_tables text[] := ARRAY[
    'ai_agents',
    'agent_versions',
    'agent_instructions',
    'agent_tools',
    'agent_permissions',
    'agent_assignments',
    'knowledge_bases',
    'knowledge_sources',
    'knowledge_chunks',
    'knowledge_access',
    'channels',
    'channel_webhooks',
    'automation_workflows',
    'automation_nodes',
    'automation_executions',
    'scheduled_tasks',
    'provider_configs',
    'products_catalog'
  ];
BEGIN
  FOREACH tbl IN ARRAY org_tables LOOP
    EXECUTE format('DROP POLICY IF EXISTS tenant_read_%I ON public.%I', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY tenant_read_%I ON public.%I FOR SELECT USING (public.is_org_member(organization_id))',
      tbl, tbl
    );
    EXECUTE format('DROP POLICY IF EXISTS tenant_write_%I ON public.%I', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY tenant_write_%I ON public.%I FOR ALL USING (public.has_org_role(organization_id, ARRAY[''owner'', ''admin'', ''manager''])) WITH CHECK (public.has_org_role(organization_id, ARRAY[''owner'', ''admin'', ''manager'']))',
      tbl, tbl
    );
  END LOOP;
END $$;

-- Operational CRM & Inbox tables (Owner, Admin, Manager, Operator can write; Viewer read-only)
DO $$
DECLARE
  tbl text;
  ops_tables text[] := ARRAY[
    'customers',
    'customer_identities',
    'conversations',
    'messages',
    'conversation_assignments',
    'conversation_summaries',
    'handoff_requests',
    'leads',
    'customer_tags',
    'customer_notes',
    'orders',
    'appointments'
  ];
BEGIN
  FOREACH tbl IN ARRAY ops_tables LOOP
    EXECUTE format('DROP POLICY IF EXISTS ops_read_%I ON public.%I', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY ops_read_%I ON public.%I FOR SELECT USING (public.is_org_member(organization_id))',
      tbl, tbl
    );
    EXECUTE format('DROP POLICY IF EXISTS ops_write_%I ON public.%I', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY ops_write_%I ON public.%I FOR ALL USING (public.has_org_role(organization_id, ARRAY[''owner'', ''admin'', ''manager'', ''operator''])) WITH CHECK (public.has_org_role(organization_id, ARRAY[''owner'', ''admin'', ''manager'', ''operator'']))',
      tbl, tbl
    );
  END LOOP;
END $$;

-- Executions, External Events, Usage, Billing, Audit & Error Logs
DROP POLICY IF EXISTS agent_exec_read ON public.agent_executions;
CREATE POLICY agent_exec_read ON public.agent_executions FOR SELECT
  USING (public.is_org_member(organization_id));

DROP POLICY IF EXISTS ext_events_read ON public.external_events;
CREATE POLICY ext_events_read ON public.external_events FOR SELECT
  USING (public.has_org_role(organization_id, ARRAY['owner', 'admin']));

-- Channel credentials: NEVER readable via client anon/authenticated key directly; server/Edge service_role only!
DROP POLICY IF EXISTS channel_creds_deny_all ON public.channel_credentials;
CREATE POLICY channel_creds_deny_all ON public.channel_credentials FOR ALL
  USING (false)
  WITH CHECK (false);

-- Plans readable publicly
DROP POLICY IF EXISTS plans_public_read ON public.plans;
CREATE POLICY plans_public_read ON public.plans FOR SELECT
  USING (is_active = true OR public.is_super_admin());
DROP POLICY IF EXISTS plans_admin_write ON public.plans;
CREATE POLICY plans_admin_write ON public.plans FOR ALL
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

-- Billing & Usage
DROP POLICY IF EXISTS sub_read ON public.subscriptions;
CREATE POLICY sub_read ON public.subscriptions FOR SELECT
  USING (public.is_org_member(organization_id));
DROP POLICY IF EXISTS sub_admin_write ON public.subscriptions;
CREATE POLICY sub_admin_write ON public.subscriptions FOR ALL
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS payments_read ON public.payments;
CREATE POLICY payments_read ON public.payments FOR SELECT
  USING (public.has_org_role(organization_id, ARRAY['owner', 'admin']));

DROP POLICY IF EXISTS invoices_read ON public.invoices;
CREATE POLICY invoices_read ON public.invoices FOR SELECT
  USING (public.has_org_role(organization_id, ARRAY['owner', 'admin']));

DROP POLICY IF EXISTS usage_read ON public.usage_records;
CREATE POLICY usage_read ON public.usage_records FOR SELECT
  USING (public.is_org_member(organization_id));

-- Super Admins & System Settings & Audit/Error Logs
DROP POLICY IF EXISTS super_admins_self ON public.super_admins;
CREATE POLICY super_admins_self ON public.super_admins FOR SELECT
  USING (user_id = auth.uid() OR public.is_super_admin());

DROP POLICY IF EXISTS sys_settings_admin ON public.system_settings;
CREATE POLICY sys_settings_admin ON public.system_settings FOR ALL
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS audit_read ON public.audit_logs;
CREATE POLICY audit_read ON public.audit_logs FOR SELECT
  USING (
    public.is_super_admin()
    OR (organization_id IS NOT NULL AND public.has_org_role(organization_id, ARRAY['owner', 'admin']))
  );

DROP POLICY IF EXISTS error_logs_read ON public.error_logs;
CREATE POLICY error_logs_read ON public.error_logs FOR SELECT
  USING (
    public.is_super_admin()
    OR (organization_id IS NOT NULL AND public.has_org_role(organization_id, ARRAY['owner', 'admin']))
  );

-- Storage buckets & tenant isolation policies
INSERT INTO storage.buckets (id, name, public)
VALUES
  ('knowledge-docs', 'knowledge-docs', false),
  ('voice-audio', 'voice-audio', false),
  ('org-assets', 'org-assets', true)
ON CONFLICT (id) DO NOTHING;

-- Folder convention in storage: <organization_id>/<filename>
DROP POLICY IF EXISTS storage_kb_read ON storage.objects;
CREATE POLICY storage_kb_read ON storage.objects FOR SELECT
  USING (
    bucket_id IN ('knowledge-docs', 'voice-audio')
    AND (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
    AND public.is_org_member(((storage.foldername(name))[1])::uuid)
  );

DROP POLICY IF EXISTS storage_kb_write ON storage.objects;
CREATE POLICY storage_kb_write ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id IN ('knowledge-docs', 'voice-audio', 'org-assets')
    AND (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
    AND public.has_org_role(((storage.foldername(name))[1])::uuid, ARRAY['owner', 'admin', 'manager', 'operator'])
  );

DROP POLICY IF EXISTS storage_kb_delete ON storage.objects;
CREATE POLICY storage_kb_delete ON storage.objects FOR DELETE
  USING (
    bucket_id IN ('knowledge-docs', 'voice-audio', 'org-assets')
    AND (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
    AND public.has_org_role(((storage.foldername(name))[1])::uuid, ARRAY['owner', 'admin', 'manager'])
  );

-- Enable Realtime on live inbox & handoff tables
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.conversations;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.handoff_requests;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END $$;
-- AI Operator 2.0 — Phase 2 Foundation
-- 0007: Seed 5 Subscription Plans, Provisioning RPCs, and Legacy Organization Bootstrap

INSERT INTO public.plans (
  id, code, name, price_uzs, price_usd,
  monthly_messages_limit, monthly_tokens_limit, monthly_voice_minutes_limit,
  max_agents, max_channels, max_knowledge_mb, max_members, features, sort_order, is_active
)
VALUES
  (
    'free', 'free', 'Free', 0, 0,
    300, 250000, 15, 1, 2, 10, 2,
    '[
      {"uz":"1 ta AI xodim (Receptionist)","en":"1 AI employee (Receptionist)","ru":"1 AI-сотрудник (Ресепшн)"},
      {"uz":"1 ta Telegram bot + Web Widget","en":"1 Telegram bot + Web Widget","ru":"1 Telegram-бот + Веб-виджет"},
      {"uz":"300 xabar / oy · 15 daq ovozli qo‘ng‘iroq","en":"300 messages/mo · 15 voice min","ru":"300 сообщений/мес · 15 мин голоса"},
      {"uz":"O‘zbek (12 sheva), rus va ingliz","en":"Uzbek (12 dialects), RU & EN","ru":"Узбекский (12 диалектов), RU и EN"}
    ]'::jsonb,
    1, true
  ),
  (
    'starter', 'starter', 'Starter', 79000, 7,
    2500, 1500000, 60, 2, 3, 50, 5,
    '[
      {"uz":"2 ta AI xodim (Receptionist + Support)","en":"2 AI employees","ru":"2 AI-сотрудника"},
      {"uz":"2 500 xabar / oy · 60 daq ovozli aloqa","en":"2,500 messages/mo · 60 voice min","ru":"2 500 сообщений/мес · 60 мин голоса"},
      {"uz":"PDF/DOCX/URL bilimlar bazasi (RAG)","en":"PDF/DOCX/URL Knowledge Hub (RAG)","ru":"База знаний PDF/DOCX/URL (RAG)"},
      {"uz":"CRM lidlar va buyurtmalar","en":"CRM leads & orders","ru":"CRM лиды и заказы"}
    ]'::jsonb,
    2, true
  ),
  (
    'professional', 'professional', 'Professional', 149000, 12,
    10000, 6000000, 240, 5, 5, 250, 15,
    '[
      {"uz":"5 ta AI xodim + gibrid orkestrator","en":"5 AI employees + Hybrid Orchestrator","ru":"5 AI-сотрудников + Оркестратор"},
      {"uz":"10 000 xabar / oy · 240 daq ovozli AI","en":"10,000 messages/mo · 240 voice min","ru":"10 000 сообщений/мес · 240 мин голоса"},
      {"uz":"Vizual avtomatlashtirish va AI Tools","en":"Workflow automation & AI Tools","ru":"Автоматизация и AI-инструменты"},
      {"uz":"Real vaqt tahlil va jamoaviy rollar","en":"Real-time analytics & team RBAC","ru":"Аналитика и роли команды"}
    ]'::jsonb,
    3, true
  ),
  (
    'business', 'business', 'Business', 399000, 32,
    40000, 25000000, 1000, 15, 12, 1024, 50,
    '[
      {"uz":"15 ta AI xodim (barcha shablonlar + custom)","en":"15 AI employees (all templates)","ru":"15 AI-сотрудников (все шаблоны)"},
      {"uz":"40 000 xabar / oy · 1 000 daq ovozli AI","en":"40,000 messages/mo · 1,000 voice min","ru":"40 000 сообщений/мес · 1 000 мин голоса"},
      {"uz":"Ko‘p provayder (Gemini, OpenAI, Anthropic)","en":"Multi-provider AI routing","ru":"Мульти-провайдер ИИ"},
      {"uz":"Ustuvor yordam va shaxsiy menejer","en":"Priority SLA & dedicated onboarding","ru":"Приоритетная поддержка"}
    ]'::jsonb,
    4, true
  ),
  (
    'enterprise', 'enterprise', 'Enterprise', 1290000, 99,
    250000, 150000000, 5000, 100, 50, 10240, 500,
    '[
      {"uz":"Cheksizga yaqin jamoa va 100 ta AI xodim","en":"Up to 100 AI employees & 500 members","ru":"До 100 AI-сотрудников и 500 участников"},
      {"uz":"250 000+ xabar / oy · 5 000 daq ovoz","en":"250,000+ msgs/mo · 5,000 voice min","ru":"250 000+ сообщений · 5 000 мин голоса"},
      {"uz":"Maxsus xavfsizlik, audit va webhook SLA","en":"Dedicated security, audit & webhook SLA","ru":"Расширенный аудит и SLA"}
    ]'::jsonb,
    5, true
  )
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  price_uzs = EXCLUDED.price_uzs,
  price_usd = EXCLUDED.price_usd,
  monthly_messages_limit = EXCLUDED.monthly_messages_limit,
  monthly_tokens_limit = EXCLUDED.monthly_tokens_limit,
  monthly_voice_minutes_limit = EXCLUDED.monthly_voice_minutes_limit,
  max_agents = EXCLUDED.max_agents,
  max_channels = EXCLUDED.max_channels,
  max_knowledge_mb = EXCLUDED.max_knowledge_mb,
  max_members = EXCLUDED.max_members,
  features = EXCLUDED.features,
  sort_order = EXCLUDED.sort_order,
  is_active = EXCLUDED.is_active;

-- Create organization atomically for authenticated signup / wizard
CREATE OR REPLACE FUNCTION public.create_organization_for_user(
  p_name text,
  p_org_type text DEFAULT 'company',
  p_phone text DEFAULT NULL,
  p_address text DEFAULT NULL,
  p_language text DEFAULT 'uz'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_org_id uuid;
  v_slug text;
  v_kb_id uuid;
  v_agent_id uuid;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  v_slug := lower(regexp_replace(trim(p_name), '[^a-zA-Z0-9]+', '-', 'g'));
  v_slug := trim(both '-' from v_slug);
  IF v_slug = '' THEN v_slug := 'org'; END IF;
  v_slug := v_slug || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);

  INSERT INTO public.organizations (
    name, slug, org_type, primary_language, phone, address, created_by
  )
  VALUES (
    trim(p_name), v_slug, coalesce(nullif(trim(p_org_type), ''), 'company'),
    CASE WHEN p_language IN ('uz','uz_cyrl','ru','en') THEN p_language ELSE 'uz' END,
    p_phone, p_address, v_user_id
  )
  RETURNING id INTO v_org_id;

  INSERT INTO public.organization_members (organization_id, user_id, role, display_name)
  SELECT v_org_id, v_user_id, 'owner', coalesce(u.raw_user_meta_data ->> 'full_name', u.email)
  FROM auth.users u WHERE u.id = v_user_id;

  INSERT INTO public.organization_settings (organization_id, default_language, human_handoff_phone)
  VALUES (v_org_id, CASE WHEN p_language IN ('uz','uz_cyrl','ru','en') THEN p_language ELSE 'uz' END, p_phone);

  INSERT INTO public.subscriptions (organization_id, plan_id, status)
  VALUES (v_org_id, 'free', 'active');

  INSERT INTO public.knowledge_bases (organization_id, name, description, is_default)
  VALUES (v_org_id, 'Asosiy bilimlar bazasi', 'Tashkilotning asosiy xizmatlari va savol-javoblari', true)
  RETURNING id INTO v_kb_id;

  INSERT INTO public.ai_agents (
    organization_id, name, slug, description, role_type, is_orchestrator, is_default, status
  )
  VALUES (
    v_org_id, 'AI Receptionist', 'ai-receptionist',
    'Mijozlarni kutib oluvchi va bilimlar bazasi asosida javob beruvchi asosiy AI xodim',
    'receptionist', true, true, 'active'
  )
  RETURNING id INTO v_agent_id;

  INSERT INTO public.agent_instructions (organization_id, agent_id, system_prompt)
  VALUES (v_org_id, v_agent_id, '');

  INSERT INTO public.agent_permissions (organization_id, agent_id)
  VALUES (v_org_id, v_agent_id);

  INSERT INTO public.knowledge_access (organization_id, agent_id, knowledge_base_id, can_read)
  VALUES (v_org_id, v_agent_id, v_kb_id, true);

  INSERT INTO public.provider_configs (organization_id, provider, is_enabled, default_model)
  VALUES (v_org_id, 'gemini', true, 'gemini-3.1-flash-lite');

  INSERT INTO public.channels (organization_id, channel_type, name, status)
  VALUES
    (v_org_id, 'website_widget', 'Website Chat Widget', 'connected'),
    (v_org_id, 'voice_web', 'Live Voice Call', 'connected');

  INSERT INTO public.audit_logs (organization_id, actor_user_id, actor_type, action, resource_type, resource_id, details)
  VALUES (v_org_id, v_user_id, 'user', 'organization.created', 'organization', v_org_id::text, jsonb_build_object('name', trim(p_name)));

  RETURN v_org_id;
END;
$$;

-- One-time idempotent migration for pre-2.0 auth.users metadata into normalized tables
CREATE OR REPLACE FUNCTION public.bootstrap_legacy_users_to_organizations()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  u record;
  v_org_id uuid;
  v_kb_id uuid;
  v_agent_id uuid;
  v_slug text;
  v_org_name text;
  v_cfg jsonb;
  v_item jsonb;
  v_count integer := 0;
BEGIN
  FOR u IN SELECT id, email, raw_user_meta_data FROM auth.users LOOP
    IF EXISTS (SELECT 1 FROM public.organization_members WHERE user_id = u.id) THEN
      CONTINUE;
    END IF;

    v_cfg := coalesce(u.raw_user_meta_data -> 'operator_config', '{}'::jsonb);
    v_org_name := coalesce(
      nullif(trim(v_cfg ->> 'organizationName'), ''),
      nullif(trim(u.raw_user_meta_data ->> 'organization_name'), ''),
      split_part(coalesce(u.email, 'organization'), '@', 1)
    );

    v_slug := lower(regexp_replace(v_org_name, '[^a-zA-Z0-9]+', '-', 'g'));
    v_slug := trim(both '-' from v_slug);
    IF v_slug = '' THEN v_slug := 'org'; END IF;
    v_slug := v_slug || '-' || substr(replace(u.id::text, '-', ''), 1, 6);

    INSERT INTO public.organizations (
      name, slug, org_type, phone, address, onboarding_completed, onboarding_step, created_by
    )
    VALUES (
      v_org_name,
      v_slug,
      coalesce(nullif(trim(u.raw_user_meta_data ->> 'organization_type'), ''), 'company'),
      nullif(trim(coalesce(v_cfg ->> 'humanContact', u.raw_user_meta_data ->> 'phone')), ''),
      nullif(trim(u.raw_user_meta_data ->> 'address'), ''),
      true,
      8,
      u.id
    )
    RETURNING id INTO v_org_id;

    INSERT INTO public.organization_members (organization_id, user_id, role, display_name)
    VALUES (v_org_id, u.id, 'owner', coalesce(u.raw_user_meta_data ->> 'full_name', u.email));

    INSERT INTO public.organization_settings (
      organization_id, working_hours, welcome_message, fallback_message, human_handoff_phone
    )
    VALUES (
      v_org_id,
      coalesce(nullif(trim(v_cfg ->> 'workingHours'), ''), '09:00 - 18:00'),
      coalesce(v_cfg ->> 'welcomeMessage', ''),
      coalesce(nullif(trim(v_cfg ->> 'fallbackMessage'), ''), 'Iltimos, aniq ma''lumot uchun operatorimiz bilan bog''laning.'),
      nullif(trim(coalesce(v_cfg ->> 'humanContact', u.raw_user_meta_data ->> 'phone')), '')
    );

    INSERT INTO public.subscriptions (organization_id, plan_id, status)
    VALUES (v_org_id, 'free', 'active');

    INSERT INTO public.knowledge_bases (organization_id, name, is_default)
    VALUES (v_org_id, 'Asosiy bilimlar bazasi', true)
    RETURNING id INTO v_kb_id;

    IF jsonb_typeof(u.raw_user_meta_data -> 'knowledge_items') = 'array' THEN
      FOR v_item IN SELECT * FROM jsonb_array_elements(u.raw_user_meta_data -> 'knowledge_items') LOOP
        IF coalesce(trim(v_item ->> 'title'), '') <> '' AND coalesce(trim(v_item ->> 'content'), '') <> '' THEN
          INSERT INTO public.knowledge_sources (
            organization_id, knowledge_base_id, title, source_type, raw_content, status, chunk_count
          )
          VALUES (
            v_org_id, v_kb_id, trim(v_item ->> 'title'), 'manual', trim(v_item ->> 'content'), 'ready', 1
          );
          INSERT INTO public.knowledge_chunks (
            organization_id, knowledge_base_id, source_id, chunk_index, title, content, token_count
          )
          SELECT
            v_org_id, v_kb_id, ks.id, 0, ks.title, ks.raw_content, greatest(1, length(ks.raw_content) / 4)
          FROM public.knowledge_sources ks
          WHERE ks.organization_id = v_org_id AND ks.title = trim(v_item ->> 'title')
          ORDER BY ks.created_at DESC LIMIT 1;
        END IF;
      END LOOP;
    END IF;

    INSERT INTO public.ai_agents (
      organization_id, name, slug, role_type, personality, is_orchestrator, is_default, status
    )
    VALUES (
      v_org_id,
      coalesce(nullif(trim(v_cfg ->> 'operatorName'), ''), 'AI Operator'),
      'ai-operator',
      'receptionist',
      coalesce(nullif(trim(v_cfg ->> 'style'), ''), 'friendly'),
      true,
      true,
      'active'
    )
    RETURNING id INTO v_agent_id;

    INSERT INTO public.agent_instructions (organization_id, agent_id, system_prompt)
    VALUES (v_org_id, v_agent_id, coalesce(v_cfg ->> 'instructions', ''));

    INSERT INTO public.agent_permissions (organization_id, agent_id)
    VALUES (v_org_id, v_agent_id);

    INSERT INTO public.knowledge_access (organization_id, agent_id, knowledge_base_id, can_read)
    VALUES (v_org_id, v_agent_id, v_kb_id, true);

    INSERT INTO public.provider_configs (organization_id, provider, is_enabled, default_model)
    VALUES (v_org_id, 'gemini', true, 'gemini-3.1-flash-lite');

    INSERT INTO public.channels (organization_id, channel_type, name, status)
    VALUES
      (v_org_id, 'website_widget', 'Website Chat Widget', 'connected'),
      (v_org_id, 'voice_web', 'Live Voice Call', 'connected');

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;

SELECT public.bootstrap_legacy_users_to_organizations();
