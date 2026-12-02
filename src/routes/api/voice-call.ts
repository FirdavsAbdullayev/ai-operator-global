import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const VoiceCallActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("start"),
    callerName: z.string().max(120).optional(),
    language: z.enum(["uz", "ru", "en"]).optional(),
    organizationId: z.string().max(120).optional(),
    voiceName: z.enum(["Zephyr", "Kore", "Puck", "Aoede"]).optional(),
    noiseMode: z.enum(["strict", "balanced", "open"]).optional(),
    turnGuard: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("audio"),
    sessionId: z.string().uuid(),
    audio: z.string().min(1).max(262_144),
  }),
  z.object({
    action: z.literal("text"),
    sessionId: z.string().uuid(),
    text: z.string().trim().min(1).max(1000),
  }),
  z.object({
    action: z.literal("hold"),
    sessionId: z.string().uuid(),
    held: z.boolean(),
  }),
  z.object({
    action: z.literal("interrupt"),
    sessionId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("summary"),
    organizationName: z.string().max(160),
    language: z.enum(["uz", "ru", "en"]),
    transcript: z
      .array(
        z.object({
          role: z.enum(["user", "assistant"]),
          text: z.string().max(2000),
        }),
      )
      .min(1)
      .max(40),
  }),
  z.object({
    action: z.literal("callback"),
    callerName: z.string().max(120).optional(),
    phone: z.string().trim().min(7).max(40),
    note: z.string().max(500).optional(),
  }),
  z.object({
    action: z.literal("stop"),
    sessionId: z.string().uuid(),
  }),
]);

export const Route = createFileRoute("/api/voice-call")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        if (url.searchParams.get("info") === "1") {
          const orgParam = url.searchParams.get("org") ?? undefined;
          const { getVoiceCallContextInfo } = await import("@/lib/voice-call.server");
          const info = await getVoiceCallContextInfo(orgParam);
          return Response.json({ ok: true, ...info });
        }

        const sessionId = url.searchParams.get("sessionId") ?? "";
        if (!z.string().uuid().safeParse(sessionId).success) {
          return Response.json({ error: "Invalid sessionId." }, { status: 400 });
        }

        const { subscribeVoiceCall, stopVoiceCall } = await import("@/lib/voice-call.server");
        const encoder = new TextEncoder();
        let unsubscribe: (() => void) | null = null;
        let heartbeat: ReturnType<typeof setInterval> | null = null;

        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            const send = (payload: Record<string, unknown>) => {
              try {
                controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
              } catch {
                // Stream closed
              }
            };

            unsubscribe = subscribeVoiceCall(sessionId, (evt) => {
              send(evt);
              if (evt.type === "closed") {
                if (heartbeat) clearInterval(heartbeat);
                try {
                  controller.close();
                } catch {
                  // Ignore already closed
                }
              }
            });

            if (!unsubscribe) {
              send({ type: "closed" });
              controller.close();
              return;
            }

            heartbeat = setInterval(() => {
              try {
                controller.enqueue(encoder.encode(": keepalive\n\n"));
              } catch {
                if (heartbeat) clearInterval(heartbeat);
              }
            }, 15_000);
          },
          cancel() {
            if (heartbeat) clearInterval(heartbeat);
            if (unsubscribe) unsubscribe();
            void stopVoiceCall(sessionId);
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
      POST: async ({ request }) => {
        let body: unknown;
        try {
          body = await request.json();
        } catch {
          return Response.json({ ok: false, error: "Invalid JSON payload." }, { status: 400 });
        }

        const parsed = VoiceCallActionSchema.safeParse(body);
        if (!parsed.success) {
          return Response.json(
            { ok: false, error: "Invalid voice call parameters." },
            { status: 400 },
          );
        }

        const d = parsed.data;
        if (d.action === "summary") {
          const { summarizeCallTranscript } = await import("@/lib/integrations.server");
          const result = await summarizeCallTranscript({
            organizationName: d.organizationName,
            language: d.language,
            transcript: d.transcript,
          });
          return Response.json(result, { status: result.ok ? 200 : 500 });
        }
        if (d.action === "callback") {
          const { recordCallbackRequest } = await import("@/lib/telegram-bot.server");
          recordCallbackRequest({
            phone: d.phone,
            ...(d.callerName !== undefined ? { callerName: d.callerName } : {}),
            ...(d.note !== undefined ? { note: d.note } : {}),
          });
          return Response.json({ ok: true });
        }

        const mod = await import("@/lib/voice-call.server");
        if (d.action === "start") {
          const result = await mod.startVoiceCall({
            ...(d.callerName !== undefined ? { callerName: d.callerName } : {}),
            ...(d.language !== undefined ? { language: d.language } : {}),
            ...(d.organizationId !== undefined ? { organizationId: d.organizationId } : {}),
            ...(d.voiceName !== undefined ? { voiceName: d.voiceName } : {}),
            ...(d.noiseMode !== undefined ? { noiseMode: d.noiseMode } : {}),
            ...(d.turnGuard !== undefined ? { turnGuard: d.turnGuard } : {}),
          });
          return Response.json(result, { status: result.ok ? 200 : 500 });
        }
        if (d.action === "audio") {
          const result = mod.pushVoiceCallAudio(d.sessionId, d.audio);
          return Response.json(result, { status: result.ok ? 200 : 404 });
        }
        if (d.action === "text") {
          const result = mod.sendVoiceCallText(d.sessionId, d.text);
          return Response.json(result, { status: result.ok ? 200 : 404 });
        }
        if (d.action === "hold") {
          const result = mod.setVoiceCallHold(d.sessionId, d.held);
          return Response.json(result, { status: result.ok ? 200 : 404 });
        }
        if (d.action === "interrupt") {
          const result = mod.interruptVoiceCall(d.sessionId);
          return Response.json(result, { status: result.ok ? 200 : 404 });
        }
        await mod.stopVoiceCall(d.sessionId);
        return Response.json({ ok: true });
      },
    },
  },
});
