import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const TranscribeRequestSchema = z.object({
  audio: z.string().min(8).max(11_000_000),
  mimeType: z.string().trim().min(3).max(100),
});

export const Route = createFileRoute("/api/transcribe")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let body: unknown;
        try {
          body = await request.json();
        } catch {
          return Response.json({ ok: false, error: "Invalid JSON payload." }, { status: 400 });
        }

        const parsed = TranscribeRequestSchema.safeParse(body);
        if (!parsed.success) {
          return Response.json(
            { ok: false, error: "Invalid audio transcription request." },
            { status: 400 },
          );
        }

        const { transcribeAudioBuffer } = await import("@/lib/integrations.server");
        const text = await transcribeAudioBuffer(parsed.data.audio, parsed.data.mimeType);
        if (!text) {
          return Response.json(
            { ok: false, error: "Could not transcribe audio message." },
            { status: 422 },
          );
        }

        return Response.json({ ok: true, text });
      },
    },
  },
});
