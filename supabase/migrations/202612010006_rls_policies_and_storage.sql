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
