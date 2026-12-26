import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, x-webhook-signature, x-webhook-timestamp, x-webhook-event",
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
function toHex(bytes: ArrayBuffer) {
  return [...new Uint8Array(bytes)].map(value => value.toString(16).padStart(2, "0")).join("");
}
function constantTimeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (request.method !== "POST") return reply(405, { ok: false, error: "Méthode non autorisée." });
  try {
    const secret = Deno.env.get("SASPAY_WEBHOOK_SECRET");
    if (!secret) {
      return reply(503, { ok: false, error: "Webhook en attente de configuration ; la vérification du paiement reste disponible par interrogation sécurisée de la session." });
    }
    const timestamp = request.headers.get("X-Webhook-Timestamp") || "";
    const signature = (request.headers.get("X-Webhook-Signature") || "").replace(/^sha256=/i, "").trim().toLowerCase();
    const rawBody = await request.text();

    const seconds = Number(timestamp);
    if (!Number.isFinite(seconds) || Math.abs(Date.now() / 1000 - seconds) > 300) {
      return reply(400, { ok: false, error: "Horodatage du webhook invalide ou expiré." });
    }
    if (!/^[0-9a-f]{64}$/.test(signature)) return reply(401, { ok: false, error: "Signature absente ou invalide." });

    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    );
    const digest = await crypto.subtle.sign(
      "HMAC",
      key,
      new TextEncoder().encode(timestamp + "." + rawBody)
    );
    if (!constantTimeEqual(toHex(digest), signature)) {
      return reply(401, { ok: false, error: "Signature du webhook invalide." });
    }

    let payload: any;
    try { payload = JSON.parse(rawBody); } catch { return reply(400, { ok: false, error: "Corps JSON invalide." }); }
    const event = String(payload?.event || request.headers.get("X-Webhook-Event") || "");
    const data = payload?.data || {};
    const paymentId = String(data?.metadata?.hesed_payment_id || data?.metadata?.payment_id || "");
    // Le webhook est authentifié. La session de checkout reste néanmoins
    // vérifiée via l'endpoint de statut SasPay avant toute activation.
    // Si les métadonnées de notre paiement ne sont pas présentes, on accuse
    // réception sans créditer un abonnement sur la seule base de l'événement.
    return reply(200, {
      ok: true,
      received: true,
      event,
      payment_id: /^[0-9a-f-]{36}$/i.test(paymentId) ? paymentId : null,
      reconciliation: "Le client appelle hesed-cloud-payment-status pour confirmer la session côté SasPay.",
    });
  } catch (error) {
    const message = String((error as Error)?.message || error);
    if (message.startsWith("CONFIGURATION_MANQUANTE:")) {
      return reply(503, { ok: false, error: "Le webhook n'est pas encore configuré côté serveur.", missing_configuration: message.split(":")[1] });
    }
    console.error("[hesed-cloud-webhook]", message);
    return reply(500, { ok: false, error: "Erreur de traitement du webhook." });
  }
});
