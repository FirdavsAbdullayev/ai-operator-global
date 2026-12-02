import { createServerFn } from "@tanstack/react-start";

// Reports only whether a well-formed key is configured; never returns the key.
export const getGeminiKeyStatus = createServerFn({ method: "GET" }).handler(async () => {
  const { getGeminiKey } = await import("./gemini-key.server");
  return { configured: getGeminiKey() !== null };
});
