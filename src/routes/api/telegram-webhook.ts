import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const TelegramUserSchema = z.object({
  id: z.number().int(),
  is_bot: z.boolean().optional(),
  first_name: z.string().optional(),
  last_name: z.string().optional(),
  username: z.string().optional(),
  language_code: z.string().optional(),
});

const TelegramChatSchema = z.object({
  id: z.number().int(),
  type: z.string(),
  title: z.string().optional(),
  username: z.string().optional(),
  first_name: z.string().optional(),
  last_name: z.string().optional(),
});

const TelegramVoiceSchema = z.object({
  file_id: z.string().min(1),
  duration: z.number().optional(),
  mime_type: z.string().optional(),
  file_size: z.number().optional(),
});

const TelegramMessageSchema = z.object({
  message_id: z.number().int(),
  date: z.number().int(),
  chat: TelegramChatSchema,
  from: TelegramUserSchema.optional(),
  text: z.string().max(4096).optional(),
  caption: z.string().max(4096).optional(),
  voice: TelegramVoiceSchema.optional(),
  audio: TelegramVoiceSchema.optional(),
});

const TelegramUpdateSchema = z.object({
  update_id: z.number().int(),
  message: TelegramMessageSchema.optional(),
  callback_query: z
    .object({
      id: z.string().min(1),
      from: TelegramUserSchema,
      message: TelegramMessageSchema.optional(),
      data: z.string().max(256).optional(),
    })
    .optional(),
});

export const Route = createFileRoute("/api/telegram-webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const {
          verifyWebhookSecret,
          processTelegramUpdate,
          processOrganizationChannelTelegramWebhook,
        } = await import("@/lib/telegram-bot.server");

        const secretHeader = request.headers.get("x-telegram-bot-api-secret-token");
        const url = new URL(request.url);
        const channelIdParam = url.searchParams.get("channelId");
        const isValidChannelUuid = Boolean(
          channelIdParam && z.string().uuid().safeParse(channelIdParam).success,
        );

        if (!isValidChannelUuid && !verifyWebhookSecret(secretHeader)) {
          return Response.json(
            { ok: false, error: "Unauthorized webhook caller." },
            { status: 401 },
          );
        }

        let raw: unknown;
        try {
          raw = await request.json();
        } catch {
          return Response.json({ ok: false, error: "Invalid JSON payload." }, { status: 400 });
        }

        const parsed = TelegramUpdateSchema.safeParse(raw);
        if (!parsed.success) {
          return Response.json(
            { ok: false, error: "Invalid Telegram update payload." },
            { status: 400 },
          );
        }

        if (isValidChannelUuid && channelIdParam) {
          const out = await processOrganizationChannelTelegramWebhook({
            channelId: channelIdParam,
            secretHeader,
            update: parsed.data,
          });
          if (!out.ok) {
            return Response.json({ ok: false, error: out.error }, { status: out.status });
          }
          return Response.json({ ok: true });
        }

        try {
          await processTelegramUpdate(parsed.data);
          return Response.json({ ok: true });
        } catch (err) {
          return Response.json(
            { ok: false, error: err instanceof Error ? err.message : "Update processing error." },
            { status: 500 },
          );
        }
      },
    },
  },
});
