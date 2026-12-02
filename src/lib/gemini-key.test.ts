import { describe, expect, it } from "vitest";
import { validateGeminiKey } from "./gemini-key";

const aq = "AQ." + "Ab8RN6JbeX7g0w1hIyADYhzhNG9wIseH9W";
const aiza = "AIza" + "SyDexampleexampleexampleexample12";

describe("validateGeminiKey", () => {
  it("accepts AQ. keys", () => expect(validateGeminiKey(aq).ok).toBe(true));
  it("accepts AIza keys", () => expect(validateGeminiKey(aiza).ok).toBe(true));
  it("trims surrounding spaces", () =>
    expect(validateGeminiKey(`  ${aq}\n`)).toEqual({ ok: true, key: aq }));
  it("rejects empty", () =>
    expect(validateGeminiKey("   ")).toEqual({ ok: false, reason: "empty" }));
  it("rejects too short", () =>
    expect(validateGeminiKey("AQ.abc")).toEqual({ ok: false, reason: "too_short" }));
  it("rejects inner spaces", () =>
    expect(validateGeminiKey("AQ.Ab8RN6Jbe X7g0w1hIyADYhz")).toEqual({
      ok: false,
      reason: "invalid_chars",
    }));
  it("rejects special chars", () =>
    expect(validateGeminiKey("AQ.Ab8RN6Jbe$X7g0w1hIyADYhz")).toEqual({
      ok: false,
      reason: "invalid_chars",
    }));
});
