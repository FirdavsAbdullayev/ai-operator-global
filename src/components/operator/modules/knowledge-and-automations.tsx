import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ChangeEvent, type FormEvent } from "react";
import { BookOpen, Globe, Loader2, Plus, Search, Trash2, Upload, Workflow } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePreferences } from "../preferences";
import { useSaas } from "../saas-context";
import {
  createKnowledgeBaseFn,
  deleteKnowledgeSourceFn,
  fetchAutomationsFn,
  fetchKnowledgeHubFn,
  ingestKnowledgeSourceFn,
  saveAutomationFn,
  testKnowledgeSearchFn,
} from "@/lib/saas.functions";
import type {
  AutomationNodeDraft,
  AutomationWorkflowRecord,
  KnowledgeSearchHit,
} from "@/lib/saas-types";

export function KnowledgeHubModule() {
  const { t } = usePreferences();
  const { activeOrgId } = useSaas();
  const qc = useQueryClient();

  const { data: kbData, isLoading } = useQuery({
    queryKey: ["saas-kb", activeOrgId],
    queryFn: () => fetchKnowledgeHubFn({ data: { organizationId: activeOrgId! } }),
    enabled: Boolean(activeOrgId),
  });

  const bases = kbData?.bases ?? [];
  const sources = kbData?.sources ?? [];

  const [selectedKbId, setSelectedKbId] = useState<string>("");
  const currentKbId = selectedKbId || bases[0]?.id || "";
  const [newKbName, setNewKbName] = useState("");

  const [sourceType, setSourceType] = useState<"manual" | "faq" | "url" | "txt">("manual");
  const [title, setTitle] = useState("");
  const [rawContent, setRawContent] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [uploadedFile, setUploadedFile] = useState<{
    filename: string;
    mimeType: string;
    base64: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  // Semantic search tester
  const [searchQuery, setSearchQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchHits, setSearchHits] = useState<KnowledgeSearchHit[]>([]);

  async function handleCreateKb(e: FormEvent) {
    e.preventDefault();
    if (!activeOrgId || !newKbName.trim()) return;
    await createKnowledgeBaseFn({ data: { organizationId: activeOrgId, name: newKbName.trim() } });
    setNewKbName("");
    await qc.invalidateQueries({ queryKey: ["saas-kb", activeOrgId] });
  }

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2_500_000) {
      setMsg("File size must be under 2.5 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const comma = result.indexOf(",");
      setUploadedFile({
        filename: file.name,
        mimeType: file.type || "application/octet-stream",
        base64: comma >= 0 ? result.slice(comma + 1) : result,
      });
      if (!title.trim()) setTitle(file.name);
      setSourceType("txt");
    };
    reader.readAsDataURL(file);
  }

  async function handleIngest(e: FormEvent) {
    e.preventDefault();
    if (!activeOrgId || !title.trim()) return;
    setSaving(true);
    setMsg(null);
    try {
      await ingestKnowledgeSourceFn({
        data: {
          organizationId: activeOrgId,
          ...(currentKbId ? { knowledgeBaseId: currentKbId } : {}),
          title: title.trim(),
          sourceType,
          ...(rawContent.trim() ? { rawContent: rawContent.trim() } : {}),
          ...(sourceUrl.trim() ? { sourceUrl: sourceUrl.trim() } : {}),
          ...(uploadedFile ? { file: uploadedFile } : {}),
        },
      });
      setTitle("");
      setRawContent("");
      setSourceUrl("");
      setUploadedFile(null);
      setMsg(
        t(
          "Hujjat indekslashtirildi!",
          "Document indexed into pgvector!",
          "Документ проиндексирован!",
        ),
      );
      await qc.invalidateQueries({ queryKey: ["saas-kb", activeOrgId] });
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Could not index document.");
    } finally {
      setSaving(false);
    }
  }

  async function handleSemanticSearch(e: FormEvent) {
    e.preventDefault();
    if (!activeOrgId || !searchQuery.trim()) return;
    setSearching(true);
    try {
      const hits = await testKnowledgeSearchFn({
        data: {
          organizationId: activeOrgId,
          query: searchQuery.trim(),
          ...(currentKbId ? { knowledgeBaseId: currentKbId } : {}),
        },
      });
      setSearchHits(hits);
    } finally {
      setSearching(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold flex items-center gap-2">
            <BookOpen size={17} />
            {t(
              "Bilimlar Markazi (pgvector RAG)",
              "Knowledge Hub (pgvector RAG)",
              "Центр знаний (pgvector RAG)",
            )}
          </h2>
          <p className="text-xs text-muted-foreground">
            {t(
              "Hujjatlar avtomatik bo‘laklarga bo‘linadi va 1536 o‘lchamli embedding orqali semantik qidiruvga tayyorlanadi.",
              "Documents are chunked, versioned, and indexed into 1536-dim pgvector embeddings for semantic retrieval.",
              "Документы разбиваются на фрагменты и индексируются в pgvector (1536-dim) для точного поиска.",
            )}
          </p>
        </div>
        <form onSubmit={(e) => void handleCreateKb(e)} className="flex gap-2">
          <input
            value={newKbName}
            onChange={(e) => setNewKbName(e.target.value)}
            placeholder={t("Yangi baza nomi…", "New KB name…", "Новая база…")}
            className="rounded-md border bg-card px-3 py-1.5 text-xs outline-none"
          />
          <Button type="submit" size="sm" variant="outline">
            <Plus size={13} />
            {t("Baza", "New KB", "Создать")}
          </Button>
        </form>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_1.1fr]">
        <form
          onSubmit={(e) => void handleIngest(e)}
          className="rounded-lg border bg-card p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
            <h3 className="text-sm font-bold">
              {t("Hujjat qo‘shish", "Ingest Knowledge Source", "Добавить материал")}
            </h3>
            <select
              value={currentKbId}
              onChange={(e) => setSelectedKbId(e.target.value)}
              className="rounded border bg-background px-2 py-1 text-xs"
            >
              {bases.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap gap-2">
            {[
              { id: "manual", label: t("Matn / Qo‘llanma", "Text / Doc", "Текст") },
              { id: "faq", label: "FAQ" },
              { id: "txt", label: t("Fayl yuklash (TXT/PDF/DOCX/CSV)", "Upload File", "Файл") },
              { id: "url", label: t("Veb-sayt URL", "Website URL", "URL сайта") },
            ].map((mode) => (
              <Button
                key={mode.id}
                type="button"
                size="sm"
                variant={sourceType === mode.id ? "default" : "outline"}
                onClick={() => setSourceType(mode.id as typeof sourceType)}
              >
                {mode.label}
              </Button>
            ))}
          </div>

          <label className="form-field">
            <span>{t("Sarlavha", "Document title", "Название")}</span>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              placeholder="Kurs dasturlari va shartlar"
            />
          </label>

          {sourceType === "url" ? (
            <label className="form-field">
              <span className="flex items-center gap-1">
                <Globe size={13} /> URL
              </span>
              <input
                value={sourceUrl}
                onChange={(e) => setSourceUrl(e.target.value)}
                required
                placeholder="https://example.com/pricing"
              />
            </label>
          ) : sourceType === "txt" ? (
            <label className="form-field">
              <span className="flex items-center gap-1">
                <Upload size={13} /> TXT / MD / CSV / JSON / DOCX / PDF
              </span>
              <input
                type="file"
                accept=".txt,.md,.csv,.json,.docx,.pdf"
                onChange={handleFileChange}
              />
              {uploadedFile && (
                <span className="text-[11px] text-green-dark dark:text-green">
                  {uploadedFile.filename} ready
                </span>
              )}
            </label>
          ) : (
            <label className="form-field">
              <span>{t("Matn mazmuni", "Content", "Содержимое")}</span>
              <textarea
                rows={5}
                value={rawContent}
                onChange={(e) => setRawContent(e.target.value)}
                required
              />
            </label>
          )}

          {msg && <p className="text-xs font-semibold text-green-dark dark:text-green">{msg}</p>}

          <Button type="submit" disabled={saving}>
            {saving && <Loader2 size={14} className="animate-spin" />}
            {t("Saqlash va Indekslash", "Save & Index", "Сохранить и индексировать")}
          </Button>
        </form>

        <div className="space-y-5">
          <div className="rounded-lg border bg-card p-5 space-y-3">
            <h3 className="text-sm font-bold flex items-center gap-2">
              <Search size={15} />
              {t(
                "Semantik RAG qidiruv sinovi",
                "Semantic Search Debugger",
                "Тест семантического поиска",
              )}
            </h3>
            <form onSubmit={(e) => void handleSemanticSearch(e)} className="flex gap-2">
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t(
                  "Masalan: chegirma bormi?",
                  "Query knowledge chunks…",
                  "Поисковый запрос…",
                )}
                className="min-w-0 flex-1 rounded-md border bg-background px-3 py-2 text-xs outline-none"
              />
              <Button type="submit" size="sm" disabled={searching}>
                {searching ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  t("Qidirish", "Search", "Поиск")
                )}
              </Button>
            </form>
            {searchHits.length > 0 && (
              <div className="space-y-2 pt-2">
                {searchHits.map((h) => (
                  <div key={h.id} className="rounded border bg-background p-3 text-xs">
                    <div className="flex justify-between text-[10px] font-semibold text-muted-foreground">
                      <span>{h.source_title}</span>
                      <span className="tabular-nums text-green-dark dark:text-green">
                        {(h.similarity * 100).toFixed(1)}% match
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-3 text-muted-foreground">{h.content}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-lg border bg-card p-5 space-y-3">
            <h3 className="text-sm font-bold">
              {t("Indekslangan hujjatlar", "Knowledge Sources", "Источники знаний")} (
              {sources.length})
            </h3>
            {isLoading ? (
              <Loader2 className="animate-spin" size={16} />
            ) : sources.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                {t(
                  "Hali hujjatlar yo‘q.",
                  "No knowledge documents uploaded yet.",
                  "Документов пока нет.",
                )}
              </p>
            ) : (
              <div className="divide-y max-h-[300px] overflow-y-auto">
                {sources.map((s) => (
                  <div key={s.id} className="flex items-start justify-between gap-3 py-2.5 text-xs">
                    <div className="min-w-0">
                      <div className="font-semibold truncate">{s.title}</div>
                      <div className="text-[10px] text-muted-foreground tabular-nums">
                        {s.source_type} · v{s.version} · {s.chunk_count} chunks ·{" "}
                        {s.embedding_status}
                      </div>
                    </div>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      onClick={async () => {
                        await deleteKnowledgeSourceFn({
                          data: { organizationId: activeOrgId!, sourceId: s.id },
                        });
                        await qc.invalidateQueries({ queryKey: ["saas-kb", activeOrgId] });
                      }}
                    >
                      <Trash2 size={14} />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function AutomationsBuilderModule() {
  const { t } = usePreferences();
  const { activeOrgId } = useSaas();
  const qc = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ["saas-automations", activeOrgId],
    queryFn: () => fetchAutomationsFn({ data: { organizationId: activeOrgId! } }),
    enabled: Boolean(activeOrgId),
  });

  const [name, setName] = useState("");
  const [triggerType, setTriggerType] =
    useState<AutomationWorkflowRecord["trigger_type"]>("keyword_match");
  const [keywords, setKeywords] = useState("narx, chegirma, yozilish");
  const [conditionContains, setConditionContains] = useState("");
  const [actionType, setActionType] = useState("create_lead");
  const [actionValue, setActionValue] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);

  async function handleSaveWorkflow(e: FormEvent) {
    e.preventDefault();
    if (!activeOrgId || !name.trim()) return;
    setSaving(true);
    try {
      const nodes: AutomationNodeDraft[] = [
        {
          node_type: "trigger",
          action_type: triggerType,
          config: triggerType === "keyword_match" ? { keywords } : {},
          sort_order: 0,
        },
        ...(conditionContains.trim()
          ? [
              {
                node_type: "condition" as const,
                action_type: "text_contains",
                config: { contains: conditionContains.trim() },
                sort_order: 1,
              },
            ]
          : []),
        {
          node_type: "action",
          action_type: actionType,
          config:
            actionType === "webhook_post"
              ? { url: actionValue.trim() }
              : actionType === "create_lead"
                ? { title: actionValue.trim() || name.trim() }
                : { message: actionValue.trim() || name.trim() },
          sort_order: 2,
        },
      ];

      await saveAutomationFn({
        data: {
          organizationId: activeOrgId,
          name: name.trim(),
          trigger_type: triggerType,
          trigger_config: triggerType === "keyword_match" ? { keywords } : {},
          is_active: isActive,
          nodes,
        },
      });
      setName("");
      setActionValue("");
      await qc.invalidateQueries({ queryKey: ["saas-automations", activeOrgId] });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-base font-bold flex items-center gap-2">
          <Workflow size={17} />
          {t(
            "Avtomatlashtirish Oqimlari",
            "Automation Workflow Builder",
            "Конструктор автоматизаций",
          )}
        </h2>
        <p className="text-xs text-muted-foreground">
          {t(
            "Trigger -> Shart -> Harakat zanjirini tuzing. Har bir bajarilish bazaga yoziladi.",
            "Build Trigger -> Condition -> Action pipelines executed server-side on real events.",
            "Настраивайте цепочки Триггер -> Условие -> Действие с журналом выполнений.",
          )}
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_1fr]">
        <form
          onSubmit={(e) => void handleSaveWorkflow(e)}
          className="rounded-lg border bg-card p-5 space-y-4"
        >
          <h3 className="text-sm font-bold">
            {t("Yangi oqim yaratish", "New Workflow", "Новый сценарий")}
          </h3>
          <label className="form-field">
            <span>{t("Oqim nomi", "Workflow name", "Название")}</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              placeholder="Chegirma so‘raganda avtomatik lid"
            />
          </label>

          <div className="rounded-md border bg-background p-3 space-y-3">
            <div className="text-[11px] font-bold uppercase text-green-dark dark:text-green">
              1. TRIGGER
            </div>
            <select
              value={triggerType}
              onChange={(e) => setTriggerType(e.target.value as typeof triggerType)}
              className="w-full rounded border bg-card px-2.5 py-2 text-xs"
            >
              <option value="keyword_match">
                {t("Kalit so‘z kelganda", "Keyword match", "Совпадение ключевых слов")}
              </option>
              <option value="message_received">
                {t("Har qanday xabar kelganda", "Any message received", "Любое сообщение")}
              </option>
              <option value="lead_created">
                {t("Yangi lid yaratilganda", "Lead created", "Создан лид")}
              </option>
              <option value="order_created">
                {t("Buyurtma yaratilganda", "Order created", "Создан заказ")}
              </option>
              <option value="appointment_booked">
                {t("Qabul belgilanganda", "Appointment booked", "Запись создана")}
              </option>
              <option value="handoff_requested">
                {t("Operator so‘ralganda", "Handoff requested", "Запрос оператора")}
              </option>
            </select>
            {triggerType === "keyword_match" && (
              <input
                value={keywords}
                onChange={(e) => setKeywords(e.target.value)}
                placeholder="narx, skidka, kurs"
                className="w-full rounded border bg-card px-2.5 py-1.5 text-xs"
              />
            )}
          </div>

          <div className="rounded-md border bg-background p-3 space-y-2">
            <div className="text-[11px] font-bold uppercase text-muted-foreground">
              2. CONDITION ({t("Ixtiyoriy", "Optional", "Опционально")})
            </div>
            <input
              value={conditionContains}
              onChange={(e) => setConditionContains(e.target.value)}
              placeholder={t(
                "Matnda so‘z qatnashsa…",
                "Message must contain…",
                "Сообщение содержит…",
              )}
              className="w-full rounded border bg-card px-2.5 py-1.5 text-xs"
            />
          </div>

          <div className="rounded-md border bg-background p-3 space-y-2">
            <div className="text-[11px] font-bold uppercase text-green-dark dark:text-green">
              3. ACTION
            </div>
            <select
              value={actionType}
              onChange={(e) => setActionType(e.target.value)}
              className="w-full rounded border bg-card px-2.5 py-2 text-xs"
            >
              <option value="create_lead">
                {t("CRM da avtomatik Lid yaratish", "Create CRM Lead", "Создать лид в CRM")}
              </option>
              <option value="notify_staff">
                {t(
                  "Xodimlarga bildirishnoma yozish",
                  "Notify Staff (Audit alert)",
                  "Уведомить сотрудников",
                )}
              </option>
              <option value="pause_ai">
                {t("AI ni pauza qilish", "Pause AI auto-reply", "Поставить ИИ на паузу")}
              </option>
              <option value="webhook_post">
                {t(
                  "Tashqi Webhook ga POST yuborish",
                  "Send Webhook POST",
                  "Отправить Webhook POST",
                )}
              </option>
            </select>
            <input
              value={actionValue}
              onChange={(e) => setActionValue(e.target.value)}
              placeholder={
                actionType === "webhook_post"
                  ? "https://your-crm.example.com/hook"
                  : t("Sarlavha yoki izoh…", "Action title or message…", "Заголовок или текст…")
              }
              className="w-full rounded border bg-card px-2.5 py-1.5 text-xs"
            />
          </div>

          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
            />
            {t("Darhol faollashtirish", "Activate immediately", "Активировать сразу")}
          </label>

          <Button type="submit" disabled={saving}>
            {saving && <Loader2 size={14} className="animate-spin" />}
            {t("Oqimni saqlash", "Save Workflow", "Сохранить сценарий")}
          </Button>
        </form>

        <div className="space-y-4">
          <div className="rounded-lg border bg-card p-5 space-y-3">
            <h3 className="text-sm font-bold">
              {t("Faol oqimlar", "Configured Workflows", "Сценарии")} ({data?.workflows.length ?? 0}
              )
            </h3>
            {isLoading ? (
              <Loader2 className="animate-spin" size={16} />
            ) : (data?.workflows.length ?? 0) === 0 ? (
              <p className="text-xs text-muted-foreground">
                {t(
                  "Hali avtomatlashtirish oqimi yo‘q.",
                  "No automation workflows created yet.",
                  "Сценариев пока нет.",
                )}
              </p>
            ) : (
              <div className="divide-y">
                {data!.workflows.map((wf) => (
                  <div key={wf.id} className="flex items-center justify-between gap-3 py-3 text-xs">
                    <div>
                      <div className="font-bold">{wf.name}</div>
                      <div className="text-[11px] text-muted-foreground tabular-nums">
                        {wf.trigger_type} · {wf.nodes?.length ?? 0} nodes · {wf.execution_count}{" "}
                        runs
                      </div>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant={wf.is_active ? "default" : "outline"}
                      onClick={async () => {
                        await saveAutomationFn({
                          data: {
                            organizationId: activeOrgId!,
                            id: wf.id,
                            name: wf.name,
                            trigger_type: wf.trigger_type,
                            trigger_config: wf.trigger_config,
                            is_active: !wf.is_active,
                            nodes: wf.nodes ?? [],
                          },
                        });
                        await qc.invalidateQueries({ queryKey: ["saas-automations", activeOrgId] });
                      }}
                    >
                      {wf.is_active
                        ? t("Faol", "Active", "Активен")
                        : t("Pauza", "Paused", "Пауза")}
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-lg border bg-card p-5 space-y-3">
            <h3 className="text-sm font-bold">
              {t("Oxirgi bajarilishlar", "Execution Logs", "Журнал запусков")}
            </h3>
            {(data?.executions.length ?? 0) === 0 ? (
              <p className="text-xs text-muted-foreground">No executions recorded yet.</p>
            ) : (
              <div className="divide-y max-h-[240px] overflow-y-auto text-xs">
                {data!.executions.map((ex) => (
                  <div key={ex.id} className="flex items-center justify-between py-2">
                    <span className="font-medium">{ex.status}</span>
                    <span className="text-[10px] text-muted-foreground tabular-nums">
                      {new Date(ex.created_at).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
