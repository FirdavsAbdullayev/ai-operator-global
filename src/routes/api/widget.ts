import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const WidgetPostSchema = z.object({
  organizationId: z.string().uuid(),
  visitorId: z.string().trim().min(2).max(120),
  visitorName: z.string().max(120).optional(),
  message: z.string().trim().min(1).max(3000),
  language: z.enum(["uz", "ru", "en"]).optional(),
});

export const Route = createFileRoute("/api/widget")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const orgId = url.searchParams.get("org") ?? "";
        if (!z.string().uuid().safeParse(orgId).success) {
          return Response.json({ ok: false, error: "Invalid organization ID." }, { status: 400 });
        }

        const { checkDatabaseSchemaStatus, getRawAdminSupabase } =
          await import("@/lib/supabase-db.server");
        const schema = await checkDatabaseSchemaStatus();
        if (!schema.ready) {
          return Response.json({
            ok: true,
            organizationName: "AI Operator",
            welcomeTitle: "AI Operator Chat",
            primaryColor: "#22c55e",
            agentName: "AI Receptionist",
          });
        }

        const admin = getRawAdminSupabase()!;
        const [{ data: org }, { data: settings }, { data: agent }] = await Promise.all([
          admin
            .from("organizations")
            .select("id, name, default_language")
            .eq("id", orgId)
            .maybeSingle(),
          admin
            .from("organization_settings")
            .select("widget_primary_color, widget_welcome_title")
            .eq("organization_id", orgId)
            .maybeSingle(),
          admin
            .from("ai_agents")
            .select("name")
            .eq("organization_id", orgId)
            .eq("status", "active")
            .order("is_orchestrator_default", { ascending: false })
            .limit(1)
            .maybeSingle(),
        ]);

        if (!org) {
          return Response.json({ ok: false, error: "Organization not found." }, { status: 404 });
        }

        return Response.json({
          ok: true,
          organizationId: org.id,
          organizationName: org.name,
          defaultLanguage: org.default_language,
          primaryColor: settings?.widget_primary_color || "#22c55e",
          welcomeTitle: settings?.widget_welcome_title || `${org.name} AI Support`,
          agentName: agent?.name || "AI Operator",
        });
      },
      POST: async ({ request }) => {
        let raw: unknown;
        try {
          raw = await request.json();
        } catch {
          return Response.json({ ok: false, error: "Invalid JSON payload." }, { status: 400 });
        }

        const parsed = WidgetPostSchema.safeParse(raw);
        if (!parsed.success) {
          return Response.json(
            { ok: false, error: "Invalid widget chat payload." },
            { status: 400 },
          );
        }

        const { organizationId, visitorId, visitorName, message, language } = parsed.data;
        const { checkDatabaseSchemaStatus } = await import("@/lib/supabase-db.server");
        const schema = await checkDatabaseSchemaStatus();
        if (!schema.ready) {
          const { generateOperatorReply } = await import("@/lib/integrations.server");
          const fallback = await generateOperatorReply({
            message,
            operatorName: "AI Operator",
            organizationName: "AI Operator",
            style: "friendly",
            knowledgeItems: [],
            language: language ?? "uz",
          });
          return Response.json(fallback, { status: fallback.ok ? 200 : 500 });
        }

        const { runHybridOrchestrator } = await import("@/lib/orchestrator.server");
        const out = await runHybridOrchestrator({
          organizationId,
          message,
          channelType: "website_widget",
          externalThreadId: `widget:${visitorId}`,
          customerExternalId: `widget:${visitorId}`,
          customerName: visitorName?.trim() || "Website Visitor",
          ...(language ? { preferredLanguage: language } : {}),
        });

        return Response.json(
          {
            ok: out.ok,
            reply: out.reply,
            agentName: out.agentName,
            citations: out.citations.map((c) => ({
              title: c.source_title,
              similarity: c.similarity,
            })),
            conversationId: out.conversationId,
          },
          { status: out.ok || out.skipped ? 200 : 500 },
        );
      },
    },
  },
});
