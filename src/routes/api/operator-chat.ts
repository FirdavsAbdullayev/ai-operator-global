import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const OperatorChatSchema = z.object({
  message: z.string().trim().min(1).max(2000),
  operatorName: z.string().max(120).optional(),
  organizationName: z.string().max(160).optional(),
  organizationType: z.string().max(100).optional(),
  workingHours: z.string().max(120).optional(),
  address: z.string().max(300).optional(),
  style: z.enum(["formal", "friendly"]).optional(),
  role: z.enum(["operator", "sales", "analyst", "guide"]).optional(),
  mode: z.enum(["fast", "balanced", "deep", "complex"]).optional(),
  useActiveProfile: z.boolean().optional(),
  welcomeMessage: z.string().max(1000).optional(),
  fallbackMessage: z.string().max(1000).optional(),
  humanContact: z.string().max(200).optional(),
  instructions: z.string().max(2000).optional(),
  knowledgeItems: z
    .array(
      z.object({
        title: z.string().max(200),
        content: z.string().max(3000),
      }),
    )
    .max(50)
    .optional(),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        text: z.string().max(3000),
      }),
    )
    .max(12)
    .optional(),
  language: z.enum(["uz", "en", "ru"]),
});

export const Route = createFileRoute("/api/operator-chat")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let body: unknown;
        try {
          body = await request.json();
        } catch {
          return Response.json({ error: "Invalid JSON payload." }, { status: 400 });
        }

        const parsed = OperatorChatSchema.safeParse(body);
        if (!parsed.success) {
          return Response.json({ error: "Invalid chat request parameters." }, { status: 400 });
        }

        const d = parsed.data;
        let baseProfile: {
          operatorName: string;
          organizationName: string;
          organizationType?: string;
          workingHours?: string;
          address?: string;
          style: "formal" | "friendly";
          welcomeMessage?: string;
          fallbackMessage?: string;
          humanContact?: string;
          instructions?: string;
          knowledgeItems: Array<{ title: string; content: string }>;
        } = {
          operatorName: d.operatorName ?? "AI Operator",
          organizationName: d.organizationName ?? "AI Operator",
          style: d.style ?? "friendly",
          knowledgeItems: d.knowledgeItems ?? [],
          ...(d.organizationType !== undefined ? { organizationType: d.organizationType } : {}),
          ...(d.workingHours !== undefined ? { workingHours: d.workingHours } : {}),
          ...(d.address !== undefined ? { address: d.address } : {}),
          ...(d.welcomeMessage !== undefined ? { welcomeMessage: d.welcomeMessage } : {}),
          ...(d.fallbackMessage !== undefined ? { fallbackMessage: d.fallbackMessage } : {}),
          ...(d.humanContact !== undefined ? { humanContact: d.humanContact } : {}),
          ...(d.instructions !== undefined ? { instructions: d.instructions } : {}),
        };

        if (d.useActiveProfile) {
          try {
            const { resolveActiveOperatorProfile } = await import("@/lib/telegram-bot.server");
            const { profile } = await resolveActiveOperatorProfile();
            baseProfile = {
              operatorName: d.operatorName || profile.operatorName,
              organizationName: d.organizationName || profile.organizationName,
              style: d.style ?? profile.style,
              knowledgeItems:
                d.knowledgeItems && d.knowledgeItems.length > 0
                  ? d.knowledgeItems
                  : profile.knowledgeItems,
              ...((d.organizationType ?? profile.organizationType) !== undefined
                ? { organizationType: d.organizationType ?? profile.organizationType }
                : {}),
              ...((d.workingHours ?? profile.workingHours) !== undefined
                ? { workingHours: d.workingHours ?? profile.workingHours }
                : {}),
              ...((d.address ?? profile.address) !== undefined
                ? { address: d.address ?? profile.address }
                : {}),
              ...((d.welcomeMessage ?? profile.welcomeMessage) !== undefined
                ? { welcomeMessage: d.welcomeMessage ?? profile.welcomeMessage }
                : {}),
              ...((d.fallbackMessage ?? profile.fallbackMessage) !== undefined
                ? { fallbackMessage: d.fallbackMessage ?? profile.fallbackMessage }
                : {}),
              ...((d.humanContact ?? profile.humanContact) !== undefined
                ? { humanContact: d.humanContact ?? profile.humanContact }
                : {}),
              ...((d.instructions ?? profile.instructions) !== undefined
                ? { instructions: d.instructions ?? profile.instructions }
                : {}),
            };
          } catch {
            // Fall back to request-provided defaults
          }
        }

        const { streamOperatorReply } = await import("@/lib/integrations.server");
        const encoder = new TextEncoder();

        const stream = new ReadableStream<Uint8Array>({
          async start(controller) {
            const send = (payload: Record<string, unknown>) => {
              controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
            };

            try {
              for await (const event of streamOperatorReply({
                ...baseProfile,
                message: d.message,
                language: d.language,
                ...(d.role !== undefined ? { role: d.role } : {}),
                ...(d.mode !== undefined ? { mode: d.mode } : {}),
                ...(d.history !== undefined ? { history: d.history } : {}),
              })) {
                send(event);
              }
            } catch (err) {
              send({
                type: "error",
                error: err instanceof Error ? err.message : "Streaming error.",
              });
            } finally {
              controller.close();
            }
          },
        });

        return new Response(stream, {
          status: 200,
          headers: {
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-cache, no-transform",
          },
        });
      },
    },
  },
});
