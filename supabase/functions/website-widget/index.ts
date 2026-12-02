import { corsHeaders, getServiceSupabase, jsonResponse } from "../_shared/supabase.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const sb = getServiceSupabase();
  if (req.method === "GET") {
    const url = new URL(req.url);
    const orgId = url.searchParams.get("org") ?? "";
    if (!orgId) return jsonResponse({ ok: false, error: "org is required" }, 400);

    const [{ data: org }, { data: settings }] = await Promise.all([
      sb.from("organizations").select("id, name, org_type").eq("id", orgId).maybeSingle(),
      sb
        .from("organization_settings")
        .select("widget_config, default_language")
        .eq("organization_id", orgId)
        .maybeSingle(),
    ]);
    if (!org) return jsonResponse({ ok: false, error: "Organization not found" }, 404);
    return jsonResponse({
      ok: true,
      organizationId: org.id,
      organizationName: org.name,
      widgetConfig: settings?.widget_config ?? {},
      defaultLanguage: settings?.default_language ?? "uz",
    });
  }

  if (req.method !== "POST") {
    return jsonResponse({ ok: false, error: "Method not allowed" }, 405);
  }

  try {
    const body = await req.json();
    const orgId = String(body.organizationId ?? "").trim();
    const visitorId = String(body.visitorId ?? "").trim();
    const message = String(body.message ?? "").trim();
    if (!orgId || !visitorId || !message) {
      return jsonResponse(
        { ok: false, error: "organizationId, visitorId, and message are required" },
        400,
      );
    }

    const { data: identity } = await sb
      .from("customer_identities")
      .select("customer_id")
      .eq("organization_id", orgId)
      .eq("channel_type", "website_widget")
      .eq("external_id", visitorId)
      .maybeSingle();

    let customerId = identity?.customer_id;
    if (!customerId) {
      const { data: createdCust } = await sb
        .from("customers")
        .insert({
          organization_id: orgId,
          full_name: body.visitorName ? String(body.visitorName) : "Website Visitor",
        })
        .select("id")
        .single();
      customerId = createdCust?.id;
      if (customerId) {
        await sb.from("customer_identities").insert({
          organization_id: orgId,
          customer_id: customerId,
          channel_type: "website_widget",
          external_id: visitorId,
        });
      }
    }

    let { data: convo } = await sb
      .from("conversations")
      .select("id, ai_paused")
      .eq("organization_id", orgId)
      .eq("channel_type", "website_widget")
      .eq("external_thread_id", visitorId)
      .maybeSingle();

    if (!convo && customerId) {
      const { data: createdConvo } = await sb
        .from("conversations")
        .insert({
          organization_id: orgId,
          customer_id: customerId,
          channel_type: "website_widget",
          external_thread_id: visitorId,
          status: "open",
        })
        .select("id, ai_paused")
        .single();
      convo = createdConvo;
    }

    if (convo) {
      await sb.from("messages").insert({
        organization_id: orgId,
        conversation_id: convo.id,
        sender_type: "customer",
        content_type: "text",
        content: message,
      });
    }

    if (convo?.ai_paused) {
      return jsonResponse({ ok: true, aiPaused: true, reply: null, conversationId: convo.id });
    }

    const fnUrl = `${Deno.env.get("SUPABASE_URL")}/functions/v1/ai-orchestrator`;
    const aiRes = await fetch(fnUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`,
      },
      body: JSON.stringify({
        organizationId: orgId,
        conversationId: convo?.id,
        channelType: "website_widget",
        message,
        language: body.language,
      }),
    });
    const aiData = await aiRes.json();
    if (convo && aiData?.ok && aiData.reply) {
      await sb.from("messages").insert({
        organization_id: orgId,
        conversation_id: convo.id,
        sender_type: "ai",
        sender_agent_id: aiData.agentId ?? null,
        content_type: "text",
        content: aiData.reply,
        citations: aiData.citations ?? [],
        latency_ms: aiData.latencyMs ?? null,
      });
      await sb
        .from("conversations")
        .update({
          last_message_at: new Date().toISOString(),
          last_message_preview: aiData.reply.slice(0, 140),
        })
        .eq("id", convo.id);
    }

    return jsonResponse({ ...aiData, conversationId: convo?.id ?? null });
  } catch (err) {
    return jsonResponse(
      { ok: false, error: err instanceof Error ? err.message : "Website widget error" },
      500,
    );
  }
});
