import { validateGeminiKey } from "./gemini-key";

// Reads the key from server env only; returns the trimmed key or null. Never logs it.
export function getGeminiKey(): string | null {
  const result = validateGeminiKey(process.env["GEMINI_API_KEY"]);
  return result.ok ? result.key : null;
}
