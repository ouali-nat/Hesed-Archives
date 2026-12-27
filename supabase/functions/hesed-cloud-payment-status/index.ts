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
  return value;
}
async function authUser(request: Request) {
  const authorization = request.headers.get("Authorization") || "";
  if (!authorization.startsWith("Bearer ")) return null;
  const response = await fetch(env("SUPABASE_URL").replace(/\/+$/, "") + "/auth/v1/user", {
    headers: { apikey: env("SUPABASE_ANON_KEY"), Authorization: authorization },
  });
  return response.ok ? await response.json() : null;
}
async function adminFetch(path: string, init: RequestInit = {}) {
  const service = env("SUPABASE_SERVICE_ROLE_KEY");
  const response = await fetch(env("SUPABASE_URL").replace(/\/+$/, "") + "/rest/v1/" + path, {
    ...init,
    headers: { apikey: service, Authorization: "Bearer " + service, Accept: "application/json", ...(init.headers || {}) },
  });
  const text = await response.text();
  if (!response.ok) throw new Error("SUPABASE_HTTP_" + response.status + ":" + text.slice(0, 400));
  return text ? JSON.parse(text) : null;
}
function providerBase(apiKey: string): string {
  // SasPay impose une base distincte selon le type de clé : ne jamais croiser les environnements.
  if (apiKey.startsWith("sk_live_")) return "https://api.saspay.me/api/v1";
  if (apiKey.startsWith("sk_test_")) return "https://sandbox-api.saspay.me/api/v1";
  throw new Error("SASPAY_API_KEY_ENVIRONMENT_INVALID");
}
function firstValue(...values: unknown[]) {
  for (const value of values) if (value !== undefined && value !== null && String(value).trim() !== "") return value;
  return null;
}
Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (request.method !== "POST") return reply(405, { ok: false, error: "Méthode non autorisée." });

  try {
    const user = await authUser(request);
    if (!user?.id) return reply(401, { ok: false, error: "Connexion requise." });
    const apiKey = env("SASPAY_API_KEY");
    const body = await request.json().catch(() => ({}));
    const paymentId = String(body?.payment_id || "");
    if (!/^[0-9a-f-]{36}$/i.test(paymentId)) return reply(400, { ok: false, error: "Référence de paiement invalide." });

    const rows = await adminFetch(
      "hesed_payment_transactions?select=id,user_id,subscription_id,plan_id,provider,provider_reference,checkout_reference,amount_minor,currency,status,checkout_url&user_id=eq." +
      encodeURIComponent(user.id) + "&id=eq." + encodeURIComponent(paymentId) + "&limit=1"
    );
    const payment = Array.isArray(rows) ? rows[0] : null;
    if (!payment) return reply(404, { ok: false, error: "Paiement introuvable." });
    if (payment.status === "succeeded") {
      return reply(200, { ok: true, status: "succeeded", already_applied: true, checkout_url: payment.checkout_url });
    }
    if (!payment.checkout_reference) {
      return reply(409, { ok: false, status: payment.status, error: "La session de paiement n'est pas encore prête." });
    }

    const baseUrl=providerBase(apiKey);
    const requestHeaders={Authorization:"Bearer "+apiKey,Accept:"application/json"};
    const [detailResponse,statusResponse]=await Promise.all([
      fetch(baseUrl+"/checkout-sessions/"+encodeURIComponent(payment.checkout_reference)+"/",{headers:requestHeaders}),
      fetch(baseUrl+"/checkout-sessions/"+encodeURIComponent(payment.checkout_reference)+"/status/",{headers:requestHeaders})
    ]);
    const detailText=await detailResponse.text(),statusText=await statusResponse.text();
    let detailJson:any={},statusJson:any={};
    try{detailJson=detailText?JSON.parse(detailText):{};}catch{}
    try{statusJson=statusText?JSON.parse(statusText):{};}catch{}
    const detail=detailJson?.data||detailJson,statusData=statusJson?.data||statusJson;
    if(!detailResponse.ok||!statusResponse.ok){
      console.error("[hesed-cloud-status] SasPay status",detailResponse.status,statusResponse.status);
      return reply(502,{ok:false,status:payment.status,error:"Vérification du paiement indisponible."});
    }

    const checkoutStatus=String(statusData?.status||"").toUpperCase();
    const transactionStatus=String(statusData?.transaction_status||"").toUpperCase();
    const paid=checkoutStatus==="PAID"&&transactionStatus==="SUCCESS";

    if(paid){
      const receivedAmount=firstValue(detail?.amount);
      const receivedCurrency=firstValue(detail?.currency);
      if(receivedAmount===null||Number(receivedAmount)!==Number(payment.amount_minor)){
        return reply(409,{ok:false,status:"review_required",error:"Le montant confirmé ne correspond pas au montant attendu."});
      }
      if(receivedCurrency===null||String(receivedCurrency).toUpperCase()!==String(payment.currency).toUpperCase()){
        return reply(409,{ok:false,status:"review_required",error:"La devise confirmée ne correspond pas au montant attendu."});
      }

      const providerReference=String(firstValue(statusData?.transaction_reference,statusData?.reference,statusData?.transaction_id,detail?.transaction?.reference,detail?.transaction?.id)||"");
      if(!providerReference)return reply(409,{ok:false,status:"review_required",error:"Référence de transaction absente."});
      await adminFetch("hesed_payment_transactions?id=eq." + paymentId, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
        body: JSON.stringify({ provider_reference: providerReference, provider_payload: { session_detail: detailJson, session_status: statusJson } }),
      });
      const applied = await adminFetch("rpc/hesed_apply_saspay_payment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          p_payment_id: paymentId,
          p_provider_reference: providerReference,
          p_paid_at: firstValue(detail?.paid_at) || new Date().toISOString(),
        }),
      });
      return reply(200, { ok: true, status: "succeeded", applied, checkout_url: payment.checkout_url });
    }

    if (["FAILED", "CANCELLED", "EXPIRED"].includes(checkoutStatus) || ["FAILED", "CANCELLED", "EXPIRED"].includes(transactionStatus)) {
      const finalStatus = checkoutStatus === "EXPIRED" || transactionStatus === "EXPIRED"
        ? "expired"
        : checkoutStatus === "CANCELLED" || transactionStatus === "CANCELLED" ? "cancelled" : "failed";
      await adminFetch("hesed_payment_transactions?id=eq." + paymentId, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
        body: JSON.stringify({ status: finalStatus, failed_at: new Date().toISOString(), provider_payload: { session_detail: detailJson, session_status: statusJson } }),
      });
      await adminFetch("hesed_subscriptions?id=eq." + payment.subscription_id + "&status=eq.pending", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
        body: JSON.stringify({ status: "cancelled", cancelled_at: new Date().toISOString() }),
      });
      return reply(200, { ok: true, status: finalStatus, checkout_url: payment.checkout_url });
    }

    return reply(200, { ok: true, status: "pending", checkout_status: checkoutStatus || "PENDING", checkout_url: payment.checkout_url });
  } catch (error) {
    const message = String((error as Error)?.message || error);
    if (message.startsWith("CONFIGURATION_MANQUANTE:")) {
      return reply(503, { ok: false, error: "Le paiement n'est pas encore configuré côté serveur.", missing_configuration: message.split(":")[1] });
    }
    console.error("[hesed-cloud-status]", message);
    return reply(500, { ok: false, error: "Impossible de vérifier le paiement pour le moment." });
  }
});
