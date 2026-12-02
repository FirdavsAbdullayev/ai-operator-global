import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const TtsRequestSchema = z.object({
  text: z.string().trim().min(1).max(2000),
  style: z.enum(["formal", "friendly"]).optional(),
  voiceName: z.enum(["Zephyr", "Kore", "Puck", "Aoede"]).optional(),
});

export const Route = createFileRoute("/api/tts")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let body: unknown;
        try {
          body = await request.json();
        } catch {
          return Response.json({ error: "Invalid JSON payload." }, { status: 400 });
        }

        const parsed = TtsRequestSchema.safeParse(body);
        if (!parsed.success) {
          return Response.json({ error: "Invalid TTS parameters." }, { status: 400 });
        }

        const { synthesizeSpeechWav } = await import("@/lib/integrations.server");
        const wav = await synthesizeSpeechWav(
          parsed.data.text,
          parsed.data.style ?? "formal",
          parsed.data.voiceName ?? "Kore",
        );
        if (!wav) {
          return Response.json({ error: "Speech synthesis unavailable." }, { status: 503 });
        }

        return new Response(new Uint8Array(wav), {
          status: 200,
          headers: {
            "Content-Type": "audio/wav",
            "Cache-Control": "no-store",
          },
        });
      },
    },
  },
});
