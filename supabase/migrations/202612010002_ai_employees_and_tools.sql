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
