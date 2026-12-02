import { corsHeaders, getServiceSupabase, jsonResponse } from "../_shared/supabase.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ ok: false, error: "Method not allowed" }, 405);
  }

  try {
    const url = new URL(req.url);
    const channelId = url.searchParams.get("channelId") ?? "";
    const secretHeader = req.headers.get("x-telegram-bot-api-secret-token") ?? "";
    const sb = getServiceSupabase();

    // Resolve organization & bot credentials strictly from server DB
    let query = sb
      .from("channel_credentials")
      .select("organization_id, channel_id, encrypted_bot_token, webhook_secret");
    if (channelId) {
      query = query.eq("channel_id", channelId);
    } else if (secretHeader) {
      query = query.eq("webhook_secret", secretHeader);
    }

    const { data: cred } = await query.maybeSingle();
    if (!cred || !cred.webhook_secret || cred.webhook_secret !== secretHeader) {
      return jsonResponse({ ok: false, error: "Unauthorized Telegram webhook" }, 401);
    }

    const update = await req.json();
    const externalEventId = String(update?.update_id ?? "");
    if (!externalEventId) {
      return jsonResponse({ ok: false, error: "Missing update_id" }, 400);
    }

    // Deduplicate webhook deliveries
    const { data: existingEvent } = await sb
      .from("external_events")
      .select("id")
      .eq("channel_type", "telegram")
      .eq("external_event_id", externalEventId)
      .maybeSingle();

    if (existingEvent) {
      return jsonResponse({ ok: true, duplicate: true });
    }

    await sb.from("external_events").insert({
      organization_id: cred.organization_id,
      channel_id: cred.channel_id,
      channel_type: "telegram",
      external_event_id: externalEventId,
      event_type: update.callback_query ? "callback_query" : "message",
      payload: update,
      status: "received",
    });

    const msg = update.message;
    if (!msg || msg.from?.is_bot) {
      return jsonResponse({ ok: true });
    }

    const chatId = String(msg.chat.id);
    const fullName =
      [msg.from?.first_name ?? msg.chat?.first_name, msg.from?.last_name ?? msg.chat?.last_name]
        .filter(Boolean)
        .join(" ")
        .trim() || "Telegram Mijoz";

    // Upsert customer identity
    const { data: identity } = await sb
      .from("customer_identities")
      .select("customer_id")
      .eq("organization_id", cred.organization_id)
      .eq("channel_type", "telegram")
      .eq("external_id", chatId)
      .maybeSingle();

    let customerId = identity?.customer_id;
    if (!customerId) {
      const { data: createdCust } = await sb
        .from("customers")
        .insert({
          organization_id: cred.organization_id,
          full_name: fullName,
          preferred_language:
            msg.from?.language_code === "ru"
              ? "ru"
              : msg.from?.language_code === "en"
                ? "en"
                : "uz",
        })
        .select("id")
        .single();
      customerId = createdCust?.id;
      if (customerId) {
        await sb.from("customer_identities").insert({
          organization_id: cred.organization_id,
          customer_id: customerId,
          channel_type: "telegram",
          external_id: chatId,
          username: msg.from?.username ?? null,
        });
      }
    }

    let { data: convo } = await sb
      .from("conversations")
      .select("id, ai_paused")
      .eq("organization_id", cred.organization_id)
      .eq("channel_type", "telegram")
      .eq("external_thread_id", chatId)
      .maybeSingle();

    if (!convo && customerId) {
      const { data: createdConvo } = await sb
        .from("conversations")
        .insert({
          organization_id: cred.organization_id,
          customer_id: customerId,
          channel_id: cred.channel_id,
          channel_type: "telegram",
          external_thread_id: chatId,
          status: "open",
        })
        .select("id, ai_paused")
        .single();
      convo = createdConvo;
    }

    const text = (msg.text ?? msg.caption ?? "").trim();
    if (convo && text) {
      await sb.from("messages").insert({
        organization_id: cred.organization_id,
        conversation_id: convo.id,
        sender_type: "customer",
        content_type: "text",
        content: text,
        external_message_id: String(msg.message_id),
      });
      await sb
        .from("conversations")
        .update({
          last_message_at: new Date().toISOString(),
          last_message_preview: text.slice(0, 140),
        })
        .eq("id", convo.id);
    }

    if (convo && !convo.ai_paused && text && cred.encrypted_bot_token) {
      const fnUrl = `${Deno.env.get("SUPABASE_URL")}/functions/v1/ai-orchestrator`;
      const aiRes = await fetch(fnUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`,
        },
        body: JSON.stringify({
          organizationId: cred.organization_id,
          conversationId: convo.id,
          channelType: "telegram",
          message: text,
          customerName: fullName,
        }),
      });
      const aiData = await aiRes.json().catch(() => null);
      if (aiData?.ok && aiData.reply) {
        await fetch(`https://api.telegram.org/bot${cred.encrypted_bot_token}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id: msg.chat.id, text: aiData.reply }),
        });
        await sb.from("messages").insert({
          organization_id: cred.organization_id,
          conversation_id: convo.id,
          sender_type: "ai",
          sender_agent_id: aiData.agentId ?? null,
          content_type: "text",
          content: aiData.reply,
          citations: aiData.citations ?? [],
          latency_ms: aiData.latencyMs ?? null,
        });
      }
    }

    await sb
      .from("external_events")
      .update({ status: "processed", processed_at: new Date().toISOString() })
      .eq("channel_type", "telegram")
      .eq("external_event_id", externalEventId);

    return jsonResponse({ ok: true });
  } catch (err) {
    return jsonResponse(
      { ok: false, error: err instanceof Error ? err.message : "Telegram webhook failed" },
      500,
    );
  }
});
