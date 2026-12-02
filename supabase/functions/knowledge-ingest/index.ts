import {
  corsHeaders,
  getServiceSupabase,
  jsonResponse,
  verifyUserOrgRole,
} from "../_shared/supabase.ts";

function chunkText(text: string, maxChars = 900, overlap = 120): string[] {
  const clean = text.replace(/\r\n/g, "\n").trim();
  if (!clean) return [];
  if (clean.length <= maxChars) return [clean];
  const chunks: string[] = [];
  let start = 0;
  while (start < clean.length) {
    let end = Math.min(clean.length, start + maxChars);
    if (end < clean.length) {
      const nl = clean.lastIndexOf("\n", end);
      const sp = clean.lastIndexOf(" ", end);
      if (nl > start + 250) end = nl;
      else if (sp > start + 250) end = sp;
    }
    chunks.push(clean.slice(start, end).trim());
    if (end >= clean.length) break;
    start = Math.max(0, end - overlap);
  }
  return chunks.filter(Boolean);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ ok: false, error: "Method not allowed" }, 405);
  }

  try {
    const body = await req.json();
    const organizationId = String(body.organizationId ?? "");
    const sourceId = String(body.sourceId ?? "");
    if (!organizationId || !sourceId) {
      return jsonResponse({ ok: false, error: "organizationId and sourceId are required" }, 400);
    }

    const auth = await verifyUserOrgRole(req, organizationId, ["owner", "admin", "manager"]);
    if (!auth) {
      return jsonResponse({ ok: false, error: "Forbidden" }, 403);
    }

    const sb = getServiceSupabase();
    const geminiKey = Deno.env.get("GEMINI_API_KEY") ?? "";
    const { data: source } = await sb
      .from("knowledge_sources")
      .select("*")
      .eq("id", sourceId)
      .eq("organization_id", organizationId)
      .single();

    if (!source) {
      return jsonResponse({ ok: false, error: "Knowledge source not found" }, 404);
    }

    const parts = chunkText(source.raw_content || "");
    await sb
      .from("knowledge_chunks")
      .delete()
      .eq("source_id", sourceId)
      .eq("organization_id", organizationId);

    const rows = [];
    for (let i = 0; i < parts.length; i++) {
      const text = parts[i];
      let embedding: number[] | null = null;
      if (geminiKey) {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-2:embedContent?key=${encodeURIComponent(geminiKey)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              content: { parts: [{ text: `${source.title}\n${text}` }] },
              outputDimensionality: 1536,
            }),
          },
        );
        if (res.ok) {
          const j = await res.json();
          if (Array.isArray(j?.embedding?.values)) embedding = j.embedding.values;
        }
      }
      rows.push({
        organization_id: organizationId,
        knowledge_base_id: source.knowledge_base_id,
        source_id: sourceId,
        chunk_index: i,
        title: source.title,
        content: text,
        token_count: Math.max(1, Math.ceil(text.length / 4)),
        embedding,
      });
    }

    if (rows.length > 0) {
      await sb.from("knowledge_chunks").insert(rows);
    }

    await sb
      .from("knowledge_sources")
      .update({ status: "ready", chunk_count: rows.length, error_message: null })
      .eq("id", sourceId);

    return jsonResponse({ ok: true, chunksIndexed: rows.length });
  } catch (err) {
    return jsonResponse(
      { ok: false, error: err instanceof Error ? err.message : "Ingestion failed" },
      500,
    );
  }
});
