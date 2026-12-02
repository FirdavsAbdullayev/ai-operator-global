import { corsHeaders, getServiceSupabase, jsonResponse } from "../_shared/supabase.ts";

async function hmacSha256Hex(secret: string, payload: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ ok: false, error: "Method not allowed" }, 405);
  }

  try {
    const url = new URL(req.url);
    const provider = url.searchParams.get("provider") ?? "";
    const rawBody = await req.text();
    const sb = getServiceSupabase();

    if (provider === "stripe") {
      const secret = Deno.env.get("STRIPE_WEBHOOK_SECRET") ?? "";
      const sigHeader = req.headers.get("stripe-signature") ?? "";
      if (!secret || !sigHeader) {
        return jsonResponse({ ok: false, error: "Stripe webhook secret not configured" }, 401);
      }
      const parts = Object.fromEntries(sigHeader.split(",").map((kv) => kv.split("=")));
      const expected = await hmacSha256Hex(secret, `${parts["t"] ?? ""}.${rawBody}`);
      if (expected !== parts["v1"]) {
        return jsonResponse({ ok: false, error: "Invalid Stripe signature" }, 401);
      }
      const evt = JSON.parse(rawBody);
      if (evt.type === "checkout.session.completed") {
        const meta = evt.data?.object?.metadata ?? {};
        const orgId = meta.organization_id;
        const planId = meta.plan_id;
        if (orgId && planId) {
          await sb.from("subscriptions").upsert(
            {
              organization_id: orgId,
              plan_id: planId,
              status: "active",
              current_period_start: new Date().toISOString(),
              current_period_end: new Date(Date.now() + 30 * 86400_000).toISOString(),
            },
            { onConflict: "organization_id" },
          );
          await sb.from("payments").insert({
            organization_id: orgId,
            provider: "stripe",
            external_transaction_id: String(evt.data?.object?.id ?? evt.id),
            amount: Number(evt.data?.object?.amount_total ?? 0) / 100,
            currency: String(evt.data?.object?.currency ?? "USD").toUpperCase(),
            status: "paid",
            raw_callback: evt,
            verified_at: new Date().toISOString(),
          });
        }
      }
      return jsonResponse({ ok: true });
    }

    if (provider === "payme" || provider === "click") {
      const configuredSecret =
        provider === "payme"
          ? (Deno.env.get("PAYME_SECRET_KEY") ?? "")
          : (Deno.env.get("CLICK_SECRET_KEY") ?? "");
      if (!configuredSecret) {
        return jsonResponse(
          { ok: false, error: `${provider} credentials are not configured` },
          503,
        );
      }
      const authHeader = req.headers.get("authorization") ?? "";
      if (provider === "payme") {
        const expectedAuth = "Basic " + btoa(`Paycom:${configuredSecret}`);
        if (authHeader !== expectedAuth) {
          return jsonResponse({ error: { code: -32504, message: "Unauthorized" } }, 401);
        }
      }
      const payload = JSON.parse(rawBody);
      await sb.from("audit_logs").insert({
        actor_type: "webhook",
        action: `billing.${provider}.callback`,
        resource_type: "payment",
        details: { received: true, method: payload?.method ?? payload?.action ?? "unknown" },
      });
      return jsonResponse({ ok: true });
    }

    return jsonResponse({ ok: false, error: "Unsupported payment provider" }, 400);
  } catch (err) {
    return jsonResponse(
      { ok: false, error: err instanceof Error ? err.message : "Payment webhook error" },
      500,
    );
  }
});
