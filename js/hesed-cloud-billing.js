(function () {
  'use strict';

  const PLAN_CODE = 'cloud-4g-monthly';
  const ALLOWED_CHECKOUT_HOSTS = new Set(['pay.saspay.me', 'checkout.saspay.me']);
  const BASE_QUOTA = 1000000000;
  const SUPABASE_URL = String(window.HES_SUPABASE_URL || '').replace(/\/+$/, '');
  const ANON_KEY = window.HES_SUPABASE_ANON_KEY || '';
  let card = null;
  let refreshTimer = null;
  let storeReturnCheckInFlight = false;
  let storeReturnCheckTimer = null;
  let storeReturnRetryCount = 0;
  let storeReturnPaymentId = '';
  const STORE_RETURN_RETRY_DELAY = 15000;
  const STORE_RETURN_MAX_RETRIES = 20;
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
      #hesedCloudBillingCard .hc-downloads{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:12px;margin-top:12px;padding:14px;border:1px solid var(--hc-border);border-radius:16px;background:linear-gradient(125deg,color-mix(in srgb,var(--hc-accent) 8%,var(--hc-paper)),var(--hc-paper))}
      #hesedCloudBillingCard .hc-download-copy{min-width:0}
      #hesedCloudBillingCard .hc-download-label{color:var(--hc-muted);font-size:.7rem;font-weight:750}
      #hesedCloudBillingCard .hc-download-count{display:flex;align-items:baseline;gap:6px;margin-top:4px}
      #hesedCloudBillingCard .hc-download-count strong{color:var(--hc-text);font-size:1.55rem;font-weight:950;letter-spacing:-.04em;font-variant-numeric:tabular-nums}
      #hesedCloudBillingCard .hc-download-count span{color:var(--hc-muted);font-size:.69rem}
      #hesedCloudBillingCard .hc-download-track{height:7px;margin-top:9px;overflow:hidden;border-radius:99px;background:color-mix(in srgb,var(--hc-accent) 12%,transparent)}
      #hesedCloudBillingCard .hc-download-progress{height:100%;width:0;border-radius:inherit;background:var(--hc-accent);transition:width .25s ease}
      #hesedCloudBillingCard .hc-download-foot{display:block;margin-top:7px;color:var(--hc-muted);font-size:.64rem;line-height:1.4}
      #hesedCloudBillingCard .hc-download-mark{display:grid;place-items:center;width:40px;height:40px;border:1px solid var(--hc-border);border-radius:13px;background:color-mix(in srgb,var(--hc-accent) 12%,var(--hc-paper));color:var(--hc-accent);font-size:1.05rem;font-weight:900}
      @media(max-width:520px){#hesedCloudBillingCard{padding:15px}#hesedCloudBillingCard .hc-status{max-width:42%}#hesedCloudBillingCard .hc-downloads{grid-template-columns:minmax(0,1fr) 36px;padding:12px}#hesedCloudBillingCard .hc-download-mark{width:36px;height:36px}}

      #hesedCloudBillingCard .hc-shop{margin-top:14px;border:1px solid var(--hc-border);border-radius:17px;overflow:hidden;background:color-mix(in srgb,var(--hc-paper) 94%,var(--hc-accent) 6%)}
      #hesedCloudBillingCard .hc-shop-toggle{display:flex;width:100%;align-items:center;gap:11px;padding:13px;background:transparent;border:0;color:var(--hc-text);text-align:left;cursor:pointer}
      #hesedCloudBillingCard .hc-shop-mark{display:grid;place-items:center;width:37px;height:37px;flex:none;border-radius:12px;background:var(--hc-accent);color:#fff;font-weight:900}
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
      #hesedCloudBillingCard .hc-modal-mark{display:grid;place-items:center;width:42px;height:42px;flex:none;border-radius:13px;object-fit:contain;background:transparent;box-shadow:none}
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
      #hesedCloudBillingCard .hc-payment-foot{display:block;margin-top:8px;color:var(--hc-muted);font-size:.59rem;line-height:1.45;text-align:center}\n      #hesedCloudBillingCard .hc-order-actions{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;margin-top:10px}\n      #hesedCloudBillingCard .hc-order-button{display:block;width:100%;min-height:46px;margin:0;padding:11px 13px;border:1px solid var(--hc-accent);border-radius:13px;background:var(--hc-accent);color:#fff;font-size:.73rem;font-weight:850;cursor:pointer}\n      #hesedCloudBillingCard .hc-order-button[hidden]{display:none!important}\n      #hesedCloudBillingCard .hc-order-button.secondary{border-color:var(--hc-border);background:transparent;color:var(--hc-text)}\n      #hesedCloudBillingCard .hc-order-button:disabled{opacity:.58;cursor:not-allowed}
      #hesedCloudBillingCard .hc-softpay{display:grid;gap:11px;margin-top:12px;padding:14px;border:1px solid var(--hc-border);border-radius:16px;background:color-mix(in srgb,var(--hc-paper) 92%,var(--hc-accent) 8%)}
      #hesedCloudBillingCard .hc-softpay[hidden]{display:none!important}
      #hesedCloudBillingCard .hc-softpay label{display:grid;gap:6px;color:var(--hc-text);font-size:.7rem;font-weight:800}
      #hesedCloudBillingCard .hc-softpay input,#hesedCloudBillingCard .hc-softpay select{width:100%;min-height:44px;padding:10px 12px;border:1px solid var(--hc-border);border-radius:12px;background:var(--hc-paper);color:var(--hc-text);font:inherit;font-size:.78rem}
      #hesedCloudBillingCard .hc-softpay-note{margin:0;color:var(--hc-muted);font-size:.67rem;line-height:1.5}
#hesedCloudBillingCard .hc-network-options{display:grid;grid-template-columns:1fr 1fr;gap:9px}
#hesedCloudBillingCard .hc-network-option{display:flex;align-items:center;gap:9px;min-height:58px;padding:9px 11px;border:1px solid var(--hc-border);border-radius:13px;background:var(--hc-paper);color:var(--hc-text);font:inherit;text-align:left;cursor:pointer}
#hesedCloudBillingCard .hc-network-option[aria-checked=true]{border-color:var(--hc-accent);box-shadow:0 0 0 2px color-mix(in srgb,var(--hc-accent) 18%,transparent)}
#hesedCloudBillingCard .hc-network-logo{display:grid;place-items:center;width:54px;height:38px;flex:none;overflow:hidden;border-radius:8px;background:#fff}
#hesedCloudBillingCard .hc-network-logo img,#hesedCloudBillingCard .hc-network-logo svg{display:block;width:100%;height:100%;object-fit:contain}
#hesedCloudBillingCard .hc-network-logo.orange{background:#fff}
#hesedCloudBillingCard .hc-network-logo.moov{background:#fff}
#hesedCloudBillingCard .hc-softpay-brand img{width:36px;height:36px;object-fit:contain;border-radius:9px;background:var(--hc-paper)}
#hesedCloudBillingCard .hc-softpay-brand{display:flex;align-items:center;gap:10px;margin:0 0 10px}
#hesedCloudBillingCard .hc-softpay-brand img{width:36px;height:36px;object-fit:contain;border-radius:9px}
#hesedCloudBillingCard .hc-softpay-brand strong{font-size:.78rem;font-weight:900}
#hesedCloudBillingCard .hc-network-name{font-size:.72rem;font-weight:850}
#hesedCloudBillingCard .hc-network-select{position:absolute!important;width:1px!important;height:1px!important;padding:0!important;margin:-1px!important;overflow:hidden!important;clip:rect(0,0,0,0)!important;white-space:nowrap!important;border:0!important}
#hesedCloudBillingCard .hc-ussd-card{display:grid;gap:8px;padding:12px;border:1px solid var(--hc-border);border-radius:13px;background:color-mix(in srgb,var(--hc-accent) 8%,var(--hc-paper))}
#hesedCloudBillingCard .hc-ussd-code{display:block;padding:11px;border:1px dashed var(--hc-border);border-radius:10px;background:var(--hc-paper);color:var(--hc-text);font-family:ui-monospace,monospace;font-size:.95rem;font-weight:900;letter-spacing:.04em;text-align:center;overflow-wrap:anywhere}
#hesedCloudBillingCard .hc-ussd-copy{min-height:39px;padding:8px 12px;border:1px solid var(--hc-border);border-radius:10px;background:var(--hc-paper);color:var(--hc-text);font-size:.7rem;font-weight:850}
#hesedCloudBillingCard .hc-softpay-submit{width:100%;min-height:46px;border:0;border-radius:13px;background:var(--hc-accent);color:#fff;font-weight:900;font-size:.76rem}
#hesedCloudBillingCard .hc-softpay-submit:disabled{opacity:.58;cursor:not-allowed}

      #hesedCloudBillingCard .hc-modal-footer{display:flex;justify-content:flex-end;margin-top:13px}
      #hesedCloudBillingCard .hc-modal-footer .hc-button{min-width:104px;min-height:41px}
      @media(max-width:520px){#hesedCloudBillingCard .hc-dialog{width:calc(100vw - 24px);max-height:86dvh;border-radius:24px}#hesedCloudBillingCard .hc-modal-hero{padding:18px 18px 17px}#hesedCloudBillingCard .hc-modal-content{padding:15px 16px 17px}#hesedCloudBillingCard .hc-modal-benefits{gap:7px}}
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
      <section class="hc-downloads" aria-label="Quota de téléchargements">
        <div class="hc-download-copy">
          <div class="hc-download-label">Crédits de téléchargement</div>
          <div class="hc-download-count"><strong id="hesedDownloadBalance">—</strong><span id="hesedDownloadTotal">sur — crédits</span></div>
          <div class="hc-download-track" role="progressbar" aria-label="Crédits de téléchargement consommés" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" id="hesedDownloadTrack"><div class="hc-download-progress" id="hesedDownloadProgress"></div></div>
          <small class="hc-download-foot" id="hesedDownloadFoot">Votre solde sera actualisé automatiquement après chaque téléchargement.</small>
        </div>
        <span class="hc-download-mark" aria-hidden="true">↓</span>
      </section>
      <div class="hc-shop">
        <button class="hc-shop-toggle" id="hesedCloudShopToggle" type="button" aria-expanded="false" aria-controls="hesedCloudShopPanel">
          <span class="hc-shop-mark" aria-hidden="true">H</span>
          <span class="hc-shop-copy"><strong>Boutique Hesed</strong><small>Stockage, téléchargements et visibilité</small></span>
          <span class="hc-shop-count" id="hcShopCount">14 offres à valider</span><span class="hc-shop-chevron" aria-hidden="true">⌄</span>
        </button>
        <div class="hc-shop-panel" id="hesedCloudShopPanel" hidden>
          <p class="hc-shop-intro">Consultez le catalogue et enregistrez une demande en brouillon. Les tarifs et conditions ne deviennent applicables qu’après validation.</p>
          <div class="hc-shop-group"><div class="hc-shop-group-title"><span>Stockage Cloud</span><small>+40 quotas avec chaque offre</small></div>
            <button class="hc-offer" data-hc-code="storage-4gb-monthly" data-hc-title="Stockage · 4 Go" data-hc-price="Prix à confirmer" data-hc-detail="Ajout de 4 Go à votre espace personnel, avec 40 quotas de téléchargement supplémentaires."><span><strong>4 Go supplémentaires</strong><small>+40 quotas de téléchargement</small></span><b>À confirmer</b><i>›</i></button>
            <button class="hc-offer" data-hc-code="storage-8gb-monthly" data-hc-title="Stockage · 8 Go" data-hc-price="Prix à confirmer" data-hc-detail="Ajout de 8 Go à votre espace personnel, avec 40 quotas de téléchargement supplémentaires."><span><strong>8 Go supplémentaires</strong><small>+40 quotas de téléchargement</small></span><b>À confirmer</b><i>›</i></button>
            <button class="hc-offer hc-offer-featured" data-hc-code="storage-16gb-monthly" data-hc-title="Stockage · 16 Go" data-hc-price="Prix à confirmer" data-hc-detail="Ajout de 16 Go à votre espace personnel, avec 40 quotas de téléchargement supplémentaires."><span><strong>16 Go supplémentaires</strong><small>Offre mise en avant · +40 quotas</small></span><b>À confirmer</b><i>›</i></button>
            <button class="hc-offer" data-hc-code="storage-32gb-monthly" data-hc-title="Stockage · 32 Go" data-hc-price="Prix à confirmer" data-hc-detail="Ajout de 32 Go à votre espace personnel, avec 40 quotas de téléchargement supplémentaires."><span><strong>32 Go supplémentaires</strong><small>+40 quotas de téléchargement</small></span><b>À confirmer</b><i>›</i></button>
            <button class="hc-offer" data-hc-code="storage-64gb-monthly" data-hc-title="Stockage · 64 Go" data-hc-price="Prix à confirmer" data-hc-detail="Ajout de 64 Go à votre espace personnel, avec 40 quotas de téléchargement supplémentaires."><span><strong>64 Go supplémentaires</strong><small>+40 quotas de téléchargement</small></span><b>À confirmer</b><i>›</i></button>
            <button class="hc-offer" data-hc-code="storage-128gb-monthly" data-hc-title="Stockage · 128 Go" data-hc-price="Prix à confirmer" data-hc-detail="Ajout de 128 Go à votre espace personnel, avec 40 quotas de téléchargement supplémentaires."><span><strong>128 Go supplémentaires</strong><small>+40 quotas de téléchargement</small></span><b>À confirmer</b><i>›</i></button>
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
            <span class="hc-modal-brand"><img class="hc-modal-mark" src="/icon-192-1.png" alt="Logo Hesed"><span>HESED CLOUD<small>VOTRE ESPACE, VOTRE LIBERTÉ</small></span></span>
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
            <div class="hc-order-actions">
              <button class="hc-order-button" id="hcDraftOrder" type="button">Enregistrer ma demande</button>
              <button class="hc-order-button" id="hcPayOrder" type="button" hidden>Payer maintenant</button>
              <section class="hc-softpay" id="hcSoftpayForm" hidden aria-label="Paiement sécurisé Hesed">
                <div class="hc-softpay-brand"><img src="/icon-512-1.png" alt="Logo Hesed Archives" onerror="this.hidden=true;this.nextElementSibling.textContent='Hesed Archives'"><strong>Paiement sécurisé Hesed</strong></div>
                <p class="hc-softpay-note">Payez directement depuis Hesed. Une demande de validation sera envoyée sur votre téléphone selon le réseau choisi.</p>
                <div class="hc-softpay-network"><span class="hc-softpay-note">Réseau mobile money</span><div class="hc-network-options" id="hcSoftpayNetworkOptions" role="radiogroup" aria-label="Réseau mobile money"></div><select class="hc-network-select" id="hcSoftpayNetwork" aria-hidden="true" tabindex="-1"><option value="">Choisir un réseau</option></select></div>
<label>Numéro de téléphone<input id="hcSoftpayPhone" type="tel" inputmode="tel" autocomplete="tel" placeholder="+226 70 12 34 56" maxlength="16"></label>
<div id="hcSoftpayOtpWrap" hidden><p class="hc-softpay-note" id="hcSoftpayOtpHint"></p><div class="hc-ussd-card" id="hcSoftpayUssdCard" hidden><span class="hc-softpay-note">Code USSD à composer pour obtenir votre code OTP</span><code class="hc-ussd-code" id="hcSoftpayUssdCode">—</code><button class="hc-ussd-copy" id="hcSoftpayCopyUssd" type="button">Copier le code USSD</button><label>Code préalable de paiement<input id="hcSoftpayOtp" type="text" inputmode="numeric" autocomplete="one-time-code" placeholder="Code reçu après composition" maxlength="8"></label></div></div>
<p class="hc-softpay-note" id="hcSoftpayFeeSummary">Les frais éventuels seront indiqués avant la validation.</p>
<p class="hc-softpay-note" id="hcSoftpayStatus" role="status" aria-live="polite"></p>
<button class="hc-softpay-submit" id="hcSoftpaySubmit" type="button">Envoyer la demande de paiement</button>
              </section>
              <button class="hc-order-button secondary" id="hcCancelOrder" type="button" hidden>Annuler la demande</button>
            </div>
            <small class="hc-payment-foot" id="hcOrderFoot">Une demande enregistrée ne réserve aucun quota et ne déclenche aucun paiement.</small>
          </section>
          <div class="hc-modal-footer"><button class="hc-button" type="button" data-hc-close>Fermer</button></div>
        </div>
      </dialog>
    `;
    anchor.insertAdjacentElement('afterend', section);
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
    section.querySelector('#hcPayOrder')?.addEventListener('click', showSoftpayForm);
    section.querySelector('#hcSoftpayNetwork')?.addEventListener('change', updateSoftpayOtp);
section.querySelector('#hcSoftpayNetworkOptions')?.addEventListener('click', (event) => {const choice=event.target.closest('[data-hc-network]');if(!choice)return;const select=section.querySelector('#hcSoftpayNetwork');if(select){select.value=choice.dataset.hcNetwork||'';select.dispatchEvent(new Event('change',{bubbles:true}));}});
section.querySelector('#hcSoftpayCopyUssd')?.addEventListener('click', copySoftpayUssd);
section.querySelector('#hcSoftpaySubmit')?.addEventListener('click', submitSoftpayPayment);
    section.querySelector('#hcCancelOrder')?.addEventListener('click', cancelStoreOrder);
    section.querySelectorAll('[data-hc-title]').forEach((offer) => offer.addEventListener('click', () => {
      section.dataset.selectedOfferCode = offer.dataset.hcCode || '';
      refreshDraftOrderState(activeStoreOffers.get(offer.dataset.hcCode||'')||{code:offer.dataset.hcCode||'',validation_status:'draft',is_active:false});
      const title = offer.dataset.hcTitle || 'Détail de l’offre';
      const category = title.split(' · ')[0];
      const value = title.split(' · ').slice(1).join(' · ') || title;
      const bonus = category === 'Stockage'
        ? '+40 quotas de téléchargement'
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
    if (!response.ok) throw new Error('ENTITLEMENTS_HTTP_' + response.status);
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
    if(!response.ok) {
      const detail=await response.text().catch(()=> '');
      throw new Error('DOWNLOAD_BALANCE_HTTP_'+response.status+(detail?' '+detail.slice(0,180):''));
    }
    const value=await response.json();
    const balance=Number(value);
    if(!Number.isFinite(balance)||balance<0) throw new Error('DOWNLOAD_BALANCE_INVALID_RESPONSE');
    return balance;
  }

  async function readSubscription(active) {
    const response = await fetch(
      SUPABASE_URL + '/rest/v1/hesed_subscriptions?select=status,current_period_end,started_at&user_id=eq.' +
      encodeURIComponent(active.id) + '&status=in.(active,pending,grace_period,suspended)&order=status.asc,created_at.desc&limit=1',
      { headers: { ...authHeaders(), Accept: 'application/json' }, cache: 'no-store' }
    );
    if (!response.ok) throw new Error('SUBSCRIPTION_HTTP_' + response.status);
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
    const foot=card.querySelector('#hcOrderFoot');
    const button=card.querySelector('#hcDraftOrder'),pay=card.querySelector('#hcPayOrder');
    const cancel=card.querySelector('#hcCancelOrder');
    const active=currentSession(),liveOffer=activeStoreOffers.get(offer.code);
    if(!active?.access_token){
      if(state)state.textContent='Connexion requise';
      if(hint)hint.textContent='Connectez-vous pour enregistrer ou gérer une demande.';
      if(foot)foot.textContent='Aucun paiement ne peut être lancé sans connexion.';
      if(button){button.disabled=false;button.textContent='Se connecter pour demander';}
      if(pay)pay.hidden=true;
      if(cancel)cancel.hidden=true;
      return;
    }
    try{
      const url=SUPABASE_URL+'/rest/v1/hesed_store_orders?select=id,status,created_at,offer_snapshot,payment_transaction_id&status=in.(draft,pending,failed,cancelled,fulfilled)&offer_snapshot->>code=eq.'+
        encodeURIComponent(offer.code)+'&order=created_at.desc&limit=1';
      const response=await fetch(url,{headers:{...authHeaders(),Accept:'application/json'},cache:'no-store'});
      if(!response.ok)throw new Error('ORDER_READ_HTTP_'+response.status);
      const rows=await response.json();
      const existing=Array.isArray(rows)?rows.find(row=>row.offer_snapshot?.code===offer.code):null;
      const validated=!!liveOffer&&liveOffer.is_active===true&&liveOffer.validation_status==='validated';
      if(existing){
        card.dataset.selectedOrderId=existing.id;
        const status=existing.status;
        const draft=status==='draft',pending=status==='pending',fulfilled=status==='fulfilled',closed=status==='failed'||status==='cancelled';
        if(pending&&existing.payment_transaction_id)pollSoftpayPayment(existing.payment_transaction_id);
        if(state)state.textContent=fulfilled?'Offre activée':pending?'Paiement en attente':status==='failed'?'Paiement échoué':status==='cancelled'?'Demande annulée':'Demande enregistrée';
if(hint)hint.textContent=fulfilled?'Le paiement a été confirmé et vos droits sont déjà actifs. Aucun nouveau paiement n’est nécessaire.':pending?'Une session de paiement est en attente. Ne relancez pas la validation : Hesed vérifie déjà la confirmation.':status==='cancelled'?'Cette demande est annulée. Vous pouvez en créer une nouvelle.':status==='failed'?'La tentative précédente a échoué. Créez une nouvelle demande pour recommencer.':'Votre demande est prête. Aucun droit n’est activé avant confirmation effective du paiement.';
if(foot)foot.textContent=fulfilled?'Cette commande est terminée. Votre quota et vos crédits ont été actualisés.':pending?'L’annulation sera vérifiée avant la fermeture de cette demande.':closed?'Aucun quota ni stockage n’a été activé pour cette demande.':'Vous pouvez encore annuler cette demande avant de payer.';
if(button){button.disabled=!(closed||fulfilled);button.textContent=closed?'Nouvelle demande':fulfilled?'Acheter à nouveau':'Demande enregistrée';}
if(pay){pay.hidden=!(draft&&validated);pay.disabled=fulfilled||pending;pay.textContent='Payer maintenant';}
if(cancel){cancel.hidden=!(draft||pending);cancel.disabled=false;cancel.textContent=pending?'Annuler le paiement':'Annuler la demande';}
const softpay=card.querySelector('#hcSoftpayForm');if(softpay&&(fulfilled||closed))softpay.hidden=true;
      }else{
        card.dataset.selectedOrderId='';
        if(state)state.textContent=validated?'Offre validée':'En préparation';
        if(hint)hint.textContent=validated
          ?'Enregistrez une demande pour cette offre ; le paiement ne démarre qu’après votre action.'
          :'Cette offre attend encore la validation de son prix et de ses conditions.';
        if(foot)foot.textContent='Une demande enregistrée ne réserve aucun quota et ne déclenche aucun paiement.';
        if(button){button.disabled=false;button.textContent='Enregistrer ma demande';}
        if(pay)pay.hidden=true;
        if(cancel)cancel.hidden=true;
      }
    }catch(error){
      console.warn('[Hesed Cloud] lecture des demandes impossible',error);
      if(state)state.textContent='État indisponible';
      if(hint)hint.textContent='Impossible de vérifier les demandes déjà enregistrées. Réessayez.';
      if(foot)foot.textContent='Aucun nouveau paiement ne sera lancé tant que le statut de la demande n’a pas été vérifié.';
      if(button){button.disabled=false;button.textContent='Réessayer';}
      if(pay)pay.hidden=true;
      if(cancel)cancel.hidden=true;
    }
  }

  async function cancelStoreOrder(){
    if(!card)return;
    const active=currentSession(),orderId=card.dataset.selectedOrderId||'';
    const button=card.querySelector('#hcCancelOrder'),draft=card.querySelector('#hcDraftOrder'),pay=card.querySelector('#hcPayOrder');
    const state=card.querySelector('#hcOrderState'),hint=card.querySelector('#hcOrderHint');
    if(!active?.access_token||!orderId){
      if(hint)hint.textContent='Connectez-vous et sélectionnez une demande avant de l’annuler.';
      return;
    }
    if(!window.confirm('Annuler cette demande ? Un paiement déjà confirmé ne peut pas être annulé ici.'))return;
    if(button){button.disabled=true;button.textContent='Annulation…';}
    if(draft)draft.disabled=true;
    if(pay)pay.disabled=true;
    if(state)state.textContent='Vérification de l’annulation';
    try{
      const response=await fetch(SUPABASE_URL+'/functions/v1/hesed-store-order-cancel',{
        method:'POST',
        headers:{...authHeaders(),'Content-Type':'application/json'},
        body:JSON.stringify({order_id:orderId}),
        cache:'no-store'
      });
      const payload=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(payload.error||'ORDER_CANCEL_HTTP_'+response.status);
      await refreshDraftOrderState(activeStoreOffers.get(card.dataset.selectedOfferCode||'')||{code:card.dataset.selectedOfferCode||'',validation_status:'draft',is_active:false});
      setMessage('Demande annulée.', 'success');
    }catch(error){
      console.warn('[Hesed Store] cancellation failed',error);
      const message=error.message==='PAYMENT_ALREADY_SUCCEEDED'
        ?'Le paiement semble déjà confirmé. Les droits seront vérifiés avant toute autre action.'
        :error.message==='SASPAY_CANCELLATION_UNCONFIRMED'
          ?'L’annulation n’a pas pu être confirmée. La demande reste ouverte.'
          :error.message==='PAYMENT_SESSION_NOT_READY'
            ?'La session de paiement est encore en préparation. Réessayez dans un instant.'
            :'Impossible d’annuler cette demande pour le moment.';
      if(state)state.textContent='Annulation non confirmée';
      if(hint)hint.textContent=message;
      if(button){button.disabled=false;button.textContent='Réessayer l’annulation';}
      if(draft)draft.disabled=false;
      if(pay)pay.disabled=false;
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

  let softpayMethods = [];
let softpayPollingTimer = null;
let softpayPollingId = '';
let softpaySubmitting = false;
let softpayResumeInFlight = false;
const softpayIdempotencyKeys = new Map();
  async function showSoftpayForm(){
    if(!card)return;
    const form=card.querySelector('#hcSoftpayForm'),button=card.querySelector('#hcPayOrder'),status=card.querySelector('#hcSoftpayStatus');
    if(!card.dataset.selectedOrderId){if(status)status.textContent='Enregistrez d’abord votre demande.';return;}
    if(form)form.hidden=false;if(button)button.hidden=true;
    if(status)status.textContent='Chargement des moyens de paiement…';
    try{
      const response=await fetch(SUPABASE_URL+'/functions/v1/hesed-store-softpay',{method:'GET',headers:authHeaders(),cache:'no-store'});
      const payload=await response.json().catch(()=>({}));
      if(!response.ok||!Array.isArray(payload.methods))throw new Error('METHODS_UNAVAILABLE');
      softpayMethods=payload.methods;
      const select=card.querySelector('#hcSoftpayNetwork'),options=card.querySelector('#hcSoftpayNetworkOptions');
if(select)select.innerHTML='<option value="">Choisir un réseau</option>'+softpayMethods.map(m=>'<option value="'+escapeHtml(m.code)+'">'+escapeHtml(m.name)+'</option>').join('');
if(options)options.innerHTML=softpayMethods.map(m=>{
  const orange=m.code==='orange_bf';
  const logo=orange
    ?'<span class="hc-network-logo orange" aria-label="Orange Money"><svg viewBox="0 0 120 72" role="img" aria-hidden="true"><rect x="10" y="4" width="64" height="64" rx="8" fill="#f47721"/><text x="42" y="42" fill="#fff" font-family="Arial,sans-serif" font-size="14" font-weight="700" text-anchor="middle">orange</text><text x="82" y="35" fill="#252525" font-family="Arial,sans-serif" font-size="13" font-weight="700">Money</text></svg></span>'
    :'<span class="hc-network-logo moov" aria-label="Moov Money"><svg viewBox="0 0 120 72" role="img" aria-hidden="true"><path d="M87 13c-9-9-25-10-35 0-9 9-9 23 0 32" fill="none" stroke="#f28b22" stroke-width="9" stroke-linecap="round"/><path d="M94 21c-6-6-15-6-21 0-6 6-6 15 0 21" fill="none" stroke="#0875bd" stroke-width="8" stroke-linecap="round"/><text x="8" y="36" fill="#075b9b" font-family="Arial,sans-serif" font-size="20" font-weight="800">MOOV</text><text x="10" y="57" fill="#075b9b" font-family="Arial,sans-serif" font-size="13" font-weight="700">MONEY</text></svg></span>';
  return '<button class="hc-network-option" type="button" role="radio" aria-checked="false" data-hc-network="'+escapeHtml(m.code)+'">'+logo+'<span class="hc-network-name">'+escapeHtml(m.name)+'</span></button>';
}).join('');
if(softpayMethods.length===1&&select)select.value=softpayMethods[0].code;
updateSoftpayOtp();
      if(status)status.textContent=softpayMethods.length?'Choisissez votre réseau et renseignez votre numéro.':'Aucun réseau disponible pour le moment.';
    }catch(_){if(status)status.textContent='Impossible de charger les réseaux. Réessayez.';}
  }
  function updateSoftpayOtp(){
    if(!card)return;const method=softpayMethods.find(m=>m.code===(card.querySelector('#hcSoftpayNetwork')?.value||''));
    const wrap=card.querySelector('#hcSoftpayOtpWrap'),hint=card.querySelector('#hcSoftpayOtpHint'),ussd=card.querySelector('#hcSoftpayUssdCode');
const selected=activeStoreOffers.get(card.dataset.selectedOfferCode||'');
    const amountForCode=Math.round(Number(selected?.price_minor||0));
    const instruction=String(method?.otp_instructions||'').trim();
    const expandedInstruction=instruction.split('{amount}').join(String(amountForCode));
    if(wrap)wrap.hidden=!(method&&method.otp_required);
    if(hint&&method)hint.textContent=expandedInstruction||'Suivez les instructions de votre opérateur pour obtenir votre code de validation.';
    const codeCard=card.querySelector('#hcSoftpayUssdCard');
    let command='';
    if(method?.otp_required){
      const codeMatch=expandedInstruction.match(/\*[0-9*]+#/);
      command=codeMatch?codeMatch[0]:'';
      // Orange BF officially uses *144*4*6*<amount>#. Moov OTP is normally sent by SMS;
      // never invent a USSD command when the provider does not return one.
      if(!command&&method.code==='orange_bf')command='*144*4*6*'+String(amountForCode)+'#';
    }
    if(codeCard)codeCard.hidden=!command;
    if(ussd){ussd.textContent=command;ussd.dataset.copyValue=command;}
card.querySelectorAll('[data-hc-network]').forEach(option=>option.setAttribute('aria-checked',String(option.dataset.hcNetwork===method?.code)));
const fee=card.querySelector('#hcSoftpayFeeSummary');
    const offer=activeStoreOffers.get(card.dataset.selectedOfferCode||'');
    const amount=Number(offer?.price_minor||0);
    const tier=(method?.tiers||[]).find(t=>amount>=Number(t.min_amount||0)&&(!t.max_amount||amount<=Number(t.max_amount)))||(method?.tiers||[])[0];
    if(fee&&method&&tier&&amount>0){
      const percent=Number(tier.percent||0),fixed=Number(tier.fixed||0),floor=Number(tier.floor_amount||0),cap=tier.cap_amount==null?null:Number(tier.cap_amount);
      let charge=Math.max(amount*percent/100+fixed,floor);if(cap!==null&&Number.isFinite(cap))charge=Math.min(charge,cap);
      if(String(tier.fee_charge_mode||'ADD_ON').toUpperCase()==='DEDUCTED')fee.textContent='Montant du forfait : '+amount.toLocaleString('fr-FR')+' F CFA · Frais opérateur déduits du versement Hesed.';
      else fee.textContent='Montant du forfait : '+amount.toLocaleString('fr-FR')+' F CFA · Frais estimés : '+Math.round(charge).toLocaleString('fr-FR')+' F CFA · Total à payer : '+Math.round(amount+charge).toLocaleString('fr-FR')+' F CFA.';
    }else if(fee)fee.textContent='Les frais éventuels seront indiqués par votre opérateur avant validation.';
  }
  async function copySoftpayUssd(){if(!card)return;const code=card.querySelector('#hcSoftpayUssdCode')?.dataset.copyValue||'',button=card.querySelector('#hcSoftpayCopyUssd'),status=card.querySelector('#hcSoftpayStatus');if(!code){if(status)status.textContent='Aucun code USSD à copier pour ce réseau.';return;}try{if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(code);else{const field=document.createElement('textarea');field.value=code;field.setAttribute('readonly','');field.style.position='fixed';field.style.opacity='0';document.body.appendChild(field);field.select();const copied=document.execCommand('copy');field.remove();if(!copied)throw new Error('COPY_FAILED');}if(button){button.textContent='Code copié';window.setTimeout(()=>{button.textContent='Copier le code USSD';},1800);}if(status)status.textContent='Code copié. Ouvrez Téléphone, collez-le puis lancez l’appel.';}catch(_){if(status)status.textContent='Copie impossible. Maintenez le code affiché pour le copier.';}}
async function submitSoftpayPayment(){if(!card||softpaySubmitting)return;
    const orderId=card.dataset.selectedOrderId||'',network=card.querySelector('#hcSoftpayNetwork')?.value||'';
    const phoneRaw=card.querySelector('#hcSoftpayPhone')?.value||'',otp=card.querySelector('#hcSoftpayOtp')?.value?.trim()||'';
    const phoneDigits=phoneRaw.replace(/[^0-9]/g,'');
    const phone=phoneDigits.startsWith('226')?'+226'+phoneDigits.slice(3):phoneDigits.length===8?'+226'+phoneDigits: '';
    const method=softpayMethods.find(m=>m.code===network),button=card.querySelector('#hcSoftpaySubmit'),status=card.querySelector('#hcSoftpayStatus');
    if(!currentSession()?.access_token||!orderId){if(status)status.textContent='Connectez-vous et sélectionnez une offre.';return;}
    if(!method){if(status)status.textContent='Choisissez un réseau disponible.';return;}
    if(!/^\+226[0-9]{8}$/.test(phone)){if(status)status.textContent='Saisissez un numéro burkinabè valide (+226 XX XX XX XX).';return;}
    if(method.otp_required&&!/^[0-9]{4,8}$/.test(otp)){if(status)status.textContent=method.otp_instructions||'Le code préalable est obligatoire.';return;}
    softpaySubmitting=true;if(button){button.disabled=true;button.textContent='Validation en cours…';}if(status)status.textContent='Préparation du paiement sécurisé…';try{let idempotency=softpayIdempotencyKeys.get(orderId);if(!idempotency){idempotency=(window.crypto&&crypto.randomUUID)?crypto.randomUUID():'hesed-pay-'+Date.now()+'-'+Math.random().toString(36).slice(2);softpayIdempotencyKeys.set(orderId,idempotency);}
      const response=await fetch(SUPABASE_URL+'/functions/v1/hesed-store-softpay',{method:'POST',headers:{...authHeaders(),'Content-Type':'application/json','Idempotency-Key':idempotency},body:JSON.stringify({order_id:orderId,idempotency_key:idempotency,network,phone,otp}),cache:'no-store'});
      const payload=await response.json().catch(()=>({}));if(!response.ok)throw new Error(payload.error||'SOFTPAY_FAILED');
      if(payload.checkout_url){const url=new URL(payload.checkout_url);if(url.protocol!=='https:'||!['pay.saspay.me','checkout.saspay.me'].includes(url.hostname))throw new Error('INVALID_CHECKOUT_URL');window.location.assign(url.href);return;}
      if(status)status.textContent=payload.instructions||'Demande envoyée. Validez-la sur votre téléphone. Hesed vérifie la confirmation. Ne relancez pas la validation.';
if(button){button.disabled=true;button.textContent='Paiement en cours…';}
if(payload.payment_id)pollSoftpayPayment(payload.payment_id);
}catch(error){
      const messages={PAYMENT_NETWORK_UNAVAILABLE:'Ce réseau est momentanément indisponible.',INVALID_PHONE:'Le numéro saisi est invalide.',PREPAYMENT_OTP_REQUIRED:'Le code préalable demandé est obligatoire.',PAYMENT_INITIATION_FAILED:'La demande n’a pas pu être envoyée. Aucun forfait n’a été activé.'};
      if(status)status.textContent=messages[error.message]||'Impossible de démarrer le paiement. Vérifiez les informations.';
if(button){button.disabled=false;button.textContent='Réessayer';}
if(['PAYMENT_INITIATION_FAILED','ORDER_ALREADY_FULFILLED','PAYMENT_ATTEMPT_ALREADY_FINISHED'].includes(error.message))softpayIdempotencyKeys.delete(orderId);
}finally{softpaySubmitting=false;}
}
  function pollSoftpayPayment(paymentId){
    if(!paymentId||softpayPollingId===paymentId)return;
    if(softpayPollingTimer)window.clearTimeout(softpayPollingTimer);
    softpayPollingTimer=null;softpayPollingId=paymentId;let attempts=0;
    const poll=async()=>{
      if(softpayPollingId!==paymentId||!currentSession()?.access_token)return;attempts++;
      try{
        const response=await fetch(SUPABASE_URL+'/functions/v1/hesed-store-payment-status',{method:'POST',headers:{...authHeaders(),'Content-Type':'application/json'},body:JSON.stringify({payment_id:paymentId}),cache:'no-store'});
        const result=await response.json().catch(()=>({}));
        if(response.ok&&result.status==='succeeded'){softpayPollingId='';softpayIdempotencyKeys.delete(card?.dataset.selectedOrderId||'');const s=card?.querySelector('#hcSoftpayStatus');if(s)s.textContent='Paiement confirmé. Votre offre est activée.';setMessage('Paiement confirmé. Votre offre est activée.','success');window.dispatchEvent(new CustomEvent('hesed:quota-updated',{detail:{source:'store-payment',payment_id:paymentId}}));await refresh(true);if(card?.dataset.selectedOfferCode)await refreshDraftOrderState(activeStoreOffers.get(card.dataset.selectedOfferCode)||{code:card.dataset.selectedOfferCode});return;}
if(response.ok&&['failed','cancelled','expired'].includes(result.status)){softpayPollingId='';softpayIdempotencyKeys.delete(card?.dataset.selectedOrderId||'');const st=card?.querySelector('#hcSoftpayStatus');if(st)st.textContent='Le paiement n’a pas abouti. Vous pouvez créer une nouvelle demande.';const b=card?.querySelector('#hcSoftpaySubmit');if(b){b.disabled=false;b.textContent='Réessayer';}setMessage('Le paiement n’a pas abouti. Aucun droit n’a été activé.','error');return;}
      }catch(_){}
      if(attempts<24)softpayPollingTimer=window.setTimeout(poll,10000);else{softpayPollingId='';const s=card?.querySelector('#hcSoftpayStatus');if(s)s.textContent='La confirmation prend plus de temps. Hesed reprendra automatiquement le contrôle ; ne relancez pas le paiement.';}
    };poll();
  }
  async function resumePendingStorePayment(){
    const active=currentSession();
    if(!active?.access_token||!SUPABASE_URL||softpayResumeInFlight)return;
    const params=new URLSearchParams(window.location.search);
    if(params.get('hesed_store_return')==='1')return;
    softpayResumeInFlight=true;
    try{
      const response=await fetch(SUPABASE_URL+'/rest/v1/hesed_store_orders?select=payment_transaction_id&status=eq.pending&payment_transaction_id=not.is.null&order=created_at.desc&limit=1',{
        headers:{...authHeaders(),Accept:'application/json'},cache:'no-store'
      });
      if(!response.ok)throw new Error('PENDING_STORE_PAYMENT_HTTP_'+response.status);
      const rows=await response.json();
      const paymentId=Array.isArray(rows)?rows[0]?.payment_transaction_id:null;
      if(paymentId)pollSoftpayPayment(paymentId);
    }catch(error){
      console.warn('[Hesed Store] reprise du contrôle de paiement impossible',error);
    }finally{
      softpayResumeInFlight=false;
    }
  }

  function clearStorePaymentReturn(params){
    params.delete('hesed_store_return');
    params.delete('payment_id');
    const next=window.location.pathname+(params.toString()?'?'+params.toString():'')+window.location.hash;
    history.replaceState(history.state,'',next);
    storeReturnRetryCount=0;
    storeReturnPaymentId='';
    if(storeReturnCheckTimer){window.clearTimeout(storeReturnCheckTimer);storeReturnCheckTimer=null;}
  }

  async function processStorePaymentReturn(forceRetry){
    const params=new URLSearchParams(window.location.search);
    const paymentId=params.get('payment_id');
    if(params.get('hesed_store_return')!=='1'||!paymentId)return;
    if(storeReturnPaymentId!==paymentId){storeReturnPaymentId=paymentId;storeReturnRetryCount=0;}
    const active=currentSession();
    if(!active?.access_token||storeReturnCheckInFlight)return;
    if(storeReturnCheckTimer){window.clearTimeout(storeReturnCheckTimer);storeReturnCheckTimer=null;}
    if(forceRetry===true)storeReturnRetryCount=0;

    storeReturnCheckInFlight=true;
    let shouldRetry=false;
    try{
      const response=await fetch(SUPABASE_URL+'/functions/v1/hesed-store-payment-status',{
        method:'POST',headers:{...authHeaders(),'Content-Type':'application/json'},
        body:JSON.stringify({payment_id:paymentId}),cache:'no-store'
      });
      const result=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error((result.error||'STORE_PAYMENT_STATUS_HTTP_'+response.status)+' [HTTP '+response.status+']');

      if(result.status==='succeeded'){
        if(result.owner_matches_current_user===false){
          setMessage('Paiement confirmé. Le pack a été crédité au compte qui a passé la commande. Basculez vers ce compte pour utiliser vos téléchargements.','success');
        }else{
          setMessage('Paiement confirmé. Votre pack est activé.','success');
          await refresh(true);
        }
        clearStorePaymentReturn(params);
      }else if(['failed','cancelled','expired'].includes(result.status)){
        setMessage(result.status==='expired'?'La session de paiement a expiré.':'Le prestataire indique que le paiement n’a pas abouti.','error');
        clearStorePaymentReturn(params);
      }else{
        setMessage('Paiement en attente de confirmation. Hesed vérifie automatiquement votre règlement…');
        shouldRetry=true;
      }
    }catch(error){
      console.warn('[Hesed Store] status check failed',error);
      setMessage('La confirmation n’est pas encore disponible. Hesed conserve la demande et réessaiera automatiquement.','error');
      const message=String(error&&error.message||error);
            shouldRetry=!['[HTTP 400]','[HTTP 401]','[HTTP 403]','[HTTP 404]','[HTTP 409]'].some(code=>message.includes(code));
    }finally{
      storeReturnCheckInFlight=false;
      if(shouldRetry&&storeReturnRetryCount<STORE_RETURN_MAX_RETRIES){
        storeReturnRetryCount+=1;
        storeReturnCheckTimer=window.setTimeout(()=>{
          storeReturnCheckTimer=null;
          processStorePaymentReturn();
        },STORE_RETURN_RETRY_DELAY);
      }else if(shouldRetry){
        setMessage('La vérification prend plus de temps que prévu. Le lien est conservé ; revenez sur cette page pour relancer automatiquement le contrôle.','error');
      }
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
        readEntitlements(active),
        readDownloadBalance()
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
        if (row.entitlement_type === 'storage_bytes') sum.storage = Math.max(sum.storage, quantity);
        if (row.entitlement_type === 'download_credits') sum.downloads += quantity;
        if (row.entitlement_type === 'ad_slot') sum.ads += quantity;
        return sum;
      }, { storage: 0, downloads: 0, ads: 0 });
      const extraParts = [];
      if (extras.storage) extraParts.push('Stockage acheté : ' + formatBytes(extras.storage));
      if (extras.ads) extraParts.push(extras.ads.toLocaleString('fr-FR') + ' emplacement(s) publicitaire(s)');
      const downloadTotal = Math.max(0, extras.downloads);
      const downloadRemaining = Math.min(downloadTotal, Math.max(0, Number(downloadBalance) || 0));
      const downloadUsed = Math.max(0, downloadTotal - downloadRemaining);
      const downloadPercent = downloadTotal > 0 ? Math.min(100, downloadUsed / downloadTotal * 100) : 0;
      card.querySelector('#hesedDownloadBalance').textContent = downloadRemaining.toLocaleString('fr-FR');
      card.querySelector('#hesedDownloadTotal').textContent = 'sur ' + downloadTotal.toLocaleString('fr-FR') + ' crédits';
      card.querySelector('#hesedDownloadProgress').style.width = downloadPercent.toFixed(1) + '%';
      card.querySelector('#hesedDownloadTrack').setAttribute('aria-valuenow', String(Math.round(downloadPercent)));
      card.querySelector('#hesedDownloadFoot').textContent = downloadTotal > 0
        ? downloadUsed.toLocaleString('fr-FR') + ' déjà utilisés · ' + (downloadRemaining === 0 ? 'Quota épuisé. La boutique permet de recharger votre solde.' : 'Solde actualisé après chaque téléchargement.')
        : 'Aucun crédit de téléchargement actif. Consultez la Boutique Hesed pour choisir un pack.';
      card.querySelector('#hesedCloudEntitlements').textContent = extraParts.length
        ? 'Droits supplémentaires actifs : ' + extraParts.join(' · ')
        : 'Droits supplémentaires actifs : aucun';
      card.querySelector('#hesedCloudProgress').style.width = percent.toFixed(1) + '%';
      card.querySelector('#hesedCloudTrack').setAttribute('aria-valuenow', String(Math.round(percent)));
      const isActive = subscription && subscription.status === 'active' && subscription.current_period_end && Date.parse(subscription.current_period_end) > Date.now();
      const isPending = subscription && subscription.status === 'pending';
      const isGrace = subscription && subscription.status === 'grace_period';
      const isSuspended = subscription && subscription.status === 'suspended';
      const status = card.querySelector('#hesedCloudStatus');
      const storageEntitlement = (Array.isArray(entitlements) ? entitlements : []).filter(row => row.entitlement_type === 'storage_bytes').sort((a,b) => Number(b.quantity||0)-Number(a.quantity||0))[0];
      const storageUntil = storageEntitlement?.valid_until || null;
      const hasPaidStorage = isActive || extras.storage > 0;
      status.textContent = hasPaidStorage ? 'Stockage actif' : isPending ? 'Activation en attente' : isGrace ? 'Paiement à régulariser' : isSuspended ? 'Forfait suspendu' : 'Quota de base';
      if (isActive && subscription.current_period_end) {
        card.querySelector('#hesedCloudQuota').textContent = 'Hesed Cloud actif jusqu’au ' + new Date(subscription.current_period_end).toLocaleDateString('fr-FR');
      } else if (storageEntitlement) {
        card.querySelector('#hesedCloudQuota').textContent = 'Quota Hesed Cloud' + (storageUntil ? ' · actif jusqu’au ' + new Date(storageUntil).toLocaleDateString('fr-FR') : ' · sans expiration');
      } else if (isPending) {
        card.querySelector('#hesedCloudQuota').textContent = 'Demande de stockage enregistrée · activation après confirmation du paiement. Quota actuel : ' + formatBytes(limit);
      } else if (isGrace) {
        card.querySelector('#hesedCloudQuota').textContent = 'Abonnement à régulariser. Quota actuellement appliqué : ' + formatBytes(limit);
      } else if (isSuspended) {
        card.querySelector('#hesedCloudQuota').textContent = 'Forfait suspendu. Quota actuellement appliqué : ' + formatBytes(limit);
      }
      if (showErrors) setMessage('Informations de stockage actualisées.', 'success');
    } catch (error) {
      console.warn('[Hesed Cloud] actualisation impossible', error);
      if (showErrors) setMessage('Impossible de charger le quota. Réessayez dans un instant.', 'error');
    } finally {
      if (button) button.disabled = false;
    }
  }

  window.addEventListener('hesed:quota-updated', () => refresh(false));

  function init() {
    createCard();
    refresh(false);
    const waitReturn=()=>{if(currentSession()?.access_token){processStorePaymentReturn();resumePendingStorePayment();return;}setTimeout(waitReturn,500);};
    waitReturn();
    if (refreshTimer) window.clearInterval(refreshTimer);
    refreshTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        refresh(false);
        resumePendingStorePayment();
      }
    }, 30000);
  }

  document.addEventListener('DOMContentLoaded', init, { once: true });
  window.addEventListener('focus', () => {
    refresh(false);
    processStorePaymentReturn(true);
    resumePendingStorePayment();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      refresh(false);
      processStorePaymentReturn(true);
      resumePendingStorePayment();
    }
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
