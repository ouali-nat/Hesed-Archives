import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, idempotency-key",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};
const PUBLIC_R2_ORIGIN = "https://pub-0433751d08eb49fcafb7355ef0bf42ab.r2.dev";
const MAX_FILE_BYTES = 100 * 1024 * 1024;
const ALLOWED_TYPES = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp"]);

function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: CORS });
}
function env(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error("CONFIGURATION_MANQUANTE:" + name);
  return value.replace(/\/+$/, "");
}
function safeName(value: unknown): string {
  return String(value || "fichier")
    .normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 90) || "fichier";
}
async function adminFetch(path: string, init: RequestInit = {}) {
  const key = env("SUPABASE_SERVICE_ROLE_KEY");
  const response = await fetch(env("SUPABASE_URL") + "/rest/v1/" + path, {
    ...init,
    headers: {
      apikey: key,
      Authorization: "Bearer " + key,
      Accept: "application/json",
      ...(init.headers || {}),
    },
    cache: "no-store",
  });
  const body = await response.text();
  let data: any = null;
  try { data = body ? JSON.parse(body) : null; } catch { data = { raw: body }; }
  return { response, data, body };
}
async function authenticate(request: Request) {
  const authorization = request.headers.get("Authorization") || "";
  if (!authorization.startsWith("Bearer ")) return null;
  const response = await fetch(env("SUPABASE_URL") + "/auth/v1/user", {
    headers: { apikey: env("SUPABASE_ANON_KEY"), Authorization: authorization },
    cache: "no-store",
  });
  if (!response.ok) return null;
  const user = await response.json();
  return user?.id ? user : null;
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (request.method !== "POST") return reply(405, { error: "METHOD_NOT_ALLOWED" });

  try {
    const user = await authenticate(request);
    if (!user) return reply(401, { error: "AUTH_REQUIRED" });

    let body: Record<string, unknown>;
    try { body = await request.json(); } catch { return reply(400, { error: "INVALID_JSON" }); }

    const caseId = String(body.case_id || "");
    const requestId = String(request.headers.get("Idempotency-Key") || body.request_id || "");
    const title = String(body.title || body.filename || "Document").trim().slice(0, 150);
    const filename = safeName(body.filename);
    const mime = String(body.content_type || "").toLowerCase();
    const size = Number(body.file_size);

    if (!/^[0-9a-f-]{36}$/i.test(caseId)) return reply(400, { error: "INVALID_CASE_ID" });
    if (!/^[0-9a-f-]{36}$/i.test(requestId)) return reply(400, { error: "INVALID_REQUEST_ID" });
    if (!Number.isSafeInteger(size) || size <= 0 || size > MAX_FILE_BYTES) return reply(413, { error: "FILE_SIZE_NOT_ALLOWED" });
    if (!ALLOWED_TYPES.has(mime)) return reply(415, { error: "FILE_TYPE_NOT_ALLOWED" });
    if (!title) return reply(400, { error: "TITLE_REQUIRED" });

    const caseRows = await adminFetch(
      "cases_personnelles?select=id&user_id=eq." + encodeURIComponent(user.id) +
      "&id=eq." + encodeURIComponent(caseId) + "&limit=1"
    );
    if (!caseRows.response.ok) return reply(502, { error: "CASE_LOOKUP_FAILED" });
    if (!Array.isArray(caseRows.data) || !caseRows.data[0]) return reply(404, { error: "CASE_NOT_FOUND" });

    const existing = await adminFetch(
      "documents_personnels_prives?select=id,user_id,case_id,titre,fichier_url,taille_octets,type_fichier,r2_object_key,upload_state,upload_request_id,created_at&user_id=eq." +
      encodeURIComponent(user.id) + "&upload_request_id=eq." + encodeURIComponent(requestId) + "&limit=1"
    );
    if (!existing.response.ok) return reply(502, { error: "RESERVATION_LOOKUP_FAILED" });
    if (Array.isArray(existing.data) && existing.data[0]) {
      const row = existing.data[0];
      if (Number(row.taille_octets) !== size || row.type_fichier !== mime || row.case_id !== caseId) {
        return reply(409, { error: "REQUEST_ID_REUSED_WITH_DIFFERENT_FILE" });
      }
      return reply(200, { reservation: row, reused: true });
    }

    const key = "perso_" + user.id + "_" + crypto.randomUUID().replace(/-/g, "") + "_" + filename;
    const fileUrl = PUBLIC_R2_ORIGIN + "/" + key;
    const inserted = await adminFetch("documents_personnels_prives", {
      method: "POST",
      headers: { "Content-Type": "application/json", Prefer: "return=representation" },
      body: JSON.stringify({
        user_id: user.id,
        case_id: caseId,
        titre: title,
        fichier_url: fileUrl,
        taille_octets: size,
        type_fichier: mime,
        r2_object_key: key,
        upload_request_id: requestId,
        upload_state: "pending",
        upload_expires_at: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
      }),
    });
    if (!inserted.response.ok) {
      if (inserted.body.includes("QUOTA_STOCKAGE_DEPASSE") || inserted.body.includes("P0001")) {
        return reply(409, { error: "QUOTA_STOCKAGE_DEPASSE" });
      }
      if (inserted.response.status === 409) return reply(409, { error: "RESERVATION_CONFLICT" });
      console.error("[hesed-personal-upload-reserve]", inserted.body.slice(0, 500));
      return reply(502, { error: "UPLOAD_RESERVATION_FAILED" });
    }
    const reservation = Array.isArray(inserted.data) ? inserted.data[0] : null;
    if (!reservation?.id) return reply(502, { error: "UPLOAD_RESERVATION_FAILED" });
    return reply(201, { reservation, reused: false });
  } catch (error) {
    const message = error instanceof Error ? error.message : "INTERNAL_ERROR";
    if (message.startsWith("CONFIGURATION_MANQUANTE:")) {
      return reply(503, { error: "SERVER_CONFIGURATION_MISSING", detail: message.split(":")[1] });
    }
    console.error("[hesed-personal-upload-reserve]", message);
    return reply(500, { error: "INTERNAL_ERROR" });
  }
});
