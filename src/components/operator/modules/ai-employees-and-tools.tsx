import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Bot, Check, Loader2, Plus, Send, ShieldCheck, Trash2, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePreferences } from "../preferences";
import { useSaas } from "../saas-context";
import { AGENT_TEMPLATES, TOOL_DEFINITIONS } from "@/lib/agent-templates";
import {
  archiveAiAgentFn,
  fetchAiAgentsFn,
  fetchKnowledgeHubFn,
  saveAiAgentFn,
  testOrchestratorFn,
  updateAgentToolFn,
} from "@/lib/saas.functions";
import type { AgentTemplateType, AiProviderName, ToolName } from "@/lib/saas-types";

export function AiEmployeesModule() {
  const { t, apiLanguage } = usePreferences();
  const { activeOrgId } = useSaas();
  const qc = useQueryClient();

  const { data: agents = [], isLoading } = useQuery({
    queryKey: ["saas-agents", activeOrgId],
    queryFn: () => fetchAiAgentsFn({ data: { organizationId: activeOrgId! } }),
    enabled: Boolean(activeOrgId),
  });

  const { data: kbData } = useQuery({
    queryKey: ["saas-kb", activeOrgId],
    queryFn: () => fetchKnowledgeHubFn({ data: { organizationId: activeOrgId! } }),
    enabled: Boolean(activeOrgId),
  });

  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [templateType, setTemplateType] = useState<AgentTemplateType>("receptionist");
  const [jobRole, setJobRole] = useState("");
  const [personality, setPersonality] = useState("");
  const [style, setStyle] = useState<"formal" | "friendly" | "concise" | "consultative">(
    "friendly",
  );
  const [instructions, setInstructions] = useState("");
  const [provider, setProvider] = useState<AiProviderName>("gemini");
  const [model, setModel] = useState("gemini-3.1-flash-lite");
  const [voiceName, setVoiceName] = useState<"Zephyr" | "Kore" | "Puck" | "Aoede">("Zephyr");
  const [isDefault, setIsDefault] = useState(false);
  const [selectedKbIds, setSelectedKbIds] = useState<string[]>([]);
  const [selectedTools, setSelectedTools] = useState<ToolName[]>([
    "create_lead",
    "transfer_to_human",
  ]);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Live Multi-Agent Test Console
  const [testAgentId, setTestAgentId] = useState<string>("");
  const [testInput, setTestInput] = useState("");
  const [testing, setTesting] = useState(false);
  const [testOutput, setTestOutput] = useState<{
    reply: string;
    agentName: string;
    intent: string;
    latencyMs: number;
    citationsCount: number;
    tools: string[];
  } | null>(null);

  function loadTemplate(type: AgentTemplateType) {
    const tpl = AGENT_TEMPLATES.find((x) => x.type === type) ?? AGENT_TEMPLATES[0]!;
    setEditingId(null);
    setTemplateType(type);
    setName(tpl.name[apiLanguage]);
    setJobRole(tpl.jobRole[apiLanguage]);
    setPersonality(tpl.personality);
    setStyle(tpl.communicationStyle);
    setInstructions(tpl.systemInstructions);
    setVoiceName(tpl.defaultVoice);
    setSelectedTools(tpl.recommendedTools);
    setFeedback(null);
  }

  function editExistingAgent(a: (typeof agents)[number]) {
    setEditingId(a.id);
    setName(a.name);
    setTemplateType(a.template_type);
    setJobRole(a.job_role);
    setPersonality(a.personality);
    setStyle(a.communication_style);
    setInstructions(a.system_instructions);
    setProvider(a.ai_provider);
    setModel(a.ai_model);
    setVoiceName(a.voice_name);
    setIsDefault(a.is_orchestrator_default);
    setSelectedKbIds(a.knowledge_base_ids ?? []);
    setSelectedTools(
      (a.tools ?? []).filter((tool) => tool.is_enabled).map((tool) => tool.tool_name),
    );
    setFeedback(null);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!activeOrgId) return;
    setSaving(true);
    setFeedback(null);
    try {
      await saveAiAgentFn({
        data: {
          organizationId: activeOrgId,
          ...(editingId ? { id: editingId } : {}),
          name: name.trim(),
          template_type: templateType,
          job_role: jobRole.trim() || "AI Specialist",
          personality: personality.trim(),
          communication_style: style,
          system_instructions: instructions.trim(),
          ai_provider: provider,
          ai_model: model,
          voice_name: voiceName,
          is_orchestrator_default: isDefault,
          enabled_tools: selectedTools,
          knowledge_base_ids: selectedKbIds,
        },
      });
      await qc.invalidateQueries({ queryKey: ["saas-agents", activeOrgId] });
      setFeedback(t("AI xodim saqlandi.", "AI Employee saved.", "AI-сотрудник сохранен."));
      if (!editingId) setName("");
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "Could not save AI Employee.");
    } finally {
      setSaving(false);
    }
  }

  async function handleArchive(agentId: string) {
    if (!activeOrgId) return;
    await archiveAiAgentFn({ data: { organizationId: activeOrgId, agentId } });
    await qc.invalidateQueries({ queryKey: ["saas-agents", activeOrgId] });
  }

  async function handleTestSubmit(e: FormEvent) {
    e.preventDefault();
    if (!activeOrgId || !testInput.trim()) return;
    setTesting(true);
    try {
      const res = await testOrchestratorFn({
        data: {
          organizationId: activeOrgId,
          message: testInput.trim(),
          ...(testAgentId ? { explicitAgentId: testAgentId } : {}),
          language: apiLanguage,
        },
      });
      setTestOutput({
        reply: res.reply,
        agentName: res.agentName,
        intent: res.intent,
        latencyMs: res.latencyMs,
        citationsCount: res.citations.length,
        tools: res.toolEvents.map((ev) => ev.toolName),
      });
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold">
            {t("AI Xodimlar jamoasi", "AI Workforce Roster", "Команда AI-сотрудников")}
          </h2>
          <p className="text-xs text-muted-foreground">
            {t(
              "Shablonlardan yangi AI xodimlar yarating, bilimlar bazasi va vositalarni biriktiring.",
              "Create specialized AI employees from templates and assign knowledge bases and tools.",
              "Создавайте AI-сотрудников из шаблонов и назначайте базы знаний и инструменты.",
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {AGENT_TEMPLATES.map((tpl) => (
            <Button
              key={tpl.type}
              type="button"
              variant="outline"
              size="sm"
              onClick={() => loadTemplate(tpl.type)}
            >
              <Plus size={13} />
              {tpl.name[apiLanguage]}
            </Button>
          ))}
        </div>
      </div>

      {isLoading ? (
        <div className="py-12 text-center text-xs text-muted-foreground">
          <Loader2 className="mx-auto mb-2 animate-spin" size={18} />
          {t("Yuklanmoqda…", "Loading AI employees…", "Загрузка…")}
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {agents.map((a) => (
            <div key={a.id} className="metric flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold">{a.name}</div>
                    <div className="text-[11px] text-muted-foreground">{a.job_role}</div>
                  </div>
                  <span className="text-[10px] font-bold uppercase text-green-dark dark:text-green">
                    {a.is_orchestrator_default ? t("Asosiy", "Default", "Основной") : a.status}
                  </span>
                </div>
                <p className="mt-3 line-clamp-2 text-xs text-muted-foreground">
                  {a.system_instructions}
                </p>
                <div className="mt-3 flex flex-wrap gap-2 text-[11px] text-muted-foreground">
                  <span>
                    {a.ai_provider}/{a.ai_model}
                  </span>
                  <span>·</span>
                  <span>{(a.tools ?? []).filter((t) => t.is_enabled).length} tools</span>
                  <span>·</span>
                  <span>{(a.knowledge_base_ids ?? []).length} KB</span>
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 border-t pt-3">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => editExistingAgent(a)}
                >
                  {t("Tahrirlash", "Configure", "Настроить")}
                </Button>
                {!a.is_orchestrator_default && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => void handleArchive(a.id)}
                    aria-label="Archive"
                  >
                    <Trash2 size={14} />
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        <form
          onSubmit={(e) => void handleSave(e)}
          className="rounded-lg border bg-card p-5 space-y-4"
        >
          <div className="flex items-center justify-between border-b pb-3">
            <h3 className="text-sm font-bold">
              {editingId
                ? t("AI xodimni tahrirlash", "Edit AI Employee", "Редактировать AI-сотрудника")
                : t("Yangi AI xodim yaratish", "Create AI Employee", "Создать AI-сотрудника")}
            </h3>
            {editingId && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => loadTemplate("custom")}
              >
                {t("Yangi", "New", "Новый")}
              </Button>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="form-field">
              <span>{t("Ism", "Name", "Имя")}</span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                placeholder="Savdo menejeri"
              />
            </label>
            <label className="form-field">
              <span>{t("Lavozim", "Job role", "Должность")}</span>
              <input
                value={jobRole}
                onChange={(e) => setJobRole(e.target.value)}
                required
                placeholder="Sales Manager"
              />
            </label>
            <label className="form-field">
              <span>{t("AI Provayder", "AI Provider", "AI Провайдер")}</span>
              <select
                value={provider}
                onChange={(e) => {
                  const next = e.target.value as AiProviderName;
                  setProvider(next);
                  setModel(
                    next === "openai"
                      ? "gpt-4o-mini"
                      : next === "anthropic"
                        ? "claude-3-5-haiku-latest"
                        : "gemini-3.1-flash-lite",
                  );
                }}
              >
                <option value="gemini">Google Gemini</option>
                <option value="openai">OpenAI (API Key required)</option>
                <option value="anthropic">Anthropic (API Key required)</option>
              </select>
            </label>
            <label className="form-field">
              <span>{t("Model", "Model", "Модель")}</span>
              <input value={model} onChange={(e) => setModel(e.target.value)} />
            </label>
            <label className="form-field">
              <span>{t("Uslub", "Style", "Стиль")}</span>
              <select value={style} onChange={(e) => setStyle(e.target.value as typeof style)}>
                <option value="friendly">{t("Samimiy", "Friendly", "Дружелюбный")}</option>
                <option value="formal">{t("Rasmiy", "Formal", "Официальный")}</option>
                <option value="concise">{t("Qisqa", "Concise", "Краткий")}</option>
                <option value="consultative">
                  {t("Maslahatchi", "Consultative", "Консультативный")}
                </option>
              </select>
            </label>
            <label className="form-field">
              <span>{t("Ovoz", "Voice", "Голос")}</span>
              <select
                value={voiceName}
                onChange={(e) => setVoiceName(e.target.value as typeof voiceName)}
              >
                <option value="Zephyr">Zephyr</option>
                <option value="Kore">Kore</option>
                <option value="Puck">Puck</option>
                <option value="Aoede">Aoede</option>
              </select>
            </label>
          </div>

          <label className="form-field">
            <span>{t("Shaxsiyat va ohang", "Personality", "Характер")}</span>
            <input value={personality} onChange={(e) => setPersonality(e.target.value)} />
          </label>

          <label className="form-field">
            <span>{t("Tizim ko‘rsatmalari", "System instructions", "Инструкции")}</span>
            <textarea
              rows={4}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              required
            />
          </label>

          <div className="space-y-2">
            <span className="text-xs font-semibold">
              {t("Bilimlar bazasi ruxsatlari", "Knowledge bases", "Базы знаний")}
            </span>
            <div className="flex flex-wrap gap-2">
              {(kbData?.bases ?? []).map((kb) => {
                const checked = selectedKbIds.includes(kb.id);
                return (
                  <label
                    key={kb.id}
                    className="flex cursor-pointer items-center gap-1.5 rounded border px-2.5 py-1 text-xs"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setSelectedKbIds((prev) =>
                          checked ? prev.filter((id) => id !== kb.id) : [...prev, kb.id],
                        )
                      }
                    />
                    {kb.name}
                  </label>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <span className="text-xs font-semibold">
              {t("Ruxsat berilgan vositalar", "Authorized AI Tools", "Разрешенные инструменты")}
            </span>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {TOOL_DEFINITIONS.map((tool) => {
                const checked = selectedTools.includes(tool.name);
                return (
                  <label
                    key={tool.name}
                    className="flex cursor-pointer items-center gap-1.5 rounded border px-2.5 py-1.5 text-xs"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setSelectedTools((prev) =>
                          checked ? prev.filter((x) => x !== tool.name) : [...prev, tool.name],
                        )
                      }
                    />
                    {tool.label[apiLanguage]}
                  </label>
                );
              })}
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs font-medium">
            <input
              type="checkbox"
              checked={isDefault}
              onChange={(e) => setIsDefault(e.target.checked)}
            />
            {t(
              "Asosiy Orchestrator agenti sifatida belgilash",
              "Set as primary default Orchestrator agent",
              "Сделать основным агентом по умолчанию",
            )}
          </label>

          {feedback && (
            <p className="text-xs font-semibold text-green-dark dark:text-green">{feedback}</p>
          )}

          <Button type="submit" disabled={saving}>
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
            {t("Saqlash", "Save AI Employee", "Сохранить")}
          </Button>
        </form>

        <div className="rounded-lg border bg-card p-5 space-y-4">
          <div className="border-b pb-3">
            <h3 className="flex items-center gap-2 text-sm font-bold">
              <Bot size={16} className="text-green-dark dark:text-green" />
              {t(
                "Orchestrator jonli sinov oynasi",
                "Live Orchestrator Sandbox",
                "Песочница Оркестратора",
              )}
            </h3>
            <p className="mt-1 text-[11px] text-muted-foreground">
              {t(
                "Xabar yuboring — markaziy Orchestrator niyatni aniqlab, mos xodimga yo‘naltiradi va RAG + vositalarni ishlatadi.",
                "Send a real test prompt to inspect agent routing, RAG citations, and tool execution.",
                "Отправьте тестовый запрос, чтобы проверить маршрутизацию, RAG и инструменты.",
              )}
            </p>
          </div>

          <label className="form-field">
            <span>{t("Xodim tanlash (ixtiyoriy)", "Route target (optional)", "Выбор агента")}</span>
            <select value={testAgentId} onChange={(e) => setTestAgentId(e.target.value)}>
              <option value="">
                {t("Avto-tanlov (Orchestrator)", "Auto-route by intent", "Автовыбор по намерению")}
              </option>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>

          <form onSubmit={(e) => void handleTestSubmit(e)} className="flex gap-2">
            <input
              value={testInput}
              onChange={(e) => setTestInput(e.target.value)}
              placeholder={t(
                "Masalan: IELTS kursi nechpul?",
                "e.g. What are your prices?",
                "Напр.: Сколько стоит курс?",
              )}
              className="min-w-0 flex-1 rounded-md border bg-background px-3 py-2 text-xs outline-none"
            />
            <Button type="submit" size="sm" disabled={testing || !testInput.trim()}>
              {testing ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
            </Button>
          </form>

          {testOutput && (
            <div className="space-y-2 rounded-md border bg-background p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                <span className="font-bold text-foreground">{testOutput.agentName}</span>
                <span className="tabular-nums">
                  intent: {testOutput.intent} · {testOutput.latencyMs}ms ·{" "}
                  {testOutput.citationsCount} RAG hits
                </span>
              </div>
              <p className="whitespace-pre-wrap leading-6">{testOutput.reply}</p>
              {testOutput.tools.length > 0 && (
                <div className="border-t pt-2 text-[11px] text-green-dark dark:text-green">
                  Tools: {testOutput.tools.join(", ")}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function AiToolsMatrixModule() {
  const { t, apiLanguage } = usePreferences();
  const { activeOrgId } = useSaas();
  const qc = useQueryClient();

  const { data: agents = [], isLoading } = useQuery({
    queryKey: ["saas-agents", activeOrgId],
    queryFn: () => fetchAiAgentsFn({ data: { organizationId: activeOrgId! } }),
    enabled: Boolean(activeOrgId),
  });

  const [selectedAgentId, setSelectedAgentId] = useState<string>("");
  const currentAgent = agents.find((a) => a.id === selectedAgentId) ?? agents[0] ?? null;

  async function toggleTool(toolName: ToolName, nextEnabled: boolean, nextConfirm: boolean) {
    if (!activeOrgId || !currentAgent) return;
    await updateAgentToolFn({
      data: {
        organizationId: activeOrgId,
        agentId: currentAgent.id,
        toolName,
        isEnabled: nextEnabled,
        requiresConfirmation: nextConfirm,
      },
    });
    await qc.invalidateQueries({ queryKey: ["saas-agents", activeOrgId] });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold flex items-center gap-2">
            <Wrench size={17} />
            {t("AI Vositalar va Ruxsatlar", "AI Tools & Permissions", "AI Инструменты и права")}
          </h2>
          <p className="text-xs text-muted-foreground">
            {t(
              "Har bir AI xodim faqat ruxsat berilgan biznes amallarni bajara oladi. Nozik amallar uchun tasdiqlash yoqiladi.",
              "Each AI employee can execute only authorized tools. Sensitive actions require human confirmation.",
              "Каждый AI-сотрудник выполняет только разрешенные действия. Для важных операций требуется подтверждение.",
            )}
          </p>
        </div>

        <select
          value={currentAgent?.id ?? ""}
          onChange={(e) => setSelectedAgentId(e.target.value)}
          className="rounded-md border bg-card px-3 py-2 text-xs font-semibold"
        >
          {agents.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name} ({a.job_role})
            </option>
          ))}
        </select>
      </div>

      {isLoading ? (
        <div className="py-10 text-center text-xs text-muted-foreground">
          <Loader2 className="mx-auto animate-spin" size={18} />
        </div>
      ) : !currentAgent ? (
        <div className="empty-state">
          <ShieldCheck size={24} className="mb-2 text-muted-foreground" />
          <p className="text-xs text-muted-foreground">
            {t(
              "Avval AI xodim yarating.",
              "Create an AI employee first.",
              "Сначала создайте AI-сотрудника.",
            )}
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border bg-card">
          <table className="w-full text-left text-xs">
            <thead className="border-b bg-secondary/40 text-[11px] uppercase text-muted-foreground">
              <tr>
                <th className="px-4 py-3">{t("Vosita", "Tool", "Инструмент")}</th>
                <th className="px-4 py-3">{t("Tavsif", "Description", "Описание")}</th>
                <th className="px-4 py-3">{t("Faol", "Enabled", "Активен")}</th>
                <th className="px-4 py-3">
                  {t("Inson tasdig‘i", "Require confirmation", "Подтверждение")}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {TOOL_DEFINITIONS.map((def) => {
                const record = (currentAgent.tools ?? []).find((x) => x.tool_name === def.name);
                const enabled = record?.is_enabled ?? false;
                const reqConfirm = record?.requires_confirmation ?? def.defaultRequiresConfirmation;
                return (
                  <tr key={def.name}>
                    <td className="px-4 py-3 font-semibold">
                      <div>{def.label[apiLanguage]}</div>
                      <div className="font-mono text-[10px] text-muted-foreground">{def.name}</div>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{def.description}</td>
                    <td className="px-4 py-3">
                      <Button
                        type="button"
                        size="sm"
                        variant={enabled ? "default" : "outline"}
                        onClick={() => void toggleTool(def.name, !enabled, reqConfirm)}
                      >
                        {enabled
                          ? t("Yoqilgan", "Enabled", "Вкл")
                          : t("O‘chirilgan", "Disabled", "Выкл")}
                      </Button>
                    </td>
                    <td className="px-4 py-3">
                      <Button
                        type="button"
                        size="sm"
                        variant={reqConfirm ? "outline" : "ghost"}
                        disabled={!enabled}
                        onClick={() => void toggleTool(def.name, enabled, !reqConfirm)}
                      >
                        {reqConfirm
                          ? t("Tasdiq shart", "Human confirm", "Нужно подтвержд.")
                          : t("Avtomatik", "Auto-run", "Авто")}
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
