(function () {
  'use strict';

  const PLAN_CODE = 'cloud-4g-monthly';
  const ALLOWED_CHECKOUT_HOSTS = new Set(['pay.saspay.me', 'checkout.saspay.me']);
  const BASE_QUOTA = 1000000000;
  const SUPABASE_URL = String(window.HES_SUPABASE_URL || '').replace(/\/+$/, '');
  const ANON_KEY = window.HES_SUPABASE_ANON_KEY || '';
  let card = null;
  let refreshTimer = null;
  const orderKeys = new Map();
  let activeStoreOffers = new Map();

  function currentSession() {
    try { return typeof session !== 'undefined' ? session : null; } catch (_) { return null; }
  }

  function authHeaders() {
    const active = currentSession();
    if (!active || !active.access_token) return { apikey: ANON_KEY };
    return {
      apikey: ANON_KEY,
      Authorization: 'Bearer ' + active.access_token
    };
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (char) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char];
    });
  }

  function formatBytes(bytes) {
    const value = Math.max(0, Number(bytes) || 0);
    if (value < 1024 * 1024) return Math.round(value / 1024) + ' Ko';
    if (value < 1024 * 1024 * 1024) return (value / (1024 * 1024)).toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + ' Mo';
    return (value / (1024 * 1024 * 1024)).toLocaleString('fr-FR', { maximumFractionDigits: 2 }) + ' Gio';
  }

  function injectStyles() {
    if (document.getElementById('hesed-cloud-billing-styles')) return;
    const style = document.createElement('style');
    style.id = 'hesed-cloud-billing-styles';
    style.textContent = `
      #hesedCloudBillingCard{--hc-accent:var(--theme-primary,#8b5cf6);--hc-text:var(--encre,var(--texte,#262033));--hc-muted:var(--gris,#777184);--hc-border:color-mix(in srgb,var(--hc-accent) 20%,var(--bordure,#ded9e8));--hc-paper:var(--papier,#fff);display:block;order:5;grid-column:1/-1;min-width:0;margin:0;padding:19px;border:1px solid var(--hc-border);border-radius:22px;background:linear-gradient(145deg,color-mix(in srgb,var(--hc-accent) 9%,var(--hc-paper)),var(--hc-paper) 58%);box-shadow:0 8px 24px rgba(20,15,35,.06);color:var(--hc-text)}
      #hesedCloudBillingCard *{box-sizing:border-box}
      #hesedCloudBillingCard .hc-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}
      #hesedCloudBillingCard .hc-kicker{display:inline-flex;padding:5px 9px;border-radius:999px;background:color-mix(in srgb,var(--hc-accent) 13%,transparent);color:var(--hc-accent);font-size:.65rem;font-weight:850;letter-spacing:.08em;text-transform:uppercase}
      #hesedCloudBillingCard h3{margin:9px 0 4px;font-size:1.12rem;line-height:1.25;color:var(--hc-text)}
      #hesedCloudBillingCard .hc-description{margin:0;color:var(--hc-muted);font-size:.79rem;line-height:1.5}
      #hesedCloudBillingCard .hc-status{flex:none;max-width:46%;padding:6px 9px;border:1px solid var(--hc-border);border-radius:999px;color:var(--hc-accent);font-size:.67rem;font-weight:800;text-align:center}
      #hesedCloudBillingCard .hc-usage{margin-top:17px;padding:13px;border:1px solid var(--hc-border);border-radius:16px;background:color-mix(in srgb,var(--hc-paper) 90%,var(--hc-accent) 10%)}
      #hesedCloudBillingCard .hc-usage-line{display:flex;justify-content:space-between;gap:10px;font-size:.76rem}
      #hesedCloudBillingCard .hc-usage-line strong{color:var(--hc-text);font-variant-numeric:tabular-nums}
      #hesedCloudBillingCard .hc-track{height:8px;margin:10px 0 7px;overflow:hidden;border-radius:99px;background:color-mix(in srgb,var(--hc-accent) 12%,transparent)}
      #hesedCloudBillingCard .hc-progress{height:100%;width:0;border-radius:inherit;background:var(--hc-accent);transition:width .25s ease}
      #hesedCloudBillingCard .hc-small{color:var(--hc-muted);font-size:.68rem;line-height:1.4}
      #hesedCloudBillingCard .hc-plan{display:flex;align-items:center;justify-content:space-between;gap:14px;margin-top:13px;padding:14px;border:1px solid var(--hc-border);border-radius:16px;background:var(--hc-paper)}
      #hesedCloudBillingCard .hc-plan-name{display:block;font-size:.86rem;font-weight:850}
      #hesedCloudBillingCard .hc-plan-detail{display:block;margin-top:4px;color:var(--hc-muted);font-size:.7rem;line-height:1.45}
      #hesedCloudBillingCard .hc-price{flex:none;text-align:right;font-size:.8rem;font-weight:900;color:var(--hc-text)}
      #hesedCloudBillingCard .hc-price small{display:block;margin-top:3px;color:var(--hc-muted);font-size:.64rem;font-weight:600}
      #hesedCloudBillingCard .hc-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:13px}
      #hesedCloudBillingCard .hc-button{min-height:39px;padding:9px 13px;border:1px solid var(--hc-border);border-radius:12px;background:var(--hc-paper);color:var(--hc-text);font-size:.75rem;font-weight:800;cursor:pointer}
      #hesedCloudBillingCard .hc-button.primary{border-color:var(--hc-accent);background:var(--hc-accent);color:#fff}
      #hesedCloudBillingCard .hc-button:disabled{opacity:.55;cursor:not-allowed}
      #hesedCloudBillingCard .hc-message{min-height:19px;margin:10px 0 0;color:var(--hc-muted);font-size:.72rem;line-height:1.45}
      #hesedCloudBillingCard .hc-sandbox{margin-top:10px;padding:9px 11px;border-radius:12px;background:color-mix(in srgb,var(--hc-accent) 7%,var(--hc-paper));color:var(--hc-muted);font-size:.67rem;line-height:1.45}
      @media(max-width:520px){#hesedCloudBillingCard{padding:15px}#hesedCloudBillingCard .hc-status{max-width:42%}}

      #hesedCloudBillingCard .hc-shop{margin-top:14px;border:1px solid var(--hc-border);border-radius:17px;overflow:hidden;background:color-mix(in srgb,var(--hc-paper) 94%,var(--hc-accent) 6%)}
      #hesedCloudBillingCard .hc-shop-toggle{display:flex;width:100%;align-items:center;gap:11px;padding:13px;background:transparent;border:0;color:var(--hc-text);text-align:left;cursor:pointer}
      #hesedCloudBillingCard .hc-shop-mark{display:grid;place-items:center;width:42px;height:42px;flex:none;overflow:hidden;border-radius:14px;background:#fff;border:1px solid rgba(20,20,20,.08);box-shadow:0 7px 18px rgba(20,15,35,.16),0 2px 5px rgba(20,15,35,.10);transform:translateY(-1px)}
      #hesedCloudBillingCard .hc-shop-mark img{display:block;width:100%;height:100%;object-fit:contain;padding:3px}
      #hesedCloudBillingCard .hc-modal-mark{display:grid;place-items:center;width:42px;height:42px;overflow:hidden;border-radius:14px;background:#fff;border:1px solid rgba(20,20,20,.08);box-shadow:0 7px 18px rgba(20,15,35,.16),0 2px 5px rgba(20,15,35,.10)}
      #hesedCloudBillingCard .hc-modal-mark img{display:block;width:100%;height:100%;object-fit:contain;padding:3px}
      #hesedCloudBillingCard .hc-shop-copy{display:flex;flex:1;min-width:0;flex-direction:column;gap:3px}
      #hesedCloudBillingCard .hc-shop-copy strong{font-size:.82rem}#hesedCloudBillingCard .hc-shop-copy small,#hesedCloudBillingCard .hc-shop-intro{font-size:.67rem;color:var(--hc-muted)}
      #hesedCloudBillingCard .hc-shop-count{font-size:.62rem;font-weight:800;color:var(--hc-accent);padding:5px 7px;border-radius:99px;background:color-mix(in srgb,var(--hc-accent) 10%,transparent)}
      #hesedCloudBillingCard .hc-shop-chevron{font-size:1.15rem;transition:transform .2s}#hesedCloudBillingCard .hc-shop-toggle[aria-expanded=true] .hc-shop-chevron{transform:rotate(180deg)}
      #hesedCloudBillingCard .hc-shop-panel{padding:0 11px 12px}#hesedCloudBillingCard .hc-shop-intro{margin:2px 3px 12px;line-height:1.5}
      #hesedCloudBillingCard .hc-shop-group{margin-top:10px;padding:10px;border:1px solid var(--hc-border);border-radius:13px;background:var(--hc-paper)}
      #hesedCloudBillingCard .hc-shop-group-title{display:flex;justify-content:space-between;gap:8px;align-items:center;margin-bottom:7px;color:var(--hc-accent);font-size:.7rem;font-weight:900}
      #hesedCloudBillingCard .hc-shop-group-title small{color:var(--hc-muted);font-size:.57rem;font-weight:600;text-align:right}
      #hesedCloudBillingCard .hc-offer{display:flex;width:100%;align-items:center;gap:8px;padding:10px 5px;border:0;border-top:1px solid color-mix(in srgb,var(--hc-border) 65%,transparent);background:transparent;color:var(--hc-text);text-align:left;cursor:pointer}
      #hesedCloudBillingCard .hc-offer>span{display:flex;flex:1;min-width:0;flex-direction:column;gap:3px}#hesedCloudBillingCard .hc-offer strong{font-size:.7rem}#hesedCloudBillingCard .hc-offer small{font-size:.6rem;color:var(--hc-muted)}
      #hesedCloudBillingCard .hc-offer>b{white-space:nowrap;font-size:.68rem;color:var(--hc-text)}#hesedCloudBillingCard .hc-offer>i{font-style:normal;color:var(--hc-muted);font-size:1.1rem}
      #hesedCloudBillingCard .hc-offer:focus-visible,#hesedCloudBillingCard .hc-shop-toggle:focus-visible{outline:2px solid var(--hc-accent);outline-offset:2px}
      #hesedCloudBillingCard .hc-offer-featured{background:color-mix(in srgb,var(--hc-accent) 7%,transparent);border-radius:9px}
      #hesedCloudBillingCard .hc-shop-note{margin:11px 3px 0;color:var(--hc-muted);font-size:.61rem;line-height:1.5}
      #hesedCloudBillingCard .hc-dialog{position:fixed;inset:0;margin:auto;width:min(520px,calc(100vw - 28px));max-width:520px;max-height:min(88dvh,760px);overflow-y:auto;padding:0;border:1px solid color-mix(in srgb,var(--hc-accent) 38%,var(--hc-border));border-radius:28px;background:linear-gradient(155deg,color-mix(in srgb,var(--hc-accent) 13%,var(--hc-paper)),var(--hc-paper) 48%,color-mix(in srgb,#0b1710 8%,var(--hc-paper)));color:var(--hc-text);box-shadow:0 32px 110px rgba(0,0,0,.58),0 0 0 1px rgba(255,255,255,.035) inset;overscroll-behavior:contain}
      #hesedCloudBillingCard .hc-dialog[open]{animation:hcModalIn .24s cubic-bezier(.2,.8,.2,1) both}
      #hesedCloudBillingCard .hc-dialog::backdrop{background:rgba(2,7,4,.78);backdrop-filter:blur(9px) saturate(.8)}
      @keyframes hcModalIn{from{opacity:0;transform:translateY(12px) scale(.975)}to{opacity:1;transform:translateY(0) scale(1)}}
      #hesedCloudBillingCard .hc-modal-hero{position:relative;overflow:hidden;padding:21px 22px 19px;background:radial-gradient(circle at 92% 8%,color-mix(in srgb,var(--hc-accent) 33%,transparent),transparent 38%),linear-gradient(135deg,color-mix(in srgb,var(--hc-accent) 17%,var(--hc-paper)),color-mix(in srgb,var(--hc-paper) 96%,#07100b));border-bottom:1px solid var(--hc-border)}
      #hesedCloudBillingCard .hc-modal-top{position:relative;z-index:1;display:flex;align-items:center;justify-content:space-between;margin-bottom:22px}
      #hesedCloudBillingCard .hc-modal-brand{display:flex;align-items:center;gap:9px;font-size:.7rem;font-weight:950;letter-spacing:.13em}
      #hesedCloudBillingCard .hc-modal-brand small{display:block;margin-top:3px;color:var(--hc-muted);font-size:.55rem;font-weight:700;letter-spacing:.1em}
      #hesedCloudBillingCard .hc-modal-mark{display:grid;place-items:center;width:42px;height:42px;overflow:hidden;border-radius:14px;background:#fff;border:1px solid rgba(20,20,20,.08);box-shadow:0 7px 18px rgba(20,15,35,.16),0 2px 5px rgba(20,15,35,.10)}
      #hesedCloudBillingCard .hc-dialog-close{display:grid;place-items:center;width:38px;height:38px;border:1px solid var(--hc-border);border-radius:50%;background:color-mix(in srgb,var(--hc-paper) 70%,transparent);color:var(--hc-text);font-size:1.25rem;cursor:pointer}
      #hesedCloudBillingCard .hc-modal-hero .hc-kicker{font-size:.61rem;letter-spacing:.1em}
      #hesedCloudBillingCard .hc-modal-hero h3{position:relative;z-index:1;margin:11px 0 6px;font-size:clamp(1.25rem,5vw,1.65rem);line-height:1.2;letter-spacing:-.035em}
      #hesedCloudBillingCard .hc-modal-lead{position:relative;z-index:1;max-width:390px;margin:0;color:var(--hc-muted);font-size:.78rem;line-height:1.55}
      #hesedCloudBillingCard .hc-modal-price{display:flex;align-items:baseline;gap:8px;margin-top:16px}
      #hesedCloudBillingCard .hc-dialog-price{display:block;color:var(--hc-accent);font-size:1.55rem;font-weight:950;letter-spacing:-.04em}
      #hesedCloudBillingCard .hc-modal-price small{color:var(--hc-muted);font-size:.65rem}
      #hesedCloudBillingCard .hc-modal-content{padding:18px 20px 20px}
      #hesedCloudBillingCard .hc-modal-benefits{display:grid;grid-template-columns:1fr 1fr;gap:9px;margin-bottom:14px}
      #hesedCloudBillingCard .hc-modal-benefit{padding:12px;border:1px solid var(--hc-border);border-radius:15px;background:color-mix(in srgb,var(--hc-paper) 89%,var(--hc-accent) 11%)}
      #hesedCloudBillingCard .hc-modal-benefit strong{display:block;margin-bottom:5px;color:var(--hc-muted);font-size:.59rem;text-transform:uppercase;letter-spacing:.08em}
      #hesedCloudBillingCard .hc-modal-benefit span{display:block;font-size:.75rem;font-weight:850;line-height:1.35}
      #hesedCloudBillingCard .hc-modal-detail{margin:0 1px 16px;color:var(--hc-muted);font-size:.75rem;line-height:1.65}
      #hesedCloudBillingCard .hc-support-card{display:flex;gap:11px;padding:14px;border:1px solid color-mix(in srgb,var(--hc-accent) 35%,var(--hc-border));border-radius:17px;background:linear-gradient(120deg,color-mix(in srgb,var(--hc-accent) 12%,var(--hc-paper)),color-mix(in srgb,var(--hc-paper) 96%,var(--hc-accent)))}
      #hesedCloudBillingCard .hc-support-icon{display:grid;place-items:center;flex:none;width:32px;height:32px;border-radius:11px;background:color-mix(in srgb,var(--hc-accent) 18%,transparent);color:var(--hc-accent);font-size:1rem}
      #hesedCloudBillingCard .hc-support-card strong{display:block;margin:1px 0 5px;font-size:.78rem}
      #hesedCloudBillingCard .hc-support-card p{margin:0;color:var(--hc-muted);font-size:.69rem;line-height:1.55}
      #hesedCloudBillingCard .hc-payment-card{margin-top:13px;padding:14px;border:1px solid var(--hc-border);border-radius:17px;background:color-mix(in srgb,var(--hc-paper) 94%,#050a07)}
      #hesedCloudBillingCard .hc-payment-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
      #hesedCloudBillingCard .hc-payment-head strong{font-size:.76rem}
      #hesedCloudBillingCard .hc-payment-state{padding:4px 7px;border-radius:99px;background:color-mix(in srgb,var(--hc-accent) 12%,transparent);color:var(--hc-accent);font-size:.55rem;font-weight:850;white-space:nowrap}
      #hesedCloudBillingCard .hc-payment-card p{margin:8px 0 11px;color:var(--hc-muted);font-size:.68rem;line-height:1.5}
      #hesedCloudBillingCard .hc-payment-cta{width:100%;min-height:44px;padding:11px 13px;border:1px solid var(--hc-border);border-radius:13px;background:color-mix(in srgb,var(--hc-muted) 13%,var(--hc-paper));color:var(--hc-muted);font-size:.73rem;font-weight:850;cursor:not-allowed;opacity:.88}
      #hesedCloudBillingCard .hc-payment-foot{display:block;margin-top:8px;color:var(--hc-muted);font-size:.59rem;line-height:1.45;text-align:center}\n      #hesedCloudBillingCard .hc-order-button{width:100%;min-height:44px;padding:11px 13px;border:1px solid var(--hc-accent);border-radius:13px;background:var(--hc-accent);color:#fff;font-size:.73rem;font-weight:850;cursor:pointer}\n      #hesedCloudBillingCard .hc-order-button:disabled{opacity:.58;cursor:not-allowed}
      #hesedCloudBillingCard .hc-cancel-order{width:100%;min-height:40px;margin-top:8px;padding:9px 13px;border:1px solid #b42318;border-radius:12px;background:transparent;color:#b42318;font-size:.72rem;font-weight:850;cursor:pointer}
      #hesedCloudBillingCard .hc-cancel-order:disabled{opacity:.55;cursor:wait}
      #hesedCloudBillingCard .hc-softpay{margin:12px 0;padding:13px;border:1px solid var(--hc-border);border-radius:14px;background:var(--hc-paper)}
      #hesedCloudBillingCard .hc-softpay[hidden]{display:none!important}
      #hesedCloudBillingCard .hc-softpay-grid{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;min-width:0}
      #hesedCloudBillingCard .hc-softpay label{display:grid;gap:6px;min-width:0;color:var(--hc-muted);font-size:.7rem;font-weight:800}
      #hesedCloudBillingCard .hc-softpay input{width:100%;min-width:0;min-height:43px;padding:10px 11px;border:1px solid var(--hc-border);border-radius:11px;background:var(--hc-paper);color:var(--hc-text);font:inherit;font-size:16px}
      #hesedCloudBillingCard .hc-softpay .hc-field-wide,#hesedCloudBillingCard .hc-softpay-help{grid-column:1/-1}
      #hesedCloudBillingCard .hc-softpay-methods{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-bottom:12px;min-width:0}
      #hesedCloudBillingCard .hc-softpay-method{display:flex;min-width:0;align-items:center;justify-content:flex-start;gap:9px;min-height:52px;padding:7px 10px;border:1px solid var(--hc-border);border-radius:11px;background:var(--hc-paper);color:var(--hc-text);font-size:.7rem;font-weight:850;cursor:pointer}
      #hesedCloudBillingCard .hc-softpay-method>span:last-child{min-width:0;overflow-wrap:anywhere;text-align:left}
      #hesedCloudBillingCard .hc-softpay-method[aria-pressed=true]{border-color:var(--hc-accent);background:color-mix(in srgb,var(--hc-accent) 10%,var(--hc-paper))}
      #hesedCloudBillingCard .hc-softpay-logo{display:grid;place-items:center;flex:none;width:44px;height:44px;padding:4px;overflow:hidden;border-radius:11px;background:var(--hc-paper);box-shadow:0 1px 3px rgba(0,0,0,.12);box-sizing:border-box}#hesedCloudBillingCard .hc-softpay-logo img{display:block;width:100%;height:100%;max-width:100%;max-height:100%;object-fit:contain;object-position:center}
      #hesedCloudBillingCard .hc-softpay-logo-orange{background:#111820}
      #hesedCloudBillingCard .hc-softpay-logo-moov{background:#0868b5}
      #hesedCloudBillingCard .hc-softpay-method{border-radius:14px;min-height:48px}
      #hesedCloudBillingCard .hc-softpay-code{display:grid;gap:7px;padding:10px;border:1px solid var(--hc-border);border-radius:11px;background:color-mix(in srgb,var(--hc-accent) 5%,var(--hc-paper))}
      #hesedCloudBillingCard .hc-softpay-code>span{font-size:.65rem;font-weight:850;color:var(--hc-muted)}
      #hesedCloudBillingCard .hc-softpay-code>div{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;min-width:0}
      #hesedCloudBillingCard .hc-softpay-code code{min-width:0;font-size:1rem;font-weight:900;letter-spacing:.03em;color:var(--hc-text);overflow-wrap:anywhere}
      #hesedCloudBillingCard .hc-copy-ussd{border:1px solid var(--hc-border);border-radius:9px;padding:7px 10px;background:var(--hc-paper);color:var(--hc-text);font:inherit;font-size:.65rem;font-weight:850}
      #hesedCloudBillingCard .hc-softpay-breakdown{display:grid;gap:7px;margin-top:10px;padding-top:9px;border-top:1px solid var(--hc-border);font-size:.7rem}
      #hesedCloudBillingCard .hc-softpay-breakdown>div{display:flex;align-items:baseline;justify-content:space-between;flex-wrap:wrap;gap:5px 10px;min-width:0}#hesedCloudBillingCard .hc-softpay-breakdown strong{text-align:right;overflow-wrap:anywhere}
      #hesedCloudBillingCard .hc-softpay-breakdown>div>span{color:var(--hc-muted)}
      #hesedCloudBillingCard .hc-softpay-total{margin-top:2px;padding-top:8px;font-size:.78rem;font-weight:900}
      #hesedCloudBillingCard .hc-softpay-help{margin:0;color:var(--hc-muted);font-size:.65rem;line-height:1.45}
      #hesedCloudBillingCard .hc-softpay-total{display:flex;justify-content:space-between;gap:10px;margin-top:11px;padding-top:10px;border-top:1px solid var(--hc-border);font-size:.73rem}
      @media(max-width:420px){#hesedCloudBillingCard .hc-softpay-methods{grid-template-columns:1fr}#hesedCloudBillingCard .hc-softpay-method{min-height:48px}}
      #hesedCloudBillingCard .hc-modal-footer{display:flex;justify-content:flex-end;margin-top:13px}
      #hesedCloudBillingCard .hc-modal-footer .hc-button{min-width:104px;min-height:41px}
      @media(max-width:520px){#hesedCloudBillingCard .hc-dialog{width:calc(100vw - 24px);max-height:86dvh;border-radius:24px}#hesedCloudBillingCard .hc-modal-hero{padding:18px 18px 17px}#hesedCloudBillingCard .hc-modal-content{padding:15px 16px 17px}#hesedCloudBillingCard .hc-modal-benefits{gap:7px}}

      /* Contraste déterministe des boutons et de la fenêtre Hesed Cloud.
         Les règles sont scoped à la carte pour battre les styles internes du composant. */
      html[data-color-theme="noir-pur"] #hesedCloudBillingCard .hc-dialog,
      html[data-color-theme="noir-pur"] #hesedCloudBillingCard .hc-modal-hero,
      html[data-color-theme="noir-pur"] #hesedCloudBillingCard .hc-modal-content,
      html[data-color-theme="noir-pur"] #hesedCloudBillingCard .hc-payment-card,
      html[data-color-theme="noir-pur"] #hesedCloudBillingCard .hc-support-card,
      html[data-color-theme="noir-pur"] #hesedCloudBillingCard .hc-modal-benefit{
        background:#000!important;background-image:none!important;color:#fff!important;border-color:#444!important;
      }
      html[data-color-theme="blanc-pur"] #hesedCloudBillingCard .hc-dialog,
      html[data-color-theme="blanc-pur"] #hesedCloudBillingCard .hc-modal-hero,
      html[data-color-theme="blanc-pur"] #hesedCloudBillingCard .hc-modal-content,
      html[data-color-theme="blanc-pur"] #hesedCloudBillingCard .hc-payment-card,
      html[data-color-theme="blanc-pur"] #hesedCloudBillingCard .hc-support-card,
      html[data-color-theme="blanc-pur"] #hesedCloudBillingCard .hc-modal-benefit{
        background:#fff!important;background-image:none!important;color:#111!important;border-color:#ccc!important;
      }
      html[data-color-theme="noir-pur"] #hesedCloudBillingCard .hc-payment-cta:disabled{
        background:#242424!important;color:#fff!important;-webkit-text-fill-color:#fff!important;border-color:#666!important;opacity:1!important;
      }
      html[data-color-theme="blanc-pur"] #hesedCloudBillingCard .hc-payment-cta:disabled{
        background:#e8e8e8!important;color:#333!important;-webkit-text-fill-color:#333!important;border-color:#bbb!important;opacity:1!important;
      }
      html[data-color-theme="noir-pur"] #hesedCloudBillingCard .hc-order-button,
      html[data-color-theme="noir-pur"] #hesedCloudBillingCard .hc-button.primary{
        background:#fff!important;color:#000!important;-webkit-text-fill-color:#000!important;
      }
      html[data-color-theme="blanc-pur"] #hesedCloudBillingCard .hc-order-button,
      html[data-color-theme="blanc-pur"] #hesedCloudBillingCard .hc-button.primary{
        background:#000!important;color:#fff!important;-webkit-text-fill-color:#fff!important;
      }
      html[data-color-theme="noir-pur"] #hesedCloudBillingCard :is(.hc-dialog h3,.hc-dialog p,.hc-dialog span,.hc-dialog strong,.hc-dialog small,.hc-dialog label){
        color:#fff!important;-webkit-text-fill-color:#fff!important;
      }
      html[data-color-theme="noir-pur"] #hesedCloudBillingCard :is(.hc-dialog .hc-modal-lead,.hc-dialog .hc-modal-detail,.hc-dialog .hc-payment-card p,.hc-dialog .hc-payment-foot,.hc-dialog .hc-support-card p){
        color:#c8c8c8!important;-webkit-text-fill-color:#c8c8c8!important;
      }
      html[data-color-theme="blanc-pur"] #hesedCloudBillingCard :is(.hc-dialog h3,.hc-dialog p,.hc-dialog span,.hc-dialog strong,.hc-dialog small,.hc-dialog label){
        color:#111!important;-webkit-text-fill-color:#111!important;
      }
      html[data-color-theme="blanc-pur"] #hesedCloudBillingCard :is(.hc-dialog .hc-modal-lead,.hc-dialog .hc-modal-detail,.hc-dialog .hc-payment-card p,.hc-dialog .hc-payment-foot,.hc-dialog .hc-support-card p){
        color:#555!important;-webkit-text-fill-color:#555!important;
      }
      #hesedCloudBillingCard .hc-modal-mark{position:relative;}
      #hesedCloudBillingCard .hc-logo-fallback{position:absolute;inset:0;display:grid;place-items:center;color:#fff;font-size:.8rem;font-weight:950;letter-spacing:.01em;line-height:1;}
      #hesedCloudBillingCard .hc-logo-fallback-hesed{color:#5b21b6;font-size:1rem;}
      #hesedCloudBillingCard .hc-softpay-logo{position:relative;isolation:isolate;flex:0 0 44px;width:44px;height:44px;}
      #hesedCloudBillingCard .hc-logo-image{position:relative;z-index:1;display:block;width:100%;height:100%;max-width:100%;max-height:100%;object-fit:contain;object-position:center;}
      #hesedCloudBillingCard [data-logo-state="loaded"] .hc-logo-fallback{opacity:0;visibility:hidden;}
      #hesedCloudBillingCard [data-logo-state="error"] .hc-logo-image{display:none;}
      #hesedCloudBillingCard .hc-payment-actions{display:grid;grid-template-columns:minmax(0,1fr);gap:11px;width:100%;min-width:0;margin-top:12px;}
      #hesedCloudBillingCard .hc-payment-actions>[hidden]{display:none!important;}
      #hesedCloudBillingCard .hc-payment-actions>.hc-order-button,#hesedCloudBillingCard .hc-payment-actions>.hc-cancel-order{display:block;box-sizing:border-box;width:100%;min-width:0;min-height:49px;margin:0;border-radius:13px;line-height:1.3;white-space:normal;overflow-wrap:anywhere;}
      #hesedCloudBillingCard .hc-payment-foot{margin-top:10px;line-height:1.55;}
      @media(max-width:420px){#hesedCloudBillingCard .hc-softpay-methods{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}#hesedCloudBillingCard .hc-softpay-method{min-height:58px;padding:7px 8px;gap:7px;font-size:.68rem}#hesedCloudBillingCard .hc-softpay-logo{width:40px;height:40px;flex-basis:40px}}
      @media(prefers-reduced-motion:reduce){#hesedCloudBillingCard .hc-dialog[open]{animation:none}}
      @media(max-width:520px){#hesedCloudBillingCard .hc-shop-group-title{align-items:flex-start;flex-direction:column;gap:3px}#hesedCloudBillingCard .hc-shop-group-title small{text-align:left}}

    `;
    document.head.appendChild(style);
  }

  function createCard() {
    const anchor = document.getElementById('profilRoleDetails');
    if (!anchor || document.getElementById('hesedCloudBillingCard')) return;
    injectStyles();
    const section = document.createElement('section');
    section.id = 'hesedCloudBillingCard';
    section.setAttribute('aria-labelledby', 'hesedCloudTitle');
    section.innerHTML = `
      <div class="hc-head">
        <div>
          <span class="hc-kicker">Hesed Cloud</span>
          <h3 id="hesedCloudTitle">Votre espace de stockage</h3>
          <p class="hc-description">Suivez votre espace personnel et son quota directement depuis votre profil.</p>
        </div>
        <span class="hc-status" id="hesedCloudStatus">Chargement…</span>
      </div>
      <div class="hc-usage">
        <div class="hc-usage-line"><span>Stockage utilisé</span><strong id="hesedCloudUsage">—</strong></div>
        <div class="hc-track" role="progressbar" aria-label="Utilisation du stockage" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" id="hesedCloudTrack">
          <div class="hc-progress" id="hesedCloudProgress"></div>
        </div>
        <div class="hc-usage-line"><span class="hc-small" id="hesedCloudQuota">Quota actuel : —</span><span class="hc-small" id="hesedCloudDocs">—</span></div>
        <div class="hc-usage-line"><span class="hc-small" id="hesedCloudEntitlements">Droits supplémentaires actifs : —</span></div>
      </div>
      <div class="hc-shop">
        <button class="hc-shop-toggle" id="hesedCloudShopToggle" type="button" aria-expanded="false" aria-controls="hesedCloudShopPanel">
          <span class="hc-shop-mark" aria-hidden="true" data-logo-state="loading"><span class="hc-logo-fallback hc-logo-fallback-hesed">H</span><img class="hc-logo-image hc-brand-logo-image" src="/assets/payment/hesed-logo.png" alt="" width="42" height="42" decoding="async" loading="eager" fetchpriority="high"></span>
          <span class="hc-shop-copy"><strong>Boutique Hesed</strong><small>Stockage, téléchargements et visibilité</small></span>
          <span class="hc-shop-count" id="hcShopCount">14 offres à valider</span><span class="hc-shop-chevron" aria-hidden="true">⌄</span>
        </button>
        <div class="hc-shop-panel" id="hesedCloudShopPanel" hidden>
          <p class="hc-shop-intro">Consultez le catalogue et enregistrez une demande en brouillon. Les tarifs et conditions ne deviennent applicables qu’après validation.</p>
          <div class="hc-shop-group"><div class="hc-shop-group-title"><span>Stockage Cloud</span><small>+40 quotas avec chaque offre</small></div>
            <button class="hc-offer" data-hc-code="storage-4gb-monthly" data-hc-title="Stockage · 4 Go" data-hc-price="Prix à confirmer" data-hc-detail="Ajout de 4 Go à votre espace personnel, avec 50 quotas de téléchargement inclus par mois."><span><strong>4 Go supplémentaires</strong><small>+50 quotas de téléchargement</small></span><b>À confirmer</b><i>›</i></button>
            <button class="hc-offer" data-hc-code="storage-8gb-monthly" data-hc-title="Stockage · 8 Go" data-hc-price="Prix à confirmer" data-hc-detail="Ajout de 8 Go à votre espace personnel, avec 75 quotas de téléchargement inclus par mois."><span><strong>8 Go supplémentaires</strong><small>+75 quotas de téléchargement</small></span><b>À confirmer</b><i>›</i></button>
            <button class="hc-offer hc-offer-featured" data-hc-code="storage-16gb-monthly" data-hc-title="Stockage · 16 Go" data-hc-price="Prix à confirmer" data-hc-detail="Ajout de 16 Go à votre espace personnel, avec 100 quotas de téléchargement inclus par mois."><span><strong>16 Go supplémentaires</strong><small>+100 quotas de téléchargement</small></span><b>À confirmer</b><i>›</i></button>
            <button class="hc-offer" data-hc-code="storage-32gb-monthly" data-hc-title="Stockage · 32 Go" data-hc-price="Prix à confirmer" data-hc-detail="Ajout de 32 Go à votre espace personnel, avec 150 quotas de téléchargement inclus par mois."><span><strong>32 Go supplémentaires</strong><small>+150 quotas de téléchargement</small></span><b>À confirmer</b><i>›</i></button>
            <button class="hc-offer" data-hc-code="storage-64gb-monthly" data-hc-title="Stockage · 64 Go" data-hc-price="Prix à confirmer" data-hc-detail="Ajout de 64 Go à votre espace personnel, avec 250 quotas de téléchargement inclus par mois."><span><strong>64 Go supplémentaires</strong><small>+250 quotas de téléchargement</small></span><b>À confirmer</b><i>›</i></button>
            <button class="hc-offer" data-hc-code="storage-128gb-monthly" data-hc-title="Stockage · 128 Go" data-hc-price="Prix à confirmer" data-hc-detail="Ajout de 128 Go à votre espace personnel, avec 400 quotas de téléchargement inclus par mois."><span><strong>128 Go supplémentaires</strong><small>+400 quotas de téléchargement</small></span><b>À confirmer</b><i>›</i></button>
          </div>
          <div class="hc-shop-group"><div class="hc-shop-group-title"><span>Quotas de téléchargement</span><small>1 téléchargement réussi = 1 quota</small></div>
            <button class="hc-offer" data-hc-code="downloads-40" data-hc-title="Quotas · 40 téléchargements" data-hc-price="Prix à confirmer" data-hc-detail="Ajout de 40 quotas de téléchargement. Les quotas sont cumulables."><span><strong>40 téléchargements</strong><small>Quotas supplémentaires</small></span><b>À confirmer</b><i>›</i></button>
            <button class="hc-offer" data-hc-code="downloads-60" data-hc-title="Quotas · 60 téléchargements" data-hc-price="Prix à confirmer" data-hc-detail="Ajout de 60 quotas de téléchargement. Les quotas sont cumulables."><span><strong>60 téléchargements</strong><small>Quotas supplémentaires</small></span><b>À confirmer</b><i>›</i></button>
            <button class="hc-offer" data-hc-code="downloads-100" data-hc-title="Quotas · 100 téléchargements" data-hc-price="Prix à confirmer" data-hc-detail="Ajout de 100 quotas de téléchargement. Les quotas sont cumulables."><span><strong>100 téléchargements</strong><small>Quotas supplémentaires</small></span><b>À confirmer</b><i>›</i></button>
            <button class="hc-offer" data-hc-code="downloads-200" data-hc-title="Quotas · 200 téléchargements" data-hc-price="Prix à confirmer" data-hc-detail="Ajout de 200 quotas de téléchargement. Les quotas sont cumulables."><span><strong>200 téléchargements</strong><small>Quotas supplémentaires</small></span><b>À confirmer</b><i>›</i></button>
            <button class="hc-offer" data-hc-code="downloads-300" data-hc-title="Quotas · 300 téléchargements" data-hc-price="Prix à confirmer" data-hc-detail="Ajout de 300 quotas de téléchargement. Les quotas sont cumulables."><span><strong>300 téléchargements</strong><small>Quotas supplémentaires</small></span><b>À confirmer</b><i>›</i></button>
            <button class="hc-offer" data-hc-code="downloads-400" data-hc-title="Quotas · 400 téléchargements" data-hc-price="Prix à confirmer" data-hc-detail="Ajout de 400 quotas de téléchargement. Les quotas sont cumulables."><span><strong>400 téléchargements</strong><small>Quotas supplémentaires</small></span><b>À confirmer</b><i>›</i></button>
          </div>
          <div class="hc-shop-group"><div class="hc-shop-group-title"><span>Publicité Hesed</span><small>Disponibilité à confirmer</small></div>
            <button class="hc-offer" data-hc-code="advertising-top-slot" data-hc-title="Publicité · Espace supérieur" data-hc-price="Tarif à confirmer" data-hc-detail="Emplacement publicitaire dans la zone supérieure du carrousel. Le tarif et la durée seront affichés après validation de l’offre."><span><strong>Emplacement supérieur</strong><small>Zone premium · tarif à confirmer</small></span><b>À définir</b><i>›</i></button>
            <button class="hc-offer" data-hc-code="advertising-bottom-slot" data-hc-title="Publicité · Espace inférieur" data-hc-price="Tarif à confirmer" data-hc-detail="Emplacement publicitaire dans la zone inférieure du carrousel. Le tarif et la durée seront affichés après validation de l’offre."><span><strong>Emplacement inférieur</strong><small>Zone standard · tarif à confirmer</small></span><b>À définir</b><i>›</i></button>
          </div>
          <p class="hc-shop-note">Catalogue informatif : les conditions de validité et les modalités de réservation seront précisées avant l’ouverture des services.</p>
        </div>
      </div>
      <div class="hc-actions"><button class="hc-button" id="hesedCloudRefresh" type="button">Actualiser le stockage</button></div>
      <p class="hc-message" id="hesedCloudMessage" role="status" aria-live="polite">Le suivi de votre espace reste disponible.</p>
      <dialog class="hc-dialog" id="hesedCloudOfferDialog" aria-labelledby="hcDialogTitle">
        <div class="hc-modal-hero">
          <div class="hc-modal-top">
            <span class="hc-modal-brand"><span class="hc-modal-mark" aria-hidden="true" data-logo-state="loading"><span class="hc-logo-fallback hc-logo-fallback-hesed">H</span><img class="hc-logo-image hc-brand-logo-image" src="/assets/payment/hesed-logo.png" alt="" width="42" height="42" decoding="async" loading="eager" fetchpriority="high"></span><span>HESED CLOUD<small>VOTRE ESPACE, VOTRE LIBERTÉ</small></span></span>
            <button class="hc-dialog-close" type="button" aria-label="Fermer" data-hc-close>×</button>
          </div>
          <span class="hc-kicker">Offre sélectionnée</span>
          <h3 id="hcDialogTitle">Détail de l’offre</h3>
          <p class="hc-modal-lead">Choisissez les ressources qui accompagnent votre usage de Hesed.</p>
          <div class="hc-modal-price"><strong class="hc-dialog-price" id="hcDialogPrice"></strong><small>Tarif du forfait présenté</small></div>
        </div>
        <div class="hc-modal-content">
          <div class="hc-modal-benefits">
            <div class="hc-modal-benefit"><strong>Votre offre</strong><span id="hcDialogBenefit">Ressource sélectionnée</span></div>
            <div class="hc-modal-benefit"><strong>Avantage inclus</strong><span id="hcDialogBonus">Selon le forfait</span></div>
          </div>
          <p class="hc-modal-detail" id="hcDialogDetail"></p>
          <section class="hc-support-card" aria-label="Contribution à la maintenance de Hesed">
            <span class="hc-support-icon" aria-hidden="true">✦</span>
            <div><strong>Votre soutien fait grandir Hesed</strong><p>Les contributions de la boutique aident à financer l’hébergement, le stockage des documents, la sécurité, la maintenance technique et les améliorations continues. En choisissant une offre, vous contribuez aussi à la continuité du service.</p></div>
          </section>
          <section class="hc-payment-card" aria-label="Demande de souscription">
            <div class="hc-payment-head"><strong>Demande d’offre</strong><span class="hc-payment-state" id="hcOrderState">En préparation</span></div>
            <p id="hcOrderHint">Vous pouvez enregistrer une demande en brouillon. Cela ne réserve pas l’offre et ne déclenche aucun paiement.</p>
            <div class="hc-softpay" id="hcSoftpay" hidden>
              <div class="hc-softpay-methods" role="group" aria-label="Réseau de paiement">
                <button class="hc-softpay-method hc-softpay-orange" id="hcMethodOrange" type="button" aria-pressed="false"><span class="hc-softpay-logo hc-softpay-logo-orange" data-logo-state="loading"><span class="hc-logo-fallback">OM</span><img class="hc-logo-image" src="/assets/payment/orange-money-logo.webp" alt="" width="72" height="72" decoding="async" loading="eager" fetchpriority="high"></span><span>Orange Money</span></button>
                <button class="hc-softpay-method hc-softpay-moov" id="hcMethodMoov" type="button" aria-pressed="true"><span class="hc-softpay-logo hc-softpay-logo-moov" data-logo-state="loading"><span class="hc-logo-fallback">M</span><img class="hc-logo-image" src="/assets/payment/moov-money-logo.webp" alt="" width="72" height="48" decoding="async" loading="eager" fetchpriority="high"></span><span>Moov Money</span></button>
              </div>
              <div class="hc-softpay-grid">
                <label class="hc-field-wide">Numéro Mobile Money<input id="hcPayPhone" type="tel" inputmode="tel" autocomplete="tel" placeholder="+226 70 00 00 00" maxlength="18"></label>
                <div class="hc-field-wide hc-softpay-code" id="hcUssdBox"><span id="hcUssdLabel">Code à composer</span><div><code id="hcUssdCode">*555*6#</code><button type="button" id="hcCopyUssd" class="hc-copy-ussd">Copier</button></div></div>
                <label class="hc-field-wide" id="hcOtpField" hidden>Code OTP reçu par SMS<input id="hcPayOtp" type="text" inputmode="numeric" autocomplete="one-time-code" placeholder="Saisissez le code reçu" maxlength="8"></label>
                <p class="hc-softpay-help" id="hcSoftpayHelp">Composez le code sur votre téléphone puis suivez les instructions de Moov Money.</p>
              </div>
              <div class="hc-softpay-breakdown"><div><span>Montant de l’offre</span><strong id="hcSoftpayBase">—</strong></div><div><span>Frais de paiement estimés</span><strong id="hcSoftpayFees">—</strong></div><div class="hc-softpay-total"><span>Total à payer</span><strong id="hcSoftpayAmount">—</strong></div></div>
            </div>
            <div class="hc-payment-actions">
              <button class="hc-order-button" id="hcDraftOrder" type="button">Enregistrer ma demande</button>
              <button class="hc-order-button" id="hcPayOrder" type="button" hidden>Payer maintenant</button>
              <button class="hc-cancel-order" id="hcCancelOrder" type="button" hidden>Annuler cette demande</button>
            </div>
            <small class="hc-payment-foot">La demande reste en brouillon jusqu’à validation des conditions. Aucun paiement ni quota n’est activé ici.</small>
          </section>
          <div class="hc-modal-footer"><button class="hc-button" type="button" data-hc-close>Fermer</button></div>
        </div>
      </dialog>
    `;
    anchor.insertAdjacentElement('afterend', section);
    function appliquerLogoMarqueCloud(url) {
      if (!url || typeof url !== 'string') return;
      section.querySelectorAll('.hc-brand-logo-image').forEach(img => {
        const host = img.closest('[data-logo-state]');
        if (host) host.dataset.logoState = 'loading';
        img.src = url;
        if (img.complete && host) host.dataset.logoState = img.naturalWidth > 0 ? 'loaded' : 'error';
      });
    }
    function obtenirLogoMarqueCloud() {
      try {
        if (typeof window.AURORE_LOGO_URL === 'function') return window.AURORE_LOGO_URL();
        return localStorage.getItem('aurore_logo_url') || sessionStorage.getItem('aurore_logo_url') || '/assets/payment/hesed-logo.png';
      } catch (_) { return '/assets/payment/hesed-logo.png'; }
    }
    window.addEventListener('eneles:logo-updated', event => appliquerLogoMarqueCloud(event.detail?.url || obtenirLogoMarqueCloud()));

    section.querySelectorAll('.hc-logo-image').forEach(img => {
      const host = img.closest('[data-logo-state]');
      const settle = state => { if (host) host.dataset.logoState = state; };
      img.addEventListener('load', () => settle('loaded'));
      img.addEventListener('error', () => settle('error'));
      if (img.complete) settle(img.naturalWidth > 0 ? 'loaded' : 'error');
    });
    appliquerLogoMarqueCloud(obtenirLogoMarqueCloud());
    card = section;
    section.querySelector('#hesedCloudRefresh')?.addEventListener('click', () => refresh(true));
    const shopToggle = section.querySelector('#hesedCloudShopToggle');
    const shopPanel = section.querySelector('#hesedCloudShopPanel');
    shopToggle?.addEventListener('click', () => {
      const expanded = shopToggle.getAttribute('aria-expanded') === 'true';
      shopToggle.setAttribute('aria-expanded', String(!expanded));
      shopPanel.hidden = expanded;
    });
    const dialog = section.querySelector('#hesedCloudOfferDialog');
    section.querySelector('#hcDraftOrder')?.addEventListener('click', submitDraftOrder);
    section.querySelector('#hcPayOrder')?.addEventListener('click', ()=>{const id=card?.dataset.activePaymentId;if(id){verifierPaiementBoutique(id);return;}startStoreCheckout();});
    section.querySelector('#hcMethodOrange')?.addEventListener('click',()=>selectSoftpayNetwork('orange_bf'));
    section.querySelector('#hcMethodMoov')?.addEventListener('click',()=>selectSoftpayNetwork('moov_bf'));
    section.querySelector('#hcPayPhone')?.addEventListener('input',(event)=>{event.target.value=event.target.value.replace(/[^+0-9\s-]/g,'').slice(0,18);});
    section.querySelector('#hcPayOtp')?.addEventListener('input',(event)=>{event.target.value=event.target.value.replace(/\D/g,'').slice(0,8);});
    section.querySelector('#hcCopyUssd')?.addEventListener('click',async()=>{const code=section.querySelector('#hcUssdCode')?.textContent||'';try{await navigator.clipboard.writeText(code);section.querySelector('#hcCopyUssd').textContent='Copié';}catch(_){const range=document.createRange(),node=section.querySelector('#hcUssdCode');if(node){range.selectNodeContents(node);const sel=getSelection();sel.removeAllRanges();sel.addRange(range);section.querySelector('#hcCopyUssd').textContent='Sélectionné';}}});
    section.querySelector('#hcCancelOrder')?.addEventListener('click', cancelDraftOrder);
    section.querySelectorAll('[data-hc-title]').forEach((offer) => offer.addEventListener('click', () => {
      section.dataset.selectedOfferCode = offer.dataset.hcCode || '';
      refreshDraftOrderState(activeStoreOffers.get(offer.dataset.hcCode||'')||{code:offer.dataset.hcCode||'',validation_status:'draft',is_active:false});
      const title = offer.dataset.hcTitle || 'Détail de l’offre';
      const category = title.split(' · ')[0];
      const value = title.split(' · ').slice(1).join(' · ') || title;
      const bonus = category === 'Stockage'
        ? (activeStoreOffers.get(offer.dataset.hcCode||'')?.download_credits || 50) + ' quotas de téléchargement inclus'
        : category === 'Quotas'
          ? 'Téléchargements supplémentaires'
          : 'Visibilité dans le carrousel Hesed';
      section.querySelector('#hcDialogTitle').textContent = title;
      section.querySelector('#hcDialogPrice').textContent = offer.dataset.hcPrice || '';
      section.querySelector('#hcDialogBenefit').textContent = value;
      section.querySelector('#hcDialogBonus').textContent = bonus;
      section.querySelector('#hcDialogDetail').textContent = offer.dataset.hcDetail || '';
      if (dialog?.showModal) dialog.showModal();
      refreshCatalog().catch((error) => console.warn('[Hesed Cloud] catalogue indisponible', error));
    }));
    section.querySelectorAll('[data-hc-close]').forEach((button) => button.addEventListener('click', () => dialog?.close()));
    dialog?.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
  }

  function setMessage(message, kind) {
    if (!card) return;
    const element = card.querySelector('#hesedCloudMessage');
    if (!element) return;
    element.textContent = message || '';
    element.style.color = kind === 'error' ? '#b42318' : kind === 'success' ? '#16803c' : '';
  }

  async function readUsage(active) {
    const response = await fetch(SUPABASE_URL + '/rest/v1/rpc/aurore_personal_storage_usage', {
      method: 'POST',
      headers: { ...authHeaders(), 'Content-Type': 'application/json', Accept: 'application/json' },
      body: '{}',
      cache: 'no-store'
    });
    if (!response.ok) throw new Error('STORAGE_USAGE_HTTP_' + response.status);
    const data = await response.json();
    return Array.isArray(data) ? (data[0] || {}) : (data || {});
  }

  async function readEntitlements(active) {
    const url = SUPABASE_URL + '/rest/v1/hesed_user_entitlements?select=entitlement_type,quantity,valid_from,valid_until,metadata&user_id=eq.' +
      encodeURIComponent(active.id) + '&status=eq.active&order=valid_from.desc';
    const response = await fetch(url, {
      headers: { ...authHeaders(), Accept: 'application/json' },
      cache: 'no-store'
    });
    if (!response.ok) return [];
    const rows = await response.json();
    const now = Date.now();
    return (Array.isArray(rows) ? rows : []).filter((row) => {
      const from = row.valid_from ? Date.parse(row.valid_from) : 0;
      const until = row.valid_until ? Date.parse(row.valid_until) : Infinity;
      return (!Number.isFinite(from) || from <= now) && (!Number.isFinite(until) || until > now);
    });
  }

  async function readDownloadBalance() {
    const response = await fetch(SUPABASE_URL + '/rest/v1/rpc/hesed_download_credit_balance', {
      method:'POST',headers:{...authHeaders(),'Content-Type':'application/json',Accept:'application/json'},body:'{}',cache:'no-store'
    });
    if(!response.ok) return 0;
    const value=await response.json();
    return Math.max(0,Number(value)||0);
  }

  async function readSubscription(active) {
    const response = await fetch(
      SUPABASE_URL + '/rest/v1/hesed_subscriptions?select=status,current_period_end,started_at&user_id=eq.' +
      encodeURIComponent(active.id) + '&status=eq.active&order=current_period_end.desc.nullslast&limit=1',
      { headers: { ...authHeaders(), Accept: 'application/json' }, cache: 'no-store' }
    );
    if (!response.ok) return null;
    const data = await response.json();
    return Array.isArray(data) ? (data[0] || null) : null;
  }


  function makeIdempotencyKey(offerCode) {
    const key = orderKeys.get(offerCode);
    if (key) return key;
    const value = (window.crypto && typeof window.crypto.randomUUID === 'function')
      ? window.crypto.randomUUID()
      : 'hesed-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
    orderKeys.set(offerCode, value);
    return value;
  }

  function formatCatalogPrice(amount, currency) {
    if (amount === null || amount === undefined || amount === '') return 'À confirmer';
    const value = Number(amount);
    if (!Number.isFinite(value) || value < 0) return 'À confirmer';
    const suffix = currency === 'XOF' ? 'F CFA' : String(currency || 'XOF');
    return value.toLocaleString('fr-FR') + ' ' + suffix;
  }

  async function refreshCatalog() {
    if (!card || !SUPABASE_URL) return;
    const url = SUPABASE_URL + '/rest/v1/hesed_store_offers?select=code,price_minor,currency,billing_interval,duration_days,storage_bytes,download_credits,ad_position,is_active,validation_status&is_active=eq.true&validation_status=eq.validated&order=category.asc';
    const response = await fetch(url, {
      headers: { apikey: ANON_KEY, Accept: 'application/json' },
      cache: 'no-store'
    });
    if (!response.ok) throw new Error('STORE_CATALOG_HTTP_' + response.status);
    const rows = await response.json();
    const activeOffers = new Map((Array.isArray(rows) ? rows : []).map((offer) => [offer.code, offer]));
    activeStoreOffers=activeOffers;
    card.querySelectorAll('[data-hc-code]').forEach((button) => {
      const offer = activeOffers.get(button.dataset.hcCode);
      const cadence = offer && offer.billing_interval === 'month' ? ' / mois' : offer && offer.billing_interval === 'day' ? ' / jour' : '';
      const priceText = offer ? formatCatalogPrice(offer.price_minor, offer.currency) + cadence : 'À confirmer';
      if (offer && button.dataset.hcCode.startsWith('storage-')) {
        const credits = Number(offer.download_credits) || 0;
        const small = button.querySelector('small');
        if (small) small.textContent = '+' + credits + ' quotas de téléchargement inclus / mois';
        button.dataset.hcDetail = 'Ajout de ' + (Number(offer.storage_bytes || 0) / 1073741824) + ' Go à votre espace personnel, avec ' + credits + ' quotas de téléchargement inclus par mois.';
      }
      button.dataset.hcPrice = priceText;
      const price = button.querySelector('b');
      if (price) price.textContent = priceText === 'À confirmer' ? priceText : priceText.replace(' F CFA', ' F');
    });
    const selectedCode=card.dataset.selectedOfferCode;
    if(selectedCode)refreshDraftOrderState(activeOffers.get(selectedCode)||{code:selectedCode,validation_status:'draft',is_active:false});
    const counter = card.querySelector('#hcShopCount');
    if (counter) counter.textContent = activeOffers.size
      ? activeOffers.size + ' offre' + (activeOffers.size > 1 ? 's' : '') + ' validée' + (activeOffers.size > 1 ? 's' : '')
      : '14 offres à valider';
  }

  async function refreshDraftOrderState(offer) {
    if(!card||!offer)return;
    const state=card.querySelector('#hcOrderState'),hint=card.querySelector('#hcOrderHint');
    const button=card.querySelector('#hcDraftOrder'),pay=card.querySelector('#hcPayOrder'),cancel=card.querySelector('#hcCancelOrder'),softpay=card.querySelector('#hcSoftpay');
    const active=currentSession(),liveOffer=activeStoreOffers.get(offer.code);
    if(!active?.access_token){
      if(state)state.textContent='Connexion requise';
      if(hint)hint.textContent='Connectez-vous pour enregistrer votre demande.';
      if(button){button.disabled=false;button.textContent='Se connecter pour demander';}
      if(pay)pay.hidden=true;
      if(cancel)cancel.hidden=true;
      if(softpay)softpay.hidden=true;
      return;
    }
    try{
      const url=SUPABASE_URL+'/rest/v1/hesed_store_orders?select=id,status,created_at,offer_snapshot&status=in.(draft,pending,failed,cancelled)&offer_snapshot->>code=eq.'+
        encodeURIComponent(offer.code)+'&order=created_at.desc&limit=1';
      const response=await fetch(url,{headers:{...authHeaders(),Accept:'application/json'},cache:'no-store'});
      if(!response.ok)throw new Error('ORDER_READ_HTTP_'+response.status);
      const rows=await response.json();
      const existing=Array.isArray(rows)?rows.find(row=>row.offer_snapshot?.code===offer.code):null;
      const canPay=!!liveOffer&&liveOffer.is_active===true&&liveOffer.validation_status==='validated';
      if(existing){
        card.dataset.selectedOrderId=existing.id;
        const status=existing.status;
        if(state)state.textContent=status==='pending'?'Paiement en attente':status==='failed'?'Paiement échoué':status==='cancelled'?'Demande annulée':'Demande enregistrée';
        if(hint)hint.textContent=status==='pending'
          ?'Un paiement est déjà en cours. Reprenez la même demande depuis votre historique si nécessaire.'
          :status==='failed'||status==='cancelled'
            ?'Cette demande peut être retentée lorsque le paiement sera disponible.'
            :'Votre demande est prête. Aucun droit n’est activé tant que le paiement n’est pas confirmé.';
        if(status==='cancelled'){
          card.dataset.selectedOrderId='';
          if(button){button.disabled=false;button.textContent='Créer une nouvelle demande';}
          if(pay)pay.hidden=true;
        }else{
          if(button){button.disabled=true;button.textContent='Demande enregistrée';}
          if(pay){pay.hidden=!canPay||status==='pending';pay.disabled=false;pay.textContent=status==='failed'?'Réessayer le paiement':'Payer maintenant';}
        }
        if(cancel){cancel.hidden=status!=='draft';cancel.disabled=false;cancel.textContent='Annuler cette demande';}
        if(softpay){softpay.hidden=!canPay||!['draft','failed'].includes(status);if(!softpay.hidden)refreshSoftpayPreview(offer);}
        refreshSoftpayPreview(offer);
      }else{
        card.dataset.selectedOrderId='';
        if(state)state.textContent=canPay?'Offre validée':'En préparation';
        if(hint)hint.textContent=canPay
          ?'Enregistrez d’abord votre demande ; vous pourrez ensuite régler cette offre.'
          :'Cette offre attend encore la validation de son prix et de ses conditions.';
        if(button){button.disabled=false;button.textContent='Enregistrer ma demande';}
        if(pay)pay.hidden=true;
        if(cancel)cancel.hidden=true;
        if(softpay)softpay.hidden=true;
      }
    }catch(error){
      console.warn('[Hesed Cloud] lecture des demandes impossible',error);
      if(state)state.textContent='État indisponible';
      if(hint)hint.textContent='Impossible de vérifier les demandes déjà enregistrées. Réessayez.';
      if(button){button.disabled=false;button.textContent='Réessayer';}
      if(pay)pay.hidden=true;
      if(cancel)cancel.hidden=true;
      if(softpay)softpay.hidden=true;
    }
  }

  async function submitDraftOrder(){
    if(!card)return;
    const offerCode=card.dataset.selectedOfferCode||'';
    const button=card.querySelector('#hcDraftOrder'),state=card.querySelector('#hcOrderState'),hint=card.querySelector('#hcOrderHint');
    const active=currentSession();
    if(!offerCode)return;
    if(!active?.access_token){if(state)state.textContent='Connexion requise';if(hint)hint.textContent='Connectez-vous à votre compte Hesed.';return;}
    if(button){button.disabled=true;button.textContent='Enregistrement…';}
    if(state)state.textContent='Enregistrement';
    try{
      const response=await fetch(SUPABASE_URL+'/functions/v1/hesed-store-order-draft',{
        method:'POST',
        headers:{...authHeaders(),'Content-Type':'application/json','Idempotency-Key':makeIdempotencyKey(offerCode)},
        body:JSON.stringify({offer_code:offerCode}),cache:'no-store'
      });
      const payload=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(payload.error||'ORDER_DRAFT_HTTP_'+response.status);
      orderKeys.delete(offerCode);
      if(payload?.order?.id)card.dataset.selectedOrderId=payload.order.id;
      await refreshDraftOrderState(activeStoreOffers.get(offerCode)||{code:offerCode,validation_status:'draft',is_active:false});
      setMessage('Demande enregistrée.', 'success');
    }catch(error){
      console.warn('[Hesed Cloud] création du brouillon impossible',error);
      if(state)state.textContent='Non enregistrée';
      if(hint)hint.textContent=error.message==='OFFER_NOT_FOUND'?'Cette offre n’est plus disponible.':'Impossible d’enregistrer la demande. Vérifiez votre connexion puis réessayez.';
      if(button){button.disabled=false;button.textContent='Réessayer';}
    }
  }

  async function cancelDraftOrder(){
    if(!card)return;
    const active=currentSession(),orderId=card.dataset.selectedOrderId||'';
    const button=card.querySelector('#hcCancelOrder'),state=card.querySelector('#hcOrderState'),hint=card.querySelector('#hcOrderHint');
    if(!active?.access_token||!orderId){if(hint)hint.textContent='Connectez-vous et sélectionnez une demande à annuler.';return;}
    if(!window.confirm('Annuler cette demande en brouillon ? Aucun paiement ne sera effectué.'))return;
    if(button){button.disabled=true;button.textContent='Annulation…';}
    if(state)state.textContent='Annulation en cours';
    try{
      const response=await fetch(SUPABASE_URL+'/functions/v1/hesed-store-order-cancel',{
        method:'POST',headers:{...authHeaders(),'Content-Type':'application/json'},
        body:JSON.stringify({order_id:orderId}),cache:'no-store'
      });
      const payload=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(payload.error||'ORDER_CANCEL_HTTP_'+response.status);
      card.dataset.selectedOrderId='';
      if(state)state.textContent='Demande annulée';
      if(hint)hint.textContent='Votre demande a été annulée. Aucun paiement ni droit n’a été activé.';
      await refreshDraftOrderState(activeStoreOffers.get(card.dataset.selectedOfferCode||'')||{code:card.dataset.selectedOfferCode||'',validation_status:'draft',is_active:false});
    }catch(error){
      console.warn('[Hesed Store] annulation impossible',error);
      if(state)state.textContent='Annulation impossible';
      if(hint)hint.textContent=error.message==='ORDER_NOT_CANCELLABLE'?'Cette demande a déjà un paiement en cours ou a été traitée. Contactez le support pour une annulation sécurisée.':'Impossible d’annuler la demande pour le moment. Réessayez.';
      if(button){button.disabled=false;button.textContent='Réessayer l’annulation';}
    }
  }

  function refreshSoftpayPreview(offer){
    if(!card)return;
    const current=offer||activeStoreOffers.get(card.dataset.selectedOfferCode||'');
    if(!current||current.price_minor==null)return;
    const base=Math.round(Number(current.price_minor)),network=card.dataset.softpayNetwork||'moov_bf';
    const rate=network==='orange_bf'?0.04:0.0375;
    const fee=Math.ceil(base*rate),total=base+fee,currency=current.currency||'XOF';
    const fmt=n=>Number(n).toLocaleString('fr-FR')+' '+currency;
    const baseNode=card.querySelector('#hcSoftpayBase'),feeNode=card.querySelector('#hcSoftpayFees'),totalNode=card.querySelector('#hcSoftpayAmount');
    if(baseNode)baseNode.textContent=fmt(base);
    if(feeNode)feeNode.textContent=fmt(fee);
    if(totalNode)totalNode.textContent=fmt(total);
    const totalLabel=card.querySelector('.hc-softpay-total span');if(totalLabel)totalLabel.textContent='Total estimé (offre + frais opérateur)';
    const ussd=card.querySelector('#hcUssdCode'),label=card.querySelector('#hcUssdLabel');
    if(ussd)ussd.textContent=network==='orange_bf'?'*144*4*6*'+base+'#':'*555*6#';
    if(label)label.textContent=network==='orange_bf'?'Code Orange · montant de l’offre hors frais':'Code Moov pour confirmer le paiement';
  }
  function selectSoftpayNetwork(network){
    if(!card)return;
    const orange=network==='orange_bf';card.dataset.softpayNetwork=network;
    const a=card.querySelector('#hcMethodOrange'),m=card.querySelector('#hcMethodMoov');
    if(a)a.setAttribute('aria-pressed',String(orange));if(m)m.setAttribute('aria-pressed',String(!orange));
    const otp=card.querySelector('#hcOtpField'),help=card.querySelector('#hcSoftpayHelp');
    if(otp)otp.hidden=!orange;
    if(help)help.textContent=orange
      ?'Composez le code avec le montant de l’offre (hors frais). Orange Money ajoute les frais opérateur au débit ; saisissez ensuite le code OTP reçu par SMS.'
      :'Copiez *555*6# et composez-le sur votre téléphone Moov Money pour suivre les instructions de confirmation. Si une demande de paiement apparaît, validez-la sur votre téléphone.';
    refreshSoftpayPreview();
  }
  async function startStoreCheckout(){
    if(!card)return;
    const active=currentSession(),orderId=card.dataset.selectedOrderId||'';
    const button=card.querySelector('#hcPayOrder'),state=card.querySelector('#hcOrderState'),hint=card.querySelector('#hcOrderHint');
    const phone=(card.querySelector('#hcPayPhone')?.value||'').trim().replace(/[\s-]/g,'');
    const network=card.dataset.softpayNetwork||'moov_bf';
    const otp=(card.querySelector('#hcPayOtp')?.value||'').trim();
    if(!active?.access_token||!orderId){if(hint)hint.textContent='Connectez-vous et enregistrez une demande avant de payer.';return;}
    if(!/^\+?226[0-9]{8}$/.test(phone)){if(hint)hint.textContent='Saisissez un numéro burkinabè valide au format +226 XX XX XX XX.';card.querySelector('#hcPayPhone')?.focus();return;}
    if(network==='orange_bf'&&!/^\d{4,8}$/.test(otp)){if(hint)hint.textContent='Saisissez le code préalable fourni par Orange après la procédure USSD.';card.querySelector('#hcPayOtp')?.focus();return;}
    const offerCode=card.dataset.selectedOfferCode||'',offer=activeStoreOffers.get(offerCode);
    if(!offer||offer.is_active!==true||offer.validation_status!=='validated'){if(hint)hint.textContent='Le prix et les conditions de cette offre ne sont pas encore validés.';return;}
    if(button){button.disabled=true;button.textContent='Envoi de la demande…';}
    if(state)state.textContent='Préparation du paiement sécurisé';
    try{
      const idempotency=(window.crypto&&typeof window.crypto.randomUUID==='function')?window.crypto.randomUUID():('hesed-pay-'+Date.now()+'-'+Math.random().toString(36).slice(2));
      const response=await fetch(SUPABASE_URL+'/functions/v1/hesed-store-softpay',{
        method:'POST',headers:{...authHeaders(),'Content-Type':'application/json','Idempotency-Key':idempotency},
        body:JSON.stringify({order_id:orderId,idempotency_key:idempotency,phone,network,otp:otp||null}),cache:'no-store'
      });
      const payload=await response.json().catch(()=>({}));if(!response.ok)throw new Error(payload.error||'STORE_SOFTPAY_HTTP_'+response.status);
      if(payload.checkout_url)throw new Error('NETWORK_REQUIRES_HOSTED_CHECKOUT');
      if(!payload.payment_id)throw new Error('SOFTPAY_PAYMENT_ID_MISSING');
      card.dataset.activePaymentId=payload.payment_id;card.dataset.paymentPolls='0';
      if(state)state.textContent='Demande envoyée';
      if(hint)hint.textContent=payload.instructions||'La demande de paiement a été envoyée à votre téléphone. Confirmez-la sur votre appareil.';
      if(button){button.disabled=false;button.textContent='Vérifier le paiement';}
      verifierPaiementBoutique(payload.payment_id);
    }catch(error){
      console.warn('[Hesed Store] softpay failed',error);if(state)state.textContent='Paiement non démarré';
      if(hint)hint.textContent=error.message==='NETWORK_REQUIRES_HOSTED_CHECKOUT'?'Ce réseau a renvoyé une page de paiement externe. Aucun forfait n’a été activé ; choisissez Moov ou contactez le support.':error.message==='ORANGE_PREPAYMENT_OTP_REQUIRED'?'Orange demande le code préalable USSD avant le paiement.':error.message==='CHECKOUT_DISABLED'?'Les paiements de la boutique ne sont pas encore activés côté serveur.':'Le paiement n’a pas pu être préparé. Aucun quota ni forfait n’a été activé.';
      if(button){button.disabled=false;button.textContent='Réessayer le paiement';}
    }
  }
  async function verifierPaiementBoutique(paymentId){
    if(!card||!paymentId)return;const active=currentSession(),button=card.querySelector('#hcPayOrder'),state=card.querySelector('#hcOrderState'),hint=card.querySelector('#hcOrderHint');if(!active?.access_token)return;
    if(button){button.disabled=true;button.textContent='Vérification…';}
    try{
      const response=await fetch(SUPABASE_URL+'/functions/v1/hesed-store-payment-status',{method:'POST',headers:{...authHeaders(),'Content-Type':'application/json'},body:JSON.stringify({payment_id:paymentId}),cache:'no-store'});
      const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||'PAYMENT_STATUS_HTTP_'+response.status);
      if(result.status==='succeeded'){if(state)state.textContent='Paiement confirmé';if(hint)hint.textContent='Paiement confirmé. Votre offre est maintenant activée.';card.dataset.activePaymentId='';if(button)button.hidden=true;await refresh(true);return;}
      if(['failed','cancelled','expired'].includes(result.status)){if(state)state.textContent='Paiement non abouti';if(hint)hint.textContent='Le paiement n’a pas été confirmé. Vous pouvez réessayer.';card.dataset.activePaymentId='';if(button){button.disabled=false;button.textContent='Réessayer le paiement';}return;}
      if(state)state.textContent='En attente de confirmation';if(hint)hint.textContent='Validez la demande sur votre téléphone. Hesed vérifie automatiquement la confirmation.';
      if(button){button.disabled=false;button.textContent='Vérifier le paiement';}
      if(card.dataset.activePaymentId===paymentId){const attempts=Number(card.dataset.paymentPolls||0)+1;card.dataset.paymentPolls=String(attempts);if(attempts<24)window.setTimeout(()=>verifierPaiementBoutique(paymentId),5000);}
    }catch(error){console.warn('[Hesed Store] payment status unavailable',error);if(state)state.textContent='Vérification momentanément indisponible';if(hint)hint.textContent='La demande a été envoyée. Réessayez de vérifier le statut dans quelques instants.';if(button){button.disabled=false;button.textContent='Vérifier le paiement';}}
  }

  async function processStorePaymentReturn(){
    const params=new URLSearchParams(window.location.search);
    const paymentId=params.get('payment_id');
    if(params.get('hesed_store_return')!=='1'||!paymentId)return;
    const active=currentSession();
    if(!active?.access_token)return;
    try{
      const response=await fetch(SUPABASE_URL+'/functions/v1/hesed-store-payment-status',{
        method:'POST',headers:{...authHeaders(),'Content-Type':'application/json'},
        body:JSON.stringify({payment_id:paymentId}),cache:'no-store'
      });
      const result=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(result.error||'STORE_PAYMENT_STATUS_HTTP_'+response.status);
      setMessage(result.status==='succeeded'?'Paiement confirmé. Votre forfait est activé.':result.status==='pending'?'Le paiement est encore en attente de confirmation.':'Le paiement n’a pas été confirmé.',result.status==='succeeded'?'success':'');
      if(result.status==='succeeded')await refresh(true);
      params.delete('hesed_store_return');params.delete('payment_id');
      const next=window.location.pathname+(params.toString()?'?'+params.toString():'')+window.location.hash;
      history.replaceState(history.state,'',next);
    }catch(error){
      console.warn('[Hesed Store] status check failed',error);
      setMessage('Impossible de confirmer le paiement pour le moment. Aucun droit ne sera ajouté sans confirmation du serveur.','error');
    }
  }

  async function refresh(showErrors) {
    if (!card) createCard();
    if (!card || !SUPABASE_URL) return;
    refreshCatalog().catch((error) => console.warn('[Hesed Cloud] catalogue indisponible', error));
    const active = currentSession();
    const button = card.querySelector('#hesedCloudRefresh');
    if (!active || !active.id || !active.access_token) {
      card.querySelector('#hesedCloudStatus').textContent = 'Connexion requise';
      card.querySelector('#hesedCloudUsage').textContent = 'Connectez-vous';
      card.querySelector('#hesedCloudQuota').textContent = 'Votre quota apparaîtra ici après connexion.';
      return;
    }
    if (button) button.disabled = true;
    try {
      const [usage, subscription, entitlements, downloadBalance] = await Promise.all([
        readUsage(active),
        readSubscription(active),
        readEntitlements(active).catch(() => []),
        readDownloadBalance().catch(() => 0)
      ]);
      const used = Number(usage.bytes_used) || 0;
      const limit = Number(usage.storage_limit_bytes) || BASE_QUOTA;
      const count = Number(usage.documents_count) || 0;
      const percent = limit > 0 ? Math.min(100, used / limit * 100) : 0;
      card.querySelector('#hesedCloudUsage').textContent = formatBytes(used) + ' / ' + formatBytes(limit);
      card.querySelector('#hesedCloudQuota').textContent = 'Quota actuel : ' + formatBytes(limit);
      card.querySelector('#hesedCloudDocs').textContent = count + (count > 1 ? ' documents' : ' document');
      const extras = (Array.isArray(entitlements) ? entitlements : []).reduce((sum, row) => {
        const quantity = Math.max(0, Number(row.quantity) || 0);
        if (row.entitlement_type === 'storage_bytes') sum.storage += quantity;
        if (row.entitlement_type === 'download_credits') sum.downloads += quantity;
        if (row.entitlement_type === 'ad_slot') sum.ads += quantity;
        return sum;
      }, { storage: 0, downloads: 0, ads: 0 });
      const extraParts = [];
      if (extras.storage) extraParts.push('Stockage : ' + formatBytes(extras.storage));
      if (extras.downloads) extraParts.push(downloadBalance.toLocaleString('fr-FR') + ' téléchargements restants');
      if (extras.ads) extraParts.push(extras.ads.toLocaleString('fr-FR') + ' emplacement(s) publicitaire(s)');
      card.querySelector('#hesedCloudEntitlements').textContent = extraParts.length
        ? 'Droits supplémentaires actifs : ' + extraParts.join(' · ')
        : 'Droits supplémentaires actifs : aucun';
      card.querySelector('#hesedCloudProgress').style.width = percent.toFixed(1) + '%';
      card.querySelector('#hesedCloudTrack').setAttribute('aria-valuenow', String(Math.round(percent)));
      const isActive = subscription && subscription.status === 'active' && subscription.current_period_end && Date.parse(subscription.current_period_end) > Date.now();
      const status = card.querySelector('#hesedCloudStatus');
      status.textContent = isActive ? 'Forfait actif' : 'Quota de base';
      if (isActive) {
        card.querySelector('#hesedCloudQuota').textContent = 'Hesed Cloud actif jusqu’au ' + new Date(subscription.current_period_end).toLocaleDateString('fr-FR');
      }
      if (showErrors) setMessage('Informations de stockage actualisées.', 'success');
    } catch (error) {
      console.warn('[Hesed Cloud] actualisation impossible', error);
      if (showErrors) setMessage('Impossible de charger le quota. Réessayez dans un instant.', 'error');
    } finally {
      if (button) button.disabled = false;
    }
  }

  function init() {
    createCard();
    refresh(false);
    const waitReturn=()=>{if(currentSession()?.access_token){processStorePaymentReturn();return;}setTimeout(waitReturn,500);};
    waitReturn();
    if (refreshTimer) window.clearInterval(refreshTimer);
    refreshTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') refresh(false);
    }, 30000);
  }

  window.hesedCloudRefresh = function () { return refresh(false); };
  document.addEventListener('DOMContentLoaded', init, { once: true });
  window.addEventListener('focus', () => refresh(false));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refresh(false);
  });
  // Le session globale arrive parfois après les scripts différés (retour OAuth).
  let tries = 0;
  const waitForSession = window.setInterval(() => {
    tries += 1;
    if (currentSession()?.access_token) {
      createCard();
      refresh(false);
      window.clearInterval(waitForSession);
    } else if (tries >= 30) {
      window.clearInterval(waitForSession);
    }
  }, 1000);
})();
