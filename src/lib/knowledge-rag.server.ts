import { inflateRawSync, inflateSync } from "node:zlib";
import { computeTextEmbeddings } from "./ai-providers.server";
import { assertOrgAccess, getRawAdminSupabase, writeAuditLog } from "./supabase-db.server";
import type { KnowledgeSearchHit, KnowledgeSourceRecord } from "./saas-types";

function isPrivateIpOrHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    host === "localhost" ||
    host === "0.0.0.0" ||
    host === "::1" ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return true;
  }
  if (/^127\.|^10\.|^192\.168\.|^169\.254\./.test(host)) return true;
  const m172 = host.match(/^172\.(\d+)\./);
  if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) return true;
  return false;
}

export function chunkKnowledgeText(raw: string, chunkSize = 750, overlap = 120): string[] {
  const normalized = raw
    .replace(/\r\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!normalized) return [];
  if (normalized.length <= chunkSize) return [normalized];

  const chunks: string[] = [];
  let cursor = 0;
  while (cursor < normalized.length) {
    let end = Math.min(normalized.length, cursor + chunkSize);
    if (end < normalized.length) {
      const breakPara = normalized.lastIndexOf("\n", end);
      const breakSpace = normalized.lastIndexOf(" ", end);
      const best = breakPara > cursor + chunkSize * 0.45 ? breakPara : breakSpace;
      if (best > cursor + chunkSize * 0.45) end = best;
    }
    const piece = normalized.slice(cursor, end).trim();
    if (piece) chunks.push(piece);
    if (end >= normalized.length) break;
    cursor = Math.max(cursor + 1, end - overlap);
  }
  return chunks;
}

function extractTextFromDocxBuffer(buf: Buffer): string {
  // Lightweight ZIP local-file-header scanner for word/document.xml using Node zlib
  let offset = 0;
  while (offset + 30 < buf.length) {
    if (buf.readUInt32LE(offset) !== 0x04034b50) {
      offset += 1;
      continue;
    }
    const compression = buf.readUInt16LE(offset + 8);
    const compressedSize = buf.readUInt32LE(offset + 18);
    const nameLen = buf.readUInt16LE(offset + 26);
    const extraLen = buf.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLen + extraLen;
    const filename = buf.subarray(nameStart, nameStart + nameLen).toString("utf8");
    const dataEnd = dataStart + compressedSize;
    if (filename === "word/document.xml" && compressedSize > 0 && dataEnd <= buf.length) {
      const payload = buf.subarray(dataStart, dataEnd);
      const xml =
        compression === 0
          ? payload.toString("utf8")
          : compression === 8
            ? inflateRawSync(payload).toString("utf8")
            : "";
      return xml
        .replace(/<w:p[^>]*>/g, "\n")
        .replace(/<[^>]+>/g, " ")
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/\s+/g, " ")
        .trim();
    }
    offset = dataEnd > offset ? dataEnd : offset + 4;
  }
  return "";
}

function extractTextFromPdfBuffer(buf: Buffer): string {
  const raw = buf.toString("latin1");
  const fragments: string[] = [];

  // Attempt to decompress FlateDecode streams first
  const streamRegex = /stream[\r\n]+([\s\S]*?)[\r\n]*endstream/g;
  let match: RegExpExecArray | null;
  while ((match = streamRegex.exec(raw)) !== null) {
    const chunk = match[1];
    if (!chunk) continue;
    let decoded = chunk;
    try {
      decoded = inflateSync(Buffer.from(chunk, "latin1")).toString("utf8");
    } catch {
      // Not compressed with FlateDecode or partial stream; keep raw
    }
    const textMatches = decoded.match(/\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*Tj|\[([\s\S]*?)\]\s*TJ/g);
    if (textMatches) {
      for (const tm of textMatches) {
        const inner = tm.replace(/\(([^()]*)\)/g, "$1 ").replace(/\[|\]|Tj|TJ|\\/g, " ");
        fragments.push(inner);
      }
    }
  }

  return fragments
    .join(" ")
    .replace(/[^\p{L}\p{N}\s.,:;!?'"()\-+/]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function extractUploadedText(
  filename: string,
  mimeType: string,
  base64Content: string,
): string {
  const buf = Buffer.from(base64Content, "base64");
  const lower = filename.toLowerCase();

  if (
    lower.endsWith(".docx") ||
    mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ) {
    const text = extractTextFromDocxBuffer(buf);
    if (!text) throw new Error("Could not extract readable text from DOCX file.");
    return text;
  }

  if (lower.endsWith(".pdf") || mimeType === "application/pdf") {
    const text = extractTextFromPdfBuffer(buf);
    if (!text || text.length < 10) {
      throw new Error(
        "PDF contains scanned images or no selectable text. Please paste text or upload TXT/DOCX.",
      );
    }
    return text;
  }

  if (lower.endsWith(".json") || mimeType.includes("json")) {
    try {
      const parsed = JSON.parse(buf.toString("utf8"));
      return JSON.stringify(parsed, null, 2);
    } catch {
      return buf.toString("utf8");
    }
  }

  return buf.toString("utf8").trim();
}

export async function fetchSafeWebsiteUrlText(rawUrl: string): Promise<string> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error("Invalid website URL.");
  }

  if (!["http:", "https:"].includes(parsed.protocol) || isPrivateIpOrHost(parsed.hostname)) {
    throw new Error("URL host is blocked by security policy.");
  }

  const res = await fetch(parsed.toString(), {
    headers: { "User-Agent": "AI-Operator-Knowledge-Indexer/2.0" },
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch URL (HTTP ${res.status}).`);
  }

  const html = await res.text();
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 30_000);
}

export async function ingestKnowledgeSource(params: {
  userId: string;
  organizationId: string;
  knowledgeBaseId?: string;
  sourceId?: string;
  title: string;
  sourceType: KnowledgeSourceRecord["source_type"];
  rawContent: string;
  sourceUrl?: string | null;
  storageFile?: { filename: string; mimeType: string; base64: string } | null;
}): Promise<KnowledgeSourceRecord> {
  await assertOrgAccess(params.userId, params.organizationId, "manager");
  const admin = getRawAdminSupabase()!;

  let kbId = params.knowledgeBaseId;
  if (!kbId) {
    const { data: defKb } = await admin
      .from("knowledge_bases")
      .select("id")
      .eq("organization_id", params.organizationId)
      .order("is_default", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (defKb?.id) {
      kbId = defKb.id as string;
    } else {
      const { data: newKb } = await admin
        .from("knowledge_bases")
        .insert({
          organization_id: params.organizationId,
          name: "Asosiy bilimlar bazasi",
          is_default: true,
        })
        .select("id")
        .single();
      kbId = newKb?.id as string;
    }
  }

  let storagePath: string | null = null;
  if (params.storageFile) {
    const cleanFile = params.storageFile.filename.replace(/[^a-zA-Z0-9._-]/g, "_");
    const objectPath = `${params.organizationId}/${Date.now()}-${cleanFile}`;
    const bytes = Buffer.from(params.storageFile.base64, "base64");
    const { error: uploadErr } = await admin.storage
      .from("knowledge-docs")
      .upload(objectPath, bytes, { contentType: params.storageFile.mimeType, upsert: false });
    if (!uploadErr) {
      storagePath = objectPath;
    }
  }

  const content = params.rawContent.trim().slice(0, 50_000);
  const chunks = chunkKnowledgeText(content);

  let savedSource: KnowledgeSourceRecord;
  if (params.sourceId) {
    const { data: existing } = await admin
      .from("knowledge_sources")
      .select("version")
      .eq("id", params.sourceId)
      .eq("organization_id", params.organizationId)
      .single();

    const nextVersion = Number(existing?.version ?? 1) + 1;
    const { data, error } = await admin
      .from("knowledge_sources")
      .update({
        title: params.title.trim(),
        source_type: params.sourceType,
        raw_content: content,
        source_url: params.sourceUrl ?? null,
        ...(storagePath ? { storage_path: storagePath } : {}),
        version: nextVersion,
        chunk_count: chunks.length,
        embedding_status: "pending",
      })
      .eq("id", params.sourceId)
      .eq("organization_id", params.organizationId)
      .select("*")
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to update source.");
    savedSource = data as KnowledgeSourceRecord;
  } else {
    const { data, error } = await admin
      .from("knowledge_sources")
      .insert({
        organization_id: params.organizationId,
        knowledge_base_id: kbId,
        title: params.title.trim(),
        source_type: params.sourceType,
        raw_content: content,
        source_url: params.sourceUrl ?? null,
        storage_path: storagePath,
        chunk_count: chunks.length,
        embedding_status: "pending",
        created_by: params.userId,
      })
      .select("*")
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to create knowledge source.");
    savedSource = data as KnowledgeSourceRecord;
  }

  await reindexKnowledgeSourceChunks(params.organizationId, savedSource.id, kbId, content);

  const { data: refreshed } = await admin
    .from("knowledge_sources")
    .select("*")
    .eq("id", savedSource.id)
    .single();

  await writeAuditLog({
    organizationId: params.organizationId,
    actorUserId: params.userId,
    action: params.sourceId ? "knowledge_source.updated" : "knowledge_source.created",
    resourceType: "knowledge_source",
    resourceId: savedSource.id,
    details: { title: savedSource.title, chunks: chunks.length },
  });

  return (refreshed as KnowledgeSourceRecord) ?? savedSource;
}

export async function reindexKnowledgeSourceChunks(
  organizationId: string,
  sourceId: string,
  knowledgeBaseId: string,
  rawContent: string,
): Promise<{ chunkCount: number; embedded: boolean }> {
  const admin = getRawAdminSupabase()!;
  const chunks = chunkKnowledgeText(rawContent);
  await admin.from("knowledge_chunks").delete().eq("source_id", sourceId);

  if (chunks.length === 0) {
    await admin
      .from("knowledge_sources")
      .update({ chunk_count: 0, embedding_status: "indexed", error_message: null })
      .eq("id", sourceId);
    return { chunkCount: 0, embedded: true };
  }

  const vectors = await computeTextEmbeddings(chunks);
  const rows = chunks.map((chunkText, idx) => ({
    organization_id: organizationId,
    knowledge_base_id: knowledgeBaseId,
    source_id: sourceId,
    chunk_index: idx,
    content: chunkText,
    token_estimate: Math.ceil(chunkText.length / 4),
    embedding: vectors?.[idx] ? `[${vectors[idx]!.join(",")}]` : null,
  }));

  const { error } = await admin.from("knowledge_chunks").insert(rows);
  await admin
    .from("knowledge_sources")
    .update({
      chunk_count: chunks.length,
      embedding_status: error ? "failed" : vectors ? "indexed" : "pending",
      error_message: error?.message ?? (vectors ? null : "Embeddings pending Gemini key."),
    })
    .eq("id", sourceId);

  return { chunkCount: chunks.length, embedded: Boolean(vectors && !error) };
}

export async function semanticSearchKnowledge(params: {
  organizationId: string;
  query: string;
  knowledgeBaseIds?: string[] | null;
  limit?: number;
}): Promise<KnowledgeSearchHit[]> {
  const admin = getRawAdminSupabase();
  if (!admin || !params.query.trim()) return [];

  const limit = Math.min(12, Math.max(1, params.limit ?? 5));
  const vectors = await computeTextEmbeddings([params.query.trim()]);

  if (vectors?.[0]) {
    const { data, error } = await admin.rpc("match_knowledge_chunks", {
      p_organization_id: params.organizationId,
      p_query_embedding: `[${vectors[0].join(",")}]`,
      p_match_count: limit,
      p_knowledge_base_ids:
        params.knowledgeBaseIds && params.knowledgeBaseIds.length > 0
          ? params.knowledgeBaseIds
          : null,
    });

    if (!error && Array.isArray(data) && data.length > 0) {
      return data.map((row) => ({
        id: row.id as string,
        source_id: row.source_id as string,
        knowledge_base_id: row.knowledge_base_id as string,
        source_title: (row.source_title as string) || "Document",
        content: row.content as string,
        similarity: Number(row.similarity ?? 0),
      }));
    }
  }

  // Fallback keyword search across chunks/sources when embeddings aren't generated yet
  const terms = params.query
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length >= 2)
    .slice(0, 5);

  const { data: sources } = await admin
    .from("knowledge_sources")
    .select("id, knowledge_base_id, title, raw_content")
    .eq("organization_id", params.organizationId)
    .limit(50);

  const allowedKb =
    params.knowledgeBaseIds && params.knowledgeBaseIds.length > 0
      ? new Set(params.knowledgeBaseIds)
      : null;

  const hits: KnowledgeSearchHit[] = [];
  for (const s of sources ?? []) {
    if (allowedKb && !allowedKb.has(s.knowledge_base_id as string)) continue;
    const hay = `${s.title} ${s.raw_content}`.toLowerCase();
    const score = terms.reduce((acc, term) => (hay.includes(term) ? acc + 0.15 : acc), 0.25);
    hits.push({
      id: s.id as string,
      source_id: s.id as string,
      knowledge_base_id: s.knowledge_base_id as string,
      source_title: s.title as string,
      content: String(s.raw_content).slice(0, 750),
      similarity: Math.min(0.95, score),
    });
  }

  return hits.sort((a, b) => b.similarity - a.similarity).slice(0, limit);
}
