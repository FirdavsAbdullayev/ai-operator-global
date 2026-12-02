import { GoogleGenAI, ThinkingLevel, type FunctionDeclaration, Type } from "@google/genai";
import { getGeminiKey } from "./gemini-key.server";
import { cleanEnv } from "./integrations.server";
import type { AiProviderName } from "./saas-types";

export interface ProviderMessage {
  role: "user" | "assistant" | "system";
  text: string;
}

export interface ProviderToolSpec {
  name: string;
  description: string;
  parametersSchema: Record<string, unknown>;
}

export interface ProviderToolCall {
  name: string;
  args: Record<string, unknown>;
}

export interface ProviderGenerateInput {
  provider: AiProviderName;
  model: string;
  systemInstruction: string;
  messages: ProviderMessage[];
  tools?: ProviderToolSpec[];
  maxTokens?: number;
  timeoutMs?: number;
  providerApiKeyOverride?: string | null;
}

export interface ProviderGenerateResult {
  ok: boolean;
  provider: AiProviderName;
  model: string;
  text: string;
  toolCalls: ProviderToolCall[];
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  error?: string;
}

let cachedGemini: { key: string; client: GoogleGenAI } | null = null;

function getGeminiClient(apiKey: string): GoogleGenAI {
  if (!cachedGemini || cachedGemini.key !== apiKey) {
    cachedGemini = {
      key: apiKey,
      client: new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { "User-Agent": "ai-operator-saas" } },
      }),
    };
  }
  return cachedGemini.client;
}

export function getProviderCapabilities(provider: AiProviderName): {
  configured: boolean;
  supportsStreaming: boolean;
  supportsTools: boolean;
  supportsVoice: boolean;
  supportsEmbeddings: boolean;
  availableModels: string[];
} {
  switch (provider) {
    case "openai":
      return {
        configured: Boolean(cleanEnv(process.env["OPENAI_API_KEY"])),
        supportsStreaming: true,
        supportsTools: true,
        supportsVoice: false,
        supportsEmbeddings: true,
        availableModels: ["gpt-4o-mini", "gpt-4o"],
      };
    case "anthropic":
      return {
        configured: Boolean(cleanEnv(process.env["ANTHROPIC_API_KEY"])),
        supportsStreaming: true,
        supportsTools: true,
        supportsVoice: false,
        supportsEmbeddings: false,
        availableModels: ["claude-3-5-haiku-latest", "claude-3-7-sonnet-latest"],
      };
    case "gemini":
    default:
      return {
        configured: getGeminiKey() !== null,
        supportsStreaming: true,
        supportsTools: true,
        supportsVoice: true,
        supportsEmbeddings: true,
        availableModels: ["gemini-3.1-flash-lite", "gemini-4-hydrogen"],
      };
  }
}

export function estimateProviderCostUsd(
  provider: AiProviderName,
  model: string,
  inputTokens: number,
  outputTokens: number,
): number {
  let inRate = 0.0001; // per 1k tokens
  let outRate = 0.0004;
  if (provider === "openai") {
    inRate = model.includes("4o-mini") ? 0.00015 : 0.0025;
    outRate = model.includes("4o-mini") ? 0.0006 : 0.01;
  } else if (provider === "anthropic") {
    inRate = model.includes("haiku") ? 0.0008 : 0.003;
    outRate = model.includes("haiku") ? 0.004 : 0.015;
  } else if (model.includes("hydrogen")) {
    inRate = 0.0002;
    outRate = 0.0008;
  }
  return Number(((inputTokens / 1000) * inRate + (outputTokens / 1000) * outRate).toFixed(6));
}

function toGeminiDeclarations(tools: ProviderToolSpec[]): FunctionDeclaration[] {
  return tools.map((t) => ({
    name: t.name,
    description: t.description,
    parameters: {
      type: Type.OBJECT,
      properties:
        (t.parametersSchema["properties"] as Record<
          string,
          { type: Type; description?: string }
        >) ?? {},
      required: (t.parametersSchema["required"] as string[]) ?? [],
    },
  }));
}

async function callGeminiProvider(input: ProviderGenerateInput): Promise<ProviderGenerateResult> {
  const apiKey = input.providerApiKeyOverride || getGeminiKey();
  if (!apiKey) {
    return {
      ok: false,
      provider: "gemini",
      model: input.model,
      text: "",
      toolCalls: [],
      inputTokens: 0,
      outputTokens: 0,
      estimatedCostUsd: 0,
      error: "GEMINI_API_KEY is not configured.",
    };
  }

  const ai = getGeminiClient(apiKey);
  const modelsToTry =
    input.model && input.model !== "gemini-3.1-flash-lite"
      ? [input.model, "gemini-3.1-flash-lite"]
      : ["gemini-3.1-flash-lite", "gemini-4-hydrogen"];

  const contents = input.messages.map((m) => ({
    role: m.role === "assistant" ? ("model" as const) : ("user" as const),
    parts: [{ text: m.text }],
  }));

  let lastError = "Gemini execution failed.";

  for (const model of modelsToTry) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents,
        config: {
          systemInstruction: input.systemInstruction,
          maxOutputTokens: input.maxTokens ?? 1024,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          ...(input.tools && input.tools.length > 0
            ? { tools: [{ functionDeclarations: toGeminiDeclarations(input.tools) }] }
            : {}),
        },
      });

      const toolCalls: ProviderToolCall[] = (response.functionCalls ?? [])
        .filter((fc): fc is { name: string; args?: Record<string, unknown> } => Boolean(fc.name))
        .map((fc) => ({
          name: fc.name,
          args: (fc.args as Record<string, unknown>) ?? {},
        }));

      const inputTokens = response.usageMetadata?.promptTokenCount ?? 0;
      const outputTokens = response.usageMetadata?.candidatesTokenCount ?? 0;

      return {
        ok: true,
        provider: "gemini",
        model,
        text: (response.text ?? "").trim(),
        toolCalls,
        inputTokens,
        outputTokens,
        estimatedCostUsd: estimateProviderCostUsd("gemini", model, inputTokens, outputTokens),
      };
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      await new Promise((r) => setTimeout(r, 200));
    }
  }

  return {
    ok: false,
    provider: "gemini",
    model: input.model,
    text: "",
    toolCalls: [],
    inputTokens: 0,
    outputTokens: 0,
    estimatedCostUsd: 0,
    error: lastError,
  };
}

async function callOpenAiProvider(input: ProviderGenerateInput): Promise<ProviderGenerateResult> {
  const apiKey = input.providerApiKeyOverride || cleanEnv(process.env["OPENAI_API_KEY"]);
  if (!apiKey) {
    return {
      ok: false,
      provider: "openai",
      model: input.model,
      text: "",
      toolCalls: [],
      inputTokens: 0,
      outputTokens: 0,
      estimatedCostUsd: 0,
      error: "OPENAI_API_KEY is not configured on the server.",
    };
  }

  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: input.model || "gpt-4o-mini",
      max_tokens: input.maxTokens ?? 1024,
      messages: [
        { role: "system", content: input.systemInstruction },
        ...input.messages.map((m) => ({
          role: m.role === "assistant" ? "assistant" : "user",
          content: m.text,
        })),
      ],
      ...(input.tools && input.tools.length > 0
        ? {
            tools: input.tools.map((t) => ({
              type: "function",
              function: {
                name: t.name,
                description: t.description,
                parameters: t.parametersSchema,
              },
            })),
          }
        : {}),
    }),
    signal: AbortSignal.timeout(input.timeoutMs ?? 25_000),
  });

  const data = (await res.json().catch(() => null)) as {
    error?: { message?: string };
    choices?: Array<{
      message?: {
        content?: string | null;
        tool_calls?: Array<{ function?: { name?: string; arguments?: string } }>;
      };
    }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  } | null;

  if (!res.ok || !data?.choices?.[0]) {
    return {
      ok: false,
      provider: "openai",
      model: input.model,
      text: "",
      toolCalls: [],
      inputTokens: 0,
      outputTokens: 0,
      estimatedCostUsd: 0,
      error: data?.error?.message || `OpenAI HTTP ${res.status}`,
    };
  }

  const msg = data.choices[0].message;
  const toolCalls: ProviderToolCall[] = (msg?.tool_calls ?? [])
    .filter((tc) => Boolean(tc.function?.name))
    .map((tc) => {
      let parsedArgs: Record<string, unknown> = {};
      try {
        parsedArgs = JSON.parse(tc.function?.arguments || "{}") as Record<string, unknown>;
      } catch {
        parsedArgs = {};
      }
      return { name: tc.function!.name!, args: parsedArgs };
    });

  const inputTokens = data.usage?.prompt_tokens ?? 0;
  const outputTokens = data.usage?.completion_tokens ?? 0;

  return {
    ok: true,
    provider: "openai",
    model: input.model || "gpt-4o-mini",
    text: (msg?.content ?? "").trim(),
    toolCalls,
    inputTokens,
    outputTokens,
    estimatedCostUsd: estimateProviderCostUsd("openai", input.model, inputTokens, outputTokens),
  };
}

async function callAnthropicProvider(
  input: ProviderGenerateInput,
): Promise<ProviderGenerateResult> {
  const apiKey = input.providerApiKeyOverride || cleanEnv(process.env["ANTHROPIC_API_KEY"]);
  if (!apiKey) {
    return {
      ok: false,
      provider: "anthropic",
      model: input.model,
      text: "",
      toolCalls: [],
      inputTokens: 0,
      outputTokens: 0,
      estimatedCostUsd: 0,
      error: "ANTHROPIC_API_KEY is not configured on the server.",
    };
  }

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: input.model || "claude-3-5-haiku-latest",
      max_tokens: input.maxTokens ?? 1024,
      system: input.systemInstruction,
      messages: input.messages.map((m) => ({
        role: m.role === "assistant" ? "assistant" : "user",
        content: m.text,
      })),
      ...(input.tools && input.tools.length > 0
        ? {
            tools: input.tools.map((t) => ({
              name: t.name,
              description: t.description,
              input_schema: t.parametersSchema,
            })),
          }
        : {}),
    }),
    signal: AbortSignal.timeout(input.timeoutMs ?? 25_000),
  });

  const data = (await res.json().catch(() => null)) as {
    error?: { message?: string };
    content?: Array<{
      type: string;
      text?: string;
      name?: string;
      input?: Record<string, unknown>;
    }>;
    usage?: { input_tokens?: number; output_tokens?: number };
  } | null;

  if (!res.ok || !data?.content) {
    return {
      ok: false,
      provider: "anthropic",
      model: input.model,
      text: "",
      toolCalls: [],
      inputTokens: 0,
      outputTokens: 0,
      estimatedCostUsd: 0,
      error: data?.error?.message || `Anthropic HTTP ${res.status}`,
    };
  }

  const textParts = data.content.filter((b) => b.type === "text").map((b) => b.text ?? "");
  const toolCalls: ProviderToolCall[] = data.content
    .filter((b) => b.type === "tool_use" && b.name)
    .map((b) => ({ name: b.name!, args: b.input ?? {} }));

  const inputTokens = data.usage?.input_tokens ?? 0;
  const outputTokens = data.usage?.output_tokens ?? 0;

  return {
    ok: true,
    provider: "anthropic",
    model: input.model || "claude-3-5-haiku-latest",
    text: textParts.join("\n").trim(),
    toolCalls,
    inputTokens,
    outputTokens,
    estimatedCostUsd: estimateProviderCostUsd("anthropic", input.model, inputTokens, outputTokens),
  };
}

export async function generateWithProvider(
  input: ProviderGenerateInput,
): Promise<ProviderGenerateResult> {
  switch (input.provider) {
    case "openai":
      return callOpenAiProvider(input);
    case "anthropic":
      return callAnthropicProvider(input);
    case "gemini":
    default:
      return callGeminiProvider(input);
  }
}

export async function computeTextEmbeddings(texts: string[]): Promise<number[][] | null> {
  const apiKey = getGeminiKey();
  if (!apiKey || texts.length === 0) return null;

  const ai = getGeminiClient(apiKey);
  const vectors: number[][] = [];

  for (const text of texts) {
    try {
      const result = await ai.models.embedContent({
        model: "gemini-embedding-2",
        contents: text,
        config: { outputDimensionality: 1536 },
      });
      const values = result.embeddings?.[0]?.values;
      if (!values || values.length !== 1536) {
        return null;
      }
      vectors.push(values);
    } catch {
      return null;
    }
  }

  return vectors;
}
