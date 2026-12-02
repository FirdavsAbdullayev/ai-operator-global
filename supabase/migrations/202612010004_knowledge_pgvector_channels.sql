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
