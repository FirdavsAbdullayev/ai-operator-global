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
