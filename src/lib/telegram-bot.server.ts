import { spawn } from "node:child_process";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  cleanEnv,
  generateOperatorReply,
  synthesizeSpeechWav,
  transcribeAudioBuffer,
  type OperatorPreviewInput,
} from "./integrations.server";

export interface TelegramUser {
  id: number;
  is_bot?: boolean | undefined;
  first_name?: string | undefined;
  last_name?: string | undefined;
  username?: string | undefined;
  language_code?: string | undefined;
}

export interface TelegramChat {
  id: number;
  type: "private" | "group" | "supergroup" | "channel" | string;
  title?: string | undefined;
  username?: string | undefined;
  first_name?: string | undefined;
  last_name?: string | undefined;
}

export interface TelegramVoice {
  file_id: string;
  duration?: number | undefined;
  mime_type?: string | undefined;
  file_size?: number | undefined;
}

export interface TelegramMessage {
  message_id: number;
  date: number;
  chat: TelegramChat;
  from?: TelegramUser | undefined;
  text?: string | undefined;
  caption?: string | undefined;
  voice?: TelegramVoice | undefined;
  audio?: TelegramVoice | undefined;
  video_note?: TelegramVoice | undefined;
}

export interface TelegramCallbackQuery {
  id: string;
  from: TelegramUser;
  message?: TelegramMessage | undefined;
  data?: string | undefined;
}

export interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage | undefined;
  callback_query?: TelegramCallbackQuery | undefined;
}

export interface TelegramConversationMessage {
  id: string;
  role: "user" | "assistant" | "human";
  text: string;
  timestamp: string;
  latencyMs?: number;
  kind?: "text" | "voice" | "call";
}

export interface TelegramConversation {
  chatId: number;
  customerName: string;
  username: string | null;
  lastMessageAt: string;
  messageCount: number;
  aiResponseCount: number;
  messages: TelegramConversationMessage[];
}

export interface TelegramCustomer {
  chatId: number;
  name: string;
  username: string | null;
  messageCount: number;
  firstSeenAt: string;
  lastSeenAt: string;
}

export interface TelegramRuntimeSummary {
  running: boolean;
  mode: "polling" | "webhook" | "stopped";
  webhookUrl: string | null;
  callAppUrl: string | null;
  voiceReplyMode: "voice_only" | "always";
  pendingUpdateCount: number;
  processedCount: number;
  lastActivityAt: string | null;
  lastError: string | null;
}

export interface TelegramActivitySnapshot {
  runtime: TelegramRuntimeSummary;
  stats: {
    totalConversations: number;
    totalCustomers: number;
    messagesToday: number;
    aiResponses: number;
    avgLatencyMs: number | null;
  };
  conversations: TelegramConversation[];
  customers: TelegramCustomer[];
}

interface OperatorProfileCache {
  at: number;
  ownerUserId: string | null;
  config: Omit<OperatorPreviewInput, "message" | "history">;
}

interface BotGlobalState {
  running: boolean;
  shouldPoll: boolean;
  pollLoopId: number;
  mode: "polling" | "webhook" | "stopped";
  offset: number;
  webhookUrl: string | null;
  callAppUrl: string | null;
  botUsername: string | null;
  activeOwnerUserId: string | null;
  voiceReplyMode: "voice_only" | "always";
  voiceChats: Set<number>;
  pendingUpdateCount: number;
  processedCount: number;
  lastActivityAt: string | null;
  lastError: string | null;
  runtimeWebhookSecret: string | null;
  pollPromise: Promise<void> | null;
  seenUpdates: Set<number>;
  seenMessageKeys: Set<string>;
  chatQueues: Map<number, Promise<void>>;
  conversations: Map<number, TelegramConversation>;
  customers: Map<number, TelegramCustomer>;
  latencies: number[];
  profileCaches: Map<string, OperatorProfileCache>;
  bootAttempted: boolean;
  commandsConfigured: boolean;
}

const GLOBAL_KEY = "__aiOperatorTelegramBotState";
const MAX_CHATS = 100;
const MAX_MESSAGES_PER_CHAT = 40;
const MAX_SEEN_UPDATES = 500;
const MAX_LATENCIES = 100;
const PROFILE_CACHE_TTL_MS = 15_000;

function isValidPublicHttpsUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "https:") return null;
    if (isBlockedHost(parsed.hostname)) return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

const CALL_URL_CACHE_FILE = "/tmp/.ai-operator-call-url.txt";

function persistCallAppUrlToDisk(url: string | null): void {
  if (process.env["VITEST"] || typeof window !== "undefined") return;
  try {
    if (url) {
      writeFileSync(CALL_URL_CACHE_FILE, url, "utf8");
    } else if (existsSync(CALL_URL_CACHE_FILE)) {
      unlinkSync(CALL_URL_CACHE_FILE);
    }
  } catch {
    // Non-fatal in read-only or serverless environments
  }
}

function resolveEnvPublicOrigin(): string | null {
  for (const key of ["PUBLIC_APP_URL", "APP_URL", "DEVELOPMENT_APP_URL"] as const) {
    const val = cleanEnv(process.env[key]);
    const valid = val ? isValidPublicHttpsUrl(val) : null;
    if (valid) return valid;
  }
  if (!process.env["VITEST"] && typeof window === "undefined") {
    try {
      if (existsSync(CALL_URL_CACHE_FILE)) {
        const cached = readFileSync(CALL_URL_CACHE_FILE, "utf8").trim();
        const valid = cached ? isValidPublicHttpsUrl(cached) : null;
        if (valid) return valid;
      }
    } catch {
      // Ignore cache read failures
    }
  }
  return null;
}

function getState(): BotGlobalState {
  const g = globalThis as Record<string, unknown>;
  if (!g[GLOBAL_KEY]) {
    g[GLOBAL_KEY] = {
      running: false,
      shouldPoll: false,
      pollLoopId: 0,
      mode: "stopped",
      offset: 0,
      webhookUrl: null,
      callAppUrl: resolveEnvPublicOrigin(),
      botUsername: cleanEnv(process.env["TELEGRAM_BOT_USERNAME"]).replace(/^@/, "") || null,
      activeOwnerUserId: null,
      voiceReplyMode: "voice_only",
      voiceChats: new Set<number>(),
      pendingUpdateCount: 0,
      processedCount: 0,
      lastActivityAt: null,
      lastError: null,
      runtimeWebhookSecret: null,
      pollPromise: null,
      seenUpdates: new Set<number>(),
      seenMessageKeys: new Set<string>(),
      chatQueues: new Map<number, Promise<void>>(),
      conversations: new Map<number, TelegramConversation>(),
      customers: new Map<number, TelegramCustomer>(),
      latencies: [],
      profileCaches: new Map<string, OperatorProfileCache>(),
      bootAttempted: false,
      commandsConfigured: false,
    } satisfies BotGlobalState;
  }
  const existing = g[GLOBAL_KEY] as BotGlobalState;
  if (!existing.seenMessageKeys) existing.seenMessageKeys = new Set<string>();
  if (!existing.chatQueues) existing.chatQueues = new Map<number, Promise<void>>();
  if (!existing.profileCaches) existing.profileCaches = new Map<string, OperatorProfileCache>();
  if (typeof existing.pollLoopId !== "number") existing.pollLoopId = 0;
  if (!existing.callAppUrl) {
    const envOrigin = resolveEnvPublicOrigin();
    if (envOrigin) existing.callAppUrl = envOrigin;
  }
  return existing;
}

function getBotToken(): string {
  return cleanEnv(process.env["TELEGRAM_BOT_TOKEN"]);
}

function telegramApiUrl(token: string, method: string): string {
  return `https://api.telegram.org/bot${token}/${method}`;
}

async function callTelegramApi<T>(
  method: string,
  payload?: Record<string, unknown>,
  timeoutMs = 15_000,
): Promise<{ ok: boolean; result?: T; description?: string; error_code?: number }> {
  const token = getBotToken();
  if (!token) {
    return { ok: false, description: "TELEGRAM_BOT_TOKEN is not configured." };
  }

  const res = await fetch(telegramApiUrl(token, method), {
    method: payload ? "POST" : "GET",
    ...(payload
      ? {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      : {}),
    signal: AbortSignal.timeout(timeoutMs),
  });

  const data = (await res.json().catch(() => ({
    ok: false,
    description: `HTTP ${res.status}`,
  }))) as { ok: boolean; result?: T; description?: string; error_code?: number };

  return data;
}

function isBlockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    host === "localhost" ||
    host === "0.0.0.0" ||
    host === "::1" ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return true;
  }
  if (/^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host)) {
    return true;
  }
  if (/^169\.254\./.test(host)) return true;
  const match172 = host.match(/^172\.(\d+)\./);
  if (match172) {
    const second = Number(match172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

function formatCustomerName(from: TelegramUser | undefined, chat: TelegramChat): string {
  const full = [from?.first_name ?? chat.first_name, from?.last_name ?? chat.last_name]
    .filter(Boolean)
    .join(" ")
    .trim();
  if (full) return full;
  if (chat.title) return chat.title;
  if (from?.username || chat.username) return `@${from?.username ?? chat.username}`;
  return `Mijoz #${chat.id}`;
}

function splitTelegramText(text: string, maxLen = 4000): string[] {
  if (text.length <= maxLen) return [text];
  const parts: string[] = [];
  let remaining = text;
  while (remaining.length > maxLen) {
    let splitAt = remaining.lastIndexOf("\n", maxLen);
    if (splitAt < maxLen * 0.5) {
      splitAt = remaining.lastIndexOf(" ", maxLen);
    }
    if (splitAt < maxLen * 0.5) {
      splitAt = maxLen;
    }
    parts.push(remaining.slice(0, splitAt).trimEnd());
    remaining = remaining.slice(splitAt).trimStart();
  }
  if (remaining.length > 0) parts.push(remaining);
  return parts;
}

function detectLanguage(text: string, fromLang?: string): "uz" | "ru" | "en" {
  const lower = text.toLowerCase();
  if (/[ўқғҳЎҚҒҲ]/.test(text)) {
    return "uz";
  }
  if (/[а-яёА-ЯЁ]/.test(text)) {
    if (/(салом|ассалом|нарх|нечпул|қанча|яхши|раҳмат|буюртма|қабул|ёрдам)/i.test(lower)) {
      return "uz";
    }
    return "ru";
  }
  if (
    /o[‘']|g[‘']|\b(salom|assalom\w*|qachon|qayer\w*|qatta\w*|qattan|qatga|narx\w*|nechpul|necha|nechchi|neshe|kurs\w*|rahmat|raxmet|iltimos|yordam|malumot|ma'lumot|bopti|bo‘pti|boldi|bo‘ldi|\w*votti|gap\w*|nima\w*|qancha|aka\w*|opa\w*|uzr|kerak|bor\b|bormi|nisha|galjak|getjak|jaqsi|qalay|xub|chotki|cho‘tki|skidka|zapis\w*|raspisanie|lokatsiya|qabul\w*|buyurtma\w*|ro‘yxat\w*|royxat\w*|yozil\w*)\b/i.test(
      lower,
    )
  ) {
    return "uz";
  }
  if (
    /\b(hello|hi|hey|price|cost|hours|address|where|help|thanks|thank you|course|appointment|consultation|schedule|order|operator|call)\b/i.test(
      lower,
    )
  ) {
    return "en";
  }
  if (fromLang === "ru") return "ru";
  if (fromLang === "en") return "en";
  return "uz";
}

export function invalidateOperatorProfileCache(): void {
  getState().profileCaches.clear();
}

function extractProfileFromMetadata(
  meta: Record<string, unknown> | undefined,
): Omit<OperatorPreviewInput, "message" | "history"> {
  let operatorName = "AI Operator";
  let organizationName = "Tashkilot";
  let organizationType = "";
  let workingHours = "";
  let address = "";
  let style: "formal" | "friendly" = "formal";
  let welcomeMessage = "";
  let fallbackMessage = "";
  let humanContact = "";
  let instructions = "";
  let knowledgeItems: Array<{ title: string; content: string }> = [];

  if (meta) {
    const rawCfg = meta["operator_config"];
    const cfg = rawCfg && typeof rawCfg === "object" ? (rawCfg as Record<string, unknown>) : null;

    if (typeof meta["organization_name"] === "string" && meta["organization_name"].trim()) {
      organizationName = meta["organization_name"].trim();
    }
    if (typeof meta["organization_type"] === "string" && meta["organization_type"].trim()) {
      organizationType = meta["organization_type"].trim();
    }
    if (typeof meta["address"] === "string" && meta["address"].trim()) {
      address = meta["address"].trim();
    }
    if (typeof meta["phone"] === "string" && meta["phone"].trim()) {
      humanContact = meta["phone"].trim();
    }

    if (cfg) {
      if (typeof cfg["operatorName"] === "string" && cfg["operatorName"].trim()) {
        operatorName = cfg["operatorName"].trim();
      }
      if (typeof cfg["organizationName"] === "string" && cfg["organizationName"].trim()) {
        organizationName = cfg["organizationName"].trim();
      }
      if (typeof cfg["workingHours"] === "string" && cfg["workingHours"].trim()) {
        workingHours = cfg["workingHours"].trim();
      }
      if (cfg["style"] === "friendly" || cfg["style"] === "formal") {
        style = cfg["style"];
      }
      if (typeof cfg["welcomeMessage"] === "string") {
        welcomeMessage = cfg["welcomeMessage"].trim();
      }
      if (typeof cfg["fallbackMessage"] === "string") {
        fallbackMessage = cfg["fallbackMessage"].trim();
      }
      if (typeof cfg["humanContact"] === "string" && cfg["humanContact"].trim()) {
        humanContact = cfg["humanContact"].trim();
      }
      if (typeof cfg["instructions"] === "string") {
        instructions = cfg["instructions"].trim();
      }
    }

    const rawKnowledge = meta["knowledge_items"];
    if (Array.isArray(rawKnowledge)) {
      knowledgeItems = rawKnowledge
        .filter(
          (item): item is { title: string; content: string } =>
            Boolean(item) &&
            typeof item === "object" &&
            typeof (item as { title?: unknown }).title === "string" &&
            typeof (item as { content?: unknown }).content === "string",
        )
        .slice(0, 50);
    }
  }

  return {
    operatorName,
    organizationName,
    style,
    knowledgeItems,
    language: "uz",
    ...(organizationType ? { organizationType } : {}),
    ...(workingHours ? { workingHours } : {}),
    ...(address ? { address } : {}),
    ...(welcomeMessage ? { welcomeMessage } : {}),
    ...(fallbackMessage ? { fallbackMessage } : {}),
    ...(humanContact ? { humanContact } : {}),
    ...(instructions ? { instructions } : {}),
  };
}

function scoreOrganizationOwner(
  meta: Record<string, unknown> | undefined,
  activeBotUsername: string,
): number {
  if (!meta) return 0;
  let score = 0;
  const rawCfg = meta["operator_config"];
  const cfg = rawCfg && typeof rawCfg === "object" ? (rawCfg as Record<string, unknown>) : null;
  const userBot =
    (typeof meta["telegram_bot_username"] === "string" && meta["telegram_bot_username"]) ||
    (cfg && typeof cfg["telegramBotUsername"] === "string" ? cfg["telegramBotUsername"] : "");
  if (
    activeBotUsername &&
    userBot &&
    userBot.trim().replace(/^@/, "").toLowerCase() === activeBotUsername
  ) {
    score += 100;
  }
  if (Array.isArray(meta["knowledge_items"]) && meta["knowledge_items"].length > 0) {
    score += 20 + meta["knowledge_items"].length;
  }
  if (cfg) score += 10;
  if (typeof meta["organization_name"] === "string" && meta["organization_name"].trim()) {
    score += 5;
  }
  if (typeof meta["address"] === "string" && meta["address"].trim()) {
    score += 2;
  }
  return score;
}

export async function resolveActiveOperatorProfile(organizationId?: string): Promise<{
  ownerUserId: string | null;
  profile: Omit<OperatorPreviewInput, "message" | "history">;
}> {
  const state = getState();
  const cleanOrgId = organizationId?.trim() || "";
  const cacheKey = cleanOrgId || "default";
  const cached = state.profileCaches.get(cacheKey);
  if (cached && Date.now() - cached.at < PROFILE_CACHE_TTL_MS) {
    return { ownerUserId: cached.ownerUserId, profile: cached.config };
  }

  let ownerUserId: string | null = cleanOrgId || null;
  let meta: Record<string, unknown> | undefined;

  try {
    const supabaseUrl = cleanEnv(process.env["SUPABASE_URL"]);
    const serviceKey = cleanEnv(process.env["SUPABASE_SERVICE_ROLE_KEY"]);
    if (supabaseUrl && serviceKey) {
      if (cleanOrgId) {
        const { data } = await supabaseAdmin.auth.admin.getUserById(cleanOrgId);
        if (data?.user?.user_metadata && typeof data.user.user_metadata === "object") {
          ownerUserId = data.user.id;
          meta = data.user.user_metadata as Record<string, unknown>;
        }
      }

      if (!meta) {
        const { data } = await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 50 });
        const users = data?.users ?? [];
        const activeBotUsername = (
          cleanEnv(process.env["TELEGRAM_BOT_USERNAME"]) ||
          state.botUsername ||
          ""
        )
          .replace(/^@/, "")
          .toLowerCase();

        let bestUser = users[0];
        let bestScore = -1;
        for (const u of users) {
          const m =
            u.user_metadata && typeof u.user_metadata === "object"
              ? (u.user_metadata as Record<string, unknown>)
              : undefined;
          const sc = scoreOrganizationOwner(m, activeBotUsername);
          if (sc > bestScore) {
            bestScore = sc;
            bestUser = u;
          }
        }

        if (bestUser) {
          ownerUserId = bestUser.id;
          if (bestUser.user_metadata && typeof bestUser.user_metadata === "object") {
            meta = bestUser.user_metadata as Record<string, unknown>;
          }
        }
      }
    }
  } catch {
    // Use defaults if Supabase metadata is temporarily unreachable
  }

  const profile = extractProfileFromMetadata(meta);
  state.profileCaches.set(cacheKey, {
    at: Date.now(),
    ownerUserId,
    config: profile,
  });
  if (!cleanOrgId && ownerUserId) {
    state.activeOwnerUserId = ownerUserId;
  }
  return { ownerUserId, profile };
}

export async function loadActiveOperatorProfile(
  organizationId?: string,
): Promise<Omit<OperatorPreviewInput, "message" | "history">> {
  const { profile } = await resolveActiveOperatorProfile(organizationId);
  return profile;
}

function recordMessage(params: {
  chatId: number;
  customerName: string;
  username: string | null;
  role: "user" | "assistant" | "human";
  text: string;
  latencyMs?: number;
  kind?: "text" | "voice" | "call";
}): void {
  const state = getState();
  const now = new Date().toISOString();

  let customer = state.customers.get(params.chatId);
  if (!customer) {
    if (state.customers.size >= MAX_CHATS) {
      const oldestKey = state.customers.keys().next().value;
      if (oldestKey !== undefined) state.customers.delete(oldestKey);
    }
    customer = {
      chatId: params.chatId,
      name: params.customerName,
      username: params.username,
      messageCount: 0,
      firstSeenAt: now,
      lastSeenAt: now,
    };
  } else {
    customer.name = params.customerName;
    customer.username = params.username;
    customer.lastSeenAt = now;
  }
  if (params.role === "user") {
    customer.messageCount += 1;
  }
  state.customers.set(params.chatId, customer);

  let convo = state.conversations.get(params.chatId);
  if (!convo) {
    if (state.conversations.size >= MAX_CHATS) {
      const oldestKey = state.conversations.keys().next().value;
      if (oldestKey !== undefined) state.conversations.delete(oldestKey);
    }
    convo = {
      chatId: params.chatId,
      customerName: params.customerName,
      username: params.username,
      lastMessageAt: now,
      messageCount: 0,
      aiResponseCount: 0,
      messages: [],
    };
  }

  convo.customerName = params.customerName;
  convo.username = params.username;
  convo.lastMessageAt = now;
  convo.messageCount += 1;
  if (params.role === "assistant") {
    convo.aiResponseCount += 1;
  }
  convo.messages.push({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    role: params.role,
    text: params.text,
    timestamp: now,
    ...(params.latencyMs !== undefined ? { latencyMs: params.latencyMs } : {}),
    ...(params.kind !== undefined ? { kind: params.kind } : {}),
  });
  if (convo.messages.length > MAX_MESSAGES_PER_CHAT) {
    convo.messages = convo.messages.slice(-MAX_MESSAGES_PER_CHAT);
  }
  state.conversations.set(params.chatId, convo);
  state.lastActivityAt = now;

  if (params.latencyMs !== undefined) {
    state.latencies.push(params.latencyMs);
    if (state.latencies.length > MAX_LATENCIES) {
      state.latencies.shift();
    }
  }
}

async function persistCallOrCallbackToDb(params: {
  externalThreadId: string;
  customerExternalId: string;
  customerName: string;
  phone?: string;
  turns: Array<{
    role: "user" | "assistant" | "human";
    text: string;
    contentType?: "call_transcript" | "text";
  }>;
  createLead?: { title: string; phone: string; note?: string };
  durationMinutes?: number;
}): Promise<void> {
  try {
    const { checkDatabaseSchemaStatus, getRawAdminSupabase } = await import("./supabase-db.server");
    const schema = await checkDatabaseSchemaStatus();
    if (!schema.ready) return;
    const admin = getRawAdminSupabase();
    if (!admin) return;

    const { data: firstOrg } = await admin
      .from("organizations")
      .select("id")
      .limit(1)
      .maybeSingle();
    if (!firstOrg?.id) return;
    const organizationId = firstOrg.id as string;

    let customerId: string | null = null;
    const { data: cust } = await admin
      .from("customers")
      .insert({
        organization_id: organizationId,
        full_name: params.customerName,
        phone: params.phone ?? null,
      })
      .select("id")
      .single();
    customerId = cust?.id ?? null;

    if (customerId) {
      const { data: conv } = await admin
        .from("conversations")
        .insert({
          organization_id: organizationId,
          customer_id: customerId,
          channel_type: "voice_call",
          external_thread_id: params.externalThreadId,
          status: params.createLead ? "waiting_human" : "resolved",
          message_count: params.turns.length,
          ai_reply_count: params.turns.filter((t) => t.role === "assistant").length,
          last_message_preview: params.turns[params.turns.length - 1]?.text.slice(0, 140) ?? null,
        })
        .select("id")
        .single();

      if (conv?.id) {
        await admin.from("messages").insert(
          params.turns.map((t) => ({
            organization_id: organizationId,
            conversation_id: conv.id,
            sender_type:
              t.role === "user" ? "customer" : t.role === "human" ? "human_operator" : "ai_agent",
            sender_id: t.role === "user" ? customerId : null,
            content: t.text,
            content_type: t.contentType ?? "call_transcript",
          })),
        );
      }

      if (params.createLead) {
        await admin.from("leads").insert({
          organization_id: organizationId,
          customer_id: customerId,
          conversation_id: conv?.id ?? null,
          title: params.createLead.title,
          contact_name: params.customerName,
          contact_phone: params.createLead.phone,
          source_channel: "voice_call",
          status: "new",
          notes: params.createLead.note ?? null,
        });
      }
    }

    if (params.durationMinutes && params.durationMinutes > 0) {
      await admin.from("usage_records").insert({
        organization_id: organizationId,
        metric_type: "voice_minute",
        quantity: params.durationMinutes,
        cost_usd: Number((params.durationMinutes * 0.015).toFixed(4)),
        metadata: { callId: params.externalThreadId },
      });
    }
  } catch {
    // Non-blocking persistence
  }
}

export function recordExternalCallTranscript(params: {
  callId: string;
  callerName: string;
  turns: Array<{ role: "user" | "assistant"; text: string }>;
  durationSeconds?: number;
}): void {
  if (params.turns.length === 0) return;
  let hash = 900000000;
  for (let i = 0; i < params.callId.length; i++) {
    hash = (hash * 31 + params.callId.charCodeAt(i)) % 100000000;
  }
  const chatId = -Math.abs(hash || 900000001);
  for (const turn of params.turns) {
    recordMessage({
      chatId,
      customerName: params.callerName || "Jonli qo‘ng‘iroq",
      username: null,
      role: turn.role,
      text: `[Telefon qo‘ng‘irog‘i] ${turn.text}`,
      kind: "call",
    });
  }
  void persistCallOrCallbackToDb({
    externalThreadId: `call:${params.callId}`,
    customerExternalId: `call:${params.callId}`,
    customerName: params.callerName || "Jonli qo‘ng‘iroq",
    turns: params.turns.map((t) => ({ ...t, contentType: "call_transcript" })),
    durationMinutes: Math.max(0.2, Math.round(((params.durationSeconds ?? 30) / 60) * 10) / 10),
  });
}

export function recordCallbackRequest(params: {
  callerName?: string;
  phone: string;
  note?: string;
}): void {
  const digits = params.phone.replace(/\D/g, "") || params.phone;
  let hash = 800000000;
  for (let i = 0; i < digits.length; i++) {
    hash = (hash * 31 + digits.charCodeAt(i)) % 100000000;
  }
  const chatId = -Math.abs(hash || 800000001);
  const cleanName = params.callerName?.trim() || `Mijoz (${params.phone.trim()})`;
  const cleanNote = params.note?.trim();
  const userText = `[Qayta qo‘ng‘iroq so‘rovi] Telefon: ${params.phone.trim()}${cleanNote ? ` · Izoh: ${cleanNote}` : ""}`;
  const replyText = "[Qayta qo‘ng‘iroq so‘rovi] So‘rov operatorlar paneliga yuborildi.";

  recordMessage({
    chatId,
    customerName: cleanName,
    username: null,
    role: "user",
    text: userText,
    kind: "call",
  });
  recordMessage({
    chatId,
    customerName: cleanName,
    username: null,
    role: "assistant",
    text: replyText,
    kind: "call",
  });
  void persistCallOrCallbackToDb({
    externalThreadId: `callback:${digits}`,
    customerExternalId: `callback:${digits}`,
    customerName: cleanName,
    phone: params.phone.trim(),
    turns: [
      { role: "user", text: userText, contentType: "text" },
      { role: "assistant", text: replyText, contentType: "text" },
    ],
    createLead: {
      title: `Callback: ${cleanName}`,
      phone: params.phone.trim(),
      ...(cleanNote ? { note: cleanNote } : {}),
    },
  });
}

function wavToOggOpus(wavBuffer: Buffer): Promise<Buffer> {
  const isRiffWav = wavBuffer.length >= 4 && wavBuffer.subarray(0, 4).toString("ascii") === "RIFF";
  const inputArgs = isRiffWav ? ["-f", "wav"] : ["-f", "s16le", "-ar", "24000", "-ac", "1"];

  return new Promise((resolve, reject) => {
    const proc = spawn("ffmpeg", [
      "-loglevel",
      "error",
      ...inputArgs,
      "-i",
      "pipe:0",
      "-c:a",
      "libopus",
      "-b:a",
      "32k",
      "-f",
      "ogg",
      "pipe:1",
    ]);
    const chunks: Buffer[] = [];
    const errs: Buffer[] = [];
    let settled = false;
    const timeout = setTimeout(() => {
      if (settled) return;
      settled = true;
      proc.kill("SIGKILL");
      reject(new Error("ffmpeg timed out after 15s"));
    }, 15_000);

    proc.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
    proc.stderr.on("data", (chunk: Buffer) => errs.push(chunk));
    proc.on("error", (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      reject(err);
    });
    proc.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (code === 0 && chunks.length > 0) {
        resolve(Buffer.concat(chunks));
      } else {
        reject(new Error(Buffer.concat(errs).toString() || `ffmpeg exited with code ${code}`));
      }
    });
    proc.stdin.end(wavBuffer);
  });
}

function startChatActionLoop(chatId: number, action: "typing" | "record_voice"): () => void {
  const send = () => {
    void callTelegramApi("sendChatAction", { chat_id: chatId, action }).catch(() => {});
  };
  send();
  const timer = setInterval(send, 4_200);
  return () => clearInterval(timer);
}

async function sendTelegramText(
  chatId: number,
  text: string,
  replyMarkup?: Record<string, unknown>,
): Promise<boolean> {
  const chunks = splitTelegramText(text);
  for (let i = 0; i < chunks.length; i++) {
    const isLast = i === chunks.length - 1;
    const res = await callTelegramApi("sendMessage", {
      chat_id: chatId,
      text: chunks[i],
      ...(isLast && replyMarkup ? { reply_markup: replyMarkup } : {}),
    });
    if (!res.ok) {
      getState().lastError = res.description ?? "Failed to send Telegram message";
      return false;
    }
  }
  return true;
}

async function sendTelegramVoiceReply(
  chatId: number,
  text: string,
  style: "formal" | "friendly",
  replyMarkup?: Record<string, unknown>,
): Promise<boolean> {
  const token = getBotToken();
  if (!token) return false;

  const stopAction = startChatActionLoop(chatId, "record_voice");

  try {
    const wav = await synthesizeSpeechWav(text, style);
    if (!wav) {
      return sendTelegramText(chatId, text, replyMarkup);
    }

    const ogg = await wavToOggOpus(wav);
    const form = new FormData();
    form.append("chat_id", String(chatId));
    form.append("voice", new Blob([new Uint8Array(ogg)], { type: "audio/ogg" }), "reply.ogg");
    if (text.length <= 1000) {
      form.append("caption", text);
    }
    if (replyMarkup) {
      form.append("reply_markup", JSON.stringify(replyMarkup));
    }

    const res = await fetch(telegramApiUrl(token, "sendVoice"), {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(25_000),
    });
    const data = (await res.json().catch(() => ({ ok: false }))) as {
      ok?: boolean;
      description?: string;
    };

    if (!data.ok) {
      return sendTelegramText(chatId, text, replyMarkup);
    }

    if (text.length > 1000) {
      await sendTelegramText(chatId, text);
    }
    return true;
  } catch {
    return sendTelegramText(chatId, text, replyMarkup);
  } finally {
    stopAction();
  }
}

function buildCallWebAppUrl(baseOrigin: string, ownerUserId?: string | null): string {
  const orgId = ownerUserId ?? getState().activeOwnerUserId;
  return orgId
    ? `${baseOrigin}/call?tg=1&org=${encodeURIComponent(orgId)}`
    : `${baseOrigin}/call?tg=1`;
}

function buildStartReplyMarkup(
  chatId: number,
  ownerUserId?: string | null,
): Record<string, unknown> {
  const state = getState();
  const voiceActive = state.voiceReplyMode === "always" || state.voiceChats.has(chatId);
  const rows: Array<Array<Record<string, unknown>>> = [];

  if (state.callAppUrl) {
    rows.push([
      {
        text: "📞 Jonli qo‘ng‘iroq qilish",
        web_app: { url: buildCallWebAppUrl(state.callAppUrl, ownerUserId) },
      },
    ]);
  }
  rows.push([
    {
      text: voiceActive ? "🎙 Ovozli javob: YOQILGAN" : "🎙 Ovozli javobni yoqish",
      callback_data: "toggle_voice",
    },
    {
      text: "🔄 Yangi suhbat",
      callback_data: "clear_chat",
    },
  ]);

  return { inline_keyboard: rows };
}

async function extractVoiceTranscript(voice: TelegramVoice): Promise<string | null> {
  const token = getBotToken();
  if (!token) return null;
  if (voice.file_size && voice.file_size > 10 * 1024 * 1024) {
    return null;
  }

  const fileInfo = await callTelegramApi<{ file_path?: string }>("getFile", {
    file_id: voice.file_id,
  });
  const filePath = fileInfo.result?.file_path;
  if (!fileInfo.ok || !filePath) return null;

  const fileUrl = `https://api.telegram.org/file/bot${token}/${filePath}`;
  const fileRes = await fetch(fileUrl, { signal: AbortSignal.timeout(15_000) });
  if (!fileRes.ok) return null;

  const buf = Buffer.from(await fileRes.arrayBuffer());
  if (buf.byteLength > 10 * 1024 * 1024) return null;

  const mimeType = voice.mime_type || "audio/ogg";
  return transcribeAudioBuffer(buf.toString("base64"), mimeType);
}

export async function configureBotCommandsAndMenu(): Promise<void> {
  const state = getState();
  if (!getBotToken()) return;

  if (!state.botUsername) {
    const me = await callTelegramApi<{ username?: string }>("getMe").catch(() => null);
    if (me?.ok && me.result?.username) {
      state.botUsername = me.result.username;
    }
  }

  const { ownerUserId } = await resolveActiveOperatorProfile().catch(() => ({
    ownerUserId: state.activeOwnerUserId,
  }));

  await callTelegramApi("setMyCommands", {
    commands: [
      { command: "start", description: "Botni boshlash va menyu" },
      { command: "call", description: "AI Operatorga jonli qo‘ng‘iroq" },
      { command: "voice", description: "Ovozli javob rejimini yoqish" },
      { command: "text", description: "Matnli javob rejimiga qaytish" },
      { command: "clear", description: "Suhbat tarixini yangilash" },
      { command: "status", description: "Operator holati va rejim" },
      { command: "help", description: "Yordam va aloqa ma’lumotlari" },
    ],
  }).catch(() => {});

  if (state.callAppUrl) {
    await callTelegramApi("setChatMenuButton", {
      menu_button: {
        type: "web_app",
        text: "📞 Qo‘ng‘iroq",
        web_app: { url: buildCallWebAppUrl(state.callAppUrl, ownerUserId) },
      },
    }).catch(() => {});
  } else {
    await callTelegramApi("setChatMenuButton", {
      menu_button: { type: "commands" },
    }).catch(() => {});
  }
  state.commandsConfigured = true;
}

function normalizeCommand(rawText: string): string {
  const firstToken = rawText.trim().split(/\s+/)[0] ?? "";
  if (!firstToken.startsWith("/")) return "";
  return firstToken.split("@")[0]?.toLowerCase() ?? "";
}

function enqueueForChat(chatId: number, task: () => Promise<void>): Promise<void> {
  const state = getState();
  const prev = state.chatQueues.get(chatId) ?? Promise.resolve();
  const next = prev
    .catch(() => {})
    .then(task)
    .finally(() => {
      if (state.chatQueues.get(chatId) === next) {
        state.chatQueues.delete(chatId);
      }
    });
  state.chatQueues.set(chatId, next);
  return next;
}

export function registerObservedPublicOrigin(rawUrl: string): void {
  if (process.env["VITEST"] || typeof window !== "undefined") return;
  const state = getState();
  const valid = isValidPublicHttpsUrl(rawUrl);
  if (!valid || state.callAppUrl === valid) return;
  if (!state.callAppUrl) {
    state.callAppUrl = valid;
    persistCallAppUrlToDisk(valid);
    if (getBotToken()) {
      void configureBotCommandsAndMenu();
    }
  }
}

export async function processTelegramUpdate(update: TelegramUpdate): Promise<void> {
  const state = getState();
  if (state.seenUpdates.has(update.update_id)) return;
  state.seenUpdates.add(update.update_id);
  if (state.seenUpdates.size > MAX_SEEN_UPDATES) {
    const first = state.seenUpdates.values().next().value;
    if (first !== undefined) state.seenUpdates.delete(first);
  }

  if (update.callback_query) {
    const cq = update.callback_query;
    const chatId = cq.message?.chat.id ?? cq.from.id;
    await enqueueForChat(chatId, async () => {
      if (cq.data === "toggle_voice") {
        if (state.voiceChats.has(chatId)) {
          state.voiceChats.delete(chatId);
          await callTelegramApi("answerCallbackQuery", {
            callback_query_id: cq.id,
            text: "Matnli javob rejimi yoqildi.",
          });
          await sendTelegramText(
            chatId,
            "Matnli javob rejimi yoqildi. Ovozli xabar yuborsangiz, yana ovozli javob qaytaraman.",
            buildStartReplyMarkup(chatId),
          );
        } else {
          state.voiceChats.add(chatId);
          await callTelegramApi("answerCallbackQuery", {
            callback_query_id: cq.id,
            text: "Ovozli javob rejimi yoqildi!",
          });
          await sendTelegramVoiceReply(
            chatId,
            "Ovozli javob rejimi yoqildi. Endi barcha savollaringizga ovozli xabar orqali javob beraman.",
            "friendly",
            buildStartReplyMarkup(chatId),
          );
        }
      } else if (cq.data === "clear_chat") {
        state.conversations.delete(chatId);
        await callTelegramApi("answerCallbackQuery", {
          callback_query_id: cq.id,
          text: "Suhbat tarixi tozalandi.",
        });
        await sendTelegramText(
          chatId,
          "Suhbat konteksti yangilandi. Savolingizni yozishingiz yoki ovozli xabar yuborishingiz mumkin!",
          buildStartReplyMarkup(chatId),
        );
      } else {
        await callTelegramApi("answerCallbackQuery", { callback_query_id: cq.id }).catch(() => {});
      }
    });
    return;
  }

  const msg = update.message;
  if (!msg || msg.from?.is_bot) return;

  const chatId = msg.chat.id;
  const msgDedupKey = `${chatId}:${msg.message_id}`;
  if (state.seenMessageKeys.has(msgDedupKey)) return;
  state.seenMessageKeys.add(msgDedupKey);
  if (state.seenMessageKeys.size > MAX_SEEN_UPDATES) {
    const first = state.seenMessageKeys.values().next().value;
    if (first !== undefined) state.seenMessageKeys.delete(first);
  }

  await enqueueForChat(chatId, async () => {
    const customerName = formatCustomerName(msg.from, msg.chat);
    const username = msg.from?.username ?? msg.chat.username ?? null;

    const voicePayload = msg.voice ?? msg.audio ?? msg.video_note;
    let userText = (msg.text ?? msg.caption ?? "").trim();
    let kind: "text" | "voice" = "text";

    if (!userText && voicePayload) {
      kind = "voice";
      const stopVoiceAction = startChatActionLoop(chatId, "record_voice");
      let transcript: string | null = null;
      try {
        transcript = await extractVoiceTranscript(voicePayload);
      } finally {
        stopVoiceAction();
      }
      if (!transcript) {
        await sendTelegramText(
          chatId,
          "Ovozli xabarni tinglab tushunib bo‘lmadi. Iltimos, tinchroq joyda qisqaroq gapiring yoki matn ko‘rinishida yuboring.",
          buildStartReplyMarkup(chatId),
        );
        return;
      }
      userText = transcript;
    }

    if (!userText) return;

    const startedAt = Date.now();
    const { ownerUserId, profile } = await resolveActiveOperatorProfile();
    const command = normalizeCommand(userText);

    if (command === "/clear" || command === "/yangi" || command === "/reset") {
      state.conversations.delete(chatId);
      state.processedCount += 1;
      const clearedText =
        "Suhbat konteksti yangilandi. Endi yangi savol berishingiz yoki ovozli xabar yuborishingiz mumkin.";
      await sendTelegramText(chatId, clearedText, buildStartReplyMarkup(chatId, ownerUserId));
      return;
    }

    const existingConvo = state.conversations.get(chatId);
    const history = (existingConvo?.messages ?? []).slice(-8).map((m) => ({
      role: m.role === "user" ? ("user" as const) : ("assistant" as const),
      text: m.text,
    }));

    recordMessage({
      chatId,
      customerName,
      username,
      role: "user",
      text: kind === "voice" ? `[Ovozli xabar] ${userText}` : userText,
      kind,
    });

    state.processedCount += 1;

    if (command === "/start") {
      const greeting =
        profile.welcomeMessage ||
        `Assalomu alaykum! ${profile.organizationName} AI Operatoriga xush kelibsiz.\nMatn yoki ovozli xabar yuboring (har qanday o‘zbek shevasida ham) — darhol javob beraman.`;
      await sendTelegramText(chatId, greeting, buildStartReplyMarkup(chatId, ownerUserId));
      recordMessage({
        chatId,
        customerName,
        username,
        role: "assistant",
        text: greeting,
        latencyMs: Date.now() - startedAt,
      });
      return;
    }

    if (command === "/voice" || command === "/ovoz") {
      state.voiceChats.add(chatId);
      const reply =
        "Ovozli javob rejimi yoqildi. Endi yozgan har bir savolingizga ham ovozli xabar bilan javob beraman.";
      await sendTelegramVoiceReply(
        chatId,
        reply,
        profile.style,
        buildStartReplyMarkup(chatId, ownerUserId),
      );
      recordMessage({
        chatId,
        customerName,
        username,
        role: "assistant",
        text: reply,
        latencyMs: Date.now() - startedAt,
        kind: "voice",
      });
      return;
    }

    if (command === "/text" || command === "/matn") {
      state.voiceChats.delete(chatId);
      const reply =
        "Matnli javob rejimiga o‘tildi. Agar menga ovozli xabar yuborsangiz, yana ovozli javob qaytaraman.";
      await sendTelegramText(chatId, reply, buildStartReplyMarkup(chatId, ownerUserId));
      recordMessage({
        chatId,
        customerName,
        username,
        role: "assistant",
        text: reply,
        latencyMs: Date.now() - startedAt,
      });
      return;
    }

    if (command === "/call" || command === "/telefon") {
      const callText = state.callAppUrl
        ? `📞 ${profile.organizationName} (${profile.operatorName}) bilan jonli ovozli qo‘ng‘iroqni boshlash uchun quyidagi tugmani bosing:`
        : `Jonli qo‘ng‘iroq tugmasi uchun paneldagi «Telegram bot» sahifasida ilova HTTPS manzilini ulang. Ungacha menga shu yerda ovozli xabar yuborishingiz mumkin — men ham ovozli javob beraman!`;
      await sendTelegramText(chatId, callText, buildStartReplyMarkup(chatId, ownerUserId));
      recordMessage({
        chatId,
        customerName,
        username,
        role: "assistant",
        text: callText,
        latencyMs: Date.now() - startedAt,
      });
      return;
    }

    if (command === "/status") {
      const voiceActive = state.voiceReplyMode === "always" || state.voiceChats.has(chatId);
      const statusText = [
        `🤖 ${profile.operatorName} (${profile.organizationName})`,
        `🎙 Javob rejimi: ${voiceActive ? "Ovozli + matn" : "Matnli (ovozli xabarga ovozli)"}`,
        `📞 Jonli qo‘ng‘iroq: ${state.callAppUrl ? "Faol (Mini App ulangan)" : "HTTPS manzil kutilmoqda"}`,
        profile.humanContact ? `☎️ Operator: ${profile.humanContact}` : "",
      ]
        .filter(Boolean)
        .join("\n");
      await sendTelegramText(chatId, statusText, buildStartReplyMarkup(chatId, ownerUserId));
      recordMessage({
        chatId,
        customerName,
        username,
        role: "assistant",
        text: statusText,
        latencyMs: Date.now() - startedAt,
      });
      return;
    }

    if (command === "/help") {
      const helpText = [
        `${profile.operatorName} (${profile.organizationName}) — AI yordamchi.`,
        "• Matn yoki ovozli xabar yuboring — o‘zbek shevalari, rus va ingliz tillarini tushunadi.",
        "• /call — jonli ovozli qo‘ng‘iroqni ochish",
        "• /voice — barcha javoblarni ovozli qilish",
        "• /text — matnli javobga qaytish",
        "• /clear — suhbat tarixini yangilash",
        "• /status — joriy holatni ko‘rish",
        profile.humanContact ? `Operator bilan aloqa: ${profile.humanContact}` : "",
      ]
        .filter(Boolean)
        .join("\n");
      await sendTelegramText(chatId, helpText, buildStartReplyMarkup(chatId, ownerUserId));
      recordMessage({
        chatId,
        customerName,
        username,
        role: "assistant",
        text: helpText,
        latencyMs: Date.now() - startedAt,
      });
      return;
    }

    const wantsVoiceReply =
      kind === "voice" ||
      state.voiceReplyMode === "always" ||
      state.voiceChats.has(chatId) ||
      /\b(ovozli javob|ovozda ayt|golosovoy|voice reply|gapirib ber)\b/i.test(userText);

    const stopAction = startChatActionLoop(chatId, wantsVoiceReply ? "record_voice" : "typing");

    let result: { ok: true; reply: string } | { ok: false; error: string };
    let aiPausedByHandoff = false;
    try {
      const detectedLang = detectLanguage(userText, msg.from?.language_code);

      // Prefer DB-backed Hybrid Multi-Agent Orchestrator when schema is active
      let usedOrchestrator = false;
      try {
        const { checkDatabaseSchemaStatus, getRawAdminSupabase } =
          await import("./supabase-db.server");
        const schema = await checkDatabaseSchemaStatus();
        if (schema.ready) {
          const admin = getRawAdminSupabase();
          if (admin) {
            const activeBotHandle = (
              cleanEnv(process.env["TELEGRAM_BOT_USERNAME"]) ||
              state.botUsername ||
              ""
            )
              .replace(/^@/, "")
              .toLowerCase();

            const { data: matchedChannel } = activeBotHandle
              ? await admin
                  .from("channels")
                  .select("id, organization_id")
                  .eq("channel_type", "telegram")
                  .ilike("external_handle", activeBotHandle)
                  .limit(1)
                  .maybeSingle()
              : { data: null };

            let orgId = matchedChannel?.organization_id as string | undefined;
            if (!orgId) {
              const { data: firstOrg } = await admin
                .from("organizations")
                .select("id")
                .order("created_at", { ascending: true })
                .limit(1)
                .maybeSingle();
              orgId = (firstOrg as { id?: string } | null)?.id;
            }

            if (orgId) {
              const { runHybridOrchestrator } = await import("./orchestrator.server");
              const orch = await runHybridOrchestrator({
                organizationId: orgId,
                message: userText,
                channelType: "telegram",
                channelId: (matchedChannel?.id as string | undefined) ?? null,
                externalThreadId: String(chatId),
                customerExternalId: String(msg.from?.id ?? chatId),
                customerName,
                customerUsername: username,
                preferredLanguage: detectedLang,
                contentType: kind === "voice" ? "voice" : "text",
              });
              usedOrchestrator = true;
              if (orch.skipped && orch.skipReason === "AI paused during human handoff") {
                aiPausedByHandoff = true;
                result = { ok: true, reply: "" };
              } else if (orch.ok) {
                result = { ok: true, reply: orch.reply };
              } else {
                result = { ok: false, error: orch.error ?? orch.reply };
              }
            }
          }
        }
      } catch {
        // Fall back safely to direct Gemini reply
      }

      if (!usedOrchestrator) {
        result = await generateOperatorReply({
          ...profile,
          language: detectedLang,
          history,
          message: userText,
        });
      }
    } finally {
      stopAction();
    }

    if (aiPausedByHandoff) {
      return;
    }

    const replyText = result!.ok
      ? result!.reply
      : profile.fallbackMessage ||
        "Hozir javob tayyorlashda vaqtincha muammo yuz berdi. Iltimos, birozdan so‘ng qayta urinib ko‘ring.";

    if (wantsVoiceReply) {
      await sendTelegramVoiceReply(chatId, replyText, profile.style);
    } else {
      await sendTelegramText(chatId, replyText);
    }

    if (!result!.ok) {
      state.lastError = result!.error;
    } else {
      state.lastError = null;
    }

    recordMessage({
      chatId,
      customerName,
      username,
      role: "assistant",
      text: replyText,
      latencyMs: Date.now() - startedAt,
      kind: wantsVoiceReply ? "voice" : "text",
    });
  });
}

async function runPollingLoop(loopId: number): Promise<void> {
  const state = getState();
  state.running = true;
  state.mode = "polling";

  if (!state.commandsConfigured) {
    void configureBotCommandsAndMenu();
  }

  let backoffMs = 3_000;

  while (state.shouldPoll && state.pollLoopId === loopId && getBotToken()) {
    try {
      const data = await callTelegramApi<TelegramUpdate[]>(
        "getUpdates",
        {
          offset: state.offset,
          timeout: 20,
          allowed_updates: ["message", "callback_query"],
        },
        30_000,
      );

      if (!state.shouldPoll || state.pollLoopId !== loopId) break;

      if (!data.ok) {
        if (data.error_code === 409) {
          state.lastError = "Boshqa server yoki webhook faol (409). Qayta ulanish kutilmoqda…";
          await new Promise((r) => setTimeout(r, Math.min(backoffMs, 15_000)));
          backoffMs = Math.min(backoffMs * 2, 15_000);
        } else {
          state.lastError = data.description ?? "Telegram getUpdates xatosi";
          await new Promise((r) => setTimeout(r, 3_000));
        }
        continue;
      }

      backoffMs = 3_000;
      state.lastError = null;
      const updates = Array.isArray(data.result) ? data.result : [];
      state.pendingUpdateCount = 0;

      if (updates.length > 0) {
        const maxUpdateId = Math.max(...updates.map((u) => u.update_id));
        state.offset = Math.max(state.offset, maxUpdateId + 1);

        for (const upd of updates) {
          void processTelegramUpdate(upd).catch((err) => {
            state.lastError =
              err instanceof Error ? err.message : "Telegram xabar qayta ishlash xatosi";
          });
        }
      }
    } catch (err) {
      if (!state.shouldPoll || state.pollLoopId !== loopId) break;
      state.lastError = err instanceof Error ? err.message : "Telegram polling uzildi";
      await new Promise((r) => setTimeout(r, 3_000));
    }
  }

  if (state.pollLoopId === loopId) {
    state.running = false;
    if (state.mode === "polling") {
      state.mode = state.webhookUrl ? "webhook" : "stopped";
    }
    state.pollPromise = null;
  }
}

export async function startTelegramPolling(options?: {
  forceClearWebhook?: boolean;
}): Promise<TelegramRuntimeSummary> {
  const state = getState();
  const token = getBotToken();
  if (!token) {
    state.shouldPoll = false;
    state.running = false;
    state.mode = "stopped";
    return getTelegramRuntimeSummary();
  }

  if (options?.forceClearWebhook) {
    await callTelegramApi("deleteWebhook", { drop_pending_updates: false }).catch(() => null);
    state.webhookUrl = null;
  }

  if (state.shouldPoll && state.pollPromise) {
    return getTelegramRuntimeSummary();
  }

  const info = await callTelegramApi<{
    url?: string;
    pending_update_count?: number;
    last_error_message?: string;
  }>("getWebhookInfo");
  if (info.ok && info.result) {
    state.webhookUrl = info.result.url ? info.result.url : null;
    state.pendingUpdateCount = info.result.pending_update_count ?? 0;

    if (state.webhookUrl && info.result.last_error_message) {
      await callTelegramApi("deleteWebhook", { drop_pending_updates: false }).catch(() => null);
      state.webhookUrl = null;
    }
  }

  if (state.webhookUrl) {
    state.shouldPoll = false;
    state.running = false;
    state.mode = "webhook";
    return getTelegramRuntimeSummary();
  }

  state.pollLoopId += 1;
  const currentLoopId = state.pollLoopId;
  state.shouldPoll = true;
  state.running = true;
  state.mode = "polling";
  state.lastError = null;
  state.pollPromise = runPollingLoop(currentLoopId);
  return getTelegramRuntimeSummary();
}

export function stopTelegramPolling(): TelegramRuntimeSummary {
  const state = getState();
  state.pollLoopId += 1;
  state.shouldPoll = false;
  state.running = false;
  state.pollPromise = null;
  state.mode = state.webhookUrl ? "webhook" : "stopped";
  return getTelegramRuntimeSummary();
}

export function ensureTelegramBotStarted(): void {
  if (process.env["VITEST"] || typeof window !== "undefined") return;
  const state = getState();
  if (state.bootAttempted || !getBotToken()) return;
  state.bootAttempted = true;
  void startTelegramPolling();
}

export async function configureCallMiniAppUrl(rawUrl: string): Promise<{
  ok: boolean;
  error?: string;
  runtime: TelegramRuntimeSummary;
}> {
  const state = getState();
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    state.callAppUrl = null;
    persistCallAppUrlToDisk(null);
    await configureBotCommandsAndMenu();
    return { ok: true, runtime: getTelegramRuntimeSummary() };
  }

  const validOrigin = isValidPublicHttpsUrl(trimmed);
  if (!validOrigin) {
    return {
      ok: false,
      error: "Telegram Mini App qo‘ng‘irog‘i uchun ommaviy HTTPS manzil kerak.",
      runtime: getTelegramRuntimeSummary(),
    };
  }

  state.callAppUrl = validOrigin;
  persistCallAppUrlToDisk(validOrigin);
  await configureBotCommandsAndMenu();
  return { ok: true, runtime: getTelegramRuntimeSummary() };
}

export function getBotHealthStatus(): {
  configured: boolean;
  botUsername: string | null;
  running: boolean;
  mode: "polling" | "webhook" | "stopped";
  hasCallUrl: boolean;
  processedCount: number;
  lastError: string | null;
} {
  const state = getState();
  return {
    configured: Boolean(getBotToken()),
    botUsername: state.botUsername,
    running: state.running,
    mode: state.mode,
    hasCallUrl: Boolean(state.callAppUrl),
    processedCount: state.processedCount,
    lastError: state.lastError,
  };
}

export function setVoiceReplyMode(mode: "voice_only" | "always"): TelegramRuntimeSummary {
  getState().voiceReplyMode = mode;
  return getTelegramRuntimeSummary();
}

export async function setTelegramWebhook(rawUrl: string): Promise<{
  ok: boolean;
  error?: string;
  runtime: TelegramRuntimeSummary;
}> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return {
      ok: false,
      error: "Webhook manzili noto‘g‘ri formatda.",
      runtime: getTelegramRuntimeSummary(),
    };
  }

  if (parsed.protocol !== "https:" || isBlockedHost(parsed.hostname)) {
    return {
      ok: false,
      error: "Webhook uchun faqat ommaviy HTTPS manzili ruxsat etiladi.",
      runtime: getTelegramRuntimeSummary(),
    };
  }

  const state = getState();
  const envSecret = cleanEnv(process.env["TELEGRAM_WEBHOOK_SECRET"]);
  const token = getBotToken();
  const deterministicSecret = token
    ? createHmac("sha256", token).update("ai-operator-webhook-v1").digest("hex").slice(0, 48)
    : randomBytes(24).toString("hex");
  const secretToken = envSecret || state.runtimeWebhookSecret || deterministicSecret;
  state.runtimeWebhookSecret = secretToken;
  state.shouldPoll = false;
  state.running = false;

  const res = await callTelegramApi("setWebhook", {
    url: parsed.toString(),
    secret_token: secretToken,
    allowed_updates: ["message", "callback_query"],
  });

  if (!res.ok) {
    return {
      ok: false,
      error: res.description ?? "Webhook ulashda xatolik yuz berdi.",
      runtime: getTelegramRuntimeSummary(),
    };
  }

  state.webhookUrl = parsed.toString();
  state.mode = "webhook";
  state.lastError = null;
  if (!state.callAppUrl) {
    state.callAppUrl = parsed.origin;
    await configureBotCommandsAndMenu();
  }
  return { ok: true, runtime: getTelegramRuntimeSummary() };
}

export async function clearTelegramWebhookAndPoll(): Promise<{
  ok: boolean;
  error?: string;
  runtime: TelegramRuntimeSummary;
}> {
  const res = await callTelegramApi("deleteWebhook", { drop_pending_updates: false });
  if (!res.ok) {
    return {
      ok: false,
      error: res.description ?? "Webhookni o‘chirishda xatolik.",
      runtime: getTelegramRuntimeSummary(),
    };
  }
  const state = getState();
  state.webhookUrl = null;
  const runtime = await startTelegramPolling();
  return { ok: true, runtime };
}

export async function sendHumanReplyToTelegram(
  chatId: number,
  text: string,
  asVoice = false,
): Promise<{ ok: boolean; error?: string }> {
  const cleanText = text.trim();
  if (!cleanText) return { ok: false, error: "Xabar bo‘sh bo‘lmasligi kerak." };

  const sent = asVoice
    ? await sendTelegramVoiceReply(chatId, cleanText, "formal")
    : await sendTelegramText(chatId, cleanText);
  if (!sent) {
    return { ok: false, error: getState().lastError ?? "Telegramga yuborib bo‘lmadi." };
  }

  const state = getState();
  const existing = state.conversations.get(chatId);
  recordMessage({
    chatId,
    customerName: existing?.customerName ?? `Mijoz #${chatId}`,
    username: existing?.username ?? null,
    role: "human",
    text: cleanText,
    kind: asVoice ? "voice" : "text",
  });
  return { ok: true };
}

export function verifyWebhookSecret(headerValue: string | null): boolean {
  const state = getState();
  const token = getBotToken();
  const deterministicSecret = token
    ? createHmac("sha256", token).update("ai-operator-webhook-v1").digest("hex").slice(0, 48)
    : "";
  const expected =
    cleanEnv(process.env["TELEGRAM_WEBHOOK_SECRET"]) ||
    state.runtimeWebhookSecret ||
    deterministicSecret;
  if (!expected || !headerValue) return false;

  const a = Buffer.from(headerValue);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function getTelegramRuntimeSummary(): TelegramRuntimeSummary {
  const state = getState();
  return {
    running: state.running,
    mode: state.mode,
    webhookUrl: state.webhookUrl,
    callAppUrl: state.callAppUrl,
    voiceReplyMode: state.voiceReplyMode,
    pendingUpdateCount: state.pendingUpdateCount,
    processedCount: state.processedCount,
    lastActivityAt: state.lastActivityAt,
    lastError: state.lastError,
  };
}

export function getTelegramActivitySnapshot(): TelegramActivitySnapshot {
  const state = getState();
  const conversations = Array.from(state.conversations.values()).sort((a, b) =>
    b.lastMessageAt.localeCompare(a.lastMessageAt),
  );
  const customers = Array.from(state.customers.values()).sort((a, b) =>
    b.lastSeenAt.localeCompare(a.lastSeenAt),
  );

  const todayPrefix = new Date().toISOString().slice(0, 10);
  let messagesToday = 0;
  let aiResponses = 0;
  for (const c of conversations) {
    aiResponses += c.aiResponseCount;
    for (const m of c.messages) {
      if (m.timestamp.startsWith(todayPrefix)) {
        messagesToday += 1;
      }
    }
  }

  const avgLatencyMs =
    state.latencies.length > 0
      ? Math.round(state.latencies.reduce((acc, v) => acc + v, 0) / state.latencies.length)
      : null;

  return {
    runtime: getTelegramRuntimeSummary(),
    stats: {
      totalConversations: conversations.length,
      totalCustomers: customers.length,
      messagesToday,
      aiResponses,
      avgLatencyMs,
    },
    conversations,
    customers,
  };
}

export async function processOrganizationChannelTelegramWebhook(params: {
  channelId: string;
  secretHeader: string | null;
  update: TelegramUpdate;
}): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const { checkDatabaseSchemaStatus, decryptSecretToken, getRawAdminSupabase, writeErrorLog } =
    await import("./supabase-db.server");
  const schema = await checkDatabaseSchemaStatus();
  const admin = getRawAdminSupabase();
  if (!schema.ready || !admin) {
    return { ok: false, status: 503, error: "Database schema not ready." };
  }

  const { data: channel } = await admin
    .from("channels")
    .select("id, organization_id, display_name, external_handle, config, status")
    .eq("id", params.channelId)
    .eq("channel_type", "telegram")
    .maybeSingle();

  if (!channel) {
    return { ok: false, status: 404, error: "Channel not found." };
  }

  const { data: creds } = await admin
    .from("channel_credentials")
    .select("encrypted_token, webhook_secret")
    .eq("channel_id", params.channelId)
    .maybeSingle();

  const expectedSecret = (creds?.webhook_secret as string | undefined) || "";
  if (expectedSecret) {
    if (!params.secretHeader) {
      return { ok: false, status: 401, error: "Missing webhook secret." };
    }
    const a = Buffer.from(params.secretHeader);
    const b = Buffer.from(expectedSecret);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      return { ok: false, status: 401, error: "Invalid webhook secret." };
    }
  }

  const botToken = creds?.encrypted_token
    ? decryptSecretToken(creds.encrypted_token as string)
    : getBotToken();
  if (!botToken) {
    return { ok: false, status: 422, error: "No Telegram bot token configured for channel." };
  }

  const orgId = channel.organization_id as string;

  await admin
    .from("external_events")
    .insert({
      organization_id: orgId,
      channel_id: params.channelId,
      provider: "telegram",
      event_type: params.update.callback_query ? "callback_query" : "message",
      external_event_id: String(params.update.update_id),
      payload: params.update as unknown as Record<string, unknown>,
      processed: true,
    })
    .then(undefined, () => {});

  const msg = params.update.message;
  if (!msg || msg.from?.is_bot) {
    return { ok: true };
  }

  const chatId = msg.chat.id;
  const senderName =
    [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(" ") ||
    msg.from?.username ||
    `Mijoz #${chatId}`;

  let text = (msg.text || msg.caption || "").trim();
  const voice = msg.voice ?? msg.audio;
  let isVoice = false;

  if (!text && voice) {
    isVoice = true;
    try {
      const fileInfoRes = await fetch(telegramApiUrl(botToken, "getFile"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ file_id: voice.file_id }),
        signal: AbortSignal.timeout(12_000),
      });
      const fileInfo = (await fileInfoRes.json()) as {
        ok?: boolean;
        result?: { file_path?: string };
      };
      if (fileInfo.ok && fileInfo.result?.file_path) {
        const audioRes = await fetch(
          `https://api.telegram.org/file/bot${botToken}/${fileInfo.result.file_path}`,
          { signal: AbortSignal.timeout(15_000) },
        );
        if (audioRes.ok) {
          const buf = Buffer.from(await audioRes.arrayBuffer());
          text =
            (await transcribeAudioBuffer(buf.toString("base64"), voice.mime_type || "audio/ogg")) ||
            "";
        }
      }
    } catch {
      // ignore audio download errors cleanly
    }
  }

  if (!text) {
    return { ok: true };
  }

  try {
    const { runHybridOrchestrator } = await import("./orchestrator.server");
    const detectedLang = detectLanguage(text, msg.from?.language_code);
    const orch = await runHybridOrchestrator({
      organizationId: orgId,
      message: text,
      channelType: "telegram",
      channelId: params.channelId,
      externalThreadId: String(chatId),
      customerExternalId: String(msg.from?.id ?? chatId),
      customerName: senderName,
      customerUsername: msg.from?.username ?? null,
      preferredLanguage: detectedLang,
      contentType: isVoice ? "voice" : "text",
    });

    if (orch.skipped || !orch.reply) {
      return { ok: true };
    }

    const replyMode = (channel.config as Record<string, unknown> | undefined)?.["voice_reply_mode"];
    const sendAsVoice = isVoice || replyMode === "always";

    if (sendAsVoice) {
      const wav = await synthesizeSpeechWav(orch.reply, "formal");
      if (wav) {
        const form = new FormData();
        form.append("chat_id", String(chatId));
        form.append("voice", new Blob([new Uint8Array(wav)], { type: "audio/wav" }), "reply.wav");
        if (orch.reply.length <= 1000) form.append("caption", orch.reply);
        const vr = await fetch(telegramApiUrl(botToken, "sendVoice"), {
          method: "POST",
          body: form,
          signal: AbortSignal.timeout(20_000),
        });
        if (vr.ok) return { ok: true };
      }
    }

    await fetch(telegramApiUrl(botToken, "sendMessage"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text: orch.reply.slice(0, 4000) }),
      signal: AbortSignal.timeout(15_000),
    });

    return { ok: true };
  } catch (err) {
    await writeErrorLog({
      organizationId: orgId,
      source: "telegram_channel_webhook",
      severity: "error",
      message: err instanceof Error ? err.message : "Telegram webhook failed",
    });
    return { ok: false, status: 500, error: "Webhook execution failed." };
  }
}
