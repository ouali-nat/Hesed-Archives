import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, idempotency-key",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};
const PUBLIC_R2_HOST = "pub-0433751d08eb49fcafb7355ef0bf42ab.r2.dev";
function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: CORS });
}
function env(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error("CONFIGURATION_MANQUANTE:" + name);
  return value.replace(/\/+$/, "");
}
async function authUser(request: Request) {
  const authorization = request.headers.get("Authorization") || "";
  if (!authorization.startsWith("Bearer ")) return null;
  const response = await fetch(env("SUPABASE_URL") + "/auth/v1/user", {
    headers: { apikey: env("SUPABASE_ANON_KEY"), Authorization: authorization },
    cache: "no-store",
  });
  return response.ok ? await response.json() : null;
}
async function adminFetch(path: string, init: RequestInit = {}) {
  const service = env("SUPABASE_SERVICE_ROLE_KEY");
  const response = await fetch(env("SUPABASE_URL") + "/rest/v1/" + path, {
    ...init,
    headers: { apikey: service, Authorization: "Bearer " + service, Accept: "application/json", ...(init.headers || {}) },
    cache: "no-store",
  });
  const text = await response.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
  return { response, data, text };
}
Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (request.method !== "POST") return reply(405, { ok: false, error: "METHOD_NOT_ALLOWED" });
  try {
    const user = await authUser(request);
    if (!user?.id) return reply(401, { ok: false, error: "AUTH_REQUIRED" });
    const body = await request.json().catch(() => ({}));
    const entitlementId = String(body?.entitlement_id || "");
    const position = String(body?.position || "");
    const title = String(body?.title || "").trim().slice(0, 100);
    const imageUrl = String(body?.image_url || "");
    const targetUrl = String(body?.target_url || "");
    const description = String(body?.description || "").trim().slice(0, 500);
    if (!/^[0-9a-f-]{36}$/i.test(entitlementId)) return reply(400, { ok: false, error: "INVALID_ENTITLEMENT_ID" });
    if (!["top","bottom"].includes(position)) return reply(400, { ok: false, error: "INVALID_AD_POSITION" });
    if (title.length < 3) return reply(400, { ok: false, error: "INVALID_TITLE" });
    let image: URL, target: URL;
    try { image = new URL(imageUrl); target = new URL(targetUrl); }
    catch { return reply(400, { ok: false, error: "INVALID_URL" }); }
    if (image.protocol !== "https:" || image.hostname !== PUBLIC_R2_HOST ||
        !image.pathname.startsWith("/hesed_ad_" + user.id + "_")) {
      return reply(400, { ok: false, error: "IMAGE_MUST_BE_UPLOADED_TO_OWN_HESSED_AD_PATH" });
    }
    if (target.protocol !== "https:") return reply(400, { ok: false, error: "TARGET_URL_MUST_USE_HTTPS" });

    const entitlements = await adminFetch(
      "hesed_user_entitlements?select=id,user_id,entitlement_type,status,valid_from,valid_until,metadata&user_id=eq." +
      encodeURIComponent(user.id) + "&id=eq." + encodeURIComponent(entitlementId) + "&limit=1"
    );
    if (!entitlements.response.ok) return reply(502, { ok: false, error: "ENTITLEMENT_LOOKUP_FAILED" });
    const entitlement = Array.isArray(entitlements.data) ? entitlements.data[0] : null;
    const now = Date.now();
    if (!entitlement || entitlement.entitlement_type !== "ad_slot" || entitlement.status !== "active" ||
        (entitlement.valid_from && Date.parse(entitlement.valid_from) > now) ||
        (entitlement.valid_until && Date.parse(entitlement.valid_until) <= now) ||
        entitlement.metadata?.ad_position !== position) {
      return reply(403, { ok: false, error: "AD_ENTITLEMENT_NOT_AVAILABLE" });
    }

    const inserted = await adminFetch("hesed_ad_campaigns", {
      method: "POST",
      headers: { "Content-Type": "application/json", Prefer: "return=representation" },
      body: JSON.stringify({
        owner_id: user.id,
        entitlement_id: entitlementId,
        position,
        title,
        image_url: image.href,
        target_url: target.href,
        description: description || null,
        status: "submitted",
      }),
    });
    if (!inserted.response.ok) return reply(502, { ok: false, error: "AD_CAMPAIGN_CREATE_FAILED" });
    const campaign = Array.isArray(inserted.data) ? inserted.data[0] : null;
    if (!campaign?.id) return reply(502, { ok: false, error: "AD_CAMPAIGN_CREATE_FAILED" });
    return reply(201, { ok: true, campaign });
  } catch (error) {
    const message = String((error as Error)?.message || error);
    if (message.startsWith("CONFIGURATION_MANQUANTE:")) {
      return reply(503, { ok: false, error: "SERVER_CONFIGURATION_MISSING", detail: message.split(":")[1] });
    }
    console.error("[hesed-ad-campaign-submit]", message);
    return reply(500, { ok: false, error: "AD_CAMPAIGN_SUBMIT_FAILED" });
  }
});
