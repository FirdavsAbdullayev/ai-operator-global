import { randomUUID } from "node:crypto";
import {
  ActivityHandling,
  EndSensitivity,
  Modality,
  StartSensitivity,
  TurnCoverage,
  type LiveServerMessage,
} from "@google/genai";
import { getGeminiKey } from "./gemini-key.server";
import { buildSystemInstruction, getAiBetaClient, type TtsVoiceName } from "./integrations.server";
import {
  invalidateOperatorProfileCache,
  resolveActiveOperatorProfile,
  recordExternalCallTranscript,
} from "./telegram-bot.server";
import { isNoiseTranscriptToken, type NoiseFilterMode } from "./voice-audio";

export type VoiceCallEvent =
  | { type: "ready"; operatorName: string; organizationName: string }
  | { type: "audio"; data: string }
  | { type: "inputTranscript"; text: string }
  | { type: "outputTranscript"; text: string }
  | { type: "interrupted" }
  | { type: "error"; error: string }
  | { type: "closed" };

type LiveSession = Awaited<ReturnType<ReturnType<typeof getAiBetaClient>["live"]["connect"]>>;

interface CallRecord {
  id: string;
  callerName: string;
  session: LiveSession;
  listeners: Set<(evt: VoiceCallEvent) => void>;
  bufferedEvents: VoiceCallEvent[];
  transcript: Array<{ role: "user" | "assistant"; text: string }>;
  userDraft: string;
  assistantDraft: string;
  muteOutputUntilTurnComplete: boolean;
  closed: boolean;
  onHold: boolean;
  lastActivityAt: number;
  cleanupTimer: ReturnType<typeof setTimeout>;
}

const GLOBAL_CALLS_KEY = "__aiOperatorLiveCalls";
const MAX_ACTIVE_CALLS = 20;
const IDLE_TIMEOUT_MS = 180_000;

function getCallMap(): Map<string, CallRecord> {
  const g = globalThis as Record<string, unknown>;
  if (!g[GLOBAL_CALLS_KEY]) {
    g[GLOBAL_CALLS_KEY] = new Map<string, CallRecord>();
  }
  return g[GLOBAL_CALLS_KEY] as Map<string, CallRecord>;
}

function emitEvent(call: CallRecord, evt: VoiceCallEvent): void {
  if (call.listeners.size > 0) {
    for (const listener of call.listeners) {
      try {
        listener(evt);
      } catch {
        // Ignore closed listener
      }
    }
  } else if (call.bufferedEvents.length < 500) {
    call.bufferedEvents.push(evt);
  }
}

function flushTranscriptDrafts(call: CallRecord): void {
  if (call.userDraft.trim() && !isNoiseTranscriptToken(call.userDraft)) {
    call.transcript.push({ role: "user", text: call.userDraft.trim() });
  }
  call.userDraft = "";
  if (call.assistantDraft.trim()) {
    call.transcript.push({ role: "assistant", text: call.assistantDraft.trim() });
  }
  call.assistantDraft = "";
}

function refreshIdleTimer(call: CallRecord): void {
  clearTimeout(call.cleanupTimer);
  call.cleanupTimer = setTimeout(() => {
    void stopVoiceCall(call.id);
  }, IDLE_TIMEOUT_MS);
}

export interface VoiceCallContextInfo {
  operatorName: string;
  organizationName: string;
  organizationType: string | null;
  workingHours: string | null;
  address: string | null;
  humanContact: string | null;
  welcomeMessage: string | null;
  knowledgeCount: number;
  knowledgeTitles: string[];
}

export async function getVoiceCallContextInfo(
  organizationId?: string,
): Promise<VoiceCallContextInfo> {
  if (organizationId && /^[0-9a-f-]{36}$/i.test(organizationId)) {
    try {
      const { checkDatabaseSchemaStatus, getRawAdminSupabase } =
        await import("./supabase-db.server");
      const schema = await checkDatabaseSchemaStatus();
      if (schema.ready) {
        const admin = getRawAdminSupabase();
        if (admin) {
          const [{ data: org }, { data: agent }, { data: sources }] = await Promise.all([
            admin.from("organizations").select("*").eq("id", organizationId).maybeSingle(),
            admin
              .from("ai_agents")
              .select("name")
              .eq("organization_id", organizationId)
              .eq("status", "active")
              .order("is_orchestrator_default", { ascending: false })
              .limit(1)
              .maybeSingle(),
            admin
              .from("knowledge_sources")
              .select("title")
              .eq("organization_id", organizationId)
              .limit(6),
          ]);
          if (org) {
            return {
              operatorName: (agent?.name as string | undefined) || "AI Operator",
              organizationName: String(org.name),
              organizationType: (org.organization_type as string | null) ?? null,
              workingHours: (org.working_hours as string | null) ?? null,
              address: (org.address as string | null) ?? null,
              humanContact: (org.phone as string | null) ?? null,
              welcomeMessage: null,
              knowledgeCount: (sources ?? []).length,
              knowledgeTitles: (sources ?? []).map((s) => String(s.title)).slice(0, 6),
            };
          }
        }
      }
    } catch {
      // Fallback cleanly to active profile lookup
    }
  }

  const { profile } = await resolveActiveOperatorProfile(organizationId);
  return {
    operatorName: profile.operatorName,
    organizationName: profile.organizationName,
    organizationType: profile.organizationType ?? null,
    workingHours: profile.workingHours ?? null,
    address: profile.address ?? null,
    humanContact: profile.humanContact ?? null,
    welcomeMessage: profile.welcomeMessage ?? null,
    knowledgeCount: profile.knowledgeItems.length,
    knowledgeTitles: profile.knowledgeItems
      .map((item) => item.title.trim())
      .filter(Boolean)
      .slice(0, 6),
  };
}

export async function startVoiceCall(params: {
  callerName?: string;
  language?: "uz" | "ru" | "en";
  organizationId?: string;
  voiceName?: TtsVoiceName;
  noiseMode?: NoiseFilterMode;
  turnGuard?: boolean;
}): Promise<
  | { ok: true; sessionId: string; operatorName: string; organizationName: string }
  | { ok: false; error: string }
> {
  const apiKey = getGeminiKey();
  if (!apiKey) {
    return { ok: false, error: "GEMINI_API_KEY serverda sozlanmagan." };
  }

  const calls = getCallMap();
  if (calls.size >= MAX_ACTIVE_CALLS) {
    let oldestId: string | undefined;
    let oldestAt = Infinity;
    for (const [id, c] of calls.entries()) {
      if (c.lastActivityAt < oldestAt) {
        oldestAt = c.lastActivityAt;
        oldestId = id;
      }
    }
    if (oldestId) {
      await stopVoiceCall(oldestId);
    }
  }

  invalidateOperatorProfileCache();
  const { profile } = await resolveActiveOperatorProfile(params.organizationId);
  const lang = params.language ?? "uz";
  const noiseMode = params.noiseMode ?? "strict";
  const turnGuard = params.turnGuard ?? true;
  const baseInstruction = buildSystemInstruction({ ...profile, language: lang });
  const systemInstruction = `${baseInstruction}\n\nReal-time phone call rules:
- You are speaking aloud as "${profile.operatorName}" for "${profile.organizationName}". Know and clearly explain "${profile.organizationName}" (name, services/courses, prices, working hours, address, phone contact) from Organization details and Knowledge Base above.
- BACKGROUND NOISE & SIDE-TALK RULE: Listen ONLY to the primary caller speaking clearly into the microphone. Completely ignore distant background conversations, room chatter, TV/radio, keyboard sounds, coughs, or faint ambient noise. Never reply to side-talk or background sounds, and never try to answer multiple things at once—give one clear answer to the caller's direct question.
- CRITICAL SPEECH RECOGNITION RULE: The caller speaks primarily UZBEK (any of the 12 dialects: Toshkent, Farg'ona, Andijon, Namangan, Samarqand, Buxoro, Xorazm, Qoraqalpog'iston, Qashqadaryo, Surxondaryo, Jizzax, Sirdaryo/Navoiy), RUSSIAN, or ENGLISH. NEVER interpret dialectal or slightly noisy Uzbek words as unrelated foreign slang (for example, do not output Spanish/English nonsense like "taco nach" when hearing Uzbek "to'lov necha", "kurs narxi", "qancha", or "assalom"). Always interpret ambiguous audio as Uzbek, Russian, or English in this organization's context.
- If a word is genuinely unclear, ask briefly and politely in the caller's language ("Kechirasiz, ovozingiz biroz past eshitildi, qayta aytib bera olasizmi?").
- Respond naturally, warmly, and concisely (1-2 short spoken sentences), with zero markdown, asterisks, or raw URLs.`;

  const callId = randomUUID();
  const callerName = params.callerName?.trim() || "Telegram Qo‘ng‘iroq";
  const ai = getAiBetaClient(apiKey);
  const fallbackLiveModel = process.env["GEMINI_VOICE_MODEL"]?.trim();
  const liveModels =
    fallbackLiveModel && fallbackLiveModel !== "gemini-3.8-live"
      ? ["gemini-3.8-live", fallbackLiveModel]
      : ["gemini-3.8-live"];

  let recordRef: CallRecord | null = null;

  try {
    let session: LiveSession | null = null;
    let lastConnectErr: unknown = null;
    for (const liveModel of liveModels) {
      try {
        session = await ai.live.connect({
          model: liveModel,
          config: {
            responseModalities: [Modality.AUDIO],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: params.voiceName ?? "Zephyr" },
              },
            },
            realtimeInputConfig: {
              automaticActivityDetection: {
                disabled: false,
                startOfSpeechSensitivity:
                  noiseMode === "open"
                    ? StartSensitivity.START_SENSITIVITY_HIGH
                    : StartSensitivity.START_SENSITIVITY_LOW,
                endOfSpeechSensitivity: EndSensitivity.END_SENSITIVITY_HIGH,
                prefixPaddingMs: noiseMode === "strict" ? 260 : 180,
                silenceDurationMs: noiseMode === "strict" ? 650 : 720,
              },
              activityHandling: turnGuard
                ? ActivityHandling.NO_INTERRUPTION
                : ActivityHandling.START_OF_ACTIVITY_INTERRUPTS,
              turnCoverage: TurnCoverage.TURN_INCLUDES_ONLY_ACTIVITY,
            },
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            systemInstruction,
          },
          callbacks: {
            onmessage: (message: LiveServerMessage) => {
              const call = recordRef;
              if (!call || call.closed) return;
              call.lastActivityAt = Date.now();
              refreshIdleTimer(call);

              const sc = message.serverContent;
              if (!sc) return;

              if (sc.inputTranscription?.text) {
                const chunk = sc.inputTranscription.text;
                if (!isNoiseTranscriptToken(chunk)) {
                  call.userDraft += chunk;
                  emitEvent(call, { type: "inputTranscript", text: chunk });
                }
              }

              if (!call.muteOutputUntilTurnComplete) {
                if (sc.outputTranscription?.text) {
                  if (call.userDraft.trim() && !isNoiseTranscriptToken(call.userDraft)) {
                    call.transcript.push({ role: "user", text: call.userDraft.trim() });
                  }
                  call.userDraft = "";
                  call.assistantDraft += sc.outputTranscription.text;
                  emitEvent(call, { type: "outputTranscript", text: sc.outputTranscription.text });
                }

                for (const part of sc.modelTurn?.parts ?? []) {
                  if (part.inlineData?.data) {
                    emitEvent(call, { type: "audio", data: part.inlineData.data });
                  }
                }
              }

              if (sc.interrupted) {
                if (call.assistantDraft.trim()) {
                  call.transcript.push({ role: "assistant", text: call.assistantDraft.trim() });
                  call.assistantDraft = "";
                }
                call.muteOutputUntilTurnComplete = false;
                emitEvent(call, { type: "interrupted" });
              }

              if (sc.turnComplete) {
                call.muteOutputUntilTurnComplete = false;
                flushTranscriptDrafts(call);
              }
            },
            onerror: (err: unknown) => {
              const call = recordRef;
              if (!call || call.closed) return;
              emitEvent(call, {
                type: "error",
                error: err instanceof Error ? err.message : "Ovozli aloqa xatoligi yuz berdi.",
              });
            },
            onclose: () => {
              const call = recordRef;
              if (!call || call.closed) return;
              call.closed = true;
              clearTimeout(call.cleanupTimer);
              flushTranscriptDrafts(call);
              if (call.transcript.length > 0) {
                recordExternalCallTranscript({
                  callId: call.id,
                  callerName: call.callerName,
                  turns: call.transcript,
                });
              }
              emitEvent(call, { type: "closed" });
              calls.delete(call.id);
            },
          },
        });
        if (session) break;
      } catch (err) {
        lastConnectErr = err;
      }
    }

    if (!session) {
      throw lastConnectErr instanceof Error
        ? lastConnectErr
        : new Error("Jonli ovozli kanalga ulanib bo‘lmadi.");
    }

    const record: CallRecord = {
      id: callId,
      callerName,
      session,
      listeners: new Set(),
      bufferedEvents: [
        {
          type: "ready",
          operatorName: profile.operatorName,
          organizationName: profile.organizationName,
        },
      ],
      transcript: [],
      userDraft: "",
      assistantDraft: "",
      muteOutputUntilTurnComplete: false,
      closed: false,
      onHold: false,
      lastActivityAt: Date.now(),
      cleanupTimer: setTimeout(() => {
        void stopVoiceCall(callId);
      }, IDLE_TIMEOUT_MS),
    };

    recordRef = record;
    calls.set(callId, record);

    try {
      session.sendRealtimeInput({
        text:
          lang === "ru"
            ? `Звонок начался. Поприветствуйте звонящего от имени «${profile.organizationName}» кратко и спросите, чем можете помочь.`
            : lang === "en"
              ? `The call has started. Greet the caller briefly on behalf of "${profile.organizationName}" and ask how you can help.`
              : `Qo‘ng‘iroq boshlandi. Mijozga «${profile.organizationName}» nomidan qisqa va samimiy salom bering hamda qanday yordam berishingiz mumkinligini so‘rang.`,
      });
    } catch {
      // Greeting prompt is best-effort; caller audio still starts conversation
    }

    return {
      ok: true,
      sessionId: callId,
      operatorName: profile.operatorName,
      organizationName: profile.organizationName,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Jonli ovozli aloqani boshlab bo‘lmadi.",
    };
  }
}

export function pushVoiceCallAudio(
  sessionId: string,
  base64Pcm: string,
): { ok: boolean; error?: string } {
  const call = getCallMap().get(sessionId);
  if (!call || call.closed) {
    return { ok: false, error: "Qo‘ng‘iroq sessiyasi topilmadi yoki yakunlangan." };
  }
  call.lastActivityAt = Date.now();
  refreshIdleTimer(call);
  if (call.onHold) {
    return { ok: true };
  }
  try {
    call.session.sendRealtimeInput({
      audio: {
        data: base64Pcm,
        mimeType: "audio/pcm;rate=16000",
      },
    });
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Audio uzatishda xatolik.",
    };
  }
}

export function interruptVoiceCall(sessionId: string): { ok: boolean; error?: string } {
  const call = getCallMap().get(sessionId);
  if (!call || call.closed) {
    return { ok: false, error: "Qo‘ng‘iroq sessiyasi topilmadi yoki yakunlangan." };
  }
  call.lastActivityAt = Date.now();
  refreshIdleTimer(call);
  call.muteOutputUntilTurnComplete = true;
  if (call.assistantDraft.trim()) {
    call.transcript.push({ role: "assistant", text: call.assistantDraft.trim() });
    call.assistantDraft = "";
  }
  emitEvent(call, { type: "interrupted" });
  return { ok: true };
}

export function setVoiceCallHold(
  sessionId: string,
  held: boolean,
): { ok: boolean; held: boolean; error?: string } {
  const call = getCallMap().get(sessionId);
  if (!call || call.closed) {
    return { ok: false, held: false, error: "Qo‘ng‘iroq sessiyasi topilmadi yoki yakunlangan." };
  }
  call.lastActivityAt = Date.now();
  refreshIdleTimer(call);
  call.onHold = held;
  return { ok: true, held };
}

export function sendVoiceCallText(
  sessionId: string,
  text: string,
): { ok: boolean; error?: string } {
  const cleanText = text.trim();
  if (!cleanText) {
    return { ok: false, error: "Matn bo‘sh bo‘lmasligi kerak." };
  }
  const call = getCallMap().get(sessionId);
  if (!call || call.closed) {
    return { ok: false, error: "Qo‘ng‘iroq sessiyasi topilmadi yoki yakunlangan." };
  }
  call.lastActivityAt = Date.now();
  refreshIdleTimer(call);
  call.muteOutputUntilTurnComplete = false;
  try {
    call.transcript.push({ role: "user", text: cleanText });
    emitEvent(call, { type: "inputTranscript", text: cleanText });
    call.session.sendRealtimeInput({ text: cleanText });
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Matn yuborishda xatolik.",
    };
  }
}

export function subscribeVoiceCall(
  sessionId: string,
  listener: (evt: VoiceCallEvent) => void,
): (() => void) | null {
  const call = getCallMap().get(sessionId);
  if (!call || call.closed) return null;

  call.listeners.add(listener);
  while (call.bufferedEvents.length > 0) {
    const evt = call.bufferedEvents.shift();
    if (evt) listener(evt);
  }

  return () => {
    call.listeners.delete(listener);
  };
}

export async function stopVoiceCall(sessionId: string): Promise<void> {
  const calls = getCallMap();
  const call = calls.get(sessionId);
  if (!call) return;

  if (!call.closed) {
    call.closed = true;
    clearTimeout(call.cleanupTimer);
    flushTranscriptDrafts(call);
    if (call.transcript.length > 0) {
      recordExternalCallTranscript({
        callId: call.id,
        callerName: call.callerName,
        turns: call.transcript,
      });
    }
    emitEvent(call, { type: "closed" });
    try {
      call.session.close();
    } catch {
      // Ignore already closed session
    }
  }
  calls.delete(sessionId);
}
