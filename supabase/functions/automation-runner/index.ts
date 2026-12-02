import { corsHeaders, getServiceSupabase, jsonResponse } from "../_shared/supabase.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ ok: false, error: "Method not allowed" }, 405);
  }

  try {
    const body = await req.json();
    const organizationId = String(body.organizationId ?? "");
    const triggerType = String(body.triggerType ?? "message_received");
    const sb = getServiceSupabase();

    if (!organizationId) {
      return jsonResponse({ ok: false, error: "organizationId is required" }, 400);
    }

    const { data: workflows } = await sb
      .from("automation_workflows")
      .select("*")
      .eq("organization_id", organizationId)
      .eq("trigger_type", triggerType)
      .eq("is_active", true);

    const executed: string[] = [];
    for (const wf of workflows ?? []) {
      const { data: nodes } = await sb
        .from("automation_nodes")
        .select("*")
        .eq("workflow_id", wf.id)
        .order("sort_order", { ascending: true });

      const trace: Array<Record<string, unknown>> = [];
      for (const node of nodes ?? []) {
        if (node.node_type === "tag_customer" && body.customerId && node.config?.tag) {
          await sb.from("customer_tags").upsert(
            {
              organization_id: organizationId,
              customer_id: body.customerId,
              tag: String(node.config.tag),
            },
            { onConflict: "customer_id,tag" },
          );
        } else if (node.node_type === "create_lead" && body.customerId) {
          await sb.from("leads").insert({
            organization_id: organizationId,
            customer_id: body.customerId,
            conversation_id: body.conversationId ?? null,
            title: String(node.config?.title ?? wf.name),
            stage: "new",
            source_channel: String(body.channelType ?? "telegram"),
          });
        }
        trace.push({ nodeKey: node.node_key, nodeType: node.node_type, status: "done" });
      }

      await sb.from("automation_executions").insert({
        organization_id: organizationId,
        workflow_id: wf.id,
        conversation_id: body.conversationId ?? null,
        customer_id: body.customerId ?? null,
        status: "completed",
        trace,
        completed_at: new Date().toISOString(),
      });

      await sb
        .from("automation_workflows")
        .update({ run_count: Number(wf.run_count ?? 0) + 1, last_run_at: new Date().toISOString() })
        .eq("id", wf.id);

      executed.push(wf.id);
    }

    return jsonResponse({ ok: true, executedWorkflows: executed });
  } catch (err) {
    return jsonResponse(
      { ok: false, error: err instanceof Error ? err.message : "Automation runner failed" },
      500,
    );
  }
});
