import { corsHeaders, getServiceSupabase, jsonResponse } from "../_shared/supabase.ts";

interface OrchestratorRequest {
  organizationId: string;
  conversationId?: string;
  channelType?: string;
  message: string;
  customerName?: string;
  language?: "uz" | "uz_cyrl" | "ru" | "en";
}

async function embedQuery(apiKey: string, text: string): Promise<number[] | null> {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-2:embedContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        content: { parts: [{ text }] },
        outputDimensionality: 1536,
      }),
    },
  );
  if (!res.ok) return null;
  const data = await res.json();
  return Array.isArray(data?.embedding?.values) ? data.embedding.values : null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ ok: false, error: "Method not allowed" }, 405);
  }

  const startedAt = Date.now();
  try {
    const body = (await req.json()) as OrchestratorRequest;
    if (!body.organizationId || !body.message?.trim()) {
      return jsonResponse({ ok: false, error: "organizationId and message are required" }, 400);
    }

    const sb = getServiceSupabase();
    const geminiKey = Deno.env.get("GEMINI_API_KEY") ?? "";
    if (!geminiKey) {
      return jsonResponse({ ok: false, error: "GEMINI_API_KEY is not configured" }, 500);
    }

    const [{ data: org }, { data: settings }, { data: agents }] = await Promise.all([
      sb.from("organizations").select("*").eq("id", body.organizationId).single(),
      sb
        .from("organization_settings")
        .select("*")
        .eq("organization_id", body.organizationId)
        .maybeSingle(),
      sb
        .from("ai_agents")
        .select("*")
        .eq("organization_id", body.organizationId)
        .eq("status", "active"),
    ]);

    if (!org) {
      return jsonResponse({ ok: false, error: "Organization not found" }, 404);
    }

    const activeAgents = agents ?? [];
    const selectedAgent =
      activeAgents.find((a) => a.is_default) ??
      activeAgents.find((a) => a.is_orchestrator) ??
      activeAgents[0] ??
      null;

    // Semantic RAG search
    let citations: Array<{ sourceId: string; title: string; snippet: string; similarity: number }> =
      [];
    const queryEmbedding = await embedQuery(geminiKey, body.message);
    if (queryEmbedding) {
      const { data: matches } = await sb.rpc("match_knowledge_chunks", {
        p_organization_id: body.organizationId,
        p_query_embedding: queryEmbedding,
        p_match_count: 5,
        p_similarity_threshold: 0.42,
      });
      if (Array.isArray(matches)) {
        citations = matches.map((m) => ({
          sourceId: m.source_id,
          title: m.title,
          snippet: String(m.content).slice(0, 220),
          similarity: Number(m.similarity ?? 0),
        }));
      }
    }

    if (citations.length === 0) {
      const { data: fallbackSources } = await sb
        .from("knowledge_sources")
        .select("id, title, raw_content")
        .eq("organization_id", body.organizationId)
        .eq("status", "ready")
        .limit(8);
      citations = (fallbackSources ?? []).map((s) => ({
        sourceId: s.id,
        title: s.title,
        snippet: String(s.raw_content).slice(0, 400),
        similarity: 1,
      }));
    }

    const kbContext =
      citations.length > 0
        ? citations.map((c, i) => `${i + 1}. ${c.title}: ${c.snippet}`).join("\n")
        : "No knowledge base entries found.";

    const systemInstruction = [
      `You are "${selectedAgent?.name ?? "AI Operator"}", representing "${org.name}".`,
      org.address ? `Address: ${org.address}` : "",
      settings?.working_hours ? `Working hours: ${settings.working_hours}` : "",
      settings?.human_handoff_phone ? `Human contact: ${settings.human_handoff_phone}` : "",
      `Understand all 12 Uzbek regional dialects, Russian, and English effortlessly.`,
      `Answer concisely from Knowledge Base below; never invent prices or policies.`,
      `\nKnowledge Base:\n${kbContext}`,
    ]
      .filter(Boolean)
      .join("\n");

    const model = selectedAgent?.ai_model || "gemini-3.1-flash-lite";
    const genRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(geminiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemInstruction }] },
          contents: [{ role: "user", parts: [{ text: body.message }] }],
        }),
      },
    );

    const genJson = await genRes.json();
    const replyText =
      genJson?.candidates?.[0]?.content?.parts
        ?.map((p: { text?: string }) => p.text ?? "")
        .join("")
        .trim() ||
      settings?.fallback_message ||
      "Iltimos, operatorimiz bilan bog'laning.";

    const latencyMs = Date.now() - startedAt;
    const inputTokens = Number(genJson?.usageMetadata?.promptTokenCount ?? 0);
    const outputTokens = Number(genJson?.usageMetadata?.candidatesTokenCount ?? 0);

    await sb.from("agent_executions").insert({
      organization_id: body.organizationId,
      agent_id: selectedAgent?.id ?? null,
      conversation_id: body.conversationId ?? null,
      intent: "customer_inquiry",
      detected_language: body.language ?? org.primary_language ?? "uz",
      provider: "gemini",
      model,
      status: "completed",
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      latency_ms: latencyMs,
    });

    const periodMonth = new Date().toISOString().slice(0, 7);
    await sb.from("usage_records").insert([
      {
        organization_id: body.organizationId,
        period_month: periodMonth,
        metric_type: "messages",
        quantity: 1,
      },
      {
        organization_id: body.organizationId,
        period_month: periodMonth,
        metric_type: "tokens",
        quantity: inputTokens + outputTokens,
      },
    ]);

    return jsonResponse({
      ok: true,
      reply: replyText,
      agentId: selectedAgent?.id ?? null,
      agentName: selectedAgent?.name ?? "AI Operator",
      citations,
      latencyMs,
    });
  } catch (err) {
    return jsonResponse(
      { ok: false, error: err instanceof Error ? err.message : "Orchestrator error" },
      500,
    );
  }
});
