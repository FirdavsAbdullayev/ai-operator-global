import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const OperatorPreviewSchema = z.object({
  message: z.string().trim().min(1).max(2000),
  operatorName: z.string().max(120),
  organizationName: z.string().max(160),
  style: z.enum(["formal", "friendly"]),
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
    .max(50),
  language: z.enum(["uz", "en", "ru"]),
});

const TelegramControlSchema = z.object({
  action: z.enum([
    "start_polling",
    "stop_polling",
    "set_webhook",
    "clear_webhook",
    "refresh_profile",
    "set_call_url",
    "set_voice_mode",
  ]),
  webhookUrl: z.string().max(500).optional(),
  callUrl: z.string().max(500).optional(),
  voiceMode: z.enum(["voice_only", "always"]).optional(),
});

const TelegramReplySchema = z.object({
  chatId: z.number().int(),
  text: z.string().trim().min(1).max(4000),
  asVoice: z.boolean().optional(),
});

export const fetchIntegrationStatus = createServerFn({ method: "GET" }).handler(async () => {
  const { getIntegrationStatus } = await import("./integrations.server");
  return getIntegrationStatus();
});

export const fetchVoiceCallContext = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({
        org: z.string().max(120).optional(),
      })
      .optional()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const { getVoiceCallContextInfo } = await import("./voice-call.server");
    return getVoiceCallContextInfo(data?.org);
  });

export const generateOperatorPreviewReply = createServerFn({ method: "POST" })
  .validator((input: unknown) => OperatorPreviewSchema.parse(input))
  .handler(async ({ data }) => {
    const { generateOperatorReply } = await import("./integrations.server");
    return generateOperatorReply({
      message: data.message,
      operatorName: data.operatorName,
      organizationName: data.organizationName,
      style: data.style,
      knowledgeItems: data.knowledgeItems,
      language: data.language,
      ...(data.welcomeMessage !== undefined ? { welcomeMessage: data.welcomeMessage } : {}),
      ...(data.fallbackMessage !== undefined ? { fallbackMessage: data.fallbackMessage } : {}),
      ...(data.humanContact !== undefined ? { humanContact: data.humanContact } : {}),
      ...(data.instructions !== undefined ? { instructions: data.instructions } : {}),
    });
  });

export const fetchTelegramActivity = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const { ensureTelegramBotStarted, getTelegramActivitySnapshot } =
      await import("./telegram-bot.server");
    ensureTelegramBotStarted();
    return getTelegramActivitySnapshot();
  });

export const controlTelegramBot = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => TelegramControlSchema.parse(input))
  .handler(async ({ data }) => {
    const bot = await import("./telegram-bot.server");
    switch (data.action) {
      case "start_polling":
        return { ok: true, runtime: await bot.startTelegramPolling({ forceClearWebhook: true }) };
      case "stop_polling":
        return { ok: true, runtime: bot.stopTelegramPolling() };
      case "set_webhook":
        return bot.setTelegramWebhook(data.webhookUrl ?? "");
      case "clear_webhook":
        return bot.clearTelegramWebhookAndPoll();
      case "refresh_profile":
        bot.invalidateOperatorProfileCache();
        await bot.configureBotCommandsAndMenu();
        return { ok: true, runtime: bot.getTelegramRuntimeSummary() };
      case "set_call_url":
        return bot.configureCallMiniAppUrl(data.callUrl ?? "");
      case "set_voice_mode":
        return {
          ok: true,
          runtime: bot.setVoiceReplyMode(data.voiceMode ?? "voice_only"),
        };
    }
  });

export const replyToTelegramChat = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => TelegramReplySchema.parse(input))
  .handler(async ({ data }) => {
    const { sendHumanReplyToTelegram } = await import("./telegram-bot.server");
    return sendHumanReplyToTelegram(data.chatId, data.text, Boolean(data.asVoice));
  });
