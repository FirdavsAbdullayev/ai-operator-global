import { describe, expect, it } from "vitest";
import { AGENT_TEMPLATES, TOOL_DEFINITIONS } from "./agent-templates";
import { executeAuthorizedAiTool } from "./ai-tools.server";
import { chunkKnowledgeText } from "./knowledge-rag.server";
import { formatPlanPrice, initialPlans, saasPlanCatalog } from "./operator-plans";
import { detectIntent, detectLanguageAndDialects } from "./orchestrator.server";
import type { AgentToolRecord, OrgRole } from "./saas-types";
import { decryptSecretToken, encryptSecretToken, roleAtLeast } from "./supabase-db.server";
import { latinToUzbekCyrillic } from "@/components/operator/preferences";

describe("SaaS RBAC hierarchy", () => {
  const roles: OrgRole[] = ["viewer", "operator", "manager", "admin", "owner"];

  it("enforces strict role ordering owner > admin > manager > operator > viewer", () => {
    for (let i = 0; i < roles.length; i++) {
      for (let j = 0; j < roles.length; j++) {
        expect(roleAtLeast(roles[i]!, roles[j]!)).toBe(i >= j);
      }
    }
  });
});

describe("Channel secret token encryption", () => {
  it("encrypts tokens with HMAC envelope and rejects tampered ciphertexts", () => {
    const rawToken = "7123456789:AAF_test_secret_token_value";
    const encrypted = encryptSecretToken(rawToken);
    expect(encrypted.startsWith("v1:")).toBe(true);
    expect(encrypted).not.toContain(rawToken);
    expect(decryptSecretToken(encrypted)).toBe(rawToken);

    const parts = encrypted.split(":");
    const tampered = `${parts[0]}:0000000000000000:${parts[2]}`;
    expect(decryptSecretToken(tampered)).toBeNull();
  });
});

describe("Multi-language, Cyrillic & 12-dialect Uzbek detection", () => {
  it("recognizes Uzbek dialects across regions and Uzbek Cyrillic script", () => {
    expect(detectLanguageAndDialects("Nechpul bo'votti akaxon?")).toBe("uz");
    expect(detectLanguageAndDialects("Galjak bo'lsak neshe pul?")).toBe("uz");
    expect(detectLanguageAndDialects("Qayerda joylashgan, narxi qancha?")).toBe("uz");
    expect(detectLanguageAndDialects("Салом, нархи қанча ўзи?")).toBe("uz");
    expect(detectLanguageAndDialects("Здравствуйте, сколько стоит курс?")).toBe("ru");
    expect(detectLanguageAndDialects("Hello, can I schedule a consultation?")).toBe("en");
  });

  it("transliterates Uzbek Latin text cleanly to Uzbek Cyrillic", () => {
    const cyr = latinToUzbekCyrillic("O‘zbekiston, Shoshiling, G‘olib!");
    expect(cyr).toContain("Ўзбекистон");
    expect(cyr).toContain("Шошилинг");
    expect(cyr).toContain("Ғолиб");
  });

  it("classifies customer intents accurately for hybrid orchestrator routing", () => {
    expect(detectIntent("Jonli operator bilan gaplashmoqchiman")).toBe("escalation");
    expect(detectIntent("2 ta mahsulot zakaz qilmoqchiman")).toBe("order");
    expect(detectIntent("Ertaga soat 15:00 ga qabulga yoziling")).toBe("booking");
    expect(detectIntent("Narxi qancha va chegirma bormi?")).toBe("sales");
    expect(detectIntent("Buyurtmam kelmadi, shikoyatim bor")).toBe("support");
    expect(detectIntent("Salom, ma'lumot bering")).toBe("consultation");
  });
});

describe("Authorized AI Tool security guardrails", () => {
  const authorizedTools: AgentToolRecord[] = [
    {
      id: "t1",
      organization_id: "00000000-0000-0000-0000-000000000001",
      agent_id: "00000000-0000-0000-0000-000000000002",
      tool_name: "search_products",
      description: "Search products",
      input_schema: {},
      is_enabled: true,
      requires_confirmation: false,
      allowed_roles: ["owner", "admin", "manager", "operator"],
    },
    {
      id: "t2",
      organization_id: "00000000-0000-0000-0000-000000000001",
      agent_id: "00000000-0000-0000-0000-000000000002",
      tool_name: "create_order",
      description: "Create order",
      input_schema: {},
      is_enabled: true,
      requires_confirmation: true,
      allowed_roles: ["owner", "admin", "manager", "operator"],
    },
    {
      id: "t3",
      organization_id: "00000000-0000-0000-0000-000000000001",
      agent_id: "00000000-0000-0000-0000-000000000002",
      tool_name: "send_email",
      description: "Send email",
      input_schema: {},
      is_enabled: false,
      requires_confirmation: true,
      allowed_roles: ["owner", "admin"],
    },
  ];

  it("blocks disabled or unpermitted AI tools from executing", async () => {
    const disabledRes = await executeAuthorizedAiTool(
      {
        organizationId: "00000000-0000-0000-0000-000000000001",
        agentId: "00000000-0000-0000-0000-000000000002",
      },
      authorizedTools,
      "send_email",
      { to: "test@example.com", subject: "Hi", body: "Hello" },
    );
    expect(disabledRes.allowed).toBe(false);
    expect(disabledRes.ok).toBe(false);

    const arbitraryRes = await executeAuthorizedAiTool(
      {
        organizationId: "00000000-0000-0000-0000-000000000001",
        agentId: "00000000-0000-0000-0000-000000000002",
      },
      authorizedTools,
      "execute_sql" as string,
      { query: "DROP TABLE organizations" },
    );
    expect(arbitraryRes.allowed).toBe(false);
    expect(arbitraryRes.ok).toBe(false);
  });

  it("gates sensitive enabled tools behind human confirmation when unconfirmed", async () => {
    const confirmRes = await executeAuthorizedAiTool(
      {
        organizationId: "00000000-0000-0000-0000-000000000001",
        agentId: "00000000-0000-0000-0000-000000000002",
        confirmedByHuman: false,
      },
      authorizedTools,
      "create_order",
      { items: [{ name: "Course", qty: 1, unit_price_uzs: 500000 }] },
    );
    expect(confirmRes.allowed).toBe(true);
    expect(confirmRes.requiresConfirmation).toBe(true);
    expect(confirmRes.ok).toBe(false);
  });
});

describe("Knowledge chunking & SaaS catalog integrity", () => {
  it("chunks long documents cleanly with boundary overlap", () => {
    const longDoc = Array.from(
      { length: 45 },
      (_, i) => `Paragraph ${i}: AI Operator knowledge chunk sample sentence.`,
    ).join("\n\n");
    const chunks = chunkKnowledgeText(longDoc, 400, 80);
    expect(chunks.length).toBeGreaterThan(2);
    expect(chunks.every((c) => c.length <= 420 && c.length > 0)).toBe(true);
  });

  it("provides all 7 predefined agent templates and 10 secure tools", () => {
    expect(AGENT_TEMPLATES.length).toBe(7);
    expect(TOOL_DEFINITIONS.length).toBe(10);
  });

  it("keeps commercial plans consistent and formats UZS/USD cleanly", () => {
    expect(saasPlanCatalog.length).toBe(5);
    expect(initialPlans.length).toBe(3);
    expect(formatPlanPrice(0, "UZS")).toBe("0 UZS");
    expect(formatPlanPrice(190000, "UZS")).toContain("190");
    expect(formatPlanPrice(190000, "USD", 15)).toBe("$15");
  });
});
