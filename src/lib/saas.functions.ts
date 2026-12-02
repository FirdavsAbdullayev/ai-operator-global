import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const OrgIdSchema = z.object({
  organizationId: z.string().uuid(),
});

const OrgRoleEnum = z.enum(["owner", "admin", "manager", "operator", "viewer"]);
const ToolNameEnum = z.enum([
  "get_product_price",
  "search_products",
  "create_order",
  "update_order",
  "create_customer",
  "create_lead",
  "book_appointment",
  "send_notification",
  "send_email",
  "transfer_to_human",
]);

export const fetchWorkspaceBootstrap = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional() }).optional().parse(input),
  )
  .handler(async ({ context, data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { getWorkspaceBootstrap } = await import("./supabase-db.server");
    const { data: userRes } = await supabaseAdmin.auth.admin.getUserById(context.userId);
    return getWorkspaceBootstrap(
      context.userId,
      userRes?.user?.email ?? null,
      data?.organizationId ?? null,
      (userRes?.user?.user_metadata as Record<string, unknown> | undefined) ?? {},
    );
  });

export const recheckDatabaseSchema = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const { checkDatabaseSchemaStatus } = await import("./supabase-db.server");
    return checkDatabaseSchemaStatus(true);
  });

export const createOrganizationFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        name: z.string().trim().min(2).max(120),
        organizationType: z.string().max(60).optional(),
        phone: z.string().max(40).optional(),
        address: z.string().max(240).optional(),
        defaultLanguage: z.enum(["uz", "ru", "en"]).optional(),
      })
      .parse(input),
  )
  .handler(async ({ context, data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { createNewOrganization } = await import("./supabase-db.server");
    const { data: userRes } = await supabaseAdmin.auth.admin.getUserById(context.userId);
    return createNewOrganization({
      userId: context.userId,
      userEmail: userRes?.user?.email ?? null,
      userName:
        typeof userRes?.user?.user_metadata?.["full_name"] === "string"
          ? userRes.user.user_metadata["full_name"]
          : null,
      name: data.name,
      ...(data.organizationType ? { organizationType: data.organizationType } : {}),
      ...(data.phone ? { phone: data.phone } : {}),
      ...(data.address ? { address: data.address } : {}),
      ...(data.defaultLanguage ? { defaultLanguage: data.defaultLanguage } : {}),
    });
  });

export const updateOrganizationFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid(),
        patch: z
          .object({
            name: z.string().trim().min(1).max(160).optional(),
            organization_type: z.string().max(60).optional(),
            industry: z.string().max(120).nullable().optional(),
            phone: z.string().max(40).nullable().optional(),
            email: z.string().max(160).nullable().optional(),
            website: z.string().max(250).nullable().optional(),
            address: z.string().max(300).nullable().optional(),
            timezone: z.string().max(80).optional(),
            default_language: z.enum(["uz", "ru", "en"]).optional(),
            working_hours: z.string().max(120).nullable().optional(),
            currency: z.enum(["UZS", "USD"]).optional(),
            onboarding_step: z.number().int().min(1).max(8).optional(),
            onboarding_completed: z.boolean().optional(),
          })
          .optional(),
        settingsPatch: z
          .object({
            default_ai_provider: z.enum(["gemini", "openai", "anthropic"]).optional(),
            default_ai_model: z.string().max(100).optional(),
            allow_agent_collaboration: z.boolean().optional(),
            max_delegation_depth: z.number().int().min(1).max(5).optional(),
            handoff_auto_pause_ai: z.boolean().optional(),
            human_escalation_contact: z.string().max(160).nullable().optional(),
            widget_primary_color: z.string().max(30).optional(),
            widget_welcome_title: z.string().max(160).nullable().optional(),
          })
          .optional(),
      })
      .parse(input),
  )
  .handler(async ({ context, data }) => {
    const { updateOrganizationProfile } = await import("./supabase-db.server");
    return updateOrganizationProfile(
      context.userId,
      data.organizationId,
      data.patch ?? {},
      data.settingsPatch,
    );
  });

// Team & Invitations
export const fetchOrganizationTeamFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => OrgIdSchema.parse(input))
  .handler(async ({ context, data }) => {
    const { listOrganizationTeam } = await import("./supabase-db.server");
    return listOrganizationTeam(context.userId, data.organizationId);
  });

export const inviteMemberFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid(),
        email: z.string().email(),
        role: OrgRoleEnum,
      })
      .parse(input),
  )
  .handler(async ({ context, data }) => {
    const { createInvitation } = await import("./supabase-db.server");
    return createInvitation(context.userId, data.organizationId, data.email, data.role);
  });

export const acceptInvitationFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ token: z.string().min(8).max(128) }).parse(input))
  .handler(async ({ context, data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { acceptInvitationByToken } = await import("./supabase-db.server");
    const { data: userRes } = await supabaseAdmin.auth.admin.getUserById(context.userId);
    return acceptInvitationByToken(context.userId, userRes?.user?.email, data.token);
  });

export const updateMemberRoleFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid(),
        memberId: z.string().uuid(),
        role: OrgRoleEnum,
      })
      .parse(input),
  )
  .handler(async ({ context, data }) => {
    const { updateMemberRole } = await import("./supabase-db.server");
    await updateMemberRole(context.userId, data.organizationId, data.memberId, data.role);
    return { ok: true };
  });

export const revokeInvitationFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid(), invitationId: z.string().uuid() }).parse(input),
  )
  .handler(async ({ context, data }) => {
    const { revokeInvitation } = await import("./supabase-db.server");
    await revokeInvitation(context.userId, data.organizationId, data.invitationId);
    return { ok: true };
  });

// AI Employees & Tools
export const fetchAiAgentsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => OrgIdSchema.parse(input))
  .handler(async ({ context, data }) => {
    const { listAiAgents } = await import("./supabase-db.server");
    return listAiAgents(context.userId, data.organizationId);
  });

export const saveAiAgentFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid(),
        id: z.string().uuid().optional(),
        name: z.string().trim().min(1).max(120),
        description: z.string().max(400).nullable().optional(),
        template_type: z.enum([
          "receptionist",
          "sales_manager",
          "consultant",
          "customer_support",
          "booking_assistant",
          "order_manager",
          "custom",
        ]),
        job_role: z.string().trim().min(1).max(140),
        personality: z.string().max(500).optional(),
        communication_style: z.enum(["formal", "friendly", "concise", "consultative"]).optional(),
        system_instructions: z.string().max(6000),
        languages: z.array(z.string().max(10)).optional(),
        default_language: z.enum(["uz", "ru", "en"]).optional(),
        ai_provider: z.enum(["gemini", "openai", "anthropic"]).optional(),
        ai_model: z.string().max(100).optional(),
        voice_name: z.enum(["Zephyr", "Kore", "Puck", "Aoede"]).optional(),
        voice_enabled: z.boolean().optional(),
        fallback_behavior: z.string().max(1000).optional(),
        is_orchestrator_default: z.boolean().optional(),
        status: z.enum(["active", "paused", "draft", "archived"]).optional(),
        enabled_tools: z.array(ToolNameEnum).optional(),
        confirmation_tools: z.array(ToolNameEnum).optional(),
        knowledge_base_ids: z.array(z.string().uuid()).optional(),
      })
      .parse(input),
  )
  .handler(async ({ context, data }) => {
    const { upsertAiAgent } = await import("./supabase-db.server");
    const { organizationId, ...agentInput } = data;
    return upsertAiAgent(context.userId, organizationId, agentInput);
  });

export const archiveAiAgentFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid(), agentId: z.string().uuid() }).parse(input),
  )
  .handler(async ({ context, data }) => {
    const { archiveAiAgent } = await import("./supabase-db.server");
    await archiveAiAgent(context.userId, data.organizationId, data.agentId);
    return { ok: true };
  });

export const updateAgentToolFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid(),
        agentId: z.string().uuid(),
        toolName: ToolNameEnum,
        isEnabled: z.boolean(),
        requiresConfirmation: z.boolean(),
      })
      .parse(input),
  )
  .handler(async ({ context, data }) => {
    const { updateAgentToolPermission } = await import("./supabase-db.server");
    await updateAgentToolPermission(context.userId, data.organizationId, data);
    return { ok: true };
  });

export const testOrchestratorFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid(),
        message: z.string().trim().min(1).max(3000),
        explicitAgentId: z.string().uuid().optional(),
        language: z.enum(["uz", "ru", "en"]).optional(),
      })
      .parse(input),
  )
  .handler(async ({ context, data }) => {
    const { assertOrgAccess } = await import("./supabase-db.server");
    const { runHybridOrchestrator } = await import("./orchestrator.server");
    await assertOrgAccess(context.userId, data.organizationId, "operator");
    return runHybridOrchestrator({
      organizationId: data.organizationId,
      message: data.message,
      channelType: "website_widget",
      externalThreadId: `sandbox:${context.userId}`,
      customerExternalId: `sandbox:${context.userId}`,
      customerName: "Sandbox Tester",
      explicitAgentId: data.explicitAgentId ?? null,
      ...(data.language ? { preferredLanguage: data.language } : {}),
    });
  });

// Conversations & Handoffs
export const fetchConversationsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => OrgIdSchema.parse(input))
  .handler(async ({ context, data }) => {
    const { listConversationsAndHandoffs } = await import("./supabase-db.server");
    return listConversationsAndHandoffs(context.userId, data.organizationId);
  });

export const fetchConversationMessagesFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid(), conversationId: z.string().uuid() }).parse(input),
  )
  .handler(async ({ context, data }) => {
    const { listConversationMessages } = await import("./supabase-db.server");
    return listConversationMessages(context.userId, data.organizationId, data.conversationId);
  });

export const setConversationAiPausedFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid(),
        conversationId: z.string().uuid(),
        paused: z.boolean(),
      })
      .parse(input),
  )
  .handler(async ({ context, data }) => {
    const { setConversationAiPaused } = await import("./supabase-db.server");
    await setConversationAiPaused(
      context.userId,
      data.organizationId,
      data.conversationId,
      data.paused,
    );
    return { ok: true };
  });

// CRM
export const fetchCrmSnapshotFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => OrgIdSchema.parse(input))
  .handler(async ({ context, data }) => {
    const { listCrmSnapshot } = await import("./supabase-db.server");
    return listCrmSnapshot(context.userId, data.organizationId);
  });

export const saveProductCatalogFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid(),
        id: z.string().uuid().optional(),
        name: z.string().trim().min(1).max(200),
        sku: z.string().max(80).nullable().optional(),
        category: z.string().max(120).nullable().optional(),
        description: z.string().max(2000).nullable().optional(),
        price_uzs: z.number().min(0),
        stock_qty: z.number().int().min(0).nullable().optional(),
        is_active: z.boolean().optional(),
      })
      .parse(input),
  )
  .handler(async ({ context, data }) => {
    const { upsertProductCatalogItem } = await import("./supabase-db.server");
    const { organizationId, ...item } = data;
    return upsertProductCatalogItem(context.userId, organizationId, item);
  });

export const deleteProductCatalogFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid(), id: z.string().uuid() }).parse(input),
  )
  .handler(async ({ context, data }) => {
    const { deleteProductCatalogItem } = await import("./supabase-db.server");
    await deleteProductCatalogItem(context.userId, data.organizationId, data.id);
    return { ok: true };
  });

export const createManualLeadFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid(),
        title: z.string().trim().min(1).max(200),
        contact_name: z.string().max(140).optional(),
        contact_phone: z.string().max(40).optional(),
        estimated_value_uzs: z.number().min(0).optional(),
        notes: z.string().max(1000).optional(),
      })
      .parse(input),
  )
  .handler(async ({ context, data }) => {
    const { createManualLead } = await import("./supabase-db.server");
    const { organizationId, ...lead } = data;
    return createManualLead(context.userId, organizationId, lead);
  });

export const updateLeadStatusFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid(),
        leadId: z.string().uuid(),
        status: z.enum(["new", "contacted", "qualified", "proposal", "won", "lost"]),
      })
      .parse(input),
  )
  .handler(async ({ context, data }) => {
    const { updateLeadStatus } = await import("./supabase-db.server");
    await updateLeadStatus(context.userId, data.organizationId, data.leadId, data.status);
    return { ok: true };
  });

export const updateOrderStatusFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid(),
        orderId: z.string().uuid(),
        status: z.enum([
          "pending",
          "confirmed",
          "processing",
          "completed",
          "cancelled",
          "refunded",
        ]),
      })
      .parse(input),
  )
  .handler(async ({ context, data }) => {
    const { updateOrderStatus } = await import("./supabase-db.server");
    await updateOrderStatus(context.userId, data.organizationId, data.orderId, data.status);
    return { ok: true };
  });

export const updateAppointmentStatusFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid(),
        appointmentId: z.string().uuid(),
        status: z.enum(["scheduled", "confirmed", "completed", "cancelled", "no_show"]),
      })
      .parse(input),
  )
  .handler(async ({ context, data }) => {
    const { updateAppointmentStatus } = await import("./supabase-db.server");
    await updateAppointmentStatus(
      context.userId,
      data.organizationId,
      data.appointmentId,
      data.status,
    );
    return { ok: true };
  });

// Knowledge Hub & RAG
export const fetchKnowledgeHubFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => OrgIdSchema.parse(input))
  .handler(async ({ context, data }) => {
    const { listKnowledgeBasesAndSources } = await import("./supabase-db.server");
    return listKnowledgeBasesAndSources(context.userId, data.organizationId);
  });

export const createKnowledgeBaseFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid(),
        name: z.string().trim().min(1).max(160),
        description: z.string().max(400).optional(),
      })
      .parse(input),
  )
  .handler(async ({ context, data }) => {
    const { createKnowledgeBase } = await import("./supabase-db.server");
    return createKnowledgeBase(context.userId, data.organizationId, data.name, data.description);
  });

export const ingestKnowledgeSourceFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid(),
        knowledgeBaseId: z.string().uuid().optional(),
        sourceId: z.string().uuid().optional(),
        title: z.string().trim().min(1).max(200),
        sourceType: z.enum(["manual", "faq", "txt", "pdf", "docx", "csv", "json", "url"]),
        rawContent: z.string().max(60_000).optional(),
        sourceUrl: z.string().max(500).optional(),
        file: z
          .object({
            filename: z.string().max(240),
            mimeType: z.string().max(120),
            base64: z.string().max(3_500_000),
          })
          .optional(),
      })
      .parse(input),
  )
  .handler(async ({ context, data }) => {
    const { assertOrgAccess } = await import("./supabase-db.server");
    const { extractUploadedText, fetchSafeWebsiteUrlText, ingestKnowledgeSource } =
      await import("./knowledge-rag.server");
    await assertOrgAccess(context.userId, data.organizationId, "manager");

    let content = (data.rawContent ?? "").trim();
    if (data.sourceType === "url" && data.sourceUrl) {
      content = await fetchSafeWebsiteUrlText(data.sourceUrl);
    } else if (data.file) {
      content = extractUploadedText(data.file.filename, data.file.mimeType, data.file.base64);
    }
    if (!content) throw new Error("Knowledge document content cannot be empty.");

    return ingestKnowledgeSource({
      userId: context.userId,
      organizationId: data.organizationId,
      ...(data.knowledgeBaseId ? { knowledgeBaseId: data.knowledgeBaseId } : {}),
      ...(data.sourceId ? { sourceId: data.sourceId } : {}),
      title: data.title,
      sourceType: data.sourceType,
      rawContent: content,
      sourceUrl: data.sourceUrl ?? null,
      storageFile: data.file ?? null,
    });
  });

export const deleteKnowledgeSourceFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid(), sourceId: z.string().uuid() }).parse(input),
  )
  .handler(async ({ context, data }) => {
    const { deleteKnowledgeSource } = await import("./supabase-db.server");
    await deleteKnowledgeSource(context.userId, data.organizationId, data.sourceId);
    return { ok: true };
  });

export const testKnowledgeSearchFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid(),
        query: z.string().trim().min(1).max(500),
        knowledgeBaseId: z.string().uuid().optional(),
      })
      .parse(input),
  )
  .handler(async ({ context, data }) => {
    const { assertOrgAccess } = await import("./supabase-db.server");
    const { semanticSearchKnowledge } = await import("./knowledge-rag.server");
    await assertOrgAccess(context.userId, data.organizationId, "viewer");
    return semanticSearchKnowledge({
      organizationId: data.organizationId,
      query: data.query,
      knowledgeBaseIds: data.knowledgeBaseId ? [data.knowledgeBaseId] : null,
      limit: 6,
    });
  });

// Channels & Automations
export const fetchChannelsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => OrgIdSchema.parse(input))
  .handler(async ({ context, data }) => {
    const { listOrganizationChannels } = await import("./supabase-db.server");
    return listOrganizationChannels(context.userId, data.organizationId);
  });

export const saveChannelFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid(),
        id: z.string().uuid().optional(),
        channel_type: z.enum(["telegram", "website_widget", "voice_call", "whatsapp", "instagram"]),
        display_name: z.string().trim().min(1).max(120),
        external_handle: z.string().max(160).nullable().optional(),
        config: z.record(z.string(), z.any()).optional(),
        bot_token: z.string().max(300).optional(),
        webhook_secret: z.string().max(160).optional(),
        status: z.enum(["connected", "disconnected", "pending", "error"]).optional(),
      })
      .parse(input),
  )
  .handler(async ({ context, data }) => {
    const { saveOrganizationChannel } = await import("./supabase-db.server");
    const { organizationId, ...channelInput } = data;
    return saveOrganizationChannel(context.userId, organizationId, channelInput);
  });

export const fetchAutomationsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => OrgIdSchema.parse(input))
  .handler(async ({ context, data }) => {
    const { listAutomationWorkflows } = await import("./supabase-db.server");
    return listAutomationWorkflows(context.userId, data.organizationId);
  });

export const saveAutomationFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid(),
        id: z.string().uuid().optional(),
        name: z.string().trim().min(1).max(160),
        description: z.string().max(400).nullable().optional(),
        trigger_type: z.enum([
          "message_received",
          "keyword_match",
          "lead_created",
          "order_created",
          "appointment_booked",
          "handoff_requested",
          "scheduled",
        ]),
        trigger_config: z.record(z.string(), z.any()).optional(),
        is_active: z.boolean(),
        nodes: z.array(
          z.object({
            node_type: z.enum(["trigger", "condition", "action", "delay"]),
            action_type: z.string().max(80),
            config: z.record(z.string(), z.any()),
            sort_order: z.number().int().min(0),
          }),
        ),
      })
      .parse(input),
  )
  .handler(async ({ context, data }) => {
    const { upsertAutomationWorkflow } = await import("./supabase-db.server");
    const { organizationId, ...wf } = data;
    return upsertAutomationWorkflow(context.userId, organizationId, wf);
  });

// Billing & Analytics
export const fetchBillingFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => OrgIdSchema.parse(input))
  .handler(async ({ context, data }) => {
    const { getBillingSnapshot } = await import("./supabase-db.server");
    return getBillingSnapshot(context.userId, data.organizationId);
  });

export const requestPlanInvoiceFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid(), planSlug: z.string().max(60) }).parse(input),
  )
  .handler(async ({ context, data }) => {
    const { requestInvoiceForPlan } = await import("./supabase-db.server");
    return requestInvoiceForPlan(context.userId, data.organizationId, data.planSlug);
  });

export const fetchAnalyticsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid(),
        rangeDays: z.number().int().min(7).max(90).optional(),
      })
      .parse(input),
  )
  .handler(async ({ context, data }) => {
    const { getAnalyticsSnapshot } = await import("./supabase-db.server");
    return getAnalyticsSnapshot(context.userId, data.organizationId, data.rangeDays ?? 30);
  });

// Audit, Export, Delete & Super Admin
export const fetchAuditLogsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => OrgIdSchema.parse(input))
  .handler(async ({ context, data }) => {
    const { listAuditLogs } = await import("./supabase-db.server");
    return listAuditLogs(context.userId, data.organizationId);
  });

export const exportOrganizationFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => OrgIdSchema.parse(input))
  .handler(async ({ context, data }) => {
    const { exportOrganizationData } = await import("./supabase-db.server");
    return exportOrganizationData(context.userId, data.organizationId);
  });

export const deleteOrganizationFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => OrgIdSchema.parse(input))
  .handler(async ({ context, data }) => {
    const { deleteOrganizationAccount } = await import("./supabase-db.server");
    await deleteOrganizationAccount(context.userId, data.organizationId);
    return { ok: true };
  });

export const fetchSuperAdminOverviewFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { getSuperAdminOverview } = await import("./supabase-db.server");
    const { data: userRes } = await supabaseAdmin.auth.admin.getUserById(context.userId);
    return getSuperAdminOverview(context.userId, userRes?.user?.email);
  });

export const superAdminUpdateOrgFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        targetOrganizationId: z.string().uuid(),
        status: z.enum(["active", "suspended", "trial", "cancelled"]).optional(),
        planSlug: z.string().max(60).optional(),
      })
      .parse(input),
  )
  .handler(async ({ context, data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { superAdminUpdateOrganization } = await import("./supabase-db.server");
    const { data: userRes } = await supabaseAdmin.auth.admin.getUserById(context.userId);
    await superAdminUpdateOrganization(context.userId, userRes?.user?.email, data);
    return { ok: true };
  });

export const runLegacyBackfillFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { runLegacyUsersBackfill } = await import("./supabase-db.server");
    const { data: userRes } = await supabaseAdmin.auth.admin.getUserById(context.userId);
    return runLegacyUsersBackfill(context.userId, userRes?.user?.email);
  });
