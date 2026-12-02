import { randomBytes } from "node:crypto";
import type { ProviderToolSpec } from "./ai-providers.server";
import { getRawAdminSupabase, writeAuditLog } from "./supabase-db.server";
import type { AgentToolRecord, ToolName } from "./saas-types";

export const AI_TOOL_SPECS: Record<ToolName, ProviderToolSpec> = {
  get_product_price: {
    name: "get_product_price",
    description: "Get the exact verified price and details for a specific product or course name.",
    parametersSchema: {
      type: "object",
      properties: {
        product_name: { type: "string", description: "Product, course, or service name." },
      },
      required: ["product_name"],
    },
  },
  search_products: {
    name: "search_products",
    description: "Search active items in the organization products_catalog.",
    parametersSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Keyword or category to search." },
      },
      required: ["query"],
    },
  },
  create_customer: {
    name: "create_customer",
    description: "Create or update a CRM customer profile with full name and phone.",
    parametersSchema: {
      type: "object",
      properties: {
        full_name: { type: "string", description: "Customer full name." },
        phone: { type: "string", description: "Customer phone number." },
        email: { type: "string", description: "Optional email address." },
      },
      required: ["full_name"],
    },
  },
  create_lead: {
    name: "create_lead",
    description: "Create a qualified sales lead in the CRM pipeline.",
    parametersSchema: {
      type: "object",
      properties: {
        title: { type: "string", description: "Short summary of customer interest." },
        contact_name: { type: "string", description: "Customer name." },
        contact_phone: { type: "string", description: "Customer phone number." },
        estimated_value_uzs: { type: "number", description: "Estimated deal value in UZS." },
        notes: { type: "string", description: "Important qualification notes." },
      },
      required: ["title"],
    },
  },
  create_order: {
    name: "create_order",
    description: "Create a customer order with verified catalog item names and quantities.",
    parametersSchema: {
      type: "object",
      properties: {
        item_name: { type: "string", description: "Catalog product or service name." },
        quantity: { type: "number", description: "Quantity requested." },
        customer_phone: { type: "string", description: "Customer contact phone." },
        notes: { type: "string", description: "Delivery or enrollment notes." },
      },
      required: ["item_name", "quantity"],
    },
  },
  update_order: {
    name: "update_order",
    description: "Update an existing order status or notes by order number.",
    parametersSchema: {
      type: "object",
      properties: {
        order_number: { type: "string", description: "Order reference number (e.g. ORD-...)." },
        status: {
          type: "string",
          description: "New status: confirmed, processing, completed, or cancelled.",
        },
        notes: { type: "string", description: "Updated notes." },
      },
      required: ["order_number", "status"],
    },
  },
  book_appointment: {
    name: "book_appointment",
    description: "Book a consultation, trial lesson, or appointment for a customer.",
    parametersSchema: {
      type: "object",
      properties: {
        service_name: { type: "string", description: "Service or consultation type." },
        customer_name: { type: "string", description: "Customer full name." },
        customer_phone: { type: "string", description: "Customer phone number." },
        scheduled_at: {
          type: "string",
          description: "ISO 8601 date/time string or readable date/time.",
        },
        notes: { type: "string", description: "Optional booking notes." },
      },
      required: ["service_name", "customer_name", "scheduled_at"],
    },
  },
  send_notification: {
    name: "send_notification",
    description: "Send an internal operational alert to organization staff.",
    parametersSchema: {
      type: "object",
      properties: {
        message: { type: "string", description: "Notification summary for staff." },
      },
      required: ["message"],
    },
  },
  send_email: {
    name: "send_email",
    description: "Record an outbound customer email follow-up request.",
    parametersSchema: {
      type: "object",
      properties: {
        to: { type: "string", description: "Recipient email address." },
        subject: { type: "string", description: "Email subject." },
        body: { type: "string", description: "Email message body." },
      },
      required: ["to", "subject", "body"],
    },
  },
  transfer_to_human: {
    name: "transfer_to_human",
    description: "Escalate the conversation to a human team member and pause AI auto-replies.",
    parametersSchema: {
      type: "object",
      properties: {
        reason: { type: "string", description: "Why human assistance is needed." },
        priority: { type: "string", description: "low, normal, high, or urgent." },
      },
      required: ["reason"],
    },
  },
};

export interface ToolExecutionContext {
  organizationId: string;
  agentId: string;
  conversationId?: string | null;
  customerId?: string | null;
  channelType?: string;
  confirmedByHuman?: boolean;
}

export interface ExecutedToolResult {
  toolName: ToolName;
  allowed: boolean;
  requiresConfirmation?: boolean;
  ok: boolean;
  output: Record<string, unknown>;
}

export async function executeAuthorizedAiTool(
  ctx: ToolExecutionContext,
  authorizedTools: AgentToolRecord[],
  toolName: string,
  args: Record<string, unknown>,
): Promise<ExecutedToolResult> {
  const toolDef = authorizedTools.find((t) => t.tool_name === toolName && t.is_enabled);
  if (!toolDef) {
    await writeAuditLog({
      organizationId: ctx.organizationId,
      action: "ai_tool.blocked_unauthorized",
      resourceType: "agent_tool",
      resourceId: `${ctx.agentId}:${toolName}`,
      details: { reason: "Tool disabled or not assigned to agent", args },
    });
    return {
      toolName: toolName as ToolName,
      allowed: false,
      ok: false,
      output: { error: `Tool '${toolName}' is not authorized for this AI employee.` },
    };
  }

  if (toolDef.requires_confirmation && !ctx.confirmedByHuman) {
    // For sensitive actions (create_order, update_order, send_email), create a pending human confirmation record
    // instead of executing blindly.
    const admin = getRawAdminSupabase();
    if (admin && ctx.conversationId) {
      await admin
        .from("handoff_requests")
        .insert({
          organization_id: ctx.organizationId,
          conversation_id: ctx.conversationId,
          customer_id: ctx.customerId ?? null,
          reason: `AI requested confirmation for ${toolName}: ${JSON.stringify(args).slice(0, 300)}`,
          priority: "high",
          status: "pending",
        })
        .then(undefined, () => {});
    }
    return {
      toolName: toolDef.tool_name,
      allowed: true,
      requiresConfirmation: true,
      ok: false,
      output: {
        status: "confirmation_required",
        message: `Action '${toolDef.tool_name}' requires human confirmation before execution. A request has been logged for staff review.`,
      },
    };
  }

  const admin = getRawAdminSupabase();
  if (!admin) {
    return {
      toolName: toolDef.tool_name,
      allowed: true,
      ok: false,
      output: { error: "Database unavailable." },
    };
  }

  let output: Record<string, unknown> = {};
  let ok = true;

  try {
    switch (toolDef.tool_name) {
      case "search_products": {
        const q = String(args["query"] ?? "").trim();
        const { data } = await admin
          .from("products_catalog")
          .select("id, sku, name, category, description, price_uzs, stock_qty")
          .eq("organization_id", ctx.organizationId)
          .eq("is_active", true)
          .ilike("name", `%${q}%`)
          .limit(8);
        output = { items: data ?? [] };
        break;
      }

      case "get_product_price": {
        const productName = String(args["product_name"] ?? "").trim();
        const { data } = await admin
          .from("products_catalog")
          .select("id, sku, name, price_uzs, description")
          .eq("organization_id", ctx.organizationId)
          .eq("is_active", true)
          .ilike("name", `%${productName}%`)
          .limit(3);
        output =
          data && data.length > 0
            ? { found: true, matches: data }
            : { found: false, message: `No active catalog item found matching '${productName}'.` };
        break;
      }

      case "create_customer": {
        const fullName = String(args["full_name"] ?? "").trim();
        const phone = typeof args["phone"] === "string" ? args["phone"].trim() : null;
        const email = typeof args["email"] === "string" ? args["email"].trim() : null;
        if (ctx.customerId) {
          const { data } = await admin
            .from("customers")
            .update({
              ...(fullName ? { full_name: fullName } : {}),
              ...(phone ? { phone } : {}),
              ...(email ? { email } : {}),
            })
            .eq("id", ctx.customerId)
            .eq("organization_id", ctx.organizationId)
            .select("id, full_name, phone, email")
            .single();
          output = { customer: data };
        } else {
          const { data } = await admin
            .from("customers")
            .insert({
              organization_id: ctx.organizationId,
              full_name: fullName || "Customer",
              phone,
              email,
            })
            .select("id, full_name, phone, email")
            .single();
          output = { customer: data };
        }
        break;
      }

      case "create_lead": {
        const { data } = await admin
          .from("leads")
          .insert({
            organization_id: ctx.organizationId,
            customer_id: ctx.customerId ?? null,
            conversation_id: ctx.conversationId ?? null,
            title: String(args["title"] ?? "AI Qualified Lead").slice(0, 200),
            contact_name:
              typeof args["contact_name"] === "string" ? args["contact_name"].trim() : null,
            contact_phone:
              typeof args["contact_phone"] === "string" ? args["contact_phone"].trim() : null,
            estimated_value_uzs: Number(args["estimated_value_uzs"] ?? 0) || 0,
            source_channel: ctx.channelType ?? "ai_chat",
            status: "new",
            notes: typeof args["notes"] === "string" ? args["notes"].trim() : null,
          })
          .select("id, title, status")
          .single();
        output = { created: true, lead: data };
        break;
      }

      case "create_order": {
        const itemName = String(args["item_name"] ?? "").trim();
        const qty = Math.max(1, Math.round(Number(args["quantity"] ?? 1) || 1));
        const { data: catalogMatch } = await admin
          .from("products_catalog")
          .select("name, price_uzs")
          .eq("organization_id", ctx.organizationId)
          .eq("is_active", true)
          .ilike("name", `%${itemName}%`)
          .limit(1)
          .maybeSingle();

        const unitPrice = Number(catalogMatch?.price_uzs ?? 0);
        const orderNumber = `ORD-${randomBytes(3).toString("hex").toUpperCase()}`;
        const { data } = await admin
          .from("orders")
          .insert({
            organization_id: ctx.organizationId,
            customer_id: ctx.customerId ?? null,
            conversation_id: ctx.conversationId ?? null,
            order_number: orderNumber,
            items: [{ name: catalogMatch?.name ?? itemName, qty, unit_price_uzs: unitPrice }],
            total_uzs: unitPrice * qty,
            status: "pending",
            notes: typeof args["notes"] === "string" ? args["notes"] : null,
          })
          .select("id, order_number, total_uzs, status")
          .single();
        output = { created: true, order: data };
        break;
      }

      case "update_order": {
        const orderNumber = String(args["order_number"] ?? "").trim();
        const status = String(args["status"] ?? "confirmed");
        const allowedStatuses = ["pending", "confirmed", "processing", "completed", "cancelled"];
        if (!allowedStatuses.includes(status)) {
          ok = false;
          output = { error: "Invalid order status." };
          break;
        }
        const { data } = await admin
          .from("orders")
          .update({
            status,
            ...(typeof args["notes"] === "string" ? { notes: args["notes"] } : {}),
          })
          .eq("organization_id", ctx.organizationId)
          .eq("order_number", orderNumber)
          .select("id, order_number, status")
          .maybeSingle();
        output = data
          ? { updated: true, order: data }
          : { updated: false, error: "Order not found." };
        break;
      }

      case "book_appointment": {
        const parsedDate = new Date(String(args["scheduled_at"] ?? ""));
        const isoDate = Number.isNaN(parsedDate.getTime())
          ? new Date(Date.now() + 86400_000).toISOString()
          : parsedDate.toISOString();
        const { data } = await admin
          .from("appointments")
          .insert({
            organization_id: ctx.organizationId,
            customer_id: ctx.customerId ?? null,
            conversation_id: ctx.conversationId ?? null,
            service_name: String(args["service_name"] ?? "Consultation").slice(0, 160),
            customer_name: String(args["customer_name"] ?? "Customer").slice(0, 160),
            customer_phone:
              typeof args["customer_phone"] === "string" ? args["customer_phone"].trim() : null,
            scheduled_at: isoDate,
            status: "scheduled",
            notes: typeof args["notes"] === "string" ? args["notes"].trim() : null,
          })
          .select("id, service_name, scheduled_at, status")
          .single();
        output = { booked: true, appointment: data };
        break;
      }

      case "send_notification": {
        await writeAuditLog({
          organizationId: ctx.organizationId,
          action: "staff.notification",
          resourceType: "conversation",
          resourceId: ctx.conversationId ?? null,
          details: { message: args["message"] },
        });
        output = { notified: true };
        break;
      }

      case "send_email": {
        await writeAuditLog({
          organizationId: ctx.organizationId,
          action: "email.queued",
          resourceType: "customer",
          resourceId: ctx.customerId ?? null,
          details: { to: args["to"], subject: args["subject"] },
        });
        output = { queued: true, to: args["to"] };
        break;
      }

      case "transfer_to_human": {
        const reason = String(args["reason"] ?? "Customer requested human operator.");
        const priority = ["low", "normal", "high", "urgent"].includes(String(args["priority"]))
          ? String(args["priority"])
          : "normal";

        if (ctx.conversationId) {
          await admin.from("handoff_requests").insert({
            organization_id: ctx.organizationId,
            conversation_id: ctx.conversationId,
            customer_id: ctx.customerId ?? null,
            reason,
            priority,
            status: "pending",
          });
          await admin
            .from("conversations")
            .update({ ai_paused: true, status: "waiting_human" })
            .eq("id", ctx.conversationId)
            .eq("organization_id", ctx.organizationId);
        }
        output = { escalated: true, ai_paused: true, reason };
        break;
      }
    }
  } catch (err) {
    ok = false;
    output = { error: err instanceof Error ? err.message : "Tool execution failed." };
  }

  await writeAuditLog({
    organizationId: ctx.organizationId,
    action: `ai_tool.${toolDef.tool_name}`,
    resourceType: "ai_agent",
    resourceId: ctx.agentId,
    details: { ok, args, output },
  });

  return { toolName: toolDef.tool_name, allowed: true, ok, output };
}
