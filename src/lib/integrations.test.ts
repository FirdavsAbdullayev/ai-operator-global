import { describe, expect, it } from "vitest";
import { buildSystemInstruction, cleanEnv, stripMarkdownForSpeech } from "./integrations.server";

describe("integrations.server helpers", () => {
  it("strips markdown links, formatting symbols, and raw URLs for natural speech", () => {
    const raw =
      "**Salom!** [Saytimizga o'ting](https://example.com) — batafsil: https://example.com/price\n- **Kurs**: `500 ming` so'm";
    expect(stripMarkdownForSpeech(raw)).toBe(
      "Salom! Saytimizga o'ting — batafsil: Kurs : 500 ming so'm",
    );
  });

  it("includes Uzbek regional dialect guidance and strict knowledge grounding", () => {
    const prompt = buildSystemInstruction({
      operatorName: "Madina",
      organizationName: "Algoritm",
      organizationType: "education",
      workingHours: "09:00 – 18:00",
      address: "Namangan shahar, Qora oynak 2-qavat",
      style: "friendly",
      humanContact: "+998 90 261 06 05",
      fallbackMessage: "Operatorimiz tez orada javob beradi.",
      knowledgeItems: [{ title: "Ingliz tili", content: "Oylik to'lov 450 000 so'm." }],
      language: "uz",
    });

    expect(prompt).toContain("Madina");
    expect(prompt).toContain("Algoritm");
    expect(prompt).toContain("09:00 – 18:00");
    expect(prompt).toContain("Namangan shahar, Qora oynak 2-qavat");
    expect(prompt).toContain("Toshkent");
    expect(prompt).toContain("Vodiy");
    expect(prompt).toContain("Xorazm");
    expect(prompt).toContain("Ingliz tili: Oylik to'lov 450 000 so'm.");
  });

  it("cleans quoted environment variables safely", () => {
    expect(cleanEnv('  "https://example.com"  ')).toBe("https://example.com");
    expect(cleanEnv(undefined)).toBe("");
  });

  it("applies role-specific instructions for guide and analyst modes", () => {
    const guidePrompt = buildSystemInstruction({
      operatorName: "AI Operator",
      organizationName: "Algoritm",
      style: "friendly",
      role: "guide",
      knowledgeItems: [],
      language: "en",
    });
    expect(guidePrompt).toContain("Website & Organization Concierge");
    expect(guidePrompt).toContain("149,000 UZS");

    const analystPrompt = buildSystemInstruction({
      operatorName: "AI Operator",
      organizationName: "Algoritm",
      style: "formal",
      role: "analyst",
      knowledgeItems: [],
      language: "en",
    });
    expect(analystPrompt).toContain("Structured Analyst");
  });
});
