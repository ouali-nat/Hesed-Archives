import { withSupabase } from "npm:@supabase/server@^1";
import * as pdfjsLib from "npm:pdfjs-dist@4.9.155/legacy/build/pdf.mjs";

const MAX_PDF_BYTES = 25 * 1024 * 1024;
const CHUNK_SIZE = 1800;
const CHUNK_OVERLAP = 250;

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Content-Type": "application/json; charset=utf-8",
  };
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: corsHeaders() });
}

function normalizeText(value: string) {
  return value.replace(/\u0000/g, " ").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

function makeChunks(text: string) {
  const clean = normalizeText(text);
  if (!clean) return [] as { contenu: string; chunk_index: number }[];
  const result: { contenu: string; chunk_index: number }[] = [];
  let start = 0;
  let index = 0;
  while (start < clean.length) {
    let end = Math.min(clean.length, start + CHUNK_SIZE);
    if (end < clean.length) {
      const boundary = Math.max(clean.lastIndexOf(". ", end), clean.lastIndexOf("\n", end), clean.lastIndexOf(" ", end - 1));
      if (boundary > start + 700) end = boundary + (clean[boundary] === "." ? 1 : 0);
    }
    const contenu = clean.slice(start, end).trim();
    if (contenu.length >= 80) result.push({ contenu, chunk_index: index++ });
    if (end >= clean.length) break;
    start = Math.max(end - CHUNK_OVERLAP, start + 1);
  }
  return result;
}

export default {
  fetch: withSupabase({ auth: "user" }, async (req, ctx) => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders() });
    if (req.method !== "POST") return json({ error: "Méthode non autorisée." }, 405);

    const { data: canIndex, error: permissionError } = await ctx.supabase.rpc(
      "has_admin_permission",
      { p_permission: "documents" },
    );
    if (permissionError) {
      return json({ error: "Vérification des droits impossible." }, 500);
    }
    if (canIndex !== true) {
      return json({ error: "Permission administrateur requise." }, 403);
    }

    let body: { documentId?: number };
    try {
      body = await req.json();
    } catch {
      return json({ error: "Requête invalide." }, 400);
    }

    const documentId = Number(body.documentId);
    if (!Number.isInteger(documentId) || documentId <= 0) {
      return json({ error: "documentId invalide." }, 400);
    }

    const { data: document, error: documentError } = await ctx.supabase
      .from("Document")
      .select('id, "Titre", "Fichier_url", "Publie"')
      .eq("id", documentId)
      .eq("Publie", true)
      .maybeSingle();

    if (documentError) return json({ error: "Impossible de lire le document.", detail: documentError.message }, 500);
    if (!document) return json({ error: "Document introuvable ou non publié." }, 404);
    if (!document.Fichier_url || !/^https:\/\//i.test(document.Fichier_url)) {
      return json({ error: "Le document ne possède pas d'URL PDF HTTPS valide." }, 422);
    }

    let fileUrl: URL;
    try {
      fileUrl = new URL(document.Fichier_url);
    } catch {
      return json({ error: "URL PDF invalide." }, 422);
    }
    const allowedHosts = new Set([
      "pub-0433751d08eb49fcafb7355ef0bf42ab.r2.dev",
    ]);
    if (fileUrl.protocol !== "https:" || !allowedHosts.has(fileUrl.hostname.toLowerCase())) {
      return json({ error: "Source PDF non autorisée." }, 422);
    }

    try {
      const response = await fetch(fileUrl.toString(), { redirect: "error" });
      if (!response.ok) return json({ error: "Impossible de télécharger le PDF.", status: response.status }, 502);

      const contentLength = Number(response.headers.get("content-length") || 0);
      if (contentLength > MAX_PDF_BYTES) return json({ error: "PDF trop volumineux pour l'indexation automatique (25 Mo maximum)." }, 413);

      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.byteLength > MAX_PDF_BYTES) return json({ error: "PDF trop volumineux pour l'indexation automatique (25 Mo maximum)." }, 413);

      const loadingTask = pdfjsLib.getDocument({ data: bytes, disableWorker: true, useWorkerFetch: false, isEvalSupported: false, verbosity: 0 });
      const pdf = await loadingTask.promise;
      const pageTexts: { page: number; text: string }[] = [];

      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
        const page = await pdf.getPage(pageNumber);
        const content = await page.getTextContent();
        const text = normalizeText(content.items.map((item: any) => typeof item?.str === "string" ? item.str : "").join(" "));
        if (text) pageTexts.push({ page: pageNumber, text });
        page.cleanup();
      }

      const fullText = pageTexts.map((p) => `Page ${p.page}\n${p.text}`).join("\n\n");
      const chunks = makeChunks(fullText);
      if (!chunks.length) {
        return json({ ok: false, indexed: 0, pages: pdf.numPages, requiresOcr: true, message: "Aucun texte exploitable n'a été extrait. Ce PDF semble probablement être numérisé en images et nécessite un OCR." }, 200);
      }

      const session = new Supabase.ai.Session("gte-small");
      const rows = [];
      for (const chunk of chunks) {
        const embedding = await session.run(chunk.contenu, { mean_pool: true, normalize: true });
        rows.push({ document_id: documentId, chunk_index: chunk.chunk_index, contenu: chunk.contenu, embedding: Array.from(embedding as Float32Array) });
      }

      const { error: deleteError } = await ctx.supabase.from("aurore_ia_document_chunks").delete().eq("document_id", documentId);
      if (deleteError) return json({ error: "Impossible de remplacer l'ancien index.", detail: deleteError.message }, 500);

      const { error: insertError } = await ctx.supabase.from("aurore_ia_document_chunks").insert(rows);
      if (insertError) return json({ error: "Impossible d'enregistrer l'index documentaire.", detail: insertError.message }, 500);

      const { error: metaError } = await ctx.supabase.from("aurore_ia_document_index").upsert({ document_id: documentId, titre: document.Titre, contenu: fullText, source_url: document.Fichier_url, indexed_at: new Date().toISOString() });
      if (metaError) console.warn("Document metadata index warning", metaError.message);

      return json({ ok: true, documentId, titre: document.Titre, pages: pdf.numPages, chunks: rows.length, characters: fullText.length, requiresOcr: false });
    } catch (error) {
      console.error("Aurore PDF index error", error);
      return json({ error: "L'indexation du PDF a échoué.", detail: error instanceof Error ? error.message : String(error) }, 502);
    }
  }),
};
