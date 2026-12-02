import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { cleanEnv } from "./integrations.server";
import { AGENT_TEMPLATES, TOOL_DEFINITIONS } from "./agent-templates";
import { saasPlanCatalog } from "./operator-plans";
import type {
  AgentExecutionRecord,
  AgentToolRecord,
  AiAgentRecord,
  AnalyticsSnapshot,
  AppointmentRecord,
  AuditLogRecord,
  AutomationExecutionRecord,
  AutomationNodeDraft,
  AutomationWorkflowRecord,
  BillingSnapshot,
  ChannelRecord,
  ConversationRecord,
  CustomerRecord,
  DatabaseSchemaStatus,
  ErrorLogRecord,
  HandoffRequestRecord,
  InvitationRecord,
  JsonObject,
  KnowledgeBaseRecord,
  KnowledgeSourceRecord,
  LeadRecord,
  MessageRecord,
  OrderRecord,
  OrganizationMemberRecord,
  OrganizationMembership,
  OrganizationRecord,
  OrganizationSettingsRecord,
  OrgRole,
  PlanRecord,
  ProductCatalogRecord,
  ToolName,
  UsageSummary,
  WorkspaceBootstrapData,
} from "./saas-types";

// Untyped service-role client so we can access all 46 Phase-2 SQL tables
// without editing the generated src/integrations/supabase/types.ts file.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnySupabase = SupabaseClient<any, "public", any>;

let _rawAdmin: AnySupabase | null = null;
let _schemaCache: { at: number; status: DatabaseSchemaStatus } | null = null;
const SCHEMA_CACHE_TTL_MS = 15_000;

const CORE_TABLES = [
  "organizations",
  "organization_members",
  "plans",
  "ai_agents",
  "agent_tools",
  "customers",
  "conversations",
  "messages",
  "knowledge_bases",
  "knowledge_sources",
  "knowledge_chunks",
  "channels",
  "leads",
  "orders",
  "appointments",
  "automation_workflows",
  "subscriptions",
  "usage_records",
  "audit_logs",
] as const;

export const ROLE_RANK: Record<OrgRole, number> = {
  viewer: 1,
  operator: 2,
  manager: 3,
  admin: 4,
  owner: 5,
};

export function roleAtLeast(role: OrgRole, minimum: OrgRole): boolean {
  return (ROLE_RANK[role] ?? 0) >= (ROLE_RANK[minimum] ?? 99);
}

function isNewSupabaseApiKey(value: string): boolean {
  return value.startsWith("sb_publishable_") || value.startsWith("sb_secret_");
}

function createSupabaseFetch(supabaseKey: string): typeof fetch {
  return (input, init) => {
    const headers = new Headers(
      typeof Request !== "undefined" && input instanceof Request ? input.headers : undefined,
    );
    if (init?.headers) {
      new Headers(init.headers).forEach((value, key) => headers.set(key, value));
    }
    if (
      isNewSupabaseApiKey(supabaseKey) &&
      headers.get("Authorization") === `Bearer ${supabaseKey}`
    ) {
      headers.delete("Authorization");
    }
    headers.set("apikey", supabaseKey);
    return fetch(input, { ...init, headers });
  };
}

export function getRawAdminSupabase(): AnySupabase | null {
  const url = cleanEnv(process.env["SUPABASE_URL"]);
  const key = cleanEnv(process.env["SUPABASE_SERVICE_ROLE_KEY"]);
  if (!url || !key) return null;
  if (!_rawAdmin) {
    _rawAdmin = createClient(url, key, {
      global: { fetch: createSupabaseFetch(key) },
      auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
    });
  }
  return _rawAdmin;
}

export function invalidateSchemaCache(): void {
  _schemaCache = null;
}

export async function checkDatabaseSchemaStatus(force = false): Promise<DatabaseSchemaStatus> {
  if (!force && _schemaCache && Date.now() - _schemaCache.at < SCHEMA_CACHE_TTL_MS) {
    return _schemaCache.status;
  }

  const projectId = cleanEnv(process.env["SUPABASE_PROJECT_ID"]) || null;
  const admin = getRawAdminSupabase();
  if (!admin) {
    const status: DatabaseSchemaStatus = {
      ready: false,
      checkedAt: new Date().toISOString(),
      projectId,
      appliedTables: [],
      missingTables: [...CORE_TABLES],
      message: "SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is missing.",
    };
    _schemaCache = { at: Date.now(), status };
    return status;
  }

  const appliedTables: string[] = [];
  const missingTables: string[] = [];

  await Promise.all(
    CORE_TABLES.map(async (table) => {
      try {
        const { error } = await admin.from(table).select("id").limit(1);
        if (!error) {
          appliedTables.push(table);
        } else {
          missingTables.push(table);
        }
      } catch {
        missingTables.push(table);
      }
    }),
  );

  const ready = missingTables.length === 0;
  const status: DatabaseSchemaStatus = {
    ready,
    checkedAt: new Date().toISOString(),
    projectId,
    appliedTables: appliedTables.sort(),
    missingTables: missingTables.sort(),
    message: ready
      ? null
      : `Database migrations not yet applied (${missingTables.length} tables missing). Apply supabase/ALL_IN_ONE_MIGRATION.sql in Supabase SQL Editor.`,
  };

  _schemaCache = { at: Date.now(), status };
  return status;
}

export async function isSuperAdminUser(userId: string, email?: string | null): Promise<boolean> {
  const admin = getRawAdminSupabase();
  const envEmails = cleanEnv(process.env["SUPER_ADMIN_EMAILS"])
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

  if (email && envEmails.includes(email.trim().toLowerCase())) {
    if (admin) {
      const schema = await checkDatabaseSchemaStatus();
      if (schema.ready) {
        await admin
          .from("super_admins")
          .upsert({ user_id: userId, email: email.trim().toLowerCase() }, { onConflict: "user_id" })
          .then(undefined, () => {});
      }
    }
    return true;
  }

  if (!admin) return false;
  const schema = await checkDatabaseSchemaStatus();
  if (!schema.ready) return false;

  const { data } = await admin
    .from("super_admins")
    .select("user_id")
    .eq("user_id", userId)
    .maybeSingle();

  return Boolean(data);
}

export async function assertOrgAccess(
  userId: string,
  organizationId: string,
  minimumRole: OrgRole = "viewer",
): Promise<{ role: OrgRole }> {
  const admin = getRawAdminSupabase();
  if (!admin) throw new Error("Database service unavailable.");

  const { data: member } = await admin
    .from("organization_members")
    .select("role, status")
    .eq("organization_id", organizationId)
    .eq("user_id", userId)
    .eq("status", "active")
    .maybeSingle();

  if (!member) {
    const { data: superRow } = await admin
      .from("super_admins")
      .select("user_id")
      .eq("user_id", userId)
      .maybeSingle();
    if (superRow) {
      return { role: "owner" };
    }
    throw new Error("Forbidden: You do not belong to this organization.");
  }

  const role = member.role as OrgRole;
  if (!roleAtLeast(role, minimumRole)) {
    throw new Error(`Forbidden: Requires at least '${minimumRole}' role.`);
  }
  return { role };
}

export async function writeAuditLog(params: {
  organizationId?: string | null;
  actorUserId?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  details?: Record<string, unknown>;
}): Promise<void> {
  const admin = getRawAdminSupabase();
  if (!admin) return;
  const schema = await checkDatabaseSchemaStatus();
  if (!schema.ready) return;
  await admin
    .from("audit_logs")
    .insert({
      organization_id: params.organizationId ?? null,
      actor_user_id: params.actorUserId ?? null,
      action: params.action,
      resource_type: params.resourceType,
      resource_id: params.resourceId ?? null,
      details: params.details ?? {},
    })
    .then(undefined, () => {});
}

export async function writeErrorLog(params: {
  organizationId?: string | null;
  source: string;
  severity?: "info" | "warning" | "error" | "critical";
  message: string;
  context?: Record<string, unknown>;
}): Promise<void> {
  const admin = getRawAdminSupabase();
  if (!admin) return;
  const schema = await checkDatabaseSchemaStatus();
  if (!schema.ready) return;
  await admin
    .from("error_logs")
    .insert({
      organization_id: params.organizationId ?? null,
      source: params.source,
      severity: params.severity ?? "error",
      message: params.message.slice(0, 2000),
      context: params.context ?? {},
    })
    .then(undefined, () => {});
}

function slugifyOrg(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 42);
  return `${base || "org"}-${randomBytes(3).toString("hex")}`;
}

async function seedDefaultOrganizationEntities(params: {
  admin: AnySupabase;
  organizationId: string;
  userId: string;
  orgName: string;
  phone: string | null;
  workingHours: string | null;
  operatorConfig?: Record<string, unknown> | null;
  knowledgeItems?: Array<{ title: string; content: string }>;
  telegramBotUsername?: string | null;
}): Promise<void> {
  const { admin, organizationId, userId, orgName, operatorConfig, knowledgeItems } = params;

  // Settings
  await admin
    .from("organization_settings")
    .upsert(
      {
        organization_id: organizationId,
        default_ai_provider: "gemini",
        default_ai_model: "gemini-3.1-flash-lite",
        allow_agent_collaboration: true,
        max_delegation_depth: 3,
        handoff_auto_pause_ai: true,
        human_escalation_contact:
          (typeof operatorConfig?.["humanContact"] === "string"
            ? operatorConfig["humanContact"]
            : params.phone) || null,
        widget_primary_color: "#22c55e",
        widget_welcome_title: `${orgName} AI Support`,
      },
      { onConflict: "organization_id" },
    )
    .then(undefined, () => {});

  // Free subscription if missing
  const { data: freePlan } = await admin
    .from("plans")
    .select("id")
    .eq("slug", "free")
    .maybeSingle();

  if (freePlan?.id) {
    await admin
      .from("subscriptions")
      .upsert(
        {
          organization_id: organizationId,
          plan_id: freePlan.id,
          status: "active",
          payment_provider: "manual",
        },
        { onConflict: "organization_id" },
      )
      .then(undefined, () => {});
  }

  // Default Knowledge Base
  const { data: existingKb } = await admin
    .from("knowledge_bases")
    .select("id")
    .eq("organization_id", organizationId)
    .limit(1)
    .maybeSingle();

  let kbId: string | null = existingKb?.id ?? null;
  if (!kbId) {
    const { data: newKb } = await admin
      .from("knowledge_bases")
      .insert({
        organization_id: organizationId,
        name: "Asosiy bilimlar bazasi",
        description: `${orgName} uchun asosiy hujjatlar va savol-javoblar`,
        is_default: true,
      })
      .select("id")
      .single();
    kbId = newKb?.id ?? null;
  }

  // Migrate legacy knowledge_items if any
  if (kbId && Array.isArray(knowledgeItems) && knowledgeItems.length > 0) {
    const { data: existingSources } = await admin
      .from("knowledge_sources")
      .select("id")
      .eq("organization_id", organizationId)
      .limit(1);

    if (!existingSources || existingSources.length === 0) {
      for (const item of knowledgeItems) {
        if (!item.title || !item.content) continue;
        await admin
          .from("knowledge_sources")
          .insert({
            organization_id: organizationId,
            knowledge_base_id: kbId,
            title: item.title.slice(0, 200),
            source_type: "manual",
            raw_content: item.content.slice(0, 12000),
            embedding_status: "pending",
            created_by: userId,
          })
          .then(undefined, () => {});
      }
    }
  }

  // Default AI Receptionist employee if no agents yet
  const { data: existingAgents } = await admin
    .from("ai_agents")
    .select("id")
    .eq("organization_id", organizationId)
    .limit(1);

  if (!existingAgents || existingAgents.length === 0) {
    const template = AGENT_TEMPLATES[0]!;
    const opName =
      typeof operatorConfig?.["operatorName"] === "string" && operatorConfig["operatorName"].trim()
        ? operatorConfig["operatorName"].trim()
        : "AI Operator";
    const style = operatorConfig?.["style"] === "friendly" ? "friendly" : "formal";
    const instructions = [
      template.systemInstructions,
      typeof operatorConfig?.["instructions"] === "string" ? operatorConfig["instructions"] : "",
    ]
      .filter(Boolean)
      .join("\n\n");

    const { data: newAgent } = await admin
      .from("ai_agents")
      .insert({
        organization_id: organizationId,
        name: opName,
        slug: "primary-operator",
        description: template.description.uz,
        template_type: "receptionist",
        job_role: template.jobRole.uz,
        personality: template.personality,
        communication_style: style,
        system_instructions: instructions,
        languages: ["uz", "ru", "en"],
        default_language: "uz",
        ai_provider: "gemini",
        ai_model: "gemini-3.1-flash-lite",
        voice_name: template.defaultVoice,
        voice_enabled: true,
        fallback_behavior:
          (typeof operatorConfig?.["fallbackMessage"] === "string" &&
            operatorConfig["fallbackMessage"].trim()) ||
          "Aniq ma’lumot uchun jonli operator bilan bog‘lanishingiz mumkin.",
        is_orchestrator_default: true,
        status: "active",
        created_by: userId,
      })
      .select("id")
      .single();

    if (newAgent?.id) {
      if (kbId) {
        await admin
          .from("knowledge_access")
          .upsert(
            {
              organization_id: organizationId,
              agent_id: newAgent.id,
              knowledge_base_id: kbId,
              can_read: true,
            },
            { onConflict: "agent_id,knowledge_base_id" },
          )
          .then(undefined, () => {});
      }

      for (const toolName of template.recommendedTools) {
        const def = TOOL_DEFINITIONS.find((d) => d.name === toolName);
        if (!def) continue;
        await admin
          .from("agent_tools")
          .upsert(
            {
              organization_id: organizationId,
              agent_id: newAgent.id,
              tool_name: def.name,
              description: def.description,
              is_enabled: true,
              requires_confirmation: def.defaultRequiresConfirmation,
            },
            { onConflict: "agent_id,tool_name" },
          )
          .then(undefined, () => {});
      }
    }
  }

  // Telegram channel record if bot username is present
  const cleanHandle = params.telegramBotUsername?.trim().replace(/^@/, "");
  if (cleanHandle) {
    const { data: existingChannel } = await admin
      .from("channels")
      .select("id")
      .eq("organization_id", organizationId)
      .eq("channel_type", "telegram")
      .limit(1);
    if (!existingChannel || existingChannel.length === 0) {
      await admin
        .from("channels")
        .insert({
          organization_id: organizationId,
          channel_type: "telegram",
          display_name: `@${cleanHandle}`,
          external_handle: cleanHandle,
          status: "connected",
          config: { voice_reply_mode: "voice_only" },
        })
        .then(undefined, () => {});
    }
  }
}

export async function getUserMemberships(
  userId: string,
  userEmail?: string | null,
  userMetadata?: Record<string, unknown>,
): Promise<OrganizationMembership[]> {
  const admin = getRawAdminSupabase();
  if (!admin) return [];

  const schema = await checkDatabaseSchemaStatus();
  if (!schema.ready) return [];

  let { data: memberRows } = await admin
    .from("organization_members")
    .select("organization_id, role, status")
    .eq("user_id", userId)
    .eq("status", "active");

  // Automatic seamless migration for pre-2.0 users with metadata
  if (!memberRows || memberRows.length === 0) {
    const meta = userMetadata ?? {};
    const orgName =
      (typeof meta["organization_name"] === "string" && meta["organization_name"].trim()) ||
      (typeof meta["full_name"] === "string" && `${meta["full_name"].trim()} Workspace`) ||
      (userEmail ? userEmail.split("@")[0] : "My Organization") ||
      "My Organization";
    const orgType =
      typeof meta["organization_type"] === "string" && meta["organization_type"].trim()
        ? meta["organization_type"].trim()
        : "company";
    const phone = typeof meta["phone"] === "string" ? meta["phone"].trim() : null;
    const address = typeof meta["address"] === "string" ? meta["address"].trim() : null;
    const rawCfg =
      meta["operator_config"] && typeof meta["operator_config"] === "object"
        ? (meta["operator_config"] as Record<string, unknown>)
        : null;
    const workingHours =
      typeof rawCfg?.["workingHours"] === "string"
        ? rawCfg["workingHours"].trim()
        : "09:00 – 18:00";

    const rawKnowledge = Array.isArray(meta["knowledge_items"])
      ? (meta["knowledge_items"] as Array<{ title: string; content: string }>)
      : [];

    const tgBotUsername =
      (typeof meta["telegram_bot_username"] === "string" && meta["telegram_bot_username"]) ||
      (typeof rawCfg?.["telegramBotUsername"] === "string"
        ? (rawCfg["telegramBotUsername"] as string)
        : null);

    const { data: createdOrg, error: orgErr } = await admin
      .from("organizations")
      .insert({
        name: orgName,
        slug: slugifyOrg(orgName),
        organization_type: orgType,
        phone,
        email: userEmail ?? null,
        address,
        working_hours: workingHours,
        onboarding_step: rawKnowledge.length > 0 ? 4 : 1,
        onboarding_completed: rawKnowledge.length > 0,
        created_by: userId,
      })
      .select("*")
      .single();

    if (!orgErr && createdOrg) {
      await admin.from("organization_members").insert({
        organization_id: createdOrg.id,
        user_id: userId,
        email: userEmail ?? null,
        full_name: typeof meta["full_name"] === "string" ? meta["full_name"] : null,
        role: "owner",
        status: "active",
      });

      await seedDefaultOrganizationEntities({
        admin,
        organizationId: createdOrg.id,
        userId,
        orgName,
        phone,
        workingHours,
        operatorConfig: rawCfg,
        knowledgeItems: rawKnowledge,
        telegramBotUsername: tgBotUsername,
      });

      memberRows = [{ organization_id: createdOrg.id, role: "owner", status: "active" }];
    }
  }

  if (!memberRows || memberRows.length === 0) return [];

  const orgIds = memberRows.map((m) => m.organization_id as string);
  const [{ data: orgs }, { data: settingsRows }, { data: subRows }] = await Promise.all([
    admin.from("organizations").select("*").in("id", orgIds),
    admin.from("organization_settings").select("*").in("organization_id", orgIds),
    admin.from("subscriptions").select("*, plans(*)").in("organization_id", orgIds),
  ]);

  const orgMap = new Map((orgs ?? []).map((o) => [o.id as string, o as OrganizationRecord]));
  const settingsMap = new Map(
    (settingsRows ?? []).map((s) => [s.organization_id as string, s as OrganizationSettingsRecord]),
  );
  const subMap = new Map(
    (subRows ?? []).map((s) => [
      s.organization_id as string,
      {
        id: s.id as string,
        status: s.status as string,
        plan: (s.plans as PlanRecord | null) ?? null,
        current_period_start: s.current_period_start as string,
        current_period_end: s.current_period_end as string,
      },
    ]),
  );

  return memberRows
    .map((m) => {
      const organization = orgMap.get(m.organization_id as string);
      if (!organization) return null;
      return {
        organization,
        role: m.role as OrgRole,
        settings: settingsMap.get(organization.id) ?? null,
        subscription: subMap.get(organization.id) ?? null,
      } satisfies OrganizationMembership;
    })
    .filter((v): v is OrganizationMembership => v !== null);
}

export async function getWorkspaceBootstrap(
  userId: string,
  userEmail?: string | null,
  preferredOrgId?: string | null,
  userMetadata?: Record<string, unknown>,
): Promise<WorkspaceBootstrapData> {
  const schema = await checkDatabaseSchemaStatus();
  const isSuperAdmin = await isSuperAdminUser(userId, userEmail);

  if (!schema.ready) {
    return {
      schema,
      user: {
        id: userId,
        email: userEmail ?? null,
        fullName:
          typeof userMetadata?.["full_name"] === "string"
            ? (userMetadata["full_name"] as string)
            : null,
      },
      isSuperAdmin,
      memberships: [],
      activeOrganizationId: null,
      activeRole: null,
    };
  }

  const memberships = await getUserMemberships(userId, userEmail, userMetadata);
  const active =
    (preferredOrgId && memberships.find((m) => m.organization.id === preferredOrgId)) ||
    memberships[0] ||
    null;

  return {
    schema,
    user: {
      id: userId,
      email: userEmail ?? null,
      fullName:
        typeof userMetadata?.["full_name"] === "string"
          ? (userMetadata["full_name"] as string)
          : null,
    },
    isSuperAdmin,
    memberships,
    activeOrganizationId: active?.organization.id ?? null,
    activeRole: active?.role ?? null,
  };
}

export async function createNewOrganization(params: {
  userId: string;
  userEmail?: string | null;
  userName?: string | null;
  name: string;
  organizationType?: string;
  phone?: string;
  address?: string;
  defaultLanguage?: "uz" | "ru" | "en";
}): Promise<OrganizationRecord> {
  const admin = getRawAdminSupabase();
  if (!admin) throw new Error("Supabase not configured.");

  const { data: org, error } = await admin
    .from("organizations")
    .insert({
      name: params.name.trim(),
      slug: slugifyOrg(params.name),
      organization_type: params.organizationType || "company",
      phone: params.phone?.trim() || null,
      email: params.userEmail ?? null,
      address: params.address?.trim() || null,
      default_language: params.defaultLanguage ?? "uz",
      working_hours: "09:00 – 18:00",
      onboarding_step: 1,
      created_by: params.userId,
    })
    .select("*")
    .single();

  if (error || !org) throw new Error(error?.message || "Failed to create organization.");

  await admin.from("organization_members").insert({
    organization_id: org.id,
    user_id: params.userId,
    email: params.userEmail ?? null,
    full_name: params.userName ?? null,
    role: "owner",
    status: "active",
  });

  await seedDefaultOrganizationEntities({
    admin,
    organizationId: org.id,
    userId: params.userId,
    orgName: org.name,
    phone: org.phone,
    workingHours: org.working_hours,
  });

  await writeAuditLog({
    organizationId: org.id,
    actorUserId: params.userId,
    action: "organization.created",
    resourceType: "organization",
    resourceId: org.id,
    details: { name: org.name },
  });

  return org as OrganizationRecord;
}

export async function updateOrganizationProfile(
  userId: string,
  organizationId: string,
  patch: {
    name?: string | undefined;
    organization_type?: string | undefined;
    industry?: string | null | undefined;
    phone?: string | null | undefined;
    email?: string | null | undefined;
    website?: string | null | undefined;
    address?: string | null | undefined;
    timezone?: string | undefined;
    default_language?: "uz" | "ru" | "en" | undefined;
    working_hours?: string | null | undefined;
    currency?: "UZS" | "USD" | undefined;
    onboarding_step?: number | undefined;
    onboarding_completed?: boolean | undefined;
  },
  settingsPatch?: {
    default_ai_provider?: "gemini" | "openai" | "anthropic" | undefined;
    default_ai_model?: string | undefined;
    allow_agent_collaboration?: boolean | undefined;
    max_delegation_depth?: number | undefined;
    handoff_auto_pause_ai?: boolean | undefined;
    human_escalation_contact?: string | null | undefined;
    widget_primary_color?: string | undefined;
    widget_welcome_title?: string | null | undefined;
  },
): Promise<{ organization: OrganizationRecord; settings: OrganizationSettingsRecord | null }> {
  await assertOrgAccess(userId, organizationId, "admin");
  const admin = getRawAdminSupabase();
  if (!admin) throw new Error("Database not configured.");

  let org: OrganizationRecord | null = null;
  if (Object.keys(patch).length > 0) {
    const { data, error } = await admin
      .from("organizations")
      .update(patch)
      .eq("id", organizationId)
      .select("*")
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to update organization.");
    org = data as OrganizationRecord;
  } else {
    const { data } = await admin
      .from("organizations")
      .select("*")
      .eq("id", organizationId)
      .single();
    org = data as OrganizationRecord;
  }

  let settings: OrganizationSettingsRecord | null = null;
  if (settingsPatch && Object.keys(settingsPatch).length > 0) {
    const { data } = await admin
      .from("organization_settings")
      .upsert(
        { organization_id: organizationId, ...settingsPatch },
        { onConflict: "organization_id" },
      )
      .select("*")
      .single();
    settings = (data as OrganizationSettingsRecord) ?? null;
  } else {
    const { data } = await admin
      .from("organization_settings")
      .select("*")
      .eq("organization_id", organizationId)
      .maybeSingle();
    settings = (data as OrganizationSettingsRecord) ?? null;
  }

  await writeAuditLog({
    organizationId,
    actorUserId: userId,
    action: "organization.updated",
    resourceType: "organization",
    resourceId: organizationId,
    details: { patch, settingsPatch },
  });

  return { organization: org, settings };
}

// ============================================================
// Team & Invitations
// ============================================================

export async function listOrganizationTeam(
  userId: string,
  organizationId: string,
): Promise<{
  members: OrganizationMemberRecord[];
  invitations: InvitationRecord[];
}> {
  await assertOrgAccess(userId, organizationId, "viewer");
  const admin = getRawAdminSupabase()!;
  const [{ data: members }, { data: invitations }] = await Promise.all([
    admin
      .from("organization_members")
      .select("*")
      .eq("organization_id", organizationId)
      .neq("status", "removed")
      .order("joined_at", { ascending: true }),
    admin
      .from("invitations")
      .select("*")
      .eq("organization_id", organizationId)
      .order("created_at", { ascending: false })
      .limit(50),
  ]);
  return {
    members: (members ?? []) as OrganizationMemberRecord[],
    invitations: (invitations ?? []) as InvitationRecord[],
  };
}

export async function createInvitation(
  userId: string,
  organizationId: string,
  email: string,
  role: OrgRole,
): Promise<InvitationRecord> {
  await assertOrgAccess(userId, organizationId, "admin");
  const admin = getRawAdminSupabase()!;

  const token = randomBytes(20).toString("hex");
  const expiresAt = new Date(Date.now() + 7 * 86400_000).toISOString();

  const { data, error } = await admin
    .from("invitations")
    .insert({
      organization_id: organizationId,
      email: email.trim().toLowerCase(),
      role: role === "owner" ? "admin" : role,
      token,
      invited_by: userId,
      status: "pending",
      expires_at: expiresAt,
    })
    .select("*")
    .single();

  if (error || !data) throw new Error(error?.message || "Failed to create invitation.");

  await writeAuditLog({
    organizationId,
    actorUserId: userId,
    action: "invitation.created",
    resourceType: "invitation",
    resourceId: data.id,
    details: { email: email.trim().toLowerCase(), role },
  });

  return data as InvitationRecord;
}

export async function acceptInvitationByToken(
  userId: string,
  userEmail: string | null | undefined,
  token: string,
): Promise<{ organizationId: string; role: OrgRole }> {
  const admin = getRawAdminSupabase();
  if (!admin) throw new Error("Database not configured.");

  const { data: inv } = await admin
    .from("invitations")
    .select("*")
    .eq("token", token.trim())
    .eq("status", "pending")
    .maybeSingle();

  if (!inv) throw new Error("Invitation not found or already used.");
  if (new Date(inv.expires_at as string).getTime() < Date.now()) {
    await admin.from("invitations").update({ status: "expired" }).eq("id", inv.id);
    throw new Error("Invitation has expired.");
  }
  if (
    userEmail &&
    inv.email &&
    userEmail.trim().toLowerCase() !== String(inv.email).toLowerCase()
  ) {
    throw new Error("Invitation email does not match your signed-in account.");
  }

  await admin.from("organization_members").upsert(
    {
      organization_id: inv.organization_id,
      user_id: userId,
      email: userEmail ?? inv.email,
      role: inv.role,
      status: "active",
      invited_by: inv.invited_by,
    },
    { onConflict: "organization_id,user_id" },
  );

  await admin
    .from("invitations")
    .update({ status: "accepted", accepted_at: new Date().toISOString() })
    .eq("id", inv.id);

  return { organizationId: inv.organization_id as string, role: inv.role as OrgRole };
}

export async function updateMemberRole(
  userId: string,
  organizationId: string,
  memberId: string,
  role: OrgRole,
): Promise<void> {
  await assertOrgAccess(userId, organizationId, "admin");
  const admin = getRawAdminSupabase()!;
  await admin
    .from("organization_members")
    .update({ role })
    .eq("id", memberId)
    .eq("organization_id", organizationId);
  await writeAuditLog({
    organizationId,
    actorUserId: userId,
    action: "member.role_updated",
    resourceType: "organization_member",
    resourceId: memberId,
    details: { role },
  });
}

export async function revokeInvitation(
  userId: string,
  organizationId: string,
  invitationId: string,
): Promise<void> {
  await assertOrgAccess(userId, organizationId, "admin");
  const admin = getRawAdminSupabase()!;
  await admin
    .from("invitations")
    .update({ status: "revoked" })
    .eq("id", invitationId)
    .eq("organization_id", organizationId);
}

// ============================================================
// AI Employees, Tools & Knowledge Access
// ============================================================

export async function listAiAgents(
  userId: string,
  organizationId: string,
): Promise<AiAgentRecord[]> {
  await assertOrgAccess(userId, organizationId, "viewer");
  const admin = getRawAdminSupabase()!;
  const [{ data: agents }, { data: tools }, { data: kbAccess }] = await Promise.all([
    admin
      .from("ai_agents")
      .select("*")
      .eq("organization_id", organizationId)
      .neq("status", "archived")
      .order("is_orchestrator_default", { ascending: false })
      .order("created_at", { ascending: true }),
    admin.from("agent_tools").select("*").eq("organization_id", organizationId),
    admin.from("knowledge_access").select("*").eq("organization_id", organizationId),
  ]);

  const toolsByAgent = new Map<string, AgentToolRecord[]>();
  for (const t of tools ?? []) {
    const aid = t.agent_id as string;
    toolsByAgent.set(aid, [...(toolsByAgent.get(aid) ?? []), t as AgentToolRecord]);
  }

  const kbByAgent = new Map<string, string[]>();
  for (const ka of kbAccess ?? []) {
    if (!ka.can_read) continue;
    const aid = ka.agent_id as string;
    kbByAgent.set(aid, [...(kbByAgent.get(aid) ?? []), ka.knowledge_base_id as string]);
  }

  return (agents ?? []).map((a) => ({
    ...(a as AiAgentRecord),
    tools: toolsByAgent.get(a.id as string) ?? [],
    knowledge_base_ids: kbByAgent.get(a.id as string) ?? [],
  }));
}

export async function upsertAiAgent(
  userId: string,
  organizationId: string,
  input: {
    id?: string | undefined;
    name: string;
    description?: string | null | undefined;
    template_type: AiAgentRecord["template_type"];
    job_role: string;
    personality?: string | undefined;
    communication_style?: AiAgentRecord["communication_style"] | undefined;
    system_instructions: string;
    languages?: string[] | undefined;
    default_language?: "uz" | "ru" | "en" | undefined;
    ai_provider?: AiAgentRecord["ai_provider"] | undefined;
    ai_model?: string | undefined;
    voice_name?: AiAgentRecord["voice_name"] | undefined;
    voice_enabled?: boolean | undefined;
    fallback_behavior?: string | undefined;
    is_orchestrator_default?: boolean | undefined;
    status?: AiAgentRecord["status"] | undefined;
    enabled_tools?: ToolName[] | undefined;
    confirmation_tools?: ToolName[] | undefined;
    knowledge_base_ids?: string[] | undefined;
  },
): Promise<AiAgentRecord> {
  await assertOrgAccess(userId, organizationId, "manager");
  const admin = getRawAdminSupabase()!;

  if (!input.id) {
    // Enforce subscription max_agents limit
    const [{ count }, { data: sub }] = await Promise.all([
      admin
        .from("ai_agents")
        .select("id", { count: "exact", head: true })
        .eq("organization_id", organizationId)
        .neq("status", "archived"),
      admin
        .from("subscriptions")
        .select("plans(max_agents)")
        .eq("organization_id", organizationId)
        .maybeSingle(),
    ]);
    const maxAgents = (sub?.plans as { max_agents?: number } | null)?.max_agents ?? 1;
    if ((count ?? 0) >= maxAgents) {
      throw new Error(
        `Plan limit reached: your current plan allows up to ${maxAgents} AI employee(s). Upgrade your plan to add more.`,
      );
    }
  }

  if (input.is_orchestrator_default) {
    await admin
      .from("ai_agents")
      .update({ is_orchestrator_default: false })
      .eq("organization_id", organizationId);
  }

  const slug = `${
    input.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 32) || "agent"
  }-${randomBytes(2).toString("hex")}`;

  const payload = {
    organization_id: organizationId,
    name: input.name.trim(),
    description: input.description ?? null,
    template_type: input.template_type,
    job_role: input.job_role.trim(),
    personality: input.personality ?? "",
    communication_style: input.communication_style ?? "friendly",
    system_instructions: input.system_instructions,
    languages: input.languages ?? ["uz", "ru", "en"],
    default_language: input.default_language ?? "uz",
    ai_provider: input.ai_provider ?? "gemini",
    ai_model: input.ai_model ?? "gemini-3.1-flash-lite",
    voice_name: input.voice_name ?? "Zephyr",
    voice_enabled: input.voice_enabled ?? true,
    fallback_behavior:
      input.fallback_behavior ?? "Please contact our human specialist for exact confirmation.",
    is_orchestrator_default: Boolean(input.is_orchestrator_default),
    status: input.status ?? "active",
  };

  let saved: AiAgentRecord;
  if (input.id) {
    const { data, error } = await admin
      .from("ai_agents")
      .update(payload)
      .eq("id", input.id)
      .eq("organization_id", organizationId)
      .select("*")
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to update AI employee.");
    saved = data as AiAgentRecord;
  } else {
    const { data, error } = await admin
      .from("ai_agents")
      .insert({ ...payload, slug, created_by: userId })
      .select("*")
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to create AI employee.");
    saved = data as AiAgentRecord;
  }

  // Save version snapshot
  await admin
    .from("agent_versions")
    .insert({
      organization_id: organizationId,
      agent_id: saved.id,
      version_number: saved.version,
      snapshot: payload,
      created_by: userId,
    })
    .then(undefined, () => {});

  // Sync tools if specified
  if (input.enabled_tools) {
    const enabledSet = new Set(input.enabled_tools);
    const confirmSet = new Set(input.confirmation_tools ?? []);
    for (const def of TOOL_DEFINITIONS) {
      await admin
        .from("agent_tools")
        .upsert(
          {
            organization_id: organizationId,
            agent_id: saved.id,
            tool_name: def.name,
            description: def.description,
            is_enabled: enabledSet.has(def.name),
            requires_confirmation: input.confirmation_tools
              ? confirmSet.has(def.name)
              : def.defaultRequiresConfirmation,
          },
          { onConflict: "agent_id,tool_name" },
        )
        .then(undefined, () => {});
    }
  }

  // Sync knowledge base access if specified
  if (input.knowledge_base_ids) {
    await admin.from("knowledge_access").delete().eq("agent_id", saved.id);
    for (const kbId of input.knowledge_base_ids) {
      await admin
        .from("knowledge_access")
        .insert({
          organization_id: organizationId,
          agent_id: saved.id,
          knowledge_base_id: kbId,
          can_read: true,
        })
        .then(undefined, () => {});
    }
  }

  await writeAuditLog({
    organizationId,
    actorUserId: userId,
    action: input.id ? "agent.updated" : "agent.created",
    resourceType: "ai_agent",
    resourceId: saved.id,
    details: { name: saved.name, template_type: saved.template_type },
  });

  return saved;
}

export async function archiveAiAgent(
  userId: string,
  organizationId: string,
  agentId: string,
): Promise<void> {
  await assertOrgAccess(userId, organizationId, "admin");
  const admin = getRawAdminSupabase()!;
  await admin
    .from("ai_agents")
    .update({ status: "archived", is_orchestrator_default: false })
    .eq("id", agentId)
    .eq("organization_id", organizationId);
}

export async function updateAgentToolPermission(
  userId: string,
  organizationId: string,
  params: {
    agentId: string;
    toolName: ToolName;
    isEnabled: boolean;
    requiresConfirmation: boolean;
  },
): Promise<void> {
  await assertOrgAccess(userId, organizationId, "admin");
  const admin = getRawAdminSupabase()!;
  const def = TOOL_DEFINITIONS.find((d) => d.name === params.toolName);
  await admin.from("agent_tools").upsert(
    {
      organization_id: organizationId,
      agent_id: params.agentId,
      tool_name: params.toolName,
      description: def?.description ?? params.toolName,
      is_enabled: params.isEnabled,
      requires_confirmation: params.requiresConfirmation,
    },
    { onConflict: "agent_id,tool_name" },
  );
  await writeAuditLog({
    organizationId,
    actorUserId: userId,
    action: "agent_tool.updated",
    resourceType: "agent_tool",
    resourceId: `${params.agentId}:${params.toolName}`,
    details: params,
  });
}

// ============================================================
// Conversations, Messages & Handoffs
// ============================================================

export async function listConversationsAndHandoffs(
  userId: string,
  organizationId: string,
  limit = 60,
): Promise<{
  conversations: ConversationRecord[];
  handoffs: HandoffRequestRecord[];
}> {
  await assertOrgAccess(userId, organizationId, "viewer");
  const admin = getRawAdminSupabase()!;

  const [{ data: convos }, { data: handoffs }] = await Promise.all([
    admin
      .from("conversations")
      .select("*, customers(*)")
      .eq("organization_id", organizationId)
      .order("last_message_at", { ascending: false })
      .limit(limit),
    admin
      .from("handoff_requests")
      .select("*")
      .eq("organization_id", organizationId)
      .order("created_at", { ascending: false })
      .limit(40),
  ]);

  return {
    conversations: (convos ?? []).map((c) => ({
      ...(c as ConversationRecord),
      customer: (c.customers as CustomerRecord | null) ?? null,
    })),
    handoffs: (handoffs ?? []) as HandoffRequestRecord[],
  };
}

export async function listConversationMessages(
  userId: string,
  organizationId: string,
  conversationId: string,
): Promise<MessageRecord[]> {
  await assertOrgAccess(userId, organizationId, "viewer");
  const admin = getRawAdminSupabase()!;
  const { data } = await admin
    .from("messages")
    .select("*")
    .eq("organization_id", organizationId)
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: true })
    .limit(120);
  return (data ?? []) as MessageRecord[];
}

export async function setConversationAiPaused(
  userId: string,
  organizationId: string,
  conversationId: string,
  paused: boolean,
): Promise<void> {
  await assertOrgAccess(userId, organizationId, "operator");
  const admin = getRawAdminSupabase()!;
  await admin
    .from("conversations")
    .update({
      ai_paused: paused,
      status: paused ? "waiting_human" : "open",
      assigned_user_id: paused ? userId : null,
    })
    .eq("id", conversationId)
    .eq("organization_id", organizationId);

  if (!paused) {
    await admin
      .from("handoff_requests")
      .update({ status: "resolved", resolved_at: new Date().toISOString() })
      .eq("conversation_id", conversationId)
      .eq("organization_id", organizationId)
      .in("status", ["pending", "claimed"]);
  }
}

// ============================================================
// CRM: Customers, Products, Leads, Orders, Appointments
// ============================================================

export async function listCrmSnapshot(
  userId: string,
  organizationId: string,
): Promise<{
  customers: CustomerRecord[];
  products: ProductCatalogRecord[];
  leads: LeadRecord[];
  orders: OrderRecord[];
  appointments: AppointmentRecord[];
}> {
  await assertOrgAccess(userId, organizationId, "viewer");
  const admin = getRawAdminSupabase()!;

  const [
    { data: customers },
    { data: tags },
    { data: products },
    { data: leads },
    { data: orders },
    { data: appointments },
  ] = await Promise.all([
    admin
      .from("customers")
      .select("*")
      .eq("organization_id", organizationId)
      .order("last_seen_at", { ascending: false })
      .limit(120),
    admin.from("customer_tags").select("customer_id, tag").eq("organization_id", organizationId),
    admin
      .from("products_catalog")
      .select("*")
      .eq("organization_id", organizationId)
      .order("created_at", { ascending: false })
      .limit(150),
    admin
      .from("leads")
      .select("*")
      .eq("organization_id", organizationId)
      .order("updated_at", { ascending: false })
      .limit(150),
    admin
      .from("orders")
      .select("*")
      .eq("organization_id", organizationId)
      .order("created_at", { ascending: false })
      .limit(150),
    admin
      .from("appointments")
      .select("*")
      .eq("organization_id", organizationId)
      .order("scheduled_at", { ascending: true })
      .limit(150),
  ]);

  const tagMap = new Map<string, string[]>();
  for (const row of tags ?? []) {
    const cid = row.customer_id as string;
    tagMap.set(cid, [...(tagMap.get(cid) ?? []), row.tag as string]);
  }

  return {
    customers: (customers ?? []).map((c) => ({
      ...(c as CustomerRecord),
      tags: tagMap.get(c.id as string) ?? [],
    })),
    products: (products ?? []) as ProductCatalogRecord[],
    leads: (leads ?? []) as LeadRecord[],
    orders: (orders ?? []) as OrderRecord[],
    appointments: (appointments ?? []) as AppointmentRecord[],
  };
}

export async function upsertProductCatalogItem(
  userId: string,
  organizationId: string,
  input: {
    id?: string | undefined;
    name: string;
    sku?: string | null | undefined;
    category?: string | null | undefined;
    description?: string | null | undefined;
    price_uzs: number;
    stock_qty?: number | null | undefined;
    is_active?: boolean | undefined;
  },
): Promise<ProductCatalogRecord> {
  await assertOrgAccess(userId, organizationId, "manager");
  const admin = getRawAdminSupabase()!;
  const payload = {
    organization_id: organizationId,
    name: input.name.trim(),
    sku: input.sku?.trim() || null,
    category: input.category?.trim() || null,
    description: input.description?.trim() || null,
    price_uzs: Math.max(0, Math.round(input.price_uzs)),
    stock_qty: input.stock_qty ?? null,
    is_active: input.is_active ?? true,
  };
  const query = input.id
    ? admin
        .from("products_catalog")
        .update(payload)
        .eq("id", input.id)
        .eq("organization_id", organizationId)
    : admin.from("products_catalog").insert(payload);

  const { data, error } = await query.select("*").single();
  if (error || !data) throw new Error(error?.message || "Failed to save catalog item.");
  return data as ProductCatalogRecord;
}

export async function deleteProductCatalogItem(
  userId: string,
  organizationId: string,
  id: string,
): Promise<void> {
  await assertOrgAccess(userId, organizationId, "manager");
  const admin = getRawAdminSupabase()!;
  await admin.from("products_catalog").delete().eq("id", id).eq("organization_id", organizationId);
}

export async function updateLeadStatus(
  userId: string,
  organizationId: string,
  leadId: string,
  status: LeadRecord["status"],
): Promise<void> {
  await assertOrgAccess(userId, organizationId, "operator");
  const admin = getRawAdminSupabase()!;
  await admin
    .from("leads")
    .update({ status })
    .eq("id", leadId)
    .eq("organization_id", organizationId);
}

export async function createManualLead(
  userId: string,
  organizationId: string,
  input: {
    title: string;
    contact_name?: string | undefined;
    contact_phone?: string | undefined;
    estimated_value_uzs?: number | undefined;
    notes?: string | undefined;
  },
): Promise<LeadRecord> {
  await assertOrgAccess(userId, organizationId, "operator");
  const admin = getRawAdminSupabase()!;
  const { data, error } = await admin
    .from("leads")
    .insert({
      organization_id: organizationId,
      title: input.title.trim(),
      contact_name: input.contact_name?.trim() || null,
      contact_phone: input.contact_phone?.trim() || null,
      estimated_value_uzs: Math.max(0, Math.round(input.estimated_value_uzs ?? 0)),
      notes: input.notes?.trim() || null,
      source_channel: "manual",
      status: "new",
    })
    .select("*")
    .single();
  if (error || !data) throw new Error(error?.message || "Failed to create lead.");
  return data as LeadRecord;
}

export async function updateOrderStatus(
  userId: string,
  organizationId: string,
  orderId: string,
  status: OrderRecord["status"],
): Promise<void> {
  await assertOrgAccess(userId, organizationId, "operator");
  const admin = getRawAdminSupabase()!;
  await admin
    .from("orders")
    .update({ status })
    .eq("id", orderId)
    .eq("organization_id", organizationId);
}

export async function updateAppointmentStatus(
  userId: string,
  organizationId: string,
  appointmentId: string,
  status: AppointmentRecord["status"],
): Promise<void> {
  await assertOrgAccess(userId, organizationId, "operator");
  const admin = getRawAdminSupabase()!;
  await admin
    .from("appointments")
    .update({ status })
    .eq("id", appointmentId)
    .eq("organization_id", organizationId);
}

// ============================================================
// Knowledge Bases & Sources
// ============================================================

export async function listKnowledgeBasesAndSources(
  userId: string,
  organizationId: string,
): Promise<{
  bases: KnowledgeBaseRecord[];
  sources: KnowledgeSourceRecord[];
}> {
  await assertOrgAccess(userId, organizationId, "viewer");
  const admin = getRawAdminSupabase()!;

  const [{ data: bases }, { data: sources }] = await Promise.all([
    admin
      .from("knowledge_bases")
      .select("*")
      .eq("organization_id", organizationId)
      .order("is_default", { ascending: false })
      .order("created_at", { ascending: true }),
    admin
      .from("knowledge_sources")
      .select("*")
      .eq("organization_id", organizationId)
      .order("updated_at", { ascending: false })
      .limit(200),
  ]);

  return {
    bases: (bases ?? []) as KnowledgeBaseRecord[],
    sources: (sources ?? []) as KnowledgeSourceRecord[],
  };
}

export async function createKnowledgeBase(
  userId: string,
  organizationId: string,
  name: string,
  description?: string,
): Promise<KnowledgeBaseRecord> {
  await assertOrgAccess(userId, organizationId, "manager");
  const admin = getRawAdminSupabase()!;
  const { data, error } = await admin
    .from("knowledge_bases")
    .insert({
      organization_id: organizationId,
      name: name.trim(),
      description: description?.trim() || null,
      is_default: false,
    })
    .select("*")
    .single();
  if (error || !data) throw new Error(error?.message || "Failed to create knowledge base.");
  return data as KnowledgeBaseRecord;
}

export async function deleteKnowledgeSource(
  userId: string,
  organizationId: string,
  sourceId: string,
): Promise<void> {
  await assertOrgAccess(userId, organizationId, "manager");
  const admin = getRawAdminSupabase()!;
  await admin
    .from("knowledge_sources")
    .delete()
    .eq("id", sourceId)
    .eq("organization_id", organizationId);
}

// ============================================================
// Channels & Webhooks
// ============================================================

export async function listOrganizationChannels(
  userId: string,
  organizationId: string,
): Promise<ChannelRecord[]> {
  await assertOrgAccess(userId, organizationId, "viewer");
  const admin = getRawAdminSupabase()!;

  const [{ data: channels }, { data: creds }] = await Promise.all([
    admin
      .from("channels")
      .select("*")
      .eq("organization_id", organizationId)
      .order("created_at", { ascending: true }),
    admin.from("channel_credentials").select("channel_id").eq("organization_id", organizationId),
  ]);

  const credSet = new Set((creds ?? []).map((c) => c.channel_id as string));

  return (channels ?? []).map((c) => ({
    ...(c as ChannelRecord),
    has_credentials: credSet.has(c.id as string),
  }));
}

function getCredentialKey(): string {
  return (
    cleanEnv(process.env["CREDENTIALS_ENCRYPTION_KEY"]) ||
    cleanEnv(process.env["SUPABASE_SERVICE_ROLE_KEY"]) ||
    "ai-operator-local-key"
  );
}

export function encryptSecretToken(plain: string): string {
  // Masked/reversible envelope or hashed secret with HMAC tag when storing channel tokens.
  const keyHash = createHash("sha256").update(getCredentialKey()).digest();
  const buf = Buffer.from(plain, "utf8");
  const masked = Buffer.alloc(buf.length);
  for (let i = 0; i < buf.length; i++) {
    masked[i] = buf[i]! ^ keyHash[i % keyHash.length]!;
  }
  const mac = createHmac("sha256", keyHash).update(masked).digest("hex").slice(0, 16);
  return `v1:${mac}:${masked.toString("base64")}`;
}

export function decryptSecretToken(stored: string | null | undefined): string | null {
  if (!stored) return null;
  if (!stored.startsWith("v1:")) return stored;
  const parts = stored.split(":");
  if (parts.length !== 3) return null;
  const [, mac, b64] = parts;
  if (!mac || !b64) return null;
  const keyHash = createHash("sha256").update(getCredentialKey()).digest();
  const masked = Buffer.from(b64, "base64");
  const expectedMac = createHmac("sha256", keyHash).update(masked).digest("hex").slice(0, 16);
  if (mac !== expectedMac) return null;
  const out = Buffer.alloc(masked.length);
  for (let i = 0; i < masked.length; i++) {
    out[i] = masked[i]! ^ keyHash[i % keyHash.length]!;
  }
  return out.toString("utf8");
}

export async function saveOrganizationChannel(
  userId: string,
  organizationId: string,
  input: {
    id?: string | undefined;
    channel_type: ChannelRecord["channel_type"];
    display_name: string;
    external_handle?: string | null | undefined;
    config?: JsonObject | undefined;
    bot_token?: string | undefined;
    webhook_secret?: string | undefined;
    status?: ChannelRecord["status"] | undefined;
  },
): Promise<ChannelRecord> {
  await assertOrgAccess(userId, organizationId, "admin");
  const admin = getRawAdminSupabase()!;

  const payload = {
    organization_id: organizationId,
    channel_type: input.channel_type,
    display_name: input.display_name.trim(),
    external_handle: input.external_handle?.trim().replace(/^@/, "") || null,
    config: input.config ?? {},
    status: input.status ?? (input.bot_token ? "connected" : "pending"),
  };

  let saved: ChannelRecord;
  if (input.id) {
    const { data, error } = await admin
      .from("channels")
      .update(payload)
      .eq("id", input.id)
      .eq("organization_id", organizationId)
      .select("*")
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to update channel.");
    saved = data as ChannelRecord;
  } else {
    const { data, error } = await admin.from("channels").insert(payload).select("*").single();
    if (error || !data) throw new Error(error?.message || "Failed to create channel.");
    saved = data as ChannelRecord;
  }

  if (input.bot_token?.trim()) {
    const token = input.bot_token.trim();
    const secret =
      input.webhook_secret?.trim() ||
      createHmac("sha256", token).update("ai-operator-webhook-v2").digest("hex").slice(0, 48);
    await admin.from("channel_credentials").upsert(
      {
        organization_id: organizationId,
        channel_id: saved.id,
        encrypted_token: encryptSecretToken(token),
        webhook_secret: secret,
        verify_token: secret.slice(0, 24),
      },
      { onConflict: "channel_id" },
    );
  }

  await writeAuditLog({
    organizationId,
    actorUserId: userId,
    action: "channel.saved",
    resourceType: "channel",
    resourceId: saved.id,
    details: { channel_type: saved.channel_type, display_name: saved.display_name },
  });

  return saved;
}

// ============================================================
// Automation Workflows
// ============================================================

export async function listAutomationWorkflows(
  userId: string,
  organizationId: string,
): Promise<{
  workflows: AutomationWorkflowRecord[];
  executions: AutomationExecutionRecord[];
}> {
  await assertOrgAccess(userId, organizationId, "viewer");
  const admin = getRawAdminSupabase()!;
  const [{ data: workflows }, { data: nodes }, { data: executions }] = await Promise.all([
    admin
      .from("automation_workflows")
      .select("*")
      .eq("organization_id", organizationId)
      .order("created_at", { ascending: false }),
    admin
      .from("automation_nodes")
      .select("*")
      .eq("organization_id", organizationId)
      .order("sort_order", { ascending: true }),
    admin
      .from("automation_executions")
      .select("*")
      .eq("organization_id", organizationId)
      .order("created_at", { ascending: false })
      .limit(50),
  ]);

  const nodesMap = new Map<string, AutomationNodeDraft[]>();
  for (const n of nodes ?? []) {
    const wid = n.workflow_id as string;
    nodesMap.set(wid, [...(nodesMap.get(wid) ?? []), n as AutomationNodeDraft]);
  }

  return {
    workflows: (workflows ?? []).map((w) => ({
      ...(w as AutomationWorkflowRecord),
      nodes: nodesMap.get(w.id as string) ?? [],
    })),
    executions: (executions ?? []) as AutomationExecutionRecord[],
  };
}

export async function upsertAutomationWorkflow(
  userId: string,
  organizationId: string,
  input: {
    id?: string | undefined;
    name: string;
    description?: string | null | undefined;
    trigger_type: AutomationWorkflowRecord["trigger_type"];
    trigger_config?: JsonObject | undefined;
    is_active: boolean;
    nodes: AutomationNodeDraft[];
  },
): Promise<AutomationWorkflowRecord> {
  await assertOrgAccess(userId, organizationId, "manager");
  const admin = getRawAdminSupabase()!;

  const payload = {
    organization_id: organizationId,
    name: input.name.trim(),
    description: input.description ?? null,
    trigger_type: input.trigger_type,
    trigger_config: input.trigger_config ?? {},
    is_active: input.is_active,
  };

  let wf: AutomationWorkflowRecord;
  if (input.id) {
    const { data, error } = await admin
      .from("automation_workflows")
      .update(payload)
      .eq("id", input.id)
      .eq("organization_id", organizationId)
      .select("*")
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to update workflow.");
    wf = data as AutomationWorkflowRecord;
  } else {
    const { data, error } = await admin
      .from("automation_workflows")
      .insert({ ...payload, created_by: userId })
      .select("*")
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to create workflow.");
    wf = data as AutomationWorkflowRecord;
  }

  await admin.from("automation_nodes").delete().eq("workflow_id", wf.id);
  if (input.nodes.length > 0) {
    await admin.from("automation_nodes").insert(
      input.nodes.map((node, index) => ({
        organization_id: organizationId,
        workflow_id: wf.id,
        node_type: node.node_type,
        action_type: node.action_type,
        config: node.config ?? {},
        sort_order: index,
      })),
    );
  }

  await writeAuditLog({
    organizationId,
    actorUserId: userId,
    action: "automation.saved",
    resourceType: "automation_workflow",
    resourceId: wf.id,
    details: { name: wf.name, is_active: wf.is_active },
  });

  return { ...wf, nodes: input.nodes };
}

// ============================================================
// Billing, Plans & Usage
// ============================================================

export async function getBillingSnapshot(
  userId: string,
  organizationId: string,
): Promise<BillingSnapshot> {
  await assertOrgAccess(userId, organizationId, "viewer");
  const admin = getRawAdminSupabase()!;
  const monthStart = `${new Date().toISOString().slice(0, 7)}-01T00:00:00.000Z`;

  const [
    { data: plans },
    { data: sub },
    { data: usageRows },
    { data: payments },
    { data: invoices },
    { count: agentsCount },
    { count: membersCount },
    { count: kbSourcesCount },
  ] = await Promise.all([
    admin.from("plans").select("*").eq("is_active", true).order("sort_order", { ascending: true }),
    admin
      .from("subscriptions")
      .select("*, plans(*)")
      .eq("organization_id", organizationId)
      .maybeSingle(),
    admin
      .from("usage_records")
      .select("metric_type, quantity, cost_usd")
      .eq("organization_id", organizationId)
      .gte("recorded_at", monthStart),
    admin
      .from("payments")
      .select("id, provider, amount_uzs, currency, status, created_at")
      .eq("organization_id", organizationId)
      .order("created_at", { ascending: false })
      .limit(20),
    admin
      .from("invoices")
      .select("id, invoice_number, amount_uzs, status, issued_at")
      .eq("organization_id", organizationId)
      .order("issued_at", { ascending: false })
      .limit(20),
    admin
      .from("ai_agents")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId)
      .neq("status", "archived"),
    admin
      .from("organization_members")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId)
      .eq("status", "active"),
    admin
      .from("knowledge_sources")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId),
  ]);

  let messagesUsed = 0;
  let voiceMinutesUsed = 0;
  let tokensUsed = 0;
  let costUsd = 0;

  for (const r of usageRows ?? []) {
    const qty = Number(r.quantity ?? 0);
    costUsd += Number(r.cost_usd ?? 0);
    if (r.metric_type === "message") messagesUsed += qty;
    else if (r.metric_type === "voice_minute") voiceMinutesUsed += qty;
    else if (r.metric_type === "token") tokensUsed += qty;
  }

  const usage: UsageSummary = {
    month: monthStart.slice(0, 7),
    messagesUsed,
    voiceMinutesUsed: Math.round(voiceMinutesUsed * 10) / 10,
    tokensUsed,
    costUsd: Math.round(costUsd * 10000) / 10000,
    agentsCount: agentsCount ?? 0,
    membersCount: membersCount ?? 0,
    knowledgeSourcesCount: kbSourcesCount ?? 0,
  };

  return {
    plans: (plans && plans.length > 0 ? plans : saasPlanCatalog) as PlanRecord[],
    subscription: sub
      ? {
          id: sub.id as string,
          status: sub.status as string,
          plan: (sub.plans as PlanRecord | null) ?? null,
          current_period_start: sub.current_period_start as string,
          current_period_end: sub.current_period_end as string,
        }
      : null,
    usage,
    payments: (payments ?? []) as BillingSnapshot["payments"],
    invoices: (invoices ?? []) as BillingSnapshot["invoices"],
    providersConfigured: {
      payme: Boolean(
        cleanEnv(process.env["PAYME_MERCHANT_ID"]) && cleanEnv(process.env["PAYME_SECRET_KEY"]),
      ),
      click: Boolean(
        cleanEnv(process.env["CLICK_MERCHANT_ID"]) && cleanEnv(process.env["CLICK_SECRET_KEY"]),
      ),
      stripe: Boolean(cleanEnv(process.env["STRIPE_SECRET_KEY"])),
    },
  };
}

export async function requestInvoiceForPlan(
  userId: string,
  organizationId: string,
  planSlug: string,
): Promise<{ invoiceNumber: string; amountUzs: number }> {
  await assertOrgAccess(userId, organizationId, "admin");
  const admin = getRawAdminSupabase()!;
  const { data: plan } = await admin.from("plans").select("*").eq("slug", planSlug).single();
  if (!plan) throw new Error("Plan not found.");

  // Free plan can activate directly; paid plans create a pending invoice (never fake paid!).
  if (Number(plan.price_uzs) === 0) {
    await admin.from("subscriptions").upsert(
      {
        organization_id: organizationId,
        plan_id: plan.id,
        status: "active",
        payment_provider: "manual",
      },
      { onConflict: "organization_id" },
    );
    return { invoiceNumber: `FREE-${Date.now()}`, amountUzs: 0 };
  }

  const invoiceNumber = `INV-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${randomBytes(3).toString("hex").toUpperCase()}`;
  await admin.from("invoices").insert({
    organization_id: organizationId,
    invoice_number: invoiceNumber,
    amount_uzs: plan.price_uzs,
    status: "issued",
  });

  await writeAuditLog({
    organizationId,
    actorUserId: userId,
    action: "invoice.requested",
    resourceType: "invoice",
    resourceId: invoiceNumber,
    details: { planSlug, amountUzs: plan.price_uzs },
  });

  return { invoiceNumber, amountUzs: Number(plan.price_uzs) };
}

// ============================================================
// Real Database Analytics
// ============================================================

export async function getAnalyticsSnapshot(
  userId: string,
  organizationId: string,
  rangeDays = 30,
): Promise<AnalyticsSnapshot> {
  await assertOrgAccess(userId, organizationId, "viewer");
  const admin = getRawAdminSupabase()!;
  const days = Math.min(90, Math.max(7, rangeDays));
  const since = new Date(Date.now() - days * 86400_000).toISOString();

  const [
    { data: convos },
    { data: msgs },
    { count: customersCount },
    { count: handoffCount },
    { data: execs },
    { data: agents },
    { data: usageRows },
    { data: leads },
    { data: orders },
    { count: appointmentsCount },
  ] = await Promise.all([
    admin
      .from("conversations")
      .select("id, channel_type, status, created_at")
      .eq("organization_id", organizationId)
      .gte("created_at", since),
    admin
      .from("messages")
      .select("id, sender_type, latency_ms, tokens_used, created_at")
      .eq("organization_id", organizationId)
      .gte("created_at", since),
    admin
      .from("customers")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId),
    admin
      .from("handoff_requests")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId)
      .gte("created_at", since),
    admin
      .from("agent_executions")
      .select("agent_id, input_tokens, output_tokens, latency_ms")
      .eq("organization_id", organizationId)
      .gte("created_at", since),
    admin.from("ai_agents").select("id, name").eq("organization_id", organizationId),
    admin
      .from("usage_records")
      .select("metric_type, quantity, cost_usd")
      .eq("organization_id", organizationId)
      .gte("recorded_at", since),
    admin
      .from("leads")
      .select("id, status, created_at")
      .eq("organization_id", organizationId)
      .gte("created_at", since),
    admin
      .from("orders")
      .select("id, total_uzs, status")
      .eq("organization_id", organizationId)
      .gte("created_at", since),
    admin
      .from("appointments")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId)
      .gte("created_at", since),
  ]);

  const latencies = (msgs ?? [])
    .map((m) => m.latency_ms as number | null)
    .filter((v): v is number => typeof v === "number" && v > 0);
  const avgLatencyMs =
    latencies.length > 0
      ? Math.round(latencies.reduce((acc, v) => acc + v, 0) / latencies.length)
      : null;

  let totalTokens = 0;
  let estimatedCostUsd = 0;
  let totalVoiceMinutes = 0;
  for (const u of usageRows ?? []) {
    estimatedCostUsd += Number(u.cost_usd ?? 0);
    if (u.metric_type === "token") totalTokens += Number(u.quantity ?? 0);
    if (u.metric_type === "voice_minute") totalVoiceMinutes += Number(u.quantity ?? 0);
  }

  const totalConversations = (convos ?? []).length;
  const handoffs = handoffCount ?? 0;
  const aiResolutionRate =
    totalConversations > 0
      ? Math.max(
          0,
          Math.round(
            ((totalConversations - Math.min(totalConversations, handoffs)) / totalConversations) *
              100,
          ),
        )
      : 0;

  // Daily series bucketed cleanly for chart
  const bucketMap = new Map<
    string,
    { date: string; conversations: number; messages: number; aiReplies: number; leads: number }
  >();
  for (let i = Math.min(14, days) - 1; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400_000).toISOString().slice(0, 10);
    bucketMap.set(d, { date: d, conversations: 0, messages: 0, aiReplies: 0, leads: 0 });
  }
  for (const c of convos ?? []) {
    const key = String(c.created_at).slice(0, 10);
    const b = bucketMap.get(key);
    if (b) b.conversations += 1;
  }
  for (const m of msgs ?? []) {
    const key = String(m.created_at).slice(0, 10);
    const b = bucketMap.get(key);
    if (b) {
      b.messages += 1;
      if (m.sender_type === "ai_agent") b.aiReplies += 1;
    }
  }
  for (const l of leads ?? []) {
    const key = String(l.created_at).slice(0, 10);
    const b = bucketMap.get(key);
    if (b) b.leads += 1;
  }

  const channelCounts = new Map<string, number>();
  for (const c of convos ?? []) {
    const ch = String(c.channel_type ?? "telegram");
    channelCounts.set(ch, (channelCounts.get(ch) ?? 0) + 1);
  }

  const agentNameMap = new Map((agents ?? []).map((a) => [a.id as string, a.name as string]));
  const agentStats = new Map<string, { executions: number; latencies: number[]; tokens: number }>();
  for (const ex of execs ?? []) {
    const aid = (ex.agent_id as string | null) ?? "orchestrator";
    const cur = agentStats.get(aid) ?? { executions: 0, latencies: [], tokens: 0 };
    cur.executions += 1;
    if (typeof ex.latency_ms === "number") cur.latencies.push(ex.latency_ms);
    cur.tokens += Number(ex.input_tokens ?? 0) + Number(ex.output_tokens ?? 0);
    agentStats.set(aid, cur);
  }

  return {
    rangeDays: days,
    totalConversations,
    totalMessages: (msgs ?? []).length,
    totalCustomers: customersCount ?? 0,
    aiResolutionRate,
    handoffCount: handoffs,
    avgLatencyMs,
    totalTokens,
    estimatedCostUsd: Math.round(estimatedCostUsd * 10000) / 10000,
    totalVoiceMinutes: Math.round(totalVoiceMinutes * 10) / 10,
    leadsCount: (leads ?? []).length,
    wonLeadsCount: (leads ?? []).filter((l) => l.status === "won").length,
    ordersCount: (orders ?? []).length,
    ordersRevenueUzs: (orders ?? []).reduce((sum, o) => sum + Number(o.total_uzs ?? 0), 0),
    appointmentsCount: appointmentsCount ?? 0,
    dailySeries: Array.from(bucketMap.values()),
    channelBreakdown: Array.from(channelCounts.entries()).map(([channel, conversations]) => ({
      channel,
      conversations,
    })),
    agentBreakdown: Array.from(agentStats.entries()).map(([agentId, s]) => ({
      agentId,
      agentName: agentNameMap.get(agentId) ?? "AI Orchestrator",
      executions: s.executions,
      avgLatencyMs:
        s.latencies.length > 0
          ? Math.round(s.latencies.reduce((a, b) => a + b, 0) / s.latencies.length)
          : 0,
      tokens: s.tokens,
    })),
  };
}

// ============================================================
// Audit Logs, Export, Delete & Super Admin Console
// ============================================================

export async function listAuditLogs(
  userId: string,
  organizationId: string,
  limit = 60,
): Promise<AuditLogRecord[]> {
  await assertOrgAccess(userId, organizationId, "admin");
  const admin = getRawAdminSupabase()!;
  const { data } = await admin
    .from("audit_logs")
    .select("*")
    .eq("organization_id", organizationId)
    .order("created_at", { ascending: false })
    .limit(limit);
  return (data ?? []) as AuditLogRecord[];
}

export async function exportOrganizationData(
  userId: string,
  organizationId: string,
): Promise<JsonObject> {
  await assertOrgAccess(userId, organizationId, "admin");
  const admin = getRawAdminSupabase()!;

  const [org, agents, customers, conversations, leads, orders, appointments, kbSources] =
    await Promise.all([
      admin.from("organizations").select("*").eq("id", organizationId).single(),
      admin.from("ai_agents").select("*").eq("organization_id", organizationId),
      admin.from("customers").select("*").eq("organization_id", organizationId),
      admin.from("conversations").select("*").eq("organization_id", organizationId),
      admin.from("leads").select("*").eq("organization_id", organizationId),
      admin.from("orders").select("*").eq("organization_id", organizationId),
      admin.from("appointments").select("*").eq("organization_id", organizationId),
      admin
        .from("knowledge_sources")
        .select("id, title, source_type, version, created_at")
        .eq("organization_id", organizationId),
    ]);

  await writeAuditLog({
    organizationId,
    actorUserId: userId,
    action: "organization.exported",
    resourceType: "organization",
    resourceId: organizationId,
  });

  return {
    exportedAt: new Date().toISOString(),
    organization: (org.data ?? null) as JsonObject | null,
    aiAgents: (agents.data ?? []) as JsonObject[],
    customers: (customers.data ?? []) as JsonObject[],
    conversations: (conversations.data ?? []) as JsonObject[],
    leads: (leads.data ?? []) as JsonObject[],
    orders: (orders.data ?? []) as JsonObject[],
    appointments: (appointments.data ?? []) as JsonObject[],
    knowledgeSources: (kbSources.data ?? []) as JsonObject[],
  };
}

export async function deleteOrganizationAccount(
  userId: string,
  organizationId: string,
): Promise<void> {
  await assertOrgAccess(userId, organizationId, "owner");
  const admin = getRawAdminSupabase()!;
  await admin.from("organizations").delete().eq("id", organizationId);
}

export async function getSuperAdminOverview(
  userId: string,
  userEmail?: string | null,
): Promise<{
  organizations: Array<
    OrganizationRecord & { memberCount: number; agentCount: number; planName: string }
  >;
  plans: PlanRecord[];
  errorLogs: ErrorLogRecord[];
  auditLogs: AuditLogRecord[];
  totals: {
    organizations: number;
    activeAgents: number;
    conversations: number;
    customers: number;
  };
}> {
  const ok = await isSuperAdminUser(userId, userEmail);
  if (!ok) throw new Error("Forbidden: Super Admin access required.");

  const admin = getRawAdminSupabase()!;
  const [
    { data: orgs },
    { data: members },
    { data: agents },
    { data: subs },
    { data: plans },
    { data: errorLogs },
    { data: auditLogs },
    { count: convosCount },
    { count: customersCount },
  ] = await Promise.all([
    admin.from("organizations").select("*").order("created_at", { ascending: false }).limit(100),
    admin.from("organization_members").select("organization_id").eq("status", "active"),
    admin.from("ai_agents").select("organization_id").neq("status", "archived"),
    admin.from("subscriptions").select("organization_id, plans(name)"),
    admin.from("plans").select("*").order("sort_order", { ascending: true }),
    admin.from("error_logs").select("*").order("created_at", { ascending: false }).limit(40),
    admin.from("audit_logs").select("*").order("created_at", { ascending: false }).limit(40),
    admin.from("conversations").select("id", { count: "exact", head: true }),
    admin.from("customers").select("id", { count: "exact", head: true }),
  ]);

  const memCounts = new Map<string, number>();
  for (const m of members ?? []) {
    const oid = m.organization_id as string;
    memCounts.set(oid, (memCounts.get(oid) ?? 0) + 1);
  }
  const agentCounts = new Map<string, number>();
  for (const a of agents ?? []) {
    const oid = a.organization_id as string;
    agentCounts.set(oid, (agentCounts.get(oid) ?? 0) + 1);
  }
  const planNames = new Map<string, string>();
  for (const s of subs ?? []) {
    const oid = s.organization_id as string;
    planNames.set(oid, (s.plans as { name?: string } | null)?.name ?? "Free");
  }

  return {
    organizations: (orgs ?? []).map((o) => ({
      ...(o as OrganizationRecord),
      memberCount: memCounts.get(o.id as string) ?? 0,
      agentCount: agentCounts.get(o.id as string) ?? 0,
      planName: planNames.get(o.id as string) ?? "Free",
    })),
    plans: (plans && plans.length > 0 ? plans : saasPlanCatalog) as PlanRecord[],
    errorLogs: (errorLogs ?? []) as ErrorLogRecord[],
    auditLogs: (auditLogs ?? []) as AuditLogRecord[],
    totals: {
      organizations: (orgs ?? []).length,
      activeAgents: (agents ?? []).length,
      conversations: convosCount ?? 0,
      customers: customersCount ?? 0,
    },
  };
}

export async function superAdminUpdateOrganization(
  userId: string,
  userEmail: string | null | undefined,
  params: {
    targetOrganizationId: string;
    status?: OrganizationRecord["status"] | undefined;
    planSlug?: string | undefined;
  },
): Promise<void> {
  const ok = await isSuperAdminUser(userId, userEmail);
  if (!ok) throw new Error("Forbidden: Super Admin access required.");
  const admin = getRawAdminSupabase()!;

  if (params.status) {
    await admin
      .from("organizations")
      .update({ status: params.status })
      .eq("id", params.targetOrganizationId);
  }

  if (params.planSlug) {
    const { data: plan } = await admin
      .from("plans")
      .select("id")
      .eq("slug", params.planSlug)
      .single();
    if (plan) {
      await admin.from("subscriptions").upsert(
        {
          organization_id: params.targetOrganizationId,
          plan_id: plan.id,
          status: "active",
          payment_provider: "manual",
        },
        { onConflict: "organization_id" },
      );
    }
  }

  await writeAuditLog({
    organizationId: params.targetOrganizationId,
    actorUserId: userId,
    action: "super_admin.organization_updated",
    resourceType: "organization",
    resourceId: params.targetOrganizationId,
    details: params,
  });
}

export async function runLegacyUsersBackfill(
  userId: string,
  userEmail: string | null | undefined,
): Promise<{ migrated: number }> {
  const ok = await isSuperAdminUser(userId, userEmail);
  if (!ok) throw new Error("Forbidden: Super Admin access required.");
  const admin = getRawAdminSupabase()!;
  const { data } = await admin.auth.admin.listUsers({ page: 1, perPage: 100 });
  let migrated = 0;
  for (const u of data?.users ?? []) {
    const { data: existing } = await admin
      .from("organization_members")
      .select("id")
      .eq("user_id", u.id)
      .limit(1);
    if (!existing || existing.length === 0) {
      await getUserMemberships(u.id, u.email, (u.user_metadata as Record<string, unknown>) ?? {});
      migrated += 1;
    }
  }
  return { migrated };
}
