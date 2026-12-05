import { next } from "@vercel/functions";
import { createHmac, timingSafeEqual } from "node:crypto";

const PASSWORD = process.env.HESED_ACCESS_PASSWORD || "";
const COOKIE_NAME = "__Host-hesed_access";
const ACCESS_PATH = "/.hesed-access";
const SESSION_SECONDS = 14 * 24 * 60 * 60;

function signExpiry(expiry) {
  return createHmac("sha256", PASSWORD).update(String(expiry)).digest("base64url");
}

function validSession(request) {
  const cookies = request.headers.get("cookie") || "";
  const prefix = COOKIE_NAME + "=";
  const item = cookies.split(";").map((part) => part.trim()).find((part) => part.startsWith(prefix));
  if (!item) return false;

  const token = item.slice(prefix.length);
  const separator = token.indexOf(".");
  if (separator < 1) return false;

  const expiryText = token.slice(0, separator);
  const signature = token.slice(separator + 1);
  if (!/^\d{10,}$/.test(expiryText) || !signature) return false;

  const expiry = Number(expiryText);
  if (!Number.isSafeInteger(expiry) || expiry <= Math.floor(Date.now() / 1000)) return false;

  const expected = Buffer.from(signExpiry(expiryText), "base64url");
  const received = Buffer.from(signature, "base64url");
  return received.length === expected.length && timingSafeEqual(received, expected);
}

function safeReturnPath(value) {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//")) return "/";
  try {
    const parsed = new URL(value, "https://hesed.invalid");
    if (parsed.origin !== "https://hesed.invalid" || parsed.pathname === ACCESS_PATH) return "/";
    return parsed.pathname + parsed.search;
  } catch {
    return "/";
  }
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

function loginResponse(nextPath, message = "", status = 401) {
  const safePath = escapeHtml(safeReturnPath(nextPath));
  const safeMessage = escapeHtml(message);
  const html = [
    "<!doctype html>",
    '<html lang="fr"><head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="robots" content="noindex,nofollow">',
    "<title>Accès privé — Hesed Archives</title>",
    "<style>",
    "*{box-sizing:border-box}",
    "body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:#f5f5f7;color:#202124;font-family:system-ui,-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif}",
    "main{width:min(100%,390px);padding:28px;border:1px solid #e4e4e7;border-radius:18px;background:#fff;box-shadow:0 12px 40px rgba(0,0,0,.07)}",
    "h1{margin:0 0 8px;font-size:22px;font-weight:650;letter-spacing:-.03em}",
    "p{margin:0 0 22px;color:#62656b;font-size:14px;line-height:1.5}",
    "label{display:block;margin:0 0 8px;font-size:13px;font-weight:600}",
    "input{display:block;width:100%;height:48px;padding:0 13px;border:1px solid #c9cbd1;border-radius:10px;background:#fff;color:#202124;font:inherit;font-size:16px;outline:none}",
    "input:focus{border-color:#555;box-shadow:0 0 0 3px rgba(40,40,40,.1)}",
    "button{width:100%;height:46px;margin-top:14px;border:0;border-radius:10px;background:#292929;color:#fff;font:inherit;font-size:14px;font-weight:600;cursor:pointer}",
    ".error{margin:12px 0 0;color:#b42318;font-size:13px}",
    "footer{margin-top:18px;text-align:center;color:#85878d;font-size:12px}",
    "</style></head><body><main>",
    "<h1>Hesed Archives</h1>",
    "<p>Accès privé. Saisis le mot de passe pour continuer.</p>",
    '<form method="post" action="' + ACCESS_PATH + '">',
    '<input type="hidden" name="next" value="' + safePath + '">',
    '<label for="password">Mot de passe</label>',
    '<input id="password" name="password" type="password" autocomplete="current-password" required autofocus>',
    '<button type="submit">Accéder au site</button>',
    safeMessage ? '<div class="error" role="alert">' + safeMessage + "</div>" : "",
    "</form><footer>Hesed · Espace privé</footer></main></body></html>",
  ].join("");

  return new Response(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
    },
  });
}

export default async function middleware(request) {
  // Valeur réservée : remplacer par "off" désactive le verrou au prochain déploiement.
  // Si la variable est absente, l'accès est bloqué par défaut.
  if (PASSWORD === "off") return next();

  if (!PASSWORD) {
    return new Response("La protection Hesed n'est pas configurée.", {
      status: 503,
      headers: { "Cache-Control": "no-store" },
    });
  }

  const url = new URL(request.url);

  if (url.pathname === ACCESS_PATH) {
    if (request.method !== "POST") {
      return new Response(null, {
        status: 303,
        headers: { Location: "/", "Cache-Control": "no-store" },
      });
    }

    const origin = request.headers.get("origin");
    if (origin && origin !== url.origin) {
      return new Response("Requête refusée.", {
        status: 403,
        headers: { "Cache-Control": "no-store" },
      });
    }

    let form;
    try {
      form = await request.formData();
    } catch {
      return loginResponse("/", "Formulaire invalide.");
    }

    const candidate = form.get("password");
    const nextPath = safeReturnPath(form.get("next"));
    if (typeof candidate !== "string" || candidate.length > 256) {
      return loginResponse(nextPath, "Mot de passe incorrect.");
    }

    const candidateBytes = Buffer.from(candidate, "utf8");
    const passwordBytes = Buffer.from(PASSWORD, "utf8");
    const matches = candidateBytes.length === passwordBytes.length
      && timingSafeEqual(candidateBytes, passwordBytes);

    if (!matches) return loginResponse(nextPath, "Mot de passe incorrect.");

    const expiry = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
    const token = expiry + "." + signExpiry(expiry);
    return new Response(null, {
      status: 303,
      headers: {
        Location: nextPath,
        "Set-Cookie": COOKIE_NAME + "=" + token + "; Max-Age=" + SESSION_SECONDS + "; Path=/; HttpOnly; Secure; SameSite=Lax",
        "Cache-Control": "no-store",
      },
    });
  }

  if (validSession(request)) return next();

  const requestedPath = safeReturnPath(url.pathname + url.search);
  return loginResponse(requestedPath);
}

export const config = {
  runtime: "nodejs",
};
