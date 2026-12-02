import { getRawAdminSupabase, writeAuditLog } from "./supabase-db.server";
import type { AutomationWorkflowRecord } from "./saas-types";

function isPrivateOrLocalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (!["http:", "https:"].includes(parsed.protocol)) return true;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (
      host === "localhost" ||
      host === "0.0.0.0" ||
      host === "::1" ||
      host.endsWith(".local") ||
      host.endsWith(".internal")
    ) {
      return true;
    }
    if (/^127\.|^10\.|^192\.168\.|^169\.254\./.test(host)) return true;
    const m172 = host.match(/^172\.(\d+)\./);
    if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) return true;
    return false;
  } catch {
    return true;
  }
}

export async function dispatchAutomationTrigger(params: {
  organizationId: string;
  triggerType: AutomationWorkflowRecord["trigger_type"];
  payload: Record<string, unknown>;
}): Promise<number> {
  const admin = getRawAdminSupabase();
  if (!admin) return 0;

  const { data: workflows } = await admin
    .from("automation_workflows")
    .select("*")
    .eq("organization_id", params.organizationId)
    .eq("is_active", true)
    .in("trigger_type", [params.triggerType, "keyword_match"]);

  if (!workflows || workflows.length === 0) return 0;

  let ranCount = 0;

  for (const wf of workflows) {
    // Keyword trigger check
    if (wf.trigger_type === "keyword_match") {
      if (params.triggerType !== "message_received") continue;
      const keywordsRaw = String(
        (wf.trigger_config as Record<string, unknown>)?.["keywords"] ?? "",
      );
      const keywords = keywordsRaw
        .split(",")
        .map((k) => k.trim().toLowerCase())
        .filter(Boolean);
      const messageText = String(params.payload["messageText"] ?? "").toLowerCase();
      if (keywords.length === 0 || !keywords.some((kw) => messageText.includes(kw))) {
        continue;
      }
    } else if (wf.trigger_type !== params.triggerType) {
      continue;
    }

    const { data: nodes } = await admin
      .from("automation_nodes")
      .select("*")
      .eq("workflow_id", wf.id)
      .order("sort_order", { ascending: true });

    const stepLogs: Array<Record<string, unknown>> = [];
    let status: "success" | "failed" | "skipped" = "success";
    let errorMessage: string | null = null;
    let shouldAbort = false;

    try {
      for (const node of nodes ?? []) {
        if (shouldAbort) break;
        const cfg = (node.config as Record<string, unknown>) ?? {};

        if (node.node_type === "condition") {
          const contains = String(cfg["contains"] ?? "")
            .trim()
            .toLowerCase();
          const text = String(params.payload["messageText"] ?? "").toLowerCase();
          if (contains && !text.includes(contains)) {
            stepLogs.push({ node: node.action_type, matched: false });
            status = "skipped";
            shouldAbort = true;
            break;
          }
          stepLogs.push({ node: node.action_type, matched: true });
        } else if (node.node_type === "action") {
          switch (node.action_type) {
            case "create_lead": {
              await admin.from("leads").insert({
                organization_id: params.organizationId,
                customer_id: (params.payload["customerId"] as string | undefined) ?? null,
                conversation_id: (params.payload["conversationId"] as string | undefined) ?? null,
                title: String(cfg["title"] || `Auto-lead: ${wf.name}`).slice(0, 160),
                contact_name: (params.payload["customerName"] as string | undefined) ?? null,
                source_channel:
                  (params.payload["channelType"] as string | undefined) ?? "automation",
                status: "new",
              });
              stepLogs.push({ action: "create_lead", ok: true });
              break;
            }
            case "pause_ai": {
              const convId = params.payload["conversationId"] as string | undefined;
              if (convId) {
                await admin
                  .from("conversations")
                  .update({ ai_paused: true, status: "waiting_human" })
                  .eq("id", convId)
                  .eq("organization_id", params.organizationId);
              }
              stepLogs.push({ action: "pause_ai", ok: true });
              break;
            }
            case "webhook_post": {
              const url = String(cfg["url"] ?? "");
              if (!url || isPrivateOrLocalUrl(url)) {
                stepLogs.push({ action: "webhook_post", ok: false, error: "Blocked or empty URL" });
              } else {
                const res = await fetch(url, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    workflowId: wf.id,
                    trigger: params.triggerType,
                    payload: params.payload,
                  }),
                  signal: AbortSignal.timeout(6000),
                });
                stepLogs.push({ action: "webhook_post", ok: res.ok, status: res.status });
              }
              break;
            }
            case "notify_staff":
            default: {
              await writeAuditLog({
                organizationId: params.organizationId,
                action: "automation.staff_alert",
                resourceType: "automation_workflow",
                resourceId: wf.id as string,
                details: { message: cfg["message"] || wf.name, payload: params.payload },
              });
              stepLogs.push({ action: "notify_staff", ok: true });
              break;
            }
          }
        }
      }
    } catch (err) {
      status = "failed";
      errorMessage = err instanceof Error ? err.message : "Automation execution error";
    }

    await admin.from("automation_executions").insert({
      organization_id: params.organizationId,
      workflow_id: wf.id,
      status,
      trigger_payload: params.payload,
      step_logs: stepLogs,
      error_message: errorMessage,
    });

    await admin
      .from("automation_workflows")
      .update({
        execution_count: Number(wf.execution_count ?? 0) + 1,
        last_executed_at: new Date().toISOString(),
      })
      .eq("id", wf.id);

    ranCount += 1;
  }

  return ranCount;
}
