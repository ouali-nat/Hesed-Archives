import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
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
function providerBase(apiKey: string): string {
  if (apiKey.startsWith("sk_live_")) return "https://api.saspay.me/api/v1";
  if (apiKey.startsWith("sk_test_")) return "https://sandbox-api.saspay.me/api/v1";
  throw new Error("SASPAY_API_KEY_ENVIRONMENT_INVALID");
}
function firstValue(...values: unknown[]) {
  for (const value of values) if (value !== undefined && value !== null && String(value).trim() !== "") return value;
  return null;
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
  if (!response.ok) throw new Error("SUPABASE_HTTP_" + response.status + ":" + text.slice(0, 500));
  return text ? JSON.parse(text) : null;
}
Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (request.method !== "POST") return reply(405, { ok: false, error: "METHOD_NOT_ALLOWED" });
  try {
    const user = await authUser(request);
    if (!user?.id) return reply(401, { ok: false, error: "AUTH_REQUIRED" });
    const body = await request.json().catch(() => ({}));
    const paymentId = String(body?.payment_id || "");
    if (!/^[0-9a-f-]{36}$/i.test(paymentId)) return reply(400, { ok: false, error: "INVALID_PAYMENT_ID" });

    const rows = await adminFetch(
      "hesed_payment_transactions?select=id,user_id,store_order_id,provider_reference,checkout_reference,amount_minor,currency,status,checkout_url&user_id=eq." +
      encodeURIComponent(user.id) + "&id=eq." + encodeURIComponent(paymentId) + "&limit=1"
    );
    const payment = Array.isArray(rows) ? rows[0] : null;
    if (!payment || !payment.store_order_id) return reply(404, { ok: false, error: "STORE_PAYMENT_NOT_FOUND" });
    if (payment.status === "succeeded") {
      return reply(200, { ok: true, status: "succeeded", already_applied: true, checkout_url: payment.checkout_url });
    }
    if (payment.provider_reference && !payment.checkout_reference) {
      const apiKey = env("SASPAY_API_KEY");
      const direct = await fetch(providerBase(apiKey) + "/payments/" + encodeURIComponent(payment.provider_reference) + "/verify/", {
        headers: { Authorization: "Bearer " + apiKey, Accept: "application/json" }, cache: "no-store",
      });
      const raw = await direct.text();
      let parsed: any = {};
      try { parsed = raw ? JSON.parse(raw) : {}; } catch {}
      const detail = parsed?.data || parsed;
      if (!direct.ok) return reply(502, { ok: false, status: payment.status, error: "PROVIDER_STATUS_UNAVAILABLE" });
      const providerStatus = String(detail?.status || "").toUpperCase();
      if (providerStatus === "SUCCESS") {
        if (Number(detail?.requested_amount) !== Number(payment.amount_minor)) return reply(409, { ok: false, status: "review_required", error: "PAYMENT_AMOUNT_MISMATCH" });
        if (String(detail?.currency || "").toUpperCase() !== String(payment.currency).toUpperCase()) return reply(409, { ok: false, status: "review_required", error: "PAYMENT_CURRENCY_MISMATCH" });
        const reference = String(detail?.reference || detail?.external_reference || payment.provider_reference);
        await adminFetch("hesed_payment_transactions?id=eq." + paymentId, {
          method: "PATCH", headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
          body: JSON.stringify({ provider_payload: { mode: "softpay", verified: parsed }, provider_reference: reference }),
        });
        const applied = await adminFetch("rpc/hesed_apply_store_payment", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ p_payment_id: paymentId, p_provider_reference: reference, p_paid_at: detail?.updated_at || new Date().toISOString() }),
        });
        return reply(200, { ok: true, status: "succeeded", applied });
      }
      if (["FAILED", "CANCELLED", "EXPIRED"].includes(providerStatus)) {
        const finalStatus = providerStatus.toLowerCase();
        await adminFetch("hesed_payment_transactions?id=eq." + paymentId, {
          method: "PATCH", headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
          body: JSON.stringify({ status: finalStatus, failed_at: new Date().toISOString(), provider_payload: { mode: "softpay", verified: parsed } }),
        });
        await adminFetch("hesed_store_orders?id=eq." + encodeURIComponent(payment.store_order_id) + "&payment_transaction_id=eq." + encodeURIComponent(paymentId) + "&status=eq.pending", {
          method: "PATCH", headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
          body: JSON.stringify({ status: finalStatus === "cancelled" ? "cancelled" : "failed", payment_transaction_id: null, updated_at: new Date().toISOString() }),
        });
        return reply(200, { ok: true, status: finalStatus });
      }
      return reply(200, { ok: true, status: "pending", provider_status: providerStatus || "PENDING" });
    }
    if (!payment.checkout_reference) return reply(409, { ok: false, status: payment.status, error: "CHECKOUT_SESSION_NOT_READY" });

    const apiKey = env("SASPAY_API_KEY");
    const base = providerBase(apiKey);
    const requestHeaders = { Authorization: "Bearer " + apiKey, Accept: "application/json" };
    const [detailResponse,statusResponse] = await Promise.all([
      fetch(base + "/checkout-sessions/" + encodeURIComponent(payment.checkout_reference) + "/", { headers: requestHeaders }),
      fetch(base + "/checkout-sessions/" + encodeURIComponent(payment.checkout_reference) + "/status/", { headers: requestHeaders }),
    ]);
    const detailText = await detailResponse.text();
    const statusText = await statusResponse.text();
    let detailJson:any={},statusJson:any={};
    try{detailJson=detailText?JSON.parse(detailText):{};}catch{}
    try{statusJson=statusText?JSON.parse(statusText):{};}catch{}
    const detail=detailJson?.data||detailJson;
    const statusData=statusJson?.data||statusJson;
    if(!detailResponse.ok||!statusResponse.ok){
      return reply(502,{ok:false,status:payment.status,error:"PROVIDER_STATUS_UNAVAILABLE"});
    }

    const checkoutStatus=String(statusData?.status||"").toUpperCase();
    const transactionStatus=String(statusData?.transaction_status||"").toUpperCase();
    if(checkoutStatus==="PAID"&&transactionStatus==="SUCCESS"){
      const receivedAmount=firstValue(detail?.amount);
      const receivedCurrency=firstValue(detail?.currency);
      if(receivedAmount===null||Number(receivedAmount)!==Number(payment.amount_minor)){
        return reply(409,{ok:false,status:"review_required",error:"PAYMENT_AMOUNT_MISMATCH"});
      }
      if(receivedCurrency===null||String(receivedCurrency).toUpperCase()!==String(payment.currency).toUpperCase()){
        return reply(409,{ok:false,status:"review_required",error:"PAYMENT_CURRENCY_MISMATCH"});
      }
      const providerReference=String(firstValue(
        statusData?.transaction_reference,statusData?.reference,statusData?.transaction_id,
        detail?.transaction?.reference,detail?.transaction?.id
      )||"");
      if(!providerReference)return reply(409,{ok:false,status:"review_required",error:"PROVIDER_REFERENCE_MISSING"});
      await adminFetch("hesed_payment_transactions?id=eq."+paymentId,{
        method:"PATCH",
        headers:{"Content-Type":"application/json",Prefer:"return=minimal"},
        body:JSON.stringify({provider_reference:providerReference,provider_payload:{session_detail:detailJson,session_status:statusJson}})
      });
      const applied=await adminFetch("rpc/hesed_apply_store_payment",{
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({
          p_payment_id:paymentId,p_provider_reference:providerReference,
          p_paid_at:firstValue(detail?.paid_at)||new Date().toISOString()
        })
      });
      return reply(200, { ok: true, status: "succeeded", applied, checkout_url: payment.checkout_url });
    }

    if (["FAILED", "CANCELLED", "EXPIRED"].includes(checkoutStatus) ||
        ["FAILED", "CANCELLED", "EXPIRED"].includes(transactionStatus)) {
      const finalStatus = checkoutStatus === "EXPIRED" || transactionStatus === "EXPIRED"
        ? "expired"
        : checkoutStatus === "CANCELLED" || transactionStatus === "CANCELLED" ? "cancelled" : "failed";
      await adminFetch("hesed_payment_transactions?id=eq." + paymentId, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
        body: JSON.stringify({
          status: finalStatus,
          failed_at: new Date().toISOString(),
          provider_payload: { session_detail: detailJson, session_status: statusJson },
        }),
      });
      await adminFetch("hesed_store_orders?id=eq." + encodeURIComponent(payment.store_order_id) +
        "&payment_transaction_id=eq." + encodeURIComponent(paymentId) + "&status=eq.pending", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
        body: JSON.stringify({ status: finalStatus === "cancelled" ? "cancelled" : "failed", updated_at: new Date().toISOString() }),
      });
      return reply(200, { ok: true, status: finalStatus, checkout_url: payment.checkout_url });
    }
    return reply(200, { ok: true, status: "pending", checkout_status: checkoutStatus || "PENDING", checkout_url: payment.checkout_url });
  } catch (error) {
    const message = String((error as Error)?.message || error);
    if (message.startsWith("CONFIGURATION_MANQUANTE:")) {
      return reply(503, { ok: false, error: "SERVER_CONFIGURATION_MISSING", detail: message.split(":")[1] });
    }
    console.error("[hesed-store-payment-status]", message);
    return reply(500, { ok: false, error: "STORE_PAYMENT_STATUS_FAILED" });
  }
});
