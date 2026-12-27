import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, idempotency-key",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};
const CHECKOUT_HOSTS = new Set(["pay.saspay.me", "checkout.saspay.me"]);
function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: CORS });
}
function env(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error("CONFIGURATION_MANQUANTE:" + name);
  return value.replace(/\/+$/, "");
}
function providerBase(apiKey: string): string {
  if (apiKey.startsWith("sk_live_")) return "https://api.saspay.me/api/v1";
  if (apiKey.startsWith("sk_test_")) return "https://sandbox-api.saspay.me/api/v1";
  throw new Error("SASPAY_API_KEY_ENVIRONMENT_INVALID");
}
function enabled() {
  // The store has an independent release switch. Turning on legacy Hesed Cloud
  // checkout must never silently open purchases in the new catalogue.
  return (Deno.env.get("HESED_STORE_CHECKOUT_ENABLED") || "").trim().toLowerCase() === "true";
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
    headers: {
      apikey: service,
      Authorization: "Bearer " + service,
      Accept: "application/json",
      ...(init.headers || {}),
    },
    cache: "no-store",
  });
  const text = await response.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
  return { response, data, text };
}
function validCheckoutUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && CHECKOUT_HOSTS.has(url.hostname);
  } catch { return false; }
}
Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  try {
    const user = await authUser(request);
    if (!user?.id || !user?.email) return reply(401, { ok: false, error: "AUTH_REQUIRED" });

    const key = Deno.env.get("SASPAY_API_KEY") || "";
    let providerAvailable = false;
    try { providerBase(key); providerAvailable = true; } catch { providerAvailable = false; }
    if (request.method === "GET") {
      const available = providerAvailable && enabled();
      return reply(200, {
        ok: true,
        available,
        reason: available ? null : (!providerAvailable ? "SASPAY_API_KEY_ENVIRONMENT_INVALID" : "CHECKOUT_DISABLED"),
      });
    }
    if (request.method !== "POST") return reply(405, { ok: false, error: "METHOD_NOT_ALLOWED" });
    if (!providerAvailable) return reply(503, { ok: false, error: "SASPAY_NOT_CONFIGURED" });
    if (!enabled()) return reply(503, { ok: false, error: "CHECKOUT_DISABLED" });

    const body = await request.json().catch(() => ({}));
    const orderId = String(body?.order_id || "");
    const idempotencyKey = String(request.headers.get("Idempotency-Key") || body?.idempotency_key || "");
    if (!/^[0-9a-f-]{36}$/i.test(orderId)) return reply(400, { ok: false, error: "INVALID_ORDER_ID" });
    if (!/^[A-Za-z0-9:_-]{12,128}$/.test(idempotencyKey)) return reply(400, { ok: false, error: "INVALID_IDEMPOTENCY_KEY" });

    const previous = await adminFetch(
      "hesed_payment_transactions?select=id,store_order_id,checkout_url,checkout_reference,status&user_id=eq." +
      encodeURIComponent(user.id) + "&idempotency_key=eq." + encodeURIComponent(idempotencyKey) + "&limit=1"
    );
    if (!previous.response.ok) return reply(502, { ok: false, error: "PAYMENT_LOOKUP_FAILED" });
    if (Array.isArray(previous.data) && previous.data[0]) {
      const payment = previous.data[0];
      if (payment.store_order_id !== orderId) return reply(409, { ok: false, error: "IDEMPOTENCY_KEY_ALREADY_USED" });
      if (payment.status === "pending" && payment.checkout_url) {
        return reply(200, { ok: true, payment_id: payment.id, checkout_url: payment.checkout_url, reused: true });
      }
      return reply(409, { ok: false, error: "PAYMENT_ATTEMPT_ALREADY_FINISHED" });
    }

    const orders = await adminFetch(
      "hesed_store_orders?select=id,user_id,offer_id,offer_snapshot,amount_minor,currency,status,payment_transaction_id&user_id=eq." +
      encodeURIComponent(user.id) + "&id=eq." + encodeURIComponent(orderId) + "&limit=1"
    );
    if (!orders.response.ok) return reply(502, { ok: false, error: "ORDER_LOOKUP_FAILED" });
    const order = Array.isArray(orders.data) ? orders.data[0] : null;
    if (!order) return reply(404, { ok: false, error: "ORDER_NOT_FOUND" });
    if (order.status === "fulfilled") return reply(409, { ok: false, error: "ORDER_ALREADY_FULFILLED" });

    const offers = await adminFetch(
      "hesed_store_offers?select=id,code,category,name,description,price_minor,currency,billing_interval,duration_days,storage_bytes,download_credits,ad_position,entitlements,is_active,validation_status&id=eq." +
      encodeURIComponent(order.offer_id) + "&limit=1"
    );
    if (!offers.response.ok) return reply(502, { ok: false, error: "OFFER_LOOKUP_FAILED" });
    const offer = Array.isArray(offers.data) ? offers.data[0] : null;
    if (!offer || offer.is_active !== true || offer.validation_status !== "validated") {
      return reply(409, { ok: false, error: "OFFER_NOT_ACTIVE" });
    }
    const price = Number(offer.price_minor);
    if (!Number.isSafeInteger(price) || price <= 0 || offer.currency !== "XOF"
        || Number(order.amount_minor) !== price || order.currency !== offer.currency
        || order.offer_snapshot?.code !== offer.code) {
      return reply(409, { ok: false, error: "OFFER_PRICE_CHANGED_REFRESH_ORDER" });
    }
    if (offer.category === "advertising" && (!Number.isInteger(Number(offer.duration_days)) || Number(offer.duration_days) <= 0)) {
      return reply(409, { ok: false, error: "AD_DURATION_NOT_CONFIGURED" });
    }
    const hasEntitlement = (Number(offer.storage_bytes) > 0) ||
      (Number(offer.download_credits) > 0) ||
      (offer.ad_position === "top" || offer.ad_position === "bottom");
    if (!hasEntitlement) return reply(409, { ok: false, error: "OFFER_HAS_NO_ENTITLEMENT" });

    const existingPending = await adminFetch(
      "hesed_payment_transactions?select=id,checkout_url,checkout_reference,status&user_id=eq." +
      encodeURIComponent(user.id) + "&store_order_id=eq." + encodeURIComponent(orderId) +
      "&status=eq.pending&order=created_at.desc&limit=1"
    );
    if (!existingPending.response.ok) return reply(502, { ok: false, error: "PAYMENT_LOOKUP_FAILED" });
    if (Array.isArray(existingPending.data) && existingPending.data[0]) {
      const payment = existingPending.data[0];
      if(payment.checkout_url){
        return reply(200, { ok: true, payment_id: payment.id, checkout_url: payment.checkout_url, reused: true });
      }
      return reply(409, {ok:false,error:"CHECKOUT_SESSION_NOT_READY"});
    }

    const paymentId = crypto.randomUUID();
    const created = await adminFetch("hesed_payment_transactions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({
        id: paymentId,
        user_id: user.id,
        subscription_id: null,
        plan_id: null,
        store_order_id: orderId,
        provider: "saspay",
        amount_minor: price,
        currency: offer.currency,
        status: "pending",
        idempotency_key: idempotencyKey,
      }),
    });
    if (!created.response.ok) {
      const raced = await adminFetch(
        "hesed_payment_transactions?select=id,checkout_url,checkout_reference,status&user_id=eq." +
        encodeURIComponent(user.id) + "&store_order_id=eq." + encodeURIComponent(orderId) +
        "&status=in.(pending,processing)&order=created_at.desc&limit=1"
      );
      if (raced.response.ok && Array.isArray(raced.data) && raced.data[0]?.checkout_url) {
        return reply(200, { ok:true, payment_id:raced.data[0].id, checkout_url:raced.data[0].checkout_url, reused:true });
      }
      return reply(409,{ok:false,error:"PAYMENT_ALREADY_IN_PROGRESS"});
    }

    const updatedOrder = await adminFetch("hesed_store_orders?id=eq." + encodeURIComponent(orderId) + "&user_id=eq." + encodeURIComponent(user.id), {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({ status: "pending", payment_transaction_id: paymentId, updated_at: new Date().toISOString() }),
    });
    if (!updatedOrder.response.ok) {
      await adminFetch("hesed_payment_transactions?id=eq." + paymentId, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
        body: JSON.stringify({ status: "failed", failed_at: new Date().toISOString() }),
      });
      return reply(502, { ok: false, error: "ORDER_UPDATE_FAILED" });
    }

    const metadata = user.user_metadata || {};
    const customerName = String(metadata.full_name || metadata.name || metadata.given_name || user.email.split("@")[0])
      .trim().slice(0, 120) || "Utilisateur Hesed";
    const apiKey = env("SASPAY_API_KEY");
    const checkoutResponse = await fetch(providerBase(apiKey) + "/checkout-sessions/", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + apiKey,
        "Content-Type": "application/json",
        Accept: "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify({
        amount: price.toFixed(2),
        currency: offer.currency,
        customer_email: user.email,
        customer_name: customerName,
        description: ("Hesed " + String(offer.name || offer.code).slice(0, 70) + " [hesed_payment_id:" + paymentId + "]").slice(0, 160),
        country: "BF",
        return_url: "https://hesed-archives.vercel.app/?hesed_store_return=1&payment_id=" + encodeURIComponent(paymentId),
        metadata: {
          hesed_payment_id: paymentId,
          hesed_store_order_id: orderId,
          hesed_offer_code: offer.code,
        },
      }),
    });
    const raw = await checkoutResponse.text();
    let providerJson: any = {};
    try { providerJson = raw ? JSON.parse(raw) : {}; } catch { providerJson = {}; }
    const data = providerJson?.data || providerJson;
    const sessionId = String(data?.id || data?.session_id || "");
    const checkoutUrl = String(data?.checkout_url || data?.url || "");
    if (!checkoutResponse.ok || providerJson?.success === false || !sessionId || !validCheckoutUrl(checkoutUrl)) {
      await adminFetch("hesed_payment_transactions?id=eq." + paymentId, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
        body: JSON.stringify({
          status: "failed",
          failed_at: new Date().toISOString(),
          provider_payload: { http_status: checkoutResponse.status, response: providerJson },
        }),
      });
      await adminFetch("hesed_store_orders?id=eq." + encodeURIComponent(orderId), {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
        body: JSON.stringify({ status: "failed", updated_at: new Date().toISOString() }),
      });
      return reply(502, { ok: false, error: "SASPAY_CHECKOUT_CREATE_FAILED" });
    }

    const saved = await adminFetch("hesed_payment_transactions?id=eq." + paymentId, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({ checkout_reference: sessionId, checkout_url: checkoutUrl, provider_payload: providerJson }),
    });
    if (!saved.response.ok) return reply(502, { ok: false, error: "PAYMENT_SESSION_SAVE_FAILED" });

    return reply(200, {
      ok: true,
      payment_id: paymentId,
      checkout_url: checkoutUrl,
      order_id: orderId,
      offer: { code: offer.code, name: offer.name, amount: price, currency: offer.currency },
    });
  } catch (error) {
    const message = String((error as Error)?.message || error);
    if (message.startsWith("CONFIGURATION_MANQUANTE:")) {
      return reply(503, { ok: false, error: "SERVER_CONFIGURATION_MISSING", detail: message.split(":")[1] });
    }
    console.error("[hesed-store-checkout]", message);
    return reply(500, { ok: false, error: "STORE_CHECKOUT_FAILED" });
  }
});
