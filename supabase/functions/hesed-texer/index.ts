import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SECRET_KEYS = (() => { try { return JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}"); } catch { return {}; } })();
const ADMIN_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || SECRET_KEYS.default || "";
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") || "";
const RENDER_TOKEN = Deno.env.get("AURORA_LUALATEX_RENDER_TOKEN") || "";
const GITHUB_TOKEN = Deno.env.get("GITHUB_WORKFLOW_DISPATCH_TOKEN") || "";
const R2_WORKER_URL = "https://hesed-archives-r2.oualikevin9.workers.dev";
const admin = createClient(SUPABASE_URL, ADMIN_KEY, { auth: { autoRefreshToken: false, persistSession: false } });

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-hesed-texer-token",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Max-Age": "86400",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
});
const cleanName = (value: unknown) => {
  const name = String(value || "document.tex").split(/[\\/]/).pop() || "document.tex";
  return name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 150) || "document.tex";
};
const r2Url = (key: string) => R2_WORKER_URL + "/" + key.split("/").map(encodeURIComponent).join("/");

async function userAdmin(req: Request) {
  const auth = req.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) throw new Response(JSON.stringify({ error: "Authentification requise." }), { status: 401, headers: { ...CORS, "Content-Type": "application/json" } });
  const token = auth.slice(7).trim();
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) throw new Response(JSON.stringify({ error: "Session Hesed invalide." }), { status: 401, headers: { ...CORS, "Content-Type": "application/json" } });
  const { data: profile, error: profileError } = await admin.from("Profils").select("role,banni").eq("id", data.user.id).maybeSingle();
  if (profileError || !profile || profile.banni === true || !/^(admin|administrateur)$/i.test(String(profile.role || ""))) {
    throw new Response(JSON.stringify({ error: "Accès réservé à l’administration Hesed." }), { status: 403, headers: { ...CORS, "Content-Type": "application/json" } });
  }
  return data.user;
}
function requireRunner(req: Request) {
  const token = req.headers.get("x-hesed-texer-token") || "";
  if (!RENDER_TOKEN || token !== RENDER_TOKEN) throw new Response(JSON.stringify({ error: "Authentification du moteur invalide." }), { status: 401, headers: { ...CORS, "Content-Type": "application/json" } });
}
async function r2(method: string, key: string, body?: BodyInit, contentType = "application/octet-stream") {
  if (!ADMIN_KEY || !ANON_KEY) throw new Error("Configuration serveur R2 indisponible.");
  const headers: Record<string, string> = { Authorization: "Bearer " + ADMIN_KEY, apikey: ANON_KEY };
  if (body !== undefined) headers["Content-Type"] = contentType;
  return await fetch(r2Url(key), { method, headers, ...(body !== undefined ? { body } : {}) });
}
async function dispatch(jobId: string) {
  if (!GITHUB_TOKEN.trim()) return { ok: false, reason: "secret_not_configured" };
  try {
    const response = await fetch("https://api.github.com/repos/ouali-nat/Hesed-Archives/actions/workflows/hesed-texer-compile.yml/dispatches", {
      method: "POST",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: "Bearer " + GITHUB_TOKEN.trim(),
        "Content-Type": "application/json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "Hesed-Archives-TeXeR",
      },
      body: JSON.stringify({ ref: "main", inputs: { job_id: jobId } }),
    });
    return { ok: response.status === 204, status: response.status };
  } catch {
    return { ok: false, reason: "network_error" };
  }
}
function jobKey(userId: string, jobId: string, filename: string) {
  return "perso_" + userId + "_texer/" + jobId + "/" + filename;
}
async function getJob(jobId: string, userId: string) {
  const { data, error } = await admin.from("hesed_tex_jobs").select("*").eq("id", jobId).eq("user_id", userId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Travail introuvable.");
  return data;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const url = new URL(req.url);
  const action = url.searchParams.get("action") || "";

  try {
    if (req.method === "GET" && action === "list") {
      const user = await userAdmin(req);
      const { data, error } = await admin.from("hesed_tex_jobs")
        .select("id,original_filename,status,engine,error_summary,created_at,updated_at,started_at,finished_at,pdf_key,log_key")
        .eq("user_id", user.id).order("created_at", { ascending: false }).limit(30);
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true, jobs: data || [] });
    }

    if (req.method === "GET" && (action === "download" || action === "log")) {
      const user = await userAdmin(req);
      const jobId = url.searchParams.get("job_id") || "";
      if (!/^[0-9a-f-]{36}$/i.test(jobId)) return json({ error: "Identifiant invalide." }, 400);
      const job = await getJob(jobId, user.id);
      const key = action === "download" ? job.pdf_key : job.log_key;
      if (!key) return json({ error: action === "download" ? "PDF non disponible." : "Journal non disponible." }, 404);
      if (!String(key).startsWith("perso_" + user.id + "_texer/" + job.id + "/")) return json({ error: "Chemin privé invalide." }, 403);
      const file = await r2("GET", key);
      if (!file.ok) return json({ error: "Fichier privé introuvable dans R2." }, 404);
      const bytes = await file.arrayBuffer();
      if (action === "log") return new Response(bytes, { status: 200, headers: { ...CORS, "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
      const filename = cleanName(String(job.original_filename || "document.tex").replace(/\.tex$/i, ".pdf"));
      return new Response(bytes, { status: 200, headers: { ...CORS, "Content-Type": "application/pdf", "Content-Disposition": "attachment; filename=\"" + filename + "\"", "Cache-Control": "private, no-store" } });
    }

    if (req.method === "POST" && action === "submit") {
      const user = await userAdmin(req);
      let body: any;
      try { body = await req.json(); } catch { return json({ error: "Données d’envoi invalides." }, 400); }
      const filename = cleanName(body?.filename);
      const source = typeof body?.source === "string" ? body.source : "";
      const bytes = new TextEncoder().encode(source);
      if (!/\.tex$/i.test(filename)) return json({ error: "Seuls les fichiers .tex sont acceptés." }, 415);
      if (!source.trim() || bytes.byteLength > 2 * 1024 * 1024) return json({ error: "Le fichier est vide ou dépasse la limite de 2 Mo." }, 413);
      if (source.includes("\u0000")) return json({ error: "Le fichier contient un caractère non valide." }, 400);

      const id = crypto.randomUUID();
      const sourceKey = jobKey(user.id, id, "source.tex");
      const { error: insertError } = await admin.from("hesed_tex_jobs").insert({
        id, user_id: user.id, original_filename: filename, source_key: sourceKey, status: "queued", engine: "XeLaTeX",
      });
      if (insertError) return json({ error: "Impossible d’enregistrer le travail : " + insertError.message }, 500);

      const uploaded = await r2("PUT", sourceKey, bytes, "application/x-tex; charset=utf-8");
      if (!uploaded.ok) {
        const message = "Enregistrement de la source dans le stockage privé impossible (R2 HTTP " + uploaded.status + ").";
        await admin.from("hesed_tex_jobs").update({ status: "failed", error_summary: message, finished_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", id);
        return json({ error: message }, 502);
      }

      const wake = await dispatch(id);
      if (!wake.ok) {
        const message = wake.reason === "secret_not_configured"
          ? "Le jeton de déclenchement GitHub n’est pas configuré côté serveur."
          : "GitHub n’a pas accepté le lancement de la compilation (HTTP " + String(wake.status || "réseau") + ").";
        await admin.from("hesed_tex_jobs").update({ status: "dispatch_failed", error_summary: message, updated_at: new Date().toISOString() }).eq("id", id);
        return json({ ok: false, job_id: id, status: "dispatch_failed", error: message }, 502);
      }
      return json({ ok: true, job_id: id, filename, status: "queued", engine: "XeLaTeX" }, 202);
    }

    if (req.method === "POST" && action === "dispatch") {
      const user = await userAdmin(req);
      let body: any;
      try { body = await req.json(); } catch { return json({ error: "Requête invalide." }, 400); }
      const id = String(body?.job_id || "");
      if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: "Identifiant invalide." }, 400);
      const job = await getJob(id, user.id);
      if (!["dispatch_failed", "failed"].includes(String(job.status))) return json({ error: "Ce travail ne peut pas être relancé depuis son état actuel." }, 409);
      const { error } = await admin.from("hesed_tex_jobs").update({
        status: "queued", error_summary: null, finished_at: null, started_at: null, updated_at: new Date().toISOString(),
      }).eq("id", id).eq("user_id", user.id);
      if (error) return json({ error: error.message }, 500);
      const wake = await dispatch(id);
      if (!wake.ok) {
        const message = wake.reason === "secret_not_configured" ? "Le jeton de déclenchement GitHub n’est pas configuré côté serveur." : "GitHub n’a pas accepté le nouveau lancement.";
        await admin.from("hesed_tex_jobs").update({ status: "dispatch_failed", error_summary: message, updated_at: new Date().toISOString() }).eq("id", id);
        return json({ error: message }, 502);
      }
      return json({ ok: true, job_id: id, status: "queued" }, 202);
    }

    if (req.method === "POST" && action === "claim") {
      requireRunner(req);
      let body: any;
      try { body = await req.json(); } catch { return json({ error: "Requête invalide." }, 400); }
      const id = String(body?.job_id || "");
      if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: "Identifiant invalide." }, 400);
      const { data: queued, error: claimError } = await admin.from("hesed_tex_jobs")
        .update({ status: "compiling", started_at: new Date().toISOString(), updated_at: new Date().toISOString(), error_summary: null })
        .eq("id", id).eq("status", "queued")
        .select("id,user_id,source_key,original_filename").maybeSingle();
      if (claimError) return json({ error: claimError.message }, 500);
      if (!queued) return json({ error: "Travail déjà pris en charge ou indisponible." }, 409);
      if (!String(queued.source_key).startsWith("perso_" + queued.user_id + "_texer/" + queued.id + "/")) return json({ error: "Chemin source privé invalide." }, 403);
      const file = await r2("GET", queued.source_key);
      if (!file.ok) {
        await admin.from("hesed_tex_jobs").update({ status: "failed", error_summary: "Source absente du stockage privé R2.", finished_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", id);
        return json({ error: "Source absente du stockage privé R2." }, 404);
      }
      const source = await file.text();
      if (!source.trim() || new TextEncoder().encode(source).byteLength > 2 * 1024 * 1024) {
        await admin.from("hesed_tex_jobs").update({ status: "failed", error_summary: "Source LaTeX vide ou trop volumineuse.", finished_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", id);
        return json({ error: "Source LaTeX vide ou trop volumineuse." }, 400);
      }
      return json({ ok: true, job_id: id, filename: queued.original_filename, source });
    }

    if (req.method === "POST" && action === "complete") {
      requireRunner(req);
      const id = url.searchParams.get("job_id") || "";
      if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: "Identifiant invalide." }, 400);
      const { data: job, error } = await admin.from("hesed_tex_jobs").select("id,user_id,status").eq("id", id).maybeSingle();
      if (error) return json({ error: error.message }, 500);
      if (!job || job.status !== "compiling") return json({ error: "Travail introuvable ou non actif." }, 409);
      const contentType = req.headers.get("Content-Type") || "";
      if (!contentType.toLowerCase().startsWith("application/pdf")) return json({ error: "Un PDF est attendu." }, 415);
      const bytes = new Uint8Array(await req.arrayBuffer());
      if (bytes.length < 5 || bytes.length > 25 * 1024 * 1024 || new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-") return json({ error: "PDF invalide ou trop volumineux." }, 400);
      const pdfKey = jobKey(job.user_id, id, "compiled.pdf");
      const uploaded = await r2("PUT", pdfKey, bytes, "application/pdf");
      if (!uploaded.ok) return json({ error: "Écriture du PDF dans le stockage privé R2 impossible." }, 502);
      const now = new Date().toISOString();
      const { error: updateError } = await admin.from("hesed_tex_jobs").update({
        status: "completed", pdf_key: pdfKey, error_summary: null, finished_at: now, updated_at: now, engine: "XeLaTeX",
      }).eq("id", id);
      if (updateError) return json({ error: updateError.message }, 500);
      return json({ ok: true, job_id: id, status: "completed", bytes: bytes.length });
    }

    if (req.method === "POST" && action === "fail") {
      requireRunner(req);
      const id = url.searchParams.get("job_id") || "";
      if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: "Identifiant invalide." }, 400);
      let body: any;
      try { body = await req.json(); } catch { return json({ error: "Journal de compilation invalide." }, 400); }
      const { data: job, error } = await admin.from("hesed_tex_jobs").select("id,user_id,status").eq("id", id).maybeSingle();
      if (error) return json({ error: error.message }, 500);
      if (!job || !["compiling", "queued"].includes(String(job.status))) return json({ error: "Travail introuvable ou non actif." }, 409);
      const log = typeof body?.log === "string" ? body.log.slice(-180000) : "";
      const logKey = jobKey(job.user_id, id, "compile.log");
      if (log) {
        const uploaded = await r2("PUT", logKey, new TextEncoder().encode(log), "text/plain; charset=utf-8");
        if (!uploaded.ok) return json({ error: "Impossible de conserver le journal privé." }, 502);
      }
      const now = new Date().toISOString();
      const summary = String(body?.error_summary || "La compilation XeLaTeX a échoué.").slice(0, 500);
      const { error: updateError } = await admin.from("hesed_tex_jobs").update({
        status: "failed", log_key: log ? logKey : null, error_summary: summary, finished_at: now, updated_at: now,
      }).eq("id", id);
      if (updateError) return json({ error: updateError.message }, 500);
      return json({ ok: true, job_id: id, status: "failed" });
    }

    return json({ error: "Action inconnue ou méthode non autorisée." }, 405);
  } catch (error) {
    if (error instanceof Response) return error;
    console.error("[hesed-texer]", error);
    return json({ error: error instanceof Error ? error.message : "Erreur interne." }, 500);
  }
});
