import {
  estimateProviderCostUsd,
  generateWithProvider,
  type ProviderMessage,
} from "./ai-providers.server";
import { AI_TOOL_SPECS, executeAuthorizedAiTool } from "./ai-tools.server";
import { dispatchAutomationTrigger } from "./automation-engine.server";
import { semanticSearchKnowledge } from "./knowledge-rag.server";
import { getRawAdminSupabase, writeErrorLog } from "./supabase-db.server";
import type {
  AgentToolRecord,
  AiAgentRecord,
  ChannelType,
  KnowledgeSearchHit,
  ToolName,
} from "./saas-types";

export interface OrchestratorInput {
  organizationId: string;
  message: string;
  channelType: ChannelType;
  channelId?: string | null;
  externalThreadId?: string | null;
  customerExternalId?: string | null;
  customerName?: string | null;
  customerUsername?: string | null;
  preferredLanguage?: "uz" | "ru" | "en";
  contentType?: "text" | "voice" | "call_transcript";
  explicitAgentId?: string | null;
  delegationDepth?: number;
  parentExecutionId?: string | null;
}

export interface OrchestratorOutput {
  ok: boolean;
  skipped?: boolean;
  skipReason?: string;
  reply: string;
  agentId: string | null;
  agentName: string;
  intent: string;
  language: "uz" | "ru" | "en";
  conversationId: string | null;
  customerId: string | null;
  citations: KnowledgeSearchHit[];
  toolEvents: Array<{ toolName: string; ok: boolean; requiresConfirmation?: boolean }>;
  latencyMs: number;
  tokensUsed: number;
  error?: string;
}

export function detectLanguageAndDialects(
  text: string,
  hint?: "uz" | "ru" | "en",
): "uz" | "ru" | "en" {
  const lower = text.toLowerCase();
  if (/[ўқғҳЎҚҒҲ]/.test(text)) {
    return "uz";
  }
  if (/[а-яёА-ЯЁ]/.test(text)) {
    if (/(салом|ассалом|нарх|нечпул|қанча|яхши|раҳмат|буюртма|қабул|ёрдам)/i.test(lower)) {
      return "uz";
    }
    return "ru";
  }
  if (
    /o[‘']|g[‘']|\b(salom|assalom\w*|qachon|qayer\w*|qatta\w*|qattan|qatga|narx\w*|nechpul|necha|nechchi|neshe|kurs\w*|rahmat|raxmet|iltimos|yordam|malumot|ma'lumot|bopti|bo‘pti|boldi|bo‘ldi|\w*votti|gap\w*|nima\w*|qancha|aka\w*|opa\w*|uzr|kerak|bor\b|bormi|nisha|galjak|getjak|jaqsi|qalay|xub|chotki|cho‘tki|skidka|zapis\w*|raspisanie|lokatsiya|qabul\w*|buyurtma\w*|ro‘yxat\w*|royxat\w*|yozil\w*)\b/i.test(
      lower,
    )
  ) {
    return "uz";
  }
  if (
    /\b(hello|hi|hey|price|cost|hours|address|help|thanks|thank you|course|appointment|consultation|schedule|order|operator)\b/i.test(
      lower,
    )
  ) {
    return "en";
  }
  return hint ?? "uz";
}

export function detectIntent(text: string): string {
  const lower = text.toLowerCase();
  if (/\b(operator|human|manager|admin|jonli|odam bilan|человек|оператор|менеджер)/i.test(lower)) {
    return "escalation";
  }
  if (
    /\b(muammo|xato|ishlamay|kelmadi|shikoyat|yordam|support|issue|problem|помощь|проблема|ошибк)/i.test(
      lower,
    )
  ) {
    return "support";
  }
  if (/\b(buyurtma|zakaz|order|sotib|kupit|купить|заказ|оформит)/i.test(lower)) {
    return "order";
  }
  if (
    /\b(yozil|zapis|qabul|vaqt|uchrashuv|book|appointment|schedule|запис|прием|время)/i.test(lower)
  ) {
    return "booking";
  }
  if (
    /\b(narx|pul|qancha|nechpul|chegirma|skidka|price|cost|tarif|сколько|цена|прайс|тариф)/i.test(
      lower,
    )
  ) {
    return "sales";
  }
  if (
    /\b(qanday|malumot|ma'lumot|batafsil|dastur|shart|explain|details|info|как|подробнее|услови)/i.test(
      lower,
    )
  ) {
    return "consultation";
  }
  return "general";
}

function selectBestAgent(
  agents: AiAgentRecord[],
  intent: string,
  assignedAgentId?: string | null,
  explicitAgentId?: string | null,
): AiAgentRecord | null {
  const active = agents.filter((a) => a.status === "active");
  if (active.length === 0) return null;

  if (explicitAgentId) {
    const found = active.find((a) => a.id === explicitAgentId);
    if (found) return found;
  }

  const intentTemplateMap: Record<string, AiAgentRecord["template_type"][]> = {
    sales: ["sales_manager", "consultant"],
    order: ["order_manager", "sales_manager"],
    booking: ["booking_assistant", "receptionist"],
    support: ["customer_support", "receptionist"],
    consultation: ["consultant", "sales_manager"],
    escalation: ["customer_support", "receptionist"],
  };

  const preferredTemplates = intentTemplateMap[intent];
  if (preferredTemplates) {
    for (const tpl of preferredTemplates) {
      const match = active.find((a) => a.template_type === tpl);
      if (match) return match;
    }
  }

  if (assignedAgentId) {
    const assigned = active.find((a) => a.id === assignedAgentId);
    if (assigned) return assigned;
  }

  return active.find((a) => a.is_orchestrator_default) ?? active[0] ?? null;
}

function buildAgentSystemPrompt(params: {
  orgName: string;
  orgType: string;
  orgPhone: string | null;
  orgAddress: string | null;
  orgHours: string | null;
  agent: AiAgentRecord;
  language: "uz" | "ru" | "en";
  intent: string;
  citations: KnowledgeSearchHit[];
  escalationContact: string | null;
}): string {
  const langLabel =
    params.language === "ru" ? "Russian" : params.language === "en" ? "English" : "Uzbek";

  const kbBlock =
    params.citations.length > 0
      ? params.citations
          .map((c, idx) => `[Source ${idx + 1}: ${c.source_title}]\n${c.content}`)
          .join("\n\n")
      : "No matching knowledge base entries retrieved for this turn.";

  return [
    `You are "${params.agent.name}", working as "${params.agent.job_role}" for organization "${params.orgName}".`,
    `Organization type: ${params.orgType}.`,
    params.orgHours ? `Working hours: ${params.orgHours}.` : "",
    params.orgAddress ? `Address: ${params.orgAddress}.` : "",
    params.orgPhone || params.escalationContact
      ? `Human contact: ${params.escalationContact || params.orgPhone}.`
      : "",
    `Personality & style: ${params.agent.communication_style}. ${params.agent.personality}`,
    `Role instructions:\n${params.agent.system_instructions}`,
    `Detected intent: ${params.intent}. Respond concisely and helpfully in ${langLabel}.`,
    `Multi-dialect Uzbek fluency: Seamlessly understand all 12 Uzbek regional dialects (Toshkent, Farg'ona, Andijon, Namangan, Samarqand, Buxoro, Xorazm, Qoraqalpog'iston, Qashqadaryo, Surxondaryo, Jizzax, Sirdaryo/Navoiy), Cyrillic Uzbek, Latin typos without apostrophes, plus Russian and English.`,
    `Strict accuracy rules: NEVER invent prices, policies, addresses, or schedules. If required knowledge is missing, use your fallback behavior: "${params.agent.fallback_behavior}".`,
    `Authorized Knowledge Context:\n${kbBlock}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

export async function runHybridOrchestrator(input: OrchestratorInput): Promise<OrchestratorOutput> {
  const startedAt = Date.now();
  const language = detectLanguageAndDialects(input.message, input.preferredLanguage);
  const intent = detectIntent(input.message);
  const depth = input.delegationDepth ?? 0;

  const admin = getRawAdminSupabase();
  if (!admin) {
    return {
      ok: false,
      reply: "Database not configured.",
      agentId: null,
      agentName: "AI Operator",
      intent,
      language,
      conversationId: null,
      customerId: null,
      citations: [],
      toolEvents: [],
      latencyMs: Date.now() - startedAt,
      tokensUsed: 0,
      error: "Supabase admin unavailable",
    };
  }

  try {
    // 1. Load organization, settings, subscription plan quota
    const monthStart = `${new Date().toISOString().slice(0, 7)}-01T00:00:00.000Z`;
    const [{ data: org }, { data: orgSettings }, { data: sub }, { data: monthUsage }] =
      await Promise.all([
        admin.from("organizations").select("*").eq("id", input.organizationId).single(),
        admin
          .from("organization_settings")
          .select("*")
          .eq("organization_id", input.organizationId)
          .maybeSingle(),
        admin
          .from("subscriptions")
          .select("status, plans(*)")
          .eq("organization_id", input.organizationId)
          .maybeSingle(),
        admin
          .from("usage_records")
          .select("quantity")
          .eq("organization_id", input.organizationId)
          .eq("metric_type", "message")
          .gte("recorded_at", monthStart),
      ]);

    if (!org) {
      throw new Error("Organization not found.");
    }
    if (org.status === "suspended") {
      return {
        ok: false,
        skipped: true,
        skipReason: "Organization suspended",
        reply: "Tashkilot hisobi vaqtincha to‘xtatilgan.",
        agentId: null,
        agentName: "AI Operator",
        intent,
        language,
        conversationId: null,
        customerId: null,
        citations: [],
        toolEvents: [],
        latencyMs: Date.now() - startedAt,
        tokensUsed: 0,
      };
    }

    const planMaxMessages =
      (sub?.plans as { max_monthly_messages?: number } | null)?.max_monthly_messages ?? 300;
    const usedMessages = (monthUsage ?? []).reduce((s, r) => s + Number(r.quantity ?? 0), 0);
    if (usedMessages >= planMaxMessages) {
      return {
        ok: false,
        skipped: true,
        skipReason: "Monthly message quota exceeded",
        reply:
          language === "ru"
            ? "Месячный лимит AI-сообщений тарифа исчерпан. Пожалуйста, свяжитесь с администратором."
            : language === "en"
              ? "Monthly AI message quota has been reached for this workspace. Please contact an administrator."
              : "Tashkilotning oylik AI xabar limiti tugadi. Davom etish uchun tarifni yangilang.",
        agentId: null,
        agentName: "AI Operator",
        intent,
        language,
        conversationId: null,
        customerId: null,
        citations: [],
        toolEvents: [],
        latencyMs: Date.now() - startedAt,
        tokensUsed: 0,
      };
    }

    // 2. Upsert Customer & Conversation
    let customerId: string | null = null;
    const extId = input.customerExternalId?.trim() || null;

    if (extId) {
      const { data: identity } = await admin
        .from("customer_identities")
        .select("customer_id")
        .eq("organization_id", input.organizationId)
        .eq("channel_type", input.channelType)
        .eq("external_id", extId)
        .maybeSingle();
      if (identity?.customer_id) {
        customerId = identity.customer_id as string;
      }
    }

    if (!customerId) {
      const { data: newCust } = await admin
        .from("customers")
        .insert({
          organization_id: input.organizationId,
          full_name: input.customerName?.trim() || "Mijoz",
          telegram_username: input.customerUsername ?? null,
          telegram_chat_id:
            input.channelType === "telegram" && extId && !Number.isNaN(Number(extId))
              ? Number(extId)
              : null,
          preferred_language: language,
        })
        .select("id")
        .single();
      customerId = newCust?.id ?? null;

      if (customerId && extId) {
        await admin
          .from("customer_identities")
          .upsert(
            {
              organization_id: input.organizationId,
              customer_id: customerId,
              channel_type: input.channelType,
              external_id: extId,
              username: input.customerUsername ?? null,
            },
            { onConflict: "organization_id,channel_type,external_id" },
          )
          .then(undefined, () => {});
      }
    } else {
      await admin
        .from("customers")
        .update({
          last_seen_at: new Date().toISOString(),
          preferred_language: language,
          ...(input.customerName ? { full_name: input.customerName.trim() } : {}),
        })
        .eq("id", customerId);
    }

    // Find or create Conversation
    let conversationId: string | null = null;
    let conversationAiPaused = false;
    let currentConvoMsgCount = 0;
    let currentConvoAiCount = 0;

    if (input.externalThreadId) {
      const { data: existingConv } = await admin
        .from("conversations")
        .select("id, ai_paused, message_count, ai_reply_count, assigned_agent_id")
        .eq("organization_id", input.organizationId)
        .eq("channel_type", input.channelType)
        .eq("external_thread_id", input.externalThreadId)
        .maybeSingle();

      if (existingConv) {
        conversationId = existingConv.id as string;
        conversationAiPaused = Boolean(existingConv.ai_paused);
        currentConvoMsgCount = Number(existingConv.message_count ?? 0);
        currentConvoAiCount = Number(existingConv.ai_reply_count ?? 0);
      }
    }

    if (!conversationId && customerId) {
      const { data: newConv } = await admin
        .from("conversations")
        .insert({
          organization_id: input.organizationId,
          customer_id: customerId,
          channel_id: input.channelId ?? null,
          channel_type: input.channelType,
          external_thread_id: input.externalThreadId ?? null,
          status: "open",
          detected_language: language,
          intent,
          last_message_preview: input.message.slice(0, 140),
        })
        .select("id")
        .single();
      conversationId = newConv?.id ?? null;
    }

    // Record customer message
    if (conversationId) {
      await admin.from("messages").insert({
        organization_id: input.organizationId,
        conversation_id: conversationId,
        sender_type: "customer",
        sender_id: customerId,
        content: input.message,
        content_type: input.contentType ?? "text",
        language,
      });
      await admin
        .from("conversations")
        .update({
          message_count: currentConvoMsgCount + 1,
          last_message_preview: input.message.slice(0, 140),
          last_message_at: new Date().toISOString(),
          detected_language: language,
          intent,
        })
        .eq("id", conversationId);
    }

    // Fire incoming message automation trigger cleanly
    await dispatchAutomationTrigger({
      organizationId: input.organizationId,
      triggerType: "message_received",
      payload: {
        conversationId,
        customerId,
        customerName: input.customerName,
        channelType: input.channelType,
        messageText: input.message,
        language,
        intent,
      },
    }).catch(() => {});

    // Check if AI is paused (human operator took over)
    if (conversationAiPaused) {
      return {
        ok: true,
        skipped: true,
        skipReason: "AI paused during human handoff",
        reply: "",
        agentId: null,
        agentName: "Human Operator",
        intent,
        language,
        conversationId,
        customerId,
        citations: [],
        toolEvents: [],
        latencyMs: Date.now() - startedAt,
        tokensUsed: 0,
      };
    }

    // 3. Load Agents, Assignments, Tools & Knowledge Access
    const [{ data: agents }, { data: assignment }, { data: allTools }, { data: kbAccess }] =
      await Promise.all([
        admin.from("ai_agents").select("*").eq("organization_id", input.organizationId),
        input.channelId
          ? admin
              .from("agent_assignments")
              .select("agent_id")
              .eq("organization_id", input.organizationId)
              .eq("channel_id", input.channelId)
              .order("priority", { ascending: true })
              .limit(1)
              .maybeSingle()
          : Promise.resolve({ data: null }),
        admin.from("agent_tools").select("*").eq("organization_id", input.organizationId),
        admin
          .from("knowledge_access")
          .select("agent_id, knowledge_base_id, can_read")
          .eq("organization_id", input.organizationId),
      ]);

    const selectedAgent = selectBestAgent(
      (agents ?? []) as AiAgentRecord[],
      intent,
      assignment?.agent_id as string | undefined,
      input.explicitAgentId,
    );

    if (!selectedAgent) {
      const fallback = "Tashkilotda faol AI xodim topilmadi. Administrator bilan bog‘laning.";
      return {
        ok: false,
        reply: fallback,
        agentId: null,
        agentName: "AI Operator",
        intent,
        language,
        conversationId,
        customerId,
        citations: [],
        toolEvents: [],
        latencyMs: Date.now() - startedAt,
        tokensUsed: 0,
        error: "No active AI employees configured",
      };
    }

    const agentTools = ((allTools ?? []) as AgentToolRecord[]).filter(
      (t) => t.agent_id === selectedAgent.id && t.is_enabled,
    );

    const allowedKbIds = (kbAccess ?? [])
      .filter((k) => k.agent_id === selectedAgent.id && k.can_read)
      .map((k) => k.knowledge_base_id as string);

    // 4. Semantic Knowledge Hub Retrieval scoped to this agent
    const citations = await semanticSearchKnowledge({
      organizationId: input.organizationId,
      query: input.message,
      knowledgeBaseIds: allowedKbIds.length > 0 ? allowedKbIds : null,
      limit: 5,
    });

    // 5. Load recent conversation history for context
    let historyMessages: ProviderMessage[] = [];
    if (conversationId) {
      const { data: recentMsgs } = await admin
        .from("messages")
        .select("sender_type, content")
        .eq("conversation_id", conversationId)
        .order("created_at", { ascending: false })
        .limit(11);
      // Exclude the just-inserted latest user turn
      const chronological = (recentMsgs ?? []).slice(1).reverse();
      historyMessages = chronological.map((m) => ({
        role: m.sender_type === "customer" ? "user" : "assistant",
        text: String(m.content),
      }));
    }

    const systemInstruction = buildAgentSystemPrompt({
      orgName: String(org.name),
      orgType: String(org.organization_type || "company"),
      orgPhone: (org.phone as string | null) ?? null,
      orgAddress: (org.address as string | null) ?? null,
      orgHours: (org.working_hours as string | null) ?? null,
      agent: selectedAgent,
      language,
      intent,
      citations,
      escalationContact: (orgSettings?.human_escalation_contact as string | null) ?? null,
    });

    const providerToolSpecs = agentTools
      .map((t) => AI_TOOL_SPECS[t.tool_name as ToolName])
      .filter((spec): spec is NonNullable<typeof spec> => Boolean(spec));

    // 6. Controlled Agent Reasoning + Authorized Tool Calling Loop (max 3 iterations)
    const loopMessages: ProviderMessage[] = [
      ...historyMessages,
      { role: "user", text: input.message },
    ];
    let totalInTokens = 0;
    let totalOutTokens = 0;
    const toolEvents: Array<{ toolName: string; ok: boolean; requiresConfirmation?: boolean }> = [];
    let finalReply = "";
    let usedModel = selectedAgent.ai_model;
    let execStatus: "success" | "failed" | "timeout" | "escalated" = "success";
    let execError: string | null = null;

    const maxDepth = Number(orgSettings?.max_delegation_depth ?? 3);

    for (let step = 0; step < 3; step++) {
      if (Date.now() - startedAt > (selectedAgent.timeout_ms || 25_000)) {
        execStatus = "timeout";
        execError = "Agent execution exceeded configured timeout.";
        break;
      }

      const gen = await generateWithProvider({
        provider: selectedAgent.ai_provider,
        model: selectedAgent.ai_model,
        systemInstruction,
        messages: loopMessages,
        tools: providerToolSpecs,
        maxTokens: selectedAgent.max_tokens_per_turn || 1024,
        timeoutMs: selectedAgent.timeout_ms || 25_000,
      });

      totalInTokens += gen.inputTokens;
      totalOutTokens += gen.outputTokens;
      usedModel = gen.model;

      if (!gen.ok) {
        execStatus = "failed";
        execError = gen.error ?? "AI generation failed";
        break;
      }

      if (gen.toolCalls.length === 0) {
        finalReply = gen.text;
        break;
      }

      // Execute authorized tools
      const toolSummaries: string[] = [];
      for (const tc of gen.toolCalls) {
        const toolRes = await executeAuthorizedAiTool(
          {
            organizationId: input.organizationId,
            agentId: selectedAgent.id,
            conversationId,
            customerId,
            channelType: input.channelType,
          },
          agentTools,
          tc.name,
          tc.args,
        );
        toolEvents.push({
          toolName: toolRes.toolName,
          ok: toolRes.ok,
          ...(toolRes.requiresConfirmation ? { requiresConfirmation: true } : {}),
        });
        if (toolRes.toolName === "transfer_to_human" && toolRes.ok) {
          execStatus = "escalated";
        }
        toolSummaries.push(`Tool ${tc.name} result: ${JSON.stringify(toolRes.output)}`);
      }

      loopMessages.push({
        role: "assistant",
        text: gen.text || `Executed tool(s): ${gen.toolCalls.map((t) => t.name).join(", ")}`,
      });
      loopMessages.push({
        role: "user",
        text: `System tool output (use these verified facts in your response to the customer):\n${toolSummaries.join("\n")}`,
      });

      if (step === 2 && !finalReply && gen.text) {
        finalReply = gen.text;
      }
    }

    if (!finalReply) {
      finalReply =
        selectedAgent.fallback_behavior ||
        (language === "ru"
          ? "Сейчас возникла временная задержка. Пожалуйста, свяжитесь с нашим оператором."
          : language === "en"
            ? "I encountered a temporary issue preparing your answer. Please contact our specialist."
            : "Hozir javob tayyorlashda vaqtincha muammo yuz berdi. Operatorimiz bilan bog‘lanishingiz mumkin.");
    }

    const latencyMs = Date.now() - startedAt;
    const tokensUsed = totalInTokens + totalOutTokens;
    const estCost = estimateProviderCostUsd(
      selectedAgent.ai_provider,
      usedModel,
      totalInTokens,
      totalOutTokens,
    );

    // 7. Persist assistant reply, execution log, and usage metrics
    if (conversationId) {
      await admin.from("messages").insert({
        organization_id: input.organizationId,
        conversation_id: conversationId,
        sender_type: "ai_agent",
        agent_id: selectedAgent.id,
        content: finalReply,
        content_type: "text",
        language,
        latency_ms: latencyMs,
        tokens_used: tokensUsed,
        citations: citations.map((c) => ({
          source_id: c.source_id,
          title: c.source_title,
          similarity: Math.round(c.similarity * 100) / 100,
        })),
        tool_calls: toolEvents,
      });

      await admin
        .from("conversations")
        .update({
          assigned_agent_id: selectedAgent.id,
          message_count: currentConvoMsgCount + 2,
          ai_reply_count: currentConvoAiCount + 1,
          last_message_preview: finalReply.slice(0, 140),
          last_message_at: new Date().toISOString(),
        })
        .eq("id", conversationId);
    }

    await admin.from("agent_executions").insert({
      organization_id: input.organizationId,
      conversation_id: conversationId,
      agent_id: selectedAgent.id,
      parent_execution_id: input.parentExecutionId ?? null,
      intent,
      detected_language: language,
      provider: selectedAgent.ai_provider,
      model: usedModel,
      input_tokens: totalInTokens,
      output_tokens: totalOutTokens,
      latency_ms: latencyMs,
      tool_calls: toolEvents,
      delegation_depth: Math.min(depth, maxDepth),
      status: execStatus,
      error_message: execError,
    });

    await admin.from("usage_records").insert([
      {
        organization_id: input.organizationId,
        metric_type: "message",
        quantity: 1,
        cost_usd: estCost,
        metadata: { channel: input.channelType, agent_id: selectedAgent.id },
      },
      ...(tokensUsed > 0
        ? [
            {
              organization_id: input.organizationId,
              metric_type: "token",
              quantity: tokensUsed,
              cost_usd: 0,
              metadata: { provider: selectedAgent.ai_provider, model: usedModel },
            },
          ]
        : []),
    ]);

    return {
      ok: execStatus !== "failed",
      reply: finalReply,
      agentId: selectedAgent.id,
      agentName: selectedAgent.name,
      intent,
      language,
      conversationId,
      customerId,
      citations,
      toolEvents,
      latencyMs,
      tokensUsed,
      ...(execError ? { error: execError } : {}),
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : "Orchestrator error";
    await writeErrorLog({
      organizationId: input.organizationId,
      source: "hybrid_orchestrator",
      severity: "error",
      message: errMsg,
      context: { channelType: input.channelType, intent, language },
    });
    return {
      ok: false,
      reply: "Vaqtincha texnik nosozlik yuz berdi. Iltimos, birozdan so‘ng qayta urinib ko‘ring.",
      agentId: null,
      agentName: "AI Operator",
      intent,
      language,
      conversationId: null,
      customerId: null,
      citations: [],
      toolEvents: [],
      latencyMs: Date.now() - startedAt,
      tokensUsed: 0,
      error: errMsg,
    };
  }
}
