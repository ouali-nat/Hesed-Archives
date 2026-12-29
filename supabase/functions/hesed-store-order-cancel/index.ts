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
  if (!value) throw new Error("MISSING_" + name);
  return value.replace(/\/+$/, "");
}
Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (request.method !== "POST") return reply(405, { error: "METHOD_NOT_ALLOWED" });
  try {
    const authorization = request.headers.get("Authorization") || "";
    if (!/^Bearer\s+\S+/i.test(authorization)) return reply(401, { error: "AUTH_REQUIRED" });
    const base = env("SUPABASE_URL");
    const anon = env("SUPABASE_ANON_KEY");
    const service = env("SUPABASE_SERVICE_ROLE_KEY");
    const auth = await fetch(base + "/auth/v1/user", { headers: { apikey: anon, Authorization: authorization }, cache: "no-store" });
    if (!auth.ok) return reply(401, { error: "INVALID_SESSION" });
    const user = await auth.json();
    if (!user?.id) return reply(401, { error: "INVALID_SESSION" });
    const body = await request.json().catch(() => ({}));
    const orderId = String(body?.order_id || "");
    if (!/^[0-9a-f-]{36}$/i.test(orderId)) return reply(400, { error: "INVALID_ORDER_ID" });
    const url = base + "/rest/v1/hesed_store_orders?id=eq." + encodeURIComponent(orderId) +
      "&user_id=eq." + encodeURIComponent(user.id) + "&status=eq.draft&payment_transaction_id=is.null&select=id,status";
    const updated = await fetch(url, {
      method: "PATCH",
      headers: { apikey: service, Authorization: "Bearer " + service, "Content-Type": "application/json", Accept: "application/json", Prefer: "return=representation" },
      body: JSON.stringify({ status: "cancelled", updated_at: new Date().toISOString() }), cache: "no-store",
    });
    const rows = await updated.json().catch(() => []);
    if (!updated.ok) return reply(502, { error: "ORDER_CANCEL_UPDATE_FAILED" });
    if (!Array.isArray(rows) || !rows[0]) return reply(409, { error: "ORDER_NOT_CANCELLABLE" });
    return reply(200, { ok: true, order: rows[0] });
  } catch (error) {
    const message = error instanceof Error ? error.message : "INTERNAL_ERROR";
    return reply(500, { error: message.startsWith("MISSING_") ? message : "INTERNAL_ERROR" });
  }
});
