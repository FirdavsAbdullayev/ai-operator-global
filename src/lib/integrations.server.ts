import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
import { getGeminiKey } from "./gemini-key.server";

let cachedAi: { apiKey: string; client: GoogleGenAI } | undefined;
let cachedAiBeta: { apiKey: string; client: GoogleGenAI } | undefined;

function getAiClient(apiKey: string): GoogleGenAI {
  if (!cachedAi || cachedAi.apiKey !== apiKey) {
    cachedAi = {
      apiKey,
      client: new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            "User-Agent": "aistudio-build",
          },
        },
      }),
    };
  }
  return cachedAi.client;
}

export function getAiBetaClient(apiKey: string): GoogleGenAI {
  if (!cachedAiBeta || cachedAiBeta.apiKey !== apiKey) {
    cachedAiBeta = {
      apiKey,
      client: new GoogleGenAI({
        apiKey,
        apiVersion: "v1beta",
        httpOptions: {
          headers: {
            "User-Agent": "aistudio-build",
          },
        },
      }),
    };
  }
  return cachedAiBeta.client;
}

export interface IntegrationStatus {
  supabase: {
    configured: boolean;
    connected: boolean;
    projectId: string | null;
  };
  telegram: {
    configured: boolean;
    connected: boolean;
    botUsername: string | null;
    botName: string | null;
    running?: boolean;
    mode?: "polling" | "webhook" | "stopped";
    processedCount?: number;
  };
  telegramGlobal?: {
    configured: boolean;
    connected: boolean;
    botUsername: string | null;
    botName: string | null;
  };
  gemini: {
    configured: boolean;
  };
  voice: {
    configured: boolean;
    model: string | null;
  };
  payments: {
    configured: boolean;
  };
  telephony: {
    configured: boolean;
  };
}

let cachedTelegramCheck:
  | {
      at: number;
      token: string;
      connected: boolean;
      botUsername: string | null;
      botName: string | null;
    }
  | undefined;

let cachedSupabaseCheck:
  | {
      at: number;
      url: string;
      connected: boolean;
    }
  | undefined;

const CACHE_TTL_MS = 60_000;

async function checkTelegramBot(
  token: string | undefined,
  fallbackUsername: string | undefined,
): Promise<IntegrationStatus["telegram"]> {
  const trimmedToken = token?.trim() ?? "";
  const cleanFallbackUsername = fallbackUsername?.trim().replace(/^@/, "") || null;

  if (!trimmedToken) {
    return {
      configured: false,
      connected: false,
      botUsername: cleanFallbackUsername,
      botName: null,
    };
  }

  if (
    cachedTelegramCheck &&
    cachedTelegramCheck.token === trimmedToken &&
    Date.now() - cachedTelegramCheck.at < CACHE_TTL_MS
  ) {
    return {
      configured: true,
      connected: cachedTelegramCheck.connected,
      botUsername: cachedTelegramCheck.botUsername ?? cleanFallbackUsername,
      botName: cachedTelegramCheck.botName,
    };
  }

  try {
    const res = await fetch(`https://api.telegram.org/bot${trimmedToken}/getMe`, {
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      cachedTelegramCheck = {
        at: Date.now(),
        token: trimmedToken,
        connected: false,
        botUsername: cleanFallbackUsername,
        botName: null,
      };
      return {
        configured: true,
        connected: false,
        botUsername: cleanFallbackUsername,
        botName: null,
      };
    }

    const data = (await res.json()) as {
      ok?: boolean;
      result?: { username?: string; first_name?: string };
    };
    const connected = data.ok === true;
    const botUsername = data.result?.username || cleanFallbackUsername;
    const botName = data.result?.first_name || null;

    cachedTelegramCheck = {
      at: Date.now(),
      token: trimmedToken,
      connected,
      botUsername,
      botName,
    };

    return {
      configured: true,
      connected,
      botUsername,
      botName,
    };
  } catch {
    return {
      configured: true,
      connected: false,
      botUsername: cleanFallbackUsername,
      botName: null,
    };
  }
}

async function checkSupabaseReachable(
  url: string | undefined,
  publishableKey: string | undefined,
): Promise<boolean> {
  const cleanUrl = url?.trim().replace(/\/+$/, "") ?? "";
  const cleanKey = publishableKey?.trim() ?? "";
  if (!cleanUrl || !cleanKey) return false;

  if (
    cachedSupabaseCheck &&
    cachedSupabaseCheck.url === cleanUrl &&
    Date.now() - cachedSupabaseCheck.at < CACHE_TTL_MS
  ) {
    return cachedSupabaseCheck.connected;
  }

  try {
    const res = await fetch(`${cleanUrl}/auth/v1/settings`, {
      headers: { apikey: cleanKey },
      signal: AbortSignal.timeout(5000),
    });
    const connected = res.ok;
    cachedSupabaseCheck = { at: Date.now(), url: cleanUrl, connected };
    return connected;
  } catch {
    return false;
  }
}

export function cleanEnv(value: string | undefined): string {
  return (value ?? "").trim().replace(/^["']|["']$/g, "");
}

export async function getIntegrationStatus(): Promise<IntegrationStatus> {
  const supabaseUrl = cleanEnv(process.env["SUPABASE_URL"]);
  const supabasePublishable = cleanEnv(process.env["SUPABASE_PUBLISHABLE_KEY"]);
  const supabaseProjectId = cleanEnv(process.env["SUPABASE_PROJECT_ID"]) || null;
  const supabaseConfigured = Boolean(supabaseUrl && supabasePublishable);

  const geminiConfigured = getGeminiKey() !== null;
  const voiceModel = cleanEnv(process.env["GEMINI_VOICE_MODEL"]) || null;

  const paymentsConfigured = Boolean(
    cleanEnv(process.env["STRIPE_SECRET_KEY"]) ||
    cleanEnv(process.env["PAYME_MERCHANT_ID"]) ||
    cleanEnv(process.env["CLICK_MERCHANT_ID"]),
  );
  const telephonyConfigured = Boolean(
    cleanEnv(process.env["TWILIO_ACCOUNT_SID"]) || cleanEnv(process.env["SIP_SERVER_URL"]),
  );

  const [supabaseConnected, telegram, telegramGlobal] = await Promise.all([
    supabaseConfigured
      ? checkSupabaseReachable(supabaseUrl, supabasePublishable)
      : Promise.resolve(false),
    checkTelegramBot(
      cleanEnv(process.env["TELEGRAM_BOT_TOKEN"]),
      cleanEnv(process.env["TELEGRAM_BOT_USERNAME"]),
    ),
    checkTelegramBot(
      cleanEnv(process.env["TELEGRAM_GLOBAL_BOT_TOKEN"]),
      cleanEnv(process.env["TELEGRAM_GLOBAL_BOT_USERNAME"]) || "ai_operator_global_bot",
    ),
  ]);

  let telegramWithRuntime = telegram;
  if (telegram.connected && !process.env["VITEST"]) {
    const botMod = await import("./telegram-bot.server");
    botMod.ensureTelegramBotStarted();
    const rt = botMod.getTelegramRuntimeSummary();
    telegramWithRuntime = {
      ...telegram,
      running: rt.running,
      mode: rt.mode,
      processedCount: rt.processedCount,
    };
  }

  return {
    supabase: {
      configured: supabaseConfigured,
      connected: supabaseConnected,
      projectId: supabaseProjectId,
    },
    telegram: telegramWithRuntime,
    telegramGlobal: {
      configured: telegramGlobal.configured,
      connected: telegramGlobal.connected,
      botUsername: telegramGlobal.botUsername,
      botName: telegramGlobal.botName,
    },
    gemini: {
      configured: geminiConfigured,
    },
    voice: {
      configured: Boolean(geminiConfigured && voiceModel),
      model: voiceModel,
    },
    payments: {
      configured: paymentsConfigured,
    },
    telephony: {
      configured: telephonyConfigured,
    },
  };
}

export type ChatbotRole = "operator" | "sales" | "analyst" | "guide";
export type ChatbotMode = "fast" | "balanced" | "deep" | "complex";
export type TtsVoiceName = "Zephyr" | "Kore" | "Puck" | "Aoede";

export interface OperatorPreviewInput {
  message: string;
  operatorName: string;
  organizationName: string;
  organizationType?: string;
  workingHours?: string;
  address?: string;
  style: "formal" | "friendly";
  role?: ChatbotRole;
  mode?: ChatbotMode;
  welcomeMessage?: string;
  fallbackMessage?: string;
  humanContact?: string;
  instructions?: string;
  knowledgeItems: Array<{ title: string; content: string }>;
  history?: Array<{ role: "user" | "assistant"; text: string }>;
  language: "uz" | "en" | "ru";
}

function extractErrorDetails(err: unknown): { code?: number; status?: string; message: string } {
  const raw = err instanceof Error ? err.message : String(err ?? "Unknown Gemini error");
  try {
    const parsed = JSON.parse(raw) as {
      error?: { code?: number; status?: string; message?: string };
    };
    if (parsed?.error) {
      return {
        ...(typeof parsed.error.code === "number" ? { code: parsed.error.code } : {}),
        ...(typeof parsed.error.status === "string" ? { status: parsed.error.status } : {}),
        message: parsed.error.message || raw,
      };
    }
  } catch {
    // Non-JSON error message; inspect raw string below
  }
  const is503 = /\b503\b|UNAVAILABLE|high demand/i.test(raw);
  const is429 = /\b429\b|RESOURCE_EXHAUSTED/i.test(raw);
  return {
    ...(is503 ? { code: 503, status: "UNAVAILABLE" } : is429 ? { code: 429 } : {}),
    message: raw,
  };
}

function isTransientError(details: { code?: number; status?: string; message: string }): boolean {
  return (
    details.code === 503 ||
    details.code === 429 ||
    details.status === "UNAVAILABLE" ||
    /high demand|temporarily|timeout|ECONNRESET|fetch failed/i.test(details.message)
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function formatOrganizationType(orgType: string | undefined): string {
  switch ((orgType ?? "").trim().toLowerCase()) {
    case "education":
      return "Education center (Ta'lim / o'quv markazi)";
    case "medical":
      return "Medical center (Tibbiyot markazi)";
    case "company":
      return "Company / Service business";
    default:
      return (orgType ?? "").trim();
  }
}

function getRoleInstruction(role: ChatbotRole | undefined, orgName: string): string {
  switch (role) {
    case "sales":
      return `Role: Proactive Course & Service Advisor for "${orgName}". Help customers compare suitable programs/services, highlight real value from the Knowledge Base, and politely offer next steps (trial visit, registration, or calling ${orgName}).`;
    case "analyst":
      return `Role: Structured Analyst & Detail Specialist for "${orgName}". Break down pricing comparisons, schedules, requirements, and policy details step-by-step in clear short points without inventing facts.`;
    case "guide":
      return `Role: AI Operator Website & Organization Concierge. You represent "${orgName}" AND can clearly explain the AI Operator platform itself (24/7 multilingual Telegram bot, live web & Telegram voice calls, all 12 Uzbek dialects support, knowledge-base grounding, customer CRM, analytics, and Free 0 UZS / Pro 149,000 UZS / Business 399,000 UZS plans; administrator contact +998 90 261 06 05).`;
    case "operator":
    default:
      return `Role: Official Customer Support Operator for "${orgName}". Give direct, reliable, welcoming answers.`;
  }
}

export function buildSystemInstruction(
  input: Omit<OperatorPreviewInput, "message" | "history">,
): string {
  const orgLabel = input.organizationName || "this organization";
  const knowledgeText =
    input.knowledgeItems.length > 0
      ? input.knowledgeItems.map((item, i) => `${i + 1}. ${item.title}: ${item.content}`).join("\n")
      : "No knowledge base entries provided yet.";

  const responseLanguage =
    input.language === "uz" ? "Uzbek" : input.language === "ru" ? "Russian" : "English";

  const orgTypeLabel = formatOrganizationType(input.organizationType);

  return [
    `You are "${input.operatorName || "AI Operator"}", the official customer assistant for "${orgLabel}".`,
    getRoleInstruction(input.role, orgLabel),
    orgTypeLabel ? `Organization type: ${orgTypeLabel}.` : "",
    input.workingHours ? `Working hours: ${input.workingHours}.` : "",
    input.address ? `Organization address: ${input.address}.` : "",
    input.humanContact ? `Human operator / phone contact: ${input.humanContact}.` : "",
    `Style: ${input.style === "formal" ? "Formal, polite, clear, concise" : "Friendly, warm, natural, concise"}.`,
    `Reply quickly and directly (${input.role === "analyst" ? "concise structured explanation" : "1-3 short sentences unless detail is requested"}) in the customer's language (default: ${responseLanguage}). Be completely fluent in Uzbek, Russian, and English.`,
    `All 12 Uzbek dialects & colloquial fluency: Effortlessly understand every Uzbek regional dialect and colloquial speech: 1) Toshkent (-votti/-yapman, nechpul, qatta, bopti, opkebering, kervotti), 2) Farg'ona (Vodiy: akaxon, opaxon, kelvotti, ketvotti, shatta, cho'tki), 3) Andijon (nima gapla, o'rto, qatga, bo'p qoldi, aytvorin), 4) Namangan (ketti, kelli, nechi pul, qattan, qo'yvorin), 5) Samarqand (chi gap, xub, mayli-da, korin, biyoqqa), 6) Buxoro (chi xel, xub, manba, baribir, bormi-ye), 7) Xorazm (nisha, galjak, getjak, ov, galing, qaysi yerda), 8) Qoraqalpog'iston (qalay, jaqsi, raxmet, neshe, qayda), 9) Qashqadaryo (qayerga, boryapti, qalay, necha pul, keldi-ku), 10) Surxondaryo (qattasan, keljak, borjak, og'ayni, tushuntirib ber), 11) Jizzax (qanaqa, nechchi, kelyapti, aytib bering), 12) Sirdaryo & Navoiy (qatta, bormi, bo'ladimi, yozilib qolaman), plus Cyrillic Uzbek, typos/no-apostrophe Latin (ogil, oquv, boladi, yoq, oqish), and Uzbek-Russian/English loanwords (skidka, zapis, raspisanie, adres, lokatsiya, sertifikat). Reply in clean, natural, polite Uzbek (or match Russian/English seamlessly).`,
    input.welcomeMessage ? `Welcome reference: ${input.welcomeMessage}` : "",
    input.instructions ? `Extra instructions: ${input.instructions}` : "",
    `Answer customer questions about "${orgLabel}" (name, services, prices, address, working hours, contact) strictly using the Organization details above and Knowledge Base below. Never invent prices, dates, or rules; if unknown, use fallback: "${input.fallbackMessage || "Please contact a human operator for exact details."}"`,
    `\nKnowledge Base:\n${knowledgeText}`,
  ]
    .filter(Boolean)
    .join("\n");
}

export function stripMarkdownForSpeech(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/[*_~#>|]/g, " ")
    .replace(/^\s*[-•+]\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}

function buildChatHistory(input: OperatorPreviewInput) {
  return (input.history ?? []).slice(-10).map((m) => ({
    role: m.role === "assistant" ? ("model" as const) : ("user" as const),
    parts: [{ text: m.text }],
  }));
}

function resolveModelAttempts(
  mode: ChatbotMode | undefined,
): Array<{ model: string; thinkingLevel: ThinkingLevel; delayMs: number }> {
  switch (mode) {
    case "fast":
      return [
        { model: "gemini-3.1-flash-lite", thinkingLevel: ThinkingLevel.MINIMAL, delayMs: 0 },
        { model: "gemini-4-hydrogen", thinkingLevel: ThinkingLevel.LOW, delayMs: 180 },
      ];
    case "deep":
    case "complex":
      return [
        { model: "gemini-4-hydrogen", thinkingLevel: ThinkingLevel.HIGH, delayMs: 0 },
        { model: "gemini-3.1-flash-lite", thinkingLevel: ThinkingLevel.MEDIUM, delayMs: 220 },
      ];
    case "balanced":
    default:
      return [
        { model: "gemini-3.1-flash-lite", thinkingLevel: ThinkingLevel.LOW, delayMs: 0 },
        { model: "gemini-4-hydrogen", thinkingLevel: ThinkingLevel.LOW, delayMs: 200 },
        { model: "gemini-3.1-flash-lite", thinkingLevel: ThinkingLevel.MINIMAL, delayMs: 320 },
      ];
  }
}

export async function* streamOperatorReply(
  input: OperatorPreviewInput,
): AsyncGenerator<
  | { type: "delta"; text: string }
  | { type: "done"; model?: string }
  | { type: "error"; error: string }
> {
  const apiKey = getGeminiKey();
  if (!apiKey) {
    yield { type: "error", error: "GEMINI_API_KEY is not configured on the server." };
    return;
  }

  const ai = getAiClient(apiKey);
  const systemInstruction = buildSystemInstruction(input);
  const history = buildChatHistory(input);
  const attempts = resolveModelAttempts(input.mode);

  let lastError = "Failed to generate Gemini response.";

  for (const attempt of attempts) {
    if (attempt.delayMs > 0) {
      await sleep(attempt.delayMs);
    }

    let emitted = false;
    try {
      const chat = ai.chats.create({
        model: attempt.model,
        history,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: attempt.thinkingLevel },
        },
      });
      const stream = await chat.sendMessageStream({ message: input.message });

      for await (const chunk of stream) {
        const text = chunk.text;
        if (text) {
          emitted = true;
          yield { type: "delta", text };
        }
      }

      if (emitted) {
        yield { type: "done", model: attempt.model };
        return;
      }
      lastError = "Gemini returned an empty response.";
    } catch (err) {
      if (emitted) {
        yield { type: "done", model: attempt.model };
        return;
      }
      const details = extractErrorDetails(err);
      lastError =
        details.code === 503 || details.status === "UNAVAILABLE"
          ? "AI xizmati hozir vaqtincha band (503). Bir necha soniyadan so‘ng qayta urinib ko‘ring."
          : details.message;

      if (!isTransientError(details)) {
        yield { type: "error", error: lastError };
        return;
      }
    }
  }

  yield { type: "error", error: lastError };
}

export async function generateOperatorReply(
  input: OperatorPreviewInput,
): Promise<{ ok: true; reply: string } | { ok: false; error: string }> {
  const apiKey = getGeminiKey();
  if (!apiKey) {
    return {
      ok: false,
      error: "GEMINI_API_KEY is not configured on the server.",
    };
  }

  const ai = getAiClient(apiKey);
  const systemInstruction = buildSystemInstruction(input);
  const history = buildChatHistory(input);
  const attempts = resolveModelAttempts(input.mode);

  let lastError = "Failed to generate Gemini response.";

  for (const attempt of attempts) {
    if (attempt.delayMs > 0) {
      await sleep(attempt.delayMs);
    }
    try {
      const chat = ai.chats.create({
        model: attempt.model,
        history,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: attempt.thinkingLevel },
        },
      });
      const response = await chat.sendMessage({ message: input.message });

      const text = response.text?.trim();
      if (!text) {
        lastError = "Gemini returned an empty response.";
        continue;
      }
      return { ok: true, reply: text };
    } catch (err) {
      const details = extractErrorDetails(err);
      lastError =
        details.code === 503 || details.status === "UNAVAILABLE"
          ? "AI xizmati hozir vaqtincha band (503). Bir necha soniyadan so‘ng qayta urinib ko‘ring."
          : details.message;

      if (!isTransientError(details)) {
        return { ok: false, error: lastError };
      }
    }
  }

  return { ok: false, error: lastError };
}

export interface CallSummaryResult {
  topic: string;
  customerIntent: string;
  summary: string;
  nextStep: string;
}

export async function summarizeCallTranscript(params: {
  organizationName: string;
  language: "uz" | "en" | "ru";
  transcript: Array<{ role: "user" | "assistant"; text: string }>;
}): Promise<{ ok: true; summary: CallSummaryResult } | { ok: false; error: string }> {
  const apiKey = getGeminiKey();
  if (!apiKey) {
    return { ok: false, error: "GEMINI_API_KEY is not configured." };
  }
  if (params.transcript.length === 0) {
    return { ok: false, error: "Suhbat matni bo‘sh." };
  }

  const ai = getAiClient(apiKey);
  const langName =
    params.language === "ru" ? "Russian" : params.language === "en" ? "English" : "Uzbek";
  const dialogue = params.transcript
    .slice(-30)
    .map((t) => `${t.role === "user" ? "Customer" : "Operator"}: ${t.text}`)
    .join("\n");

  for (const model of ["gemini-3.1-flash-lite", "gemini-4-hydrogen"]) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: `Summarize this phone call for "${params.organizationName}" in ${langName}:\n\n${dialogue}`,
        config: {
          systemInstruction: `Extract a concise structured post-call summary in ${langName}. Keep every field brief (1 short sentence).`,
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              topic: { type: Type.STRING },
              customerIntent: { type: Type.STRING },
              summary: { type: Type.STRING },
              nextStep: { type: Type.STRING },
            },
            required: ["topic", "customerIntent", "summary", "nextStep"],
          },
        },
      });
      const parsed = JSON.parse((response.text ?? "{}").trim()) as Partial<CallSummaryResult>;
      if (parsed.topic && parsed.summary) {
        return {
          ok: true,
          summary: {
            topic: parsed.topic,
            customerIntent: parsed.customerIntent || parsed.topic,
            summary: parsed.summary,
            nextStep: parsed.nextStep || "",
          },
        };
      }
    } catch {
      await sleep(180);
    }
  }
  return { ok: false, error: "Qo‘ng‘iroq xulosasini yaratib bo‘lmadi." };
}

function normalizeAudioMimeType(rawMime: string | undefined): string {
  const base = (rawMime ?? "audio/ogg").split(";")[0]?.trim().toLowerCase() ?? "audio/ogg";
  if (!base || base === "audio/oga" || base === "audio/opus") return "audio/ogg";
  if (base === "audio/x-m4a") return "audio/mp4";
  return base;
}

export async function transcribeAudioBuffer(
  base64Data: string,
  mimeType: string,
): Promise<string | null> {
  const apiKey = getGeminiKey();
  if (!apiKey) return null;
  const aiBeta = getAiBetaClient(apiKey);
  const normalizedMime = normalizeAudioMimeType(mimeType);
  const prompt =
    "Transcribe ONLY the primary foreground speaker speaking into the microphone in the speaker's language (Uzbek, Russian, or English). Ignore distant background chatter, room noise, TV/radio, or non-speech sounds. If there is only background noise and no intelligible foreground speech, return an empty response. The speaker is most likely speaking Uzbek in one of its 12 regional dialects (Toshkent, Farg'ona, Andijon, Namangan, Samarqand, Buxoro, Xorazm, Qoraqalpog'iston, Qashqadaryo, Surxondaryo, Jizzax, Sirdaryo/Navoiy) or mixing Uzbek with Russian/English terms (skidka, zapis, adres, kurs, narx, qancha, nechpul). Never misinterpret Uzbek speech as unrelated languages like Spanish or German. Use standard Uzbek Latin script for Uzbek speech. Return only the clean transcript text with no commentary.";

  const models = ["gemini-3.5-transcribe", "gemini-3.1-flash-lite", "gemini-4-hydrogen"];
  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    if (!model) continue;
    try {
      const response = await aiBeta.models.generateContent({
        model,
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: normalizedMime,
                data: base64Data,
              },
            },
            { text: prompt },
          ],
        },
      });
      const text = response.text?.trim();
      if (text && !/^(?:\[?(?:noise|inaudible|silence|music)\]?|<noise>)$/i.test(text)) {
        return text;
      }
    } catch {
      await sleep(180);
    }
  }
  return null;
}

export async function synthesizeSpeechWav(
  text: string,
  style: "formal" | "friendly" = "formal",
  voiceName: TtsVoiceName = "Kore",
): Promise<Buffer | null> {
  const apiKey = getGeminiKey();
  if (!apiKey) return null;
  const cleanText = stripMarkdownForSpeech(text);
  if (!cleanText) return null;

  const ai = getAiBetaClient(apiKey);
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) await sleep(250);
    try {
      const response = await ai.models.generateContent({
        model: "gemini-3.8-flash-lite-tts",
        contents: [
          {
            role: "user",
            parts: [
              {
                text: cleanText,
                speechMetadata: {
                  style:
                    style === "friendly"
                      ? "Warm, natural, friendly customer service voice speaking clearly in Uzbek, Russian, or English"
                      : "Clear, polite, calm professional customer service voice speaking naturally in Uzbek, Russian, or English",
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ["AUDIO"],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
        },
      });

      const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (base64Audio) return Buffer.from(base64Audio, "base64");
    } catch {
      // Retry once on transient failure
    }
  }
  return null;
}
