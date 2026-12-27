import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, idempotency-key",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "86400",
};

function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function env(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error("MISSING_" + name);
  return value.replace(/\/+$/, "");
}

async function supabaseRequest(path: string, key: string, method = "GET", body?: unknown) {
  const response = await fetch(env("SUPABASE_URL") + "/rest/v1/" + path, {
    method,
    headers: {
      apikey: key,
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
      Accept: "application/json",
      ...(method === "POST" ? { Prefer: "return=representation" } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
  return { response, data };
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);

  try {
    const authorization = request.headers.get("Authorization") || "";
    if (!/^Bearer\s+\S+/i.test(authorization)) return json({ error: "AUTH_REQUIRED" }, 401);

    const baseUrl = env("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
    const serviceKey = env("SUPABASE_SERVICE_ROLE_KEY");

    const authResponse = await fetch(baseUrl + "/auth/v1/user", {
      headers: { apikey: anonKey, Authorization: authorization },
      cache: "no-store",
    });
    if (!authResponse.ok) return json({ error: "INVALID_SESSION" }, 401);
    const user = await authResponse.json();
    if (!user?.id) return json({ error: "INVALID_SESSION" }, 401);

    let body: Record<string, unknown>;
    try { body = await request.json(); } catch { return json({ error: "INVALID_JSON" }, 400); }

    const offerCode = String(body.offer_code || "").trim();
    const idempotencyKey = String(request.headers.get("Idempotency-Key") || body.idempotency_key || "").trim();
    if (!/^[a-z0-9][a-z0-9-]{1,79}$/i.test(offerCode)) return json({ error: "INVALID_OFFER_CODE" }, 400);
    if (idempotencyKey.length < 12 || idempotencyKey.length > 128) return json({ error: "INVALID_IDEMPOTENCY_KEY" }, 400);

    const existingByKeyPath = "hesed_store_orders?select=id,status,offer_id,created_at&user_id=eq." +
      encodeURIComponent(user.id) + "&idempotency_key=eq." + encodeURIComponent(idempotencyKey) + "&limit=1";
    const existingByKey = await supabaseRequest(existingByKeyPath, serviceKey);
    if (!existingByKey.response.ok) return json({ error: "ORDER_LOOKUP_FAILED" }, 502);
    if (Array.isArray(existingByKey.data) && existingByKey.data[0]) {
      return json({ order: existingByKey.data[0], reused: true });
    }

    const offerPath = "hesed_store_offers?select=id,code,category,name,description,price_minor,currency,billing_interval,duration_days,storage_bytes,download_credits,ad_position,entitlements,is_active,validation_status&code=eq." +
      encodeURIComponent(offerCode) + "&limit=1";
    const offerResult = await supabaseRequest(offerPath, serviceKey);
    if (!offerResult.response.ok) return json({ error: "OFFER_LOOKUP_FAILED" }, 502);
    const offer = Array.isArray(offerResult.data) ? offerResult.data[0] : null;
    if (!offer || offer.validation_status === "rejected") return json({ error: "OFFER_NOT_FOUND" }, 404);

    const existingDraftPath = "hesed_store_orders?select=id,status,offer_id,created_at&user_id=eq." +
      encodeURIComponent(user.id) + "&offer_id=eq." + encodeURIComponent(offer.id) + "&status=eq.draft&limit=1";
    const existingDraft = await supabaseRequest(existingDraftPath, serviceKey);
    if (!existingDraft.response.ok) return json({ error: "ORDER_LOOKUP_FAILED" }, 502);
    if (Array.isArray(existingDraft.data) && existingDraft.data[0]) {
      return json({ order: existingDraft.data[0], reused: true });
    }

    const finalPrice = offer.validation_status === "validated" && offer.is_active === true
      ? offer.price_minor
      : null;
    const snapshot = {
      code: offer.code,
      category: offer.category,
      name: offer.name,
      description: offer.description,
      price_minor: finalPrice,
      currency: offer.currency,
      billing_interval: offer.billing_interval,
      duration_days: offer.duration_days,
      storage_bytes: offer.storage_bytes,
      download_credits: offer.download_credits,
      ad_position: offer.ad_position,
      entitlements: offer.entitlements || {},
      validation_status: offer.validation_status,
      is_active: offer.is_active,
      price_status: finalPrice === null ? "pending_validation" : "validated",
    };

    const inserted = await supabaseRequest("hesed_store_orders", serviceKey, "POST", {
      user_id: user.id,
      offer_id: offer.id,
      offer_snapshot: snapshot,
      amount_minor: finalPrice,
      currency: offer.currency || "XOF",
      status: "draft",
      idempotency_key: idempotencyKey,
    });

    if (!inserted.response.ok) {
      const retry = await supabaseRequest(existingDraftPath, serviceKey);
      if (retry.response.ok && Array.isArray(retry.data) && retry.data[0]) {
        return json({ order: retry.data[0], reused: true });
      }
      return json({ error: "ORDER_DRAFT_CREATE_FAILED" }, 502);
    }

    const created = Array.isArray(inserted.data) ? inserted.data[0] : null;
    if (!created?.id) return json({ error: "ORDER_DRAFT_CREATE_FAILED" }, 502);
    return json({
      order: { id: created.id, status: created.status, offer_id: created.offer_id, created_at: created.created_at },
      reused: false,
    }, 201);
  } catch (error) {
    const message = error instanceof Error ? error.message : "INTERNAL_ERROR";
    return json({ error: message.startsWith("MISSING_") ? message : "INTERNAL_ERROR" }, 500);
  }
});
