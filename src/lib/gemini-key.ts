// Client-safe Gemini / Google AI Studio API key format check.
// Accepts both "AIza..." and newer "AQ." keys without hard length caps.
// Never log the key or anything derived from it.
export type GeminiKeyCheck =
  { ok: true; key: string } | { ok: false; reason: "empty" | "too_short" | "invalid_chars" };

const MIN_LENGTH = 20;
const ALLOWED = /^[A-Za-z0-9._-]+$/;

export function validateGeminiKey(input: unknown): GeminiKeyCheck {
  const key = typeof input === "string" ? input.trim() : "";
  if (!key) return { ok: false, reason: "empty" };
  if (!ALLOWED.test(key)) return { ok: false, reason: "invalid_chars" };
  if (key.length < MIN_LENGTH) return { ok: false, reason: "too_short" };
  return { ok: true, key };
}
