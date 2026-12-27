import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, idempotency-key",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};
function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: CORS });
}
function env(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error("CONFIGURATION_MANQUANTE:" + name);
  return value.replace(/\/+$/, "");
}
function providerBase(key: string): string {
  if (key.startsWith("sk_live_")) return "https://api.saspay.me/api/v1";
  if (key.startsWith("sk_test_")) return "https://sandbox-api.saspay.me/api/v1";
  throw new Error("SASPAY_API_KEY_ENVIRONMENT_INVALID");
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
async function providerJson(url: string, key: string, init: RequestInit = {}) {
  const response = await fetch(url, {
    ...init,
    headers: { Authorization: "Bearer " + key, Accept: "application/json", ...(init.headers || {}) },
    cache: "no-store",
  });
  const raw = await response.text();
  let json: any = {};
  try { json = raw ? JSON.parse(raw) : {}; } catch {}
  return { response, json, data: json?.data ?? json };
}
function checkoutUrl(value: unknown) {
  try {
    const url = new URL(String(value || ""));
    return url.protocol === "https:" && ["pay.saspay.me", "checkout.saspay.me"].includes(url.hostname) ? url.href : "";
  } catch { return ""; }
}
Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  try {
    const user = await authUser(request);
    if (!user?.id || !user?.email) return reply(401, { ok: false, error: "AUTH_REQUIRED" });
    const key = env("SASPAY_API_KEY");
    const base = providerBase(key);
    if (request.method === "GET") {
      const ratesResult = await providerJson(base + "/pricing/my-rates/", key);
      if (!ratesResult.response.ok) return reply(502, { ok: false, error: "PAYMENT_METHODS_UNAVAILABLE" });
      const rates = Array.isArray(ratesResult.data) ? ratesResult.data : [];
      const methods = rates.filter((row: any) => row?.country_code === "BF" &&
        ["moov_bf", "orange_bf"].includes(String(row?.network_code)) &&
        row?.payin?.available === true
      ).map((row: any) => ({
        code: row.network_code,
        name: row.network_name,
        currency: row.currency,
        otp_required: row.payin?.otp_required === true,
        otp_instructions: String(row.payin?.otp_instructions || ""),
        tiers: Array.isArray(row.payin?.tiers) ? row.payin.tiers.map((tier: any) => ({
          min_amount: tier.min_amount, max_amount: tier.max_amount, percent: tier.percent,
          fixed: tier.fixed, floor_amount: tier.floor_amount, cap_amount: tier.cap_amount,
          fee_charge_mode: tier.fee_charge_mode,
        })) : [],
      }));
      return reply(200, { ok: true, country: "BF", currency: "XOF", methods });
    }
    if (request.method !== "POST") return reply(405, { ok: false, error: "METHOD_NOT_ALLOWED" });
    if ((Deno.env.get("HESED_STORE_CHECKOUT_ENABLED") || "").trim().toLowerCase() !== "true") {
      return reply(503, { ok: false, error: "CHECKOUT_DISABLED" });
    }

    const body = await request.json().catch(() => ({}));
    const orderId = String(body?.order_id || "");
    const idempotencyKey = String(request.headers.get("Idempotency-Key") || body?.idempotency_key || "");
    const network = String(body?.network || "");
    const phone = String(body?.phone || "").replace(/[\s().-]/g, "");
    const otp = String(body?.otp || "").trim();
    if (!/^[0-9a-f-]{36}$/i.test(orderId)) return reply(400, { ok: false, error: "INVALID_ORDER_ID" });
    if (!/^[A-Za-z0-9:_-]{12,128}$/.test(idempotencyKey)) return reply(400, { ok: false, error: "INVALID_IDEMPOTENCY_KEY" });
    if (!["moov_bf", "orange_bf"].includes(network)) return reply(400, { ok: false, error: "INVALID_PAYMENT_NETWORK" });
    if (!/^\+226[0-9]{8}$/.test(phone)) return reply(400, { ok: false, error: "INVALID_PHONE" });

    const ratesResult = await providerJson(base + "/pricing/my-rates/", key);
    if (!ratesResult.response.ok) return reply(502, { ok: false, error: "PAYMENT_METHODS_UNAVAILABLE" });
    const rates = Array.isArray(ratesResult.data) ? ratesResult.data : [];
    const rate = rates.find((row: any) => row?.country_code === "BF" && row?.network_code === network && row?.payin?.available === true);
    if (!rate) return reply(409, { ok: false, error: "PAYMENT_NETWORK_UNAVAILABLE" });
    const otpRequired = rate.payin?.otp_required === true;
    if (otpRequired && !/^[0-9]{4,8}$/.test(otp)) {
      return reply(400, { ok: false, error: "PREPAYMENT_OTP_REQUIRED", otp_instructions: String(rate.payin?.otp_instructions || "") });
    }

    const previous = await adminFetch(
      "hesed_payment_transactions?select=id,store_order_id,checkout_url,checkout_reference,status,provider_payload&user_id=eq." +
      encodeURIComponent(user.id) + "&idempotency_key=eq." + encodeURIComponent(idempotencyKey) + "&limit=1"
    );
    if (!previous.response.ok) return reply(502, { ok: false, error: "PAYMENT_LOOKUP_FAILED" });
    if (Array.isArray(previous.data) && previous.data[0]) {
      const payment = previous.data[0];
      if (payment.store_order_id !== orderId) return reply(409, { ok: false, error: "IDEMPOTENCY_KEY_ALREADY_USED" });
      const url = checkoutUrl(payment.checkout_url);
      if (payment.status === "pending" && payment.checkout_reference) {
        return reply(200, { ok: true, payment_id: payment.id, checkout_url: url, push: !url, instructions: payment.provider_payload?.instructions || "", reused: true });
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
    // A failed/cancelled order must be replaced by a fresh draft; never revive an old checkout.
    if (order.status !== "draft") return reply(409, { ok: false, error: "ORDER_NOT_PAYABLE" });

    const offers = await adminFetch(
      "hesed_store_offers?select=id,code,category,name,description,price_minor,currency,billing_interval,duration_days,storage_bytes,download_credits,ad_position,entitlements,is_active,validation_status&id=eq." +
      encodeURIComponent(order.offer_id) + "&limit=1"
    );
    if (!offers.response.ok) return reply(502, { ok: false, error: "OFFER_LOOKUP_FAILED" });
    const offer = Array.isArray(offers.data) ? offers.data[0] : null;
    if (!offer || offer.is_active !== true || offer.validation_status !== "validated") return reply(409, { ok: false, error: "OFFER_NOT_ACTIVE" });
    const price = Number(offer.price_minor);
    if (!Number.isSafeInteger(price) || price <= 0 || offer.currency !== "XOF" ||
      Number(order.amount_minor) !== price || order.currency !== offer.currency ||
      order.offer_snapshot?.code !== offer.code) return reply(409, { ok: false, error: "OFFER_PRICE_CHANGED_REFRESH_ORDER" });

    const existingPending = await adminFetch(
      "hesed_payment_transactions?select=id,checkout_url,checkout_reference,status,provider_payload&user_id=eq." +
      encodeURIComponent(user.id) + "&store_order_id=eq." + encodeURIComponent(orderId) +
      "&status=eq.pending&order=created_at.desc&limit=1"
    );
    if (!existingPending.response.ok) return reply(502, { ok: false, error: "PAYMENT_LOOKUP_FAILED" });
    if (Array.isArray(existingPending.data) && existingPending.data[0]) {
      const payment = existingPending.data[0];
      const url = checkoutUrl(payment.checkout_url);
      if (payment.checkout_reference) return reply(200, { ok: true, payment_id: payment.id, checkout_url: url, push: !url, instructions: payment.provider_payload?.instructions || "", reused: true });
      return reply(409, { ok: false, error: "PAYMENT_SESSION_NOT_READY" });
    }

    const paymentId = crypto.randomUUID();
    const created = await adminFetch("hesed_payment_transactions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({
        id: paymentId, user_id: user.id, subscription_id: null, plan_id: null,
        store_order_id: orderId, provider: "saspay", amount_minor: price,
        currency: offer.currency, status: "pending", idempotency_key: idempotencyKey,
      }),
    });
    if (!created.response.ok) return reply(409, { ok: false, error: "PAYMENT_ALREADY_IN_PROGRESS" });
    const updatedOrder = await adminFetch("hesed_store_orders?id=eq." + encodeURIComponent(orderId) + "&user_id=eq." + encodeURIComponent(user.id), {
      method: "PATCH", headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({ status: "pending", payment_transaction_id: paymentId, updated_at: new Date().toISOString() }),
    });
    if (!updatedOrder.response.ok) {
      await adminFetch("hesed_payment_transactions?id=eq." + paymentId, {
        method: "PATCH", headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
        body: JSON.stringify({ status: "failed", failed_at: new Date().toISOString() }),
      });
      return reply(502, { ok: false, error: "ORDER_UPDATE_FAILED" });
    }

    const metadata = user.user_metadata || {};
    const fullName = String(metadata.full_name || metadata.name || metadata.given_name || user.email.split("@")[0]).trim();
    const names = fullName.split(/\s+/);
    const softpayBody: Record<string, unknown> = {
      amount: price.toFixed(2), currency: offer.currency, country: "BF", network,
      description: ("Hesed — " + String(offer.name || offer.code)).slice(0, 100),
      customer: { email: user.email, first_name: names[0] || "Utilisateur", last_name: names.slice(1).join(" ") || "Hesed", phone },
      metadata: { hesed_payment_id: paymentId, hesed_store_order_id: orderId, hesed_offer_code: offer.code },
    };
    if (otpRequired) softpayBody.otp = otp;

    const initiated = await providerJson(base + "/payments/softpay/", key, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
      body: JSON.stringify(softpayBody),
    });
    const data = initiated.data || {};
    const providerPaymentId = String(data.id || data.payment_id || "");
    const url = checkoutUrl(data.checkout_url);
    const providerStatus = String(data.status || "").toUpperCase();
    if (!initiated.response.ok || initiated.json?.success === false || !providerPaymentId ||
      !["PENDING", "PROCESSING", "SUCCESS"].includes(providerStatus)) {
      await adminFetch("hesed_payment_transactions?id=eq." + paymentId, {
        method: "PATCH", headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
        body: JSON.stringify({ status: "failed", failed_at: new Date().toISOString(), provider_payload: { mode: "softpay", response: initiated.json } }),
      });
      await adminFetch("hesed_store_orders?id=eq." + encodeURIComponent(orderId) + "&payment_transaction_id=eq." + paymentId, {
        method: "PATCH", headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
        body: JSON.stringify({ status: "failed", updated_at: new Date().toISOString() }),
      });
      const providerError = String(initiated.data?.code || initiated.json?.error?.code || "");
      return reply(502, { ok: false, error: providerError === "prepayment_otp_missing" ? "PREPAYMENT_OTP_REQUIRED" : "PAYMENT_INITIATION_FAILED" });
    }

    const instructions = String(data.instructions || "");
    const saved = await adminFetch("hesed_payment_transactions?id=eq." + paymentId, {
      method: "PATCH", headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({
        checkout_reference: providerPaymentId,
        checkout_url: url || null,
        provider_payload: { mode: "softpay", network, instructions, softpay_response: initiated.json },
      }),
    });
    if (!saved.response.ok) return reply(502, { ok: false, error: "PAYMENT_SESSION_SAVE_FAILED" });

    return reply(200, {
      ok: true, payment_id: paymentId, checkout_url: url, push: !url,
      instructions: instructions || (url ? "" : "Validez la demande de paiement sur votre téléphone."),
      order_id: orderId, status: providerStatus,
    });
  } catch (error) {
    const message = String((error as Error)?.message || error);
    if (message.startsWith("CONFIGURATION_MANQUANTE:")) return reply(503, { ok: false, error: "SERVER_CONFIGURATION_MISSING" });
    console.error("[hesed-store-softpay]", message);
    return reply(500, { ok: false, error: "SOFTPAY_REQUEST_FAILED" });
  }
});
