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
  return value;
}

async function authUser(request: Request) {
  const authorization = request.headers.get("Authorization") || "";
  if (!authorization.startsWith("Bearer ")) return null;
  const base = env("SUPABASE_URL").replace(/\/+$/, "");
  const anon = env("SUPABASE_ANON_KEY");
  const response = await fetch(base + "/auth/v1/user", {
    headers: { apikey: anon, Authorization: authorization },
  });
  if (!response.ok) return null;
  return await response.json();
}

async function adminFetch(path: string, init: RequestInit = {}) {
  const base = env("SUPABASE_URL").replace(/\/+$/, "");
  const service = env("SUPABASE_SERVICE_ROLE_KEY");
  const response = await fetch(base + "/rest/v1/" + path, {
    ...init,
    headers: {
      apikey: service,
      Authorization: "Bearer " + service,
      Accept: "application/json",
      ...(init.headers || {}),
    },
  });
  const text = await response.text();
  if (!response.ok) throw new Error("SUPABASE_HTTP_" + response.status + ":" + text.slice(0, 500));
  return text ? JSON.parse(text) : null;
}

function providerBase(apiKey: string): string {
  // SasPay impose une base distincte selon le type de clé : ne jamais croiser les environnements.
  if (apiKey.startsWith("sk_live_")) return "https://api.saspay.me/api/v1";
  if (apiKey.startsWith("sk_test_")) return "https://sandbox-api.saspay.me/api/v1";
  throw new Error("SASPAY_API_KEY_ENVIRONMENT_INVALID");
}
function checkoutEnabled(): boolean {
  return (Deno.env.get("SASPAY_CHECKOUT_ENABLED") || "").trim().toLowerCase() === "true";
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });

  // Contrôle de disponibilité sans créer de transaction ni contacter SasPay.
  if (request.method === "GET") {
    const user = await authUser(request);
    if (!user?.id) return reply(401, { ok: false, available: false, error: "Connexion requise." });
    const key = Deno.env.get("SASPAY_API_KEY") || "";
    let validEnvironment = false;
    try { providerBase(key); validEnvironment = true; } catch { validEnvironment = false; }
    const available = validEnvironment && checkoutEnabled();
    return reply(200, {
      ok: true,
      available,
      reason: available ? null : (!validEnvironment ? "SASPAY_API_KEY_ENVIRONMENT_INVALID" : "CHECKOUT_DISABLED"),
    });
  }
  if (request.method !== "POST") return reply(405, { ok: false, error: "Méthode non autorisée." });

  try {
    const user = await authUser(request);
    if (!user?.id || !user?.email) return reply(401, { ok: false, error: "Connexion requise." });

    const apiKey = env("SASPAY_API_KEY");
    const baseUrl = providerBase(apiKey);
    if (!checkoutEnabled()) {
      return reply(503, { ok: false, error: "La souscription n'est pas activée côté serveur." });
    }
    const body = await request.json().catch(() => ({}));
    const planCode = String(body?.plan_code || "cloud-4g-monthly");
    if (planCode !== "cloud-4g-monthly") return reply(400, { ok: false, error: "Forfait inconnu." });

    const idempotencyKey = String(
      request.headers.get("Idempotency-Key") || body?.idempotency_key || crypto.randomUUID()
    ).slice(0, 120);
    if (!/^[A-Za-z0-9:_-]{8,120}$/.test(idempotencyKey)) {
      return reply(400, { ok: false, error: "Identifiant de demande invalide." });
    }

    const previous = await adminFetch(
      "hesed_payment_transactions?select=id,checkout_url,checkout_reference,status&user_id=eq." +
      encodeURIComponent(user.id) + "&idempotency_key=eq." + encodeURIComponent(idempotencyKey) + "&limit=1"
    );
    if (Array.isArray(previous) && previous[0]) {
      const row = previous[0];
      if (row.checkout_url && row.status === "pending") {
        return reply(200, { ok: true, payment_id: row.id, checkout_url: row.checkout_url, reused: true });
      }
      return reply(409, { ok: false, error: "Cette demande de paiement existe déjà. Actualisez son état." });
    }

    const plans = await adminFetch(
      "hesed_storage_plans?select=id,code,name,storage_bytes,price_minor,currency,duration_months&code=eq." +
      encodeURIComponent(planCode) + "&is_active=eq.true&limit=1"
    );
    const plan = Array.isArray(plans) ? plans[0] : null;
    if (!plan) return reply(404, { ok: false, error: "Ce forfait n'est pas disponible." });
    if (plan.currency !== "XOF" || Number(plan.price_minor) <= 0) {
      return reply(409, { ok: false, error: "Configuration tarifaire invalide." });
    }

    const paymentId = crypto.randomUUID();
    const nowIso = new Date().toISOString();
    const activeSubscriptions = await adminFetch(
      "hesed_subscriptions?select=id&user_id=eq." + encodeURIComponent(user.id) +
      "&plan_id=eq." + encodeURIComponent(plan.id) +
      "&status=eq.active&current_period_end=gt." + encodeURIComponent(nowIso) +
      "&order=current_period_end.desc&limit=1"
    );
    const pendingSubscriptions = Array.isArray(activeSubscriptions) && activeSubscriptions.length
      ? []
      : await adminFetch(
          "hesed_subscriptions?select=id&user_id=eq." + encodeURIComponent(user.id) +
          "&plan_id=eq." + encodeURIComponent(plan.id) +
          "&status=eq.pending&order=created_at.desc&limit=1"
        );

    let subscriptionId = String(
      (Array.isArray(activeSubscriptions) ? activeSubscriptions[0]?.id : null) ||
      (Array.isArray(pendingSubscriptions) ? pendingSubscriptions[0]?.id : null) ||
      ""
    );
    if (!subscriptionId) {
      subscriptionId = crypto.randomUUID();
      await adminFetch("hesed_subscriptions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
        body: JSON.stringify({
          id: subscriptionId,
          user_id: user.id,
          plan_id: plan.id,
          status: "pending",
        }),
      });
    }

    await adminFetch("hesed_payment_transactions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({
        id: paymentId,
        user_id: user.id,
        subscription_id: subscriptionId,
        plan_id: plan.id,
        provider: "saspay",
        amount_minor: Number(plan.price_minor),
        currency: plan.currency,
        status: "pending",
        idempotency_key: idempotencyKey,
      }),
    });

    const metadata = user.user_metadata || {};
    const customerName = String(
      metadata.full_name || metadata.name || metadata.given_name || user.email.split("@")[0]
    ).trim().slice(0, 120) || "Utilisateur Hesed";

    const checkoutResponse = await fetch(baseUrl + "/checkout-sessions/", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + apiKey,
        "Content-Type": "application/json",
        Accept: "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify({
        amount: Number(plan.price_minor).toFixed(2),
        currency: plan.currency,
        customer_email: user.email,
        customer_name: customerName,
        description: "Hesed Cloud 4 Gio [hesed_payment_id:" + paymentId + "]",
        country: "BF",
        return_url: "https://hesed-archives.vercel.app/?hesed_cloud_return=1&payment_id=" + encodeURIComponent(paymentId),
        metadata: {
          hesed_payment_id: paymentId,
          hesed_subscription_id: subscriptionId,
          hesed_plan_code: plan.code,
        },
      }),
    });

    const providerText = await checkoutResponse.text();
    let providerJson: any = {};
    try { providerJson = providerText ? JSON.parse(providerText) : {}; } catch { providerJson = {}; }
    const providerData = providerJson?.data || providerJson;
    const providerError = providerJson?.error || {};
    const providerErrorMessage = String(
      providerError?.message || providerJson?.message || providerJson?.detail || "Erreur prestataire"
    ).slice(0, 240);
    const providerErrorCode = String(providerError?.code || providerJson?.code || "").slice(0, 80);
    if (!checkoutResponse.ok || providerJson?.success === false) {
      console.warn("[hesed-cloud-checkout] SasPay rejected checkout", {
        http_status: checkoutResponse.status,
        provider_code: providerErrorCode,
        provider_message: providerErrorMessage,
      });
      await adminFetch("hesed_payment_transactions?id=eq." + paymentId, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
        body: JSON.stringify({
          status: "failed",
          failed_at: new Date().toISOString(),
          provider_payload: {
            http_status: checkoutResponse.status,
            provider_code: providerErrorCode,
            provider_message: providerErrorMessage,
          },
        }),
      });
      await adminFetch("hesed_subscriptions?id=eq." + subscriptionId, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
        body: JSON.stringify({ status: "cancelled", cancelled_at: new Date().toISOString() }),
      });
      return reply(502, {
        ok: false,
        error: "Le prestataire n'a pas créé la session de paiement.",
        provider_status: checkoutResponse.status,
        provider_code: providerErrorCode || undefined,
        provider_message: providerErrorMessage,
      });
    }

    const sessionId = String(providerData?.id || providerData?.session_id || "");
    const checkoutUrl = String(providerData?.checkout_url || providerData?.url || "");
    if (!sessionId || !/^https:\/\//i.test(checkoutUrl)) {
      throw new Error("REPONSE_SASPAY_INCOMPLETE");
    }

    await adminFetch("hesed_payment_transactions?id=eq." + paymentId, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({
        checkout_reference: sessionId,
        checkout_url: checkoutUrl,
        provider_payload: providerJson,
      }),
    });

    return reply(200, {
      ok: true,
      payment_id: paymentId,
      checkout_url: checkoutUrl,
      plan: { name: plan.name, storage_bytes: Number(plan.storage_bytes), amount: Number(plan.price_minor), currency: plan.currency },
    });
  } catch (error) {
    const message = String((error as Error)?.message || error);
    if (message.startsWith("CONFIGURATION_MANQUANTE:")) {
      return reply(503, { ok: false, error: "Le paiement n'est pas encore configuré côté serveur.", missing_configuration: message.split(":")[1] });
    }
    console.error("[hesed-cloud-checkout]", message);
    return reply(500, { ok: false, error: "Impossible de préparer le paiement pour le moment." });
  }
});
