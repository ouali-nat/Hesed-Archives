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
                <div class="hc-softpay-brand"><img src="data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%20256%20256%22%3E%3Cimage%20width%3D%22256%22%20height%3D%22256%22%20href%3D%22data%3Aimage%2Fpng%3Bbase64%2CiVBORw0KGgoAAAANSUhEUgAAAQAAAAEACAYAAABccqhmAAAUUklEQVR42u2dzWscSZqHf5EfpSpZsoVknzysUJtZ4cO2GINohka69h%2Fg28LgFuzAYOhDwxz76OPAHgZMQzNoTEPf%2FAfMVWZpjMGzdh%2BMFmzjwT7ZMtWypSpVVWbsITOysiTLn6WsqsznAbXtxkapqHifeCMy4g1jrbUCgEri0QQACAAAEAAAIAAAQAAAgAAAAAEAAAIAAAQAAAgAABAAACAAAEAAAIAAAAABAAACAAAEAAAIAAAQAAAgAABAAACAAAAAAQDASRPQBJODtcl%2FxvUiByNJxsgYPqtJwXAxyHgHvPt4PG%2ByoiqOk%2Bc2CAEBwAcGfpyM8oeDvtOO9PhOM%2Fvz1uaTsXje9Y3F7PdLq3Oq1f0jMjCSjIcJEAC8M8V3geIC3gX60%2Fu76rRidQ%2BisXz%2BcMrX7Nmazl2YzsSQF4KNLVMEBADHjfou8Ldv7Whr84meP9zXy2etLLj8MAkezx%2FPCIojq14n6U5OUvPnGzp3YVrrG4taXls48rMCAqg8cWzleUaddqQbV%2B%2Fpyd1f1X7dUzjlq9bw0r%2BTrgeM%2B6dlknm%2Fl75fchlLfSbQ4qUzunJ9RbW6n%2F3MgAAIfs9o%2B9aObn73QC%2BftVSfDeT7RnFkNemfjstYop5V%2B3VP8%2BcbunztopbXFpAAAiD4XfD%2F%2FU%2F3JEm1hqeoV86PxA%2BMOq1YkvT19ytIYAxgI9AI5%2Fwu%2BH%2FYuCs%2FNAqmyhv8khT1bDal%2Bfuf7mn71o48zySLg4AAqhT8Jp3z%2F%2FTtLwqnfJmKBEJeAje%2Fe6BOO5IMEkAAFeTG1Xvaa3ZVa3iVCgAngZfPWrpx9R6vBRFAteb9Jk39t7d2dGouLHXa%2FzYJNE6HenS7qe1bOzKeyXYPAgIoLSZNd93mnjiucOfzkv0Cri1IBBBA%2BUd%2FI%2F3f%2F7zUo9tNNWaDSs99o55VfSbQv%2F53V512VJl1EARQcbY2n6h7EI3tjr4i8QOj1m43O%2BNA%2BCOAEqe8%2FREunPIrnf73s6K%2BFJkGIIDS4gK%2F24n19P6u%2FNCIPViSrFU45ev5w%2F3%2BNIBmQQCl6%2Bfpr4%2FvNLXX7CaHYejoslYKakavXnT6R50xAAIo%2F3SANsjawjcDR5wJfwRQWsaliAcAAiiQw4tbLAAiRwRQKQOwvv2xsgQEUIr4z78CBLIhBFAR3KJ2txPr%2BcP9wf8JZEsIoBoENY9OfgwuK7KWpkEAJZ7buoq58PZ0iQQJAQAAAgAABAAACAAAEAAAIAAAQAAAgAAAAAEAAAIAAAQAAAgAABAAACAAAEAAAAgAABAAACAAAEAAAIAAAAABAAACgE%2FDSv17AeAIzx%2FuczEoAigvvU7uChzqXr%2BxLQbaCBAAACCA0nCw15MfcvXN4amRHxod7PVoDARQ3hT38Z2moh4337zRAJKintXjO02mSAiglP1bktR%2B3ZMfkAEcxnhG7de9N7YZIIBSsLX5hEY4riN6tBECKOvodujPMQvdRzjcJoYrghFAWab%2FxjPqtCM9f7ivcMqXZX77hnayqs8Eenp%2FV512JGMkG9NOCKAEHdvaZAHw5bOWag2PCe4bG0ryA6O9ZjdbCKSZEEAp0n9j%2BnNb0v93TwNcWzEJQAAT3qGtjGe0fWtHj2431ZgNSGvflgTEVo3Toba3drR9a0fGM4ppLwQw6WxtPlH3IEpSAXgn4ZSvm989UKcdpdMo2gQBTODo76Wj%2F%2FbWjk7NhYz%2B75kF1BqeXj5r6cbVe%2FI8w6IpApjc4P%2Fxm%2FuqzwSKIjrx%2BxL1rBqzgR7dbmr71o48pgIIYNKCv9OOdPO7B4q6yToAS9ofjh8a%2FfjN%2FQEJkAwggLENfGuVjfx%2F%2BepnvXrRUa3hkfp%2FzFQg3T8Rde2ABIwR2cAQMZYJ1id1UmutjDHZ%2Bp5L%2B6NuMpd1h3%2FgIzuoZ2Rjq6hr9dkXc7pyfUW1up9J16R%2FByoqgEKf3tosk88HvQv8rc0n2t7aUX0myDouDKGTpu3cetXT%2FPmGLl%2B7qN9%2BOS8vF%2FguKzD5f5D79yfVTyb9xc7YC8CNsgMPPSbW77QjPb7T1NbmEz263VT3INKpuVBxxFz1RNYEAqNOK1b3IMpEIEnLawuj76exHVjmcSIad0GMpQBcY5p3NOBJj7BWgyWqsrPqSt7tP72%2Fq71mV5LUOB0W8kxMCYw8T5kI6rOBFn93RpK0vrEoSVpancv%2BflDzTnxH4dsGo2yaOKZTlbESQBzbI0HvRlkXdEWTL%2BK5%2F2t34Mx6fSaQHxjFMYE%2FKhFEPTvwmYRTvmoNT1Onguz%2FnbswXeiz5UXk1ivyA5s3RiIYCwHY2A6kS9u3drKAf%2F5wX69edJKddIcIp%2FxiU9DQZB0vjtOpCXE%2FNjKQlC26Rt3iPpjj%2Bubs2ZrOXZjOhOCmKi7ixmF6MHIBuPfmLvDz82nXkMGUl33Ayb8peBEinQ4Q7JNihNxBogKjbKCPRla9js36cX0m0OKlM1rfWMxEkO%2F7lRRAftPMjav3tL2VjPz12UC%2Bn6TWsiyowYR6KD0Keniqsry%2BkL3OHLUERiaA%2FHbZn779RXvNrk7NhQNpHECZcLUg95rd7C3G8trCSCUwEgHkg%2F%2BHjbvZwg2BD1URQaeVzGO%2F%2Fn5lpBIoXAA2d0b%2Bh427bJqBak4PcjscnQRcbBSJV3TwyyRz%2Fp%2B%2B%2FUXhlE%2FwQyWxsc2mBFntA2MKX%2B8q%2FDCQMdKNq%2Fe01%2BxyUAYqTdQbrH2QbFm25RTAkfJYp0Pm%2FIAEekk15HztgyIHxcIE4GY2rjyWx0FkAEnJomD3IMp2uhY5LBYShvna%2BE%2Fv7yYVchj9AZLsOLIKp3w9f7ivTjtKy6CVSgD9yzH3ml3uxgM4NEC6tYDsToSCDFCIAPLpPwAcT9ExcuICeNPVWDEFMgEGpwFx%2F3CbKy1Xjgwgl%2F7v%2F9qVHxr29gMcM01%2B%2FnA%2FO0BURJycfAaQ%2B337dY%2F6bQDHBIpfM3r1otMvPFOAAYKif07PkyLuxxvEFHMPHkeax7wbGKPuQW%2Fg8zJlEQALgEfJVxPqFVDAIl%2FQhNew48co9sYENPuobJ8cC3UnIafPhCf%2BPQ%2F2elktvcZswFoMIIBRpPuyUq9jtby%2BoPWNxYEilidNvoqxH5rseWB82Np8Ulil46CI%2Fg6D87zWq67%2BuHlpJOWsl9cWtLy2kB3HbpwOuXyzytOOk%2F4GdK3BOX9rt6vl9YWsCIS7UqyoL%2Fc9l9cWtLy%2BoNYuOzMRABSC2%2FO9vrGYzb%2FdfXdFfbkNJtYm5avZmIUAoJDUP5n3z56taWl1Lg3IEdWBS0uwL63OafZsTb2OnfgrrgABAAACGE%2BslYLcTq833XlY3LMk6w6P7zT16kVHQY3t2QgATr6x%2FX7hB5dyj2IR0E1JsuIsPvk%2FAoATJ%2BpZNU6H2t7ayco%2FjWIR0JVk397aoTRbxWEjUNHpd5zUgPth4%2B5INwJtb%2B2oPhNQlBUBwChwmcCj203Nnq0V9n3dRauN0yHBDwhglJnAqblQcWT16kWnuA%2B8ZlRrkPYDAhiLNQEXlIWJx3ISEBDAeGUDxCOMCN4CAJABwEgxk3VqkowFAcAQKLoi0NCeOzTJs0cWGSAA%2BKhBfwQVgYbF%2Fq%2Fd7NmDKS54RQDwQen%2BKCsCDQNXtfbmdw%2BSswRIAAHA%2B478o60INAzcc%2F%2F5H7%2FXX776GQlMMLwFKHjOP%2BqKQEP5Sp%2B7Vvd1%2BdrF5LIXgh8BwNsZh4pAQ%2FlKDxS50mKLl86o%2FbpHaTGmAHB86n%2B0IlAZSqbyFoAMAAAQALxrpByXikDDzmwAAcD7NPYYVAQaZmUhV1jk0e2m6jMBh4wQALyNcagINMzKQp12pJvfPUgyAW59nkhYBCx6KjDiikDD4vGdJhuBEAB8LKOqCDQMDvZ6bAVGAPCpmcAoKgINAz802bMT%2FAgAPmFNQCq2ItBQ5CWqCiEAGF5AEUswIngLAIAATp71jUVa%2Bzgm8DXgp36Jt4ZjEStMAUbIpFYEGsrPHpr0UBHrCZVaA4hjGl2a7IpAw%2BBgr6dOK04uKZkNWAdR%2F7RoLjGcfAGYdM%2Fr0uqcTs2lF1KkVXGqmu5PekWgYeGuKXt0uyk%2FNJXvF9ZKtYZXaH8oQADpN6p5mjoV9K%2BjruzIP%2FkVgYbF8lpSGGX71o5%2B2LibXFdW0VTAGKNeJ9bipTMKasnSXBHbqwtZBLTpwZFzF6YrfR11aSoCDfFAkSsqsry%2BoNZut7JFRTxP6h5E6e9Ndo17OQSQ%2Flr1NwGlqQg0xANFUiKD9Y1FhVO%2B4qjaiwFFx0ghAjh2HaBSKd7RikCGw%2FQyJhHg0uqcZs%2FW1OvY6tUYMFKnFWv%2BfCOb%2FxfVN7yiOr9Ni0j%2B5vPTSf04n84PIEl%2BWifi3IVp1eq%2B4rg4CRa2ESg%2FDQin%2FMq9DixrRaBPb5dkDeTxnWZ%2FgbhizRLlpoZpQlCuKYCb69p0weezL%2BYqueBTpopAw1oEdBni1uaTSi4Q%2B4FR%2B1VPn30xp%2BW1BdnYFlpcpfCzANZKV66vaP58Q51WXKlKMmWqCDSsRUBXVmx7a0eN02GldgUaz2Rz%2FyvXV5LMp%2BAFEGMLzkOd4dy73%2FpMIONV72KJ9useG4HSjUDbWzuqzwaV2gTk%2BnzUtfr6%2B5WRjP4jEYBLe72cBNx22KrZv7WbbAWetIpAw%2BLVi06yFfh0WKkBwA%2BSkV9SFvwuJgrvh3ZEK1F5Cfz07S%2Faa3aTKjPp4ZiqdIQ4sup1qrkYGNSMPN9URvzu8Fdrt6v58w1dvnZxpME%2FUgHkJdBpR7px9Z62t3YkSfXZQL6fnpSztvSpYVW3A9gqfK6mf%2BKx%2FbonSVpeX9CV6yvZKz9vhOtgIxVAXgKStH1rJzsc4rZFusKTnpf%2FN8X3Upv9B8Y%2F8nKv0gq060AfTTM714%2FrM4EWL53R%2BsZidgZk1ME%2FFgKQ0pQ%2F3RGWF4EkPX%2B4n80VD5M%2FOllkyuokREHM8VlPccHnPpeowPoKx%2FXN2bM1nbswnb3fd4HvIm4cMr%2BxEEA%2BGzA5EUhSpx3p8Z2mJGVSKJLnD%2FclDZ5fd9RngoGiHlBseu355shI6xaUp071D7qeuzBd6LO5gF9anVOt7g8OdBqvS1TGSgD5hkpeiZq3WvKkg85K6nX6843DIvrXP39V61Uvm6YU8UwEfhL4TsZvGmnzr1WDmndiO%2Bveq4%2BmOz6NxvP2pLEUwJsa8NAUbywa02Un7l12FV9nFol7fdY9iDR%2FvpEF%2FW%2B%2FnB%2F5XNoNWvk%2BqnfIAQEMSRBFfjObjUSDH65bt9je2lFjNij%2B2Uo97KeFVHKvzw6n1%2Fnz8%2BbQBNuYk%2FssJv0NzsQLYBys70afOLb623%2F9MytxVcUdjicRYNb2d06612euvSdlpEUAJSe%2FgLl9a0c%2FfnNfUddyd96Qgj9fQu1Ni8WAAMZmvcLtcPzxm%2FsnnoKWXQCtV%2F3gJ%2FCHDzcDDbnDunpuy2sL%2BsNfP092f9FjPxg%2FMEeC352cBAQw3o2ak0DVi11%2BbPDvNQeLp1I%2BjSnAxE0HZK26nVh%2F%2BernpNoN6wHvlUW52ol%2F%2Fsfvk92e1laqbgQZQEk6spVUq%2Fu6fO1iUu2G1n53h0yrJl2%2BdlG1up9soiH4EcBkSiCpb7e0OtevgERffqs089VxraVyMgKY9CzA2sEsgGrIHzb601wIYKIlkP66tDqn%2BkzANuG3EPWs6jPBkbYDBDC5Akjnr2HN0%2BKlM4q6zGmPa6eoa7V46Yz%2B%2Fcv5gbYDBDDRxLlijywGHtMRc3fjmQLvxkMAUBhVvxuRNkIAlV4HkMQFmMdlSentOMz%2FEUBpWVqdSzYDWXr4YUNaK9UaXr%2BYB8v%2FCKA8HbzfmRuzQbIQSKsMjPZR1w6U8QIEAAAIoDwENZr7XRkSbYQASp3qZhVqmeMe4dyFaaZGCAAAEAAAIAAAQAAAgAAAAAEAAAIAAAQAAAgAABAAACAAAEAAAIAAAAABAAACAAAEAIAAaAIABAAACAAAEAAAIAAAQADwiVAA%2BMMbizZDAJgAAAGUA2v78e%2BuwYY%2B2dXg6T2BgADKZwB4cyf0aCsEUPb4f1enh2PbChAAACCAyWd9Y5FGoG0QQJUJp3zFEYmuI46swimfhkAA5cWkrwCWVudUa3jJOhdvBSUj9TpWs2drWlqdG2grQAAlEkCyuB1O%2BfrN56fVft2jo6fB3j2IdO7CtGp1f%2BB1KSCAUmGtlTH9uS5vAvpt4NrE8goQAZQ42x1cB%2BjR2aOeVX0m6Kf%2FdBMEUFoBeEbWSstrC%2Frsizm1XvdkvOp2eT8war%2FuafHSmX7676EABFDyaUA%2B5a3yNCCOSf8RQOXmvEY2tlpeW9Dy%2BoL2ml35QfVGPT8wau12tby%2BoOW1BdnYymP0RwBV4sr1FZ2aC9VpxZVKfY1n1GnFmj%2Ff0JXrK2z9RwAVXAuIrWp1X%2F%2F53%2F%2Bh7kEkG9tKSMAPjHoHSe5%2F%2BdpF1eq%2BZC1zfwRQPQnE6VTgj5uXFHWtegdxqacDfpCM%2FH5o9PX3K1peW1AcE%2FwIoMLrAU4CX3%2B%2FotmzNe01u5JJgqUMG2JM%2BrNI0l6zq9mzNf3hr59nwc%2B8f8Sfj2XpdeS4QOi0I924ek%2BPbjfVPYgUTvmqNbz076Sr5OP%2BaZlkd597u9FpxeoeRGrMBvq3353RlesrqtV9gh8BQJ78GsD2rR1tbT7R84f7evmsJSnZOOSHSVbg%2BeMZOHFk1esk3clV%2BJk%2F39C5C9NZ4B%2F%2BWQEBgJOA1cCCWKcd6fGdprY2n0iSnt7fzUbUcSSc8jV7tqZzF6YlJe%2F3l1bnssCPYytjDHv9EQC8Kxuw6RpBHicEhxPDqMmf488HfH6KY8QuPwQAH5wRuI9n0ubLcZw8NyM%2BAoAhTxHG9QMzScQT8AgAACYB9gEAIAAAQAAAgAAAAAEAAAIAAAQAAAgAABAAACAAAEAAAIAAAAABAAACAAAEAAAIAAAQAAAgAABAAACAAAAAAQAAAgAABAAAJ87%2FAyfghw1%2FuMstAAAAAElFTkSuQmCC%22%2F%3E%3C%2Fsvg%3E" alt="Logo Hesed"><strong>Paiement sécurisé Hesed</strong></div>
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
    ?'<span class="hc-network-logo orange" aria-label="Logo Orange Money"><img src="data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%20225%20220%22%20role%3D%22img%22%20aria-label%3D%22Orange%20Money%22%3E%3Cimage%20x%3D%2215%22%20y%3D%2210%22%20width%3D%22200%22%20height%3D%22200%22%20href%3D%22data%3Aimage%2Fpng%3Bbase64%2CiVBORw0KGgoAAAANSUhEUgAAAZAAAAGQCAIAAAAP3aGbAABtXklEQVR42u2dd5xdVdX3f2ufc26dudN7eu%2B9kdCLYkUUC8pjwedR8bUXFJAiAopd7Ng7CoKiiAKKECAkpPdeJslMps%2B9c%2Bspe71%2FnDOTSTLJTJJJ7p07%2B%2FsJMBmmnLPP3r%2Bz1tprr0XlteOhUCgUuQ0zBwJ%2B3ZGOGguFQpH7guVIKdRAKBSKoYISLIVCoQRLoVAolGApFAolWAqFQqEES6FQKJRgKRQKJVgKhUKhBEuhUCiUYCkUCiVYCoVCoQRLoVAolGApFAolWAqFQqEES6FQKJRgKRQKJVgKhUKhBEuhUCiUYCkUCiVYCoVCoQRLoVAolGApFAolWAqFQqEES6FQKJRgKRQKJVgKhUKhBEuhUCiUYCkUCiVYCoVCoQRLoVAowVJDoFAolGApFAqFEiyFQqEES6FQKJRgKRQKhRIshUKhBEuhUCiUYCkUCoUSLIVCoQRLoVAolGApFAqFEiyFQqEES6FQKJRgKRQKhRIshUKhBEuhUCiUYCkUCoUSLIVCoQRLoVAolGApFAqFEiyFQqEES6FQKJRgKRQKhRIshUKhBEuhUCiUYCkUCoUSLIVCoQRLoVAolGApFAolWAqFQqEES6FQKJRgKRQKJVgKhUKhBEuhUCiUYCkUCiVYCoVCoQRLoVAolGApFAolWAqFQqEES6FQKJRgKRQKJVgKhUKhBEuhUCiUYCkUCiVYCoVCoQRLoVAolGApFAolWAqFQqEES6FQKJRgKRQKJVgKhUJxvtCH4T0TERF5f2FmnPihQpFfcx4AgY79JANgDK1JP1wEq0ehmNm2bcdxXHkSQhAJIagHAO6%2F%2BtQwJWqKoaVQzGDAYTjS%2B7jnC4igEQR5HzOQ%2B7M7%2FwXL1SAppW3bktln%2BIoiRSUlRaFQ0HGcZDKdSqfSqXTGtGzHlrbtOLJbswASgtCtYsdoWl%2B%2FSqmZIjekCpAMR0IyAPgFF%2FgQ1hEy4NO8L8hIpCzETSQsZCQRQe8Wr1yexXkuWEQkpbQdJxgIjB83ZtaMGbNmTp8wfmx1VVW4IOw4TiKRiMcTsWg0GotFo10d0WhnZ7QzGotFo9FYVyweTyaT6VQqnTEty7JtW7owdysW9bbOeltovQVMKZniPCAIkmFKEBAyUB7ksRGML8HYIq4pQFkIBQb8vQQrnkFrGvVR7OjAtlbsj6LLJNfsYiVYWTGsTNMsKCiYO2fW1a%2B64qJlF4wbOzpSGDkawDrBQLJtx7Yty7Yy6UwymYonk11dXdForDMa6%2Bjo6Ojs7Ojo7OyMdnR2xmJd8Xginkgkkql0OpXJmJZro0lmSAKREKLb1%2Bz%2B77Gm2bEypkRNccYmFREkI23Dp2FcEc%2BpxKJanlmBUREU%2B%2BHXSBee09cjReTFPGBLjpvcGMf6Zvr3AV7RgMY46RoE5aKHSCXVY%2FJSrWzbdqScM3PGu9%2F1jte99lV1tbW9lIEZR01fOkbiqN8fbppmJpNJJJNdXfGurng0Guvo7Ozo7Gzv6Ohodz%2FojMai0WgsHk8kkslUMpXKmI5tO44tJbvK5coYEYnjjbOTiqlamYo%2B1UoCpoOAjtkVfOUYvmwUJpei0A8CJJNkSD5GqrwZ1SvOJbxgFnek8dJh%2FH4r%2Fn1ApG0YWg7dKTMHAoE8FCwism2nKFJ47Zve8IEb3z192lQAzJLZe6ucXBSOeaqMo0HInm%2Fp%2FqDvnyClzGQy6UwmmUwmk6mueDzW1RWLxto7OtvbOzo7O9s6Ojs7o9HOzmisqyueSKZSmXQ6kzFt27Idx3U2u3duPE1zrbOTXrSSsuGtVpZEQMesCn7TRL58FMYWw9DIkpDyGEk6lRB0%2F4cBjaALbkriz9vxi020L0qaUIJ1jtXKsqxRI0d8%2BIPvv%2BGdb48UFjLLU4jUGY%2FdiR%2F3MpGoTy2zHce2LNM00%2Bl0PJnq6uqKxbqi0WhHZ7Sjs7OjvbO9szMa88JniXginkik0%2Bl0OpMxTdtxpOMwMzP3bGr2fHA0bnbCLrXSs3yVKgYcifElfN1kvmYCxhZDI7IZYJzxZHdf2UJASv5PPb71Cq05QrrIiZBWHgqWECKTyYwcWXfHrZ97y5tebxg%2BKR0hxHke1pOH1OjU32hZVsY0U8lUPBGPxxOxri7X33SjZh0dne0dnR0dnR2dnV2xeDwRT6RSmXTGsm3HtqUEEXo7m739zeMkW%2B0GDHW1chiCcMUovmkeL6yGTyNb9m9MDRAJCEAjXtWIu16klQ0U0CCVYJ0LT7CstOTeu2%2B%2F%2Fm1vAZhZEuWKRXtqaeiWs1PNN9u20%2Bl0Kp1JJpNdcdc6i3V0dLa2t7e1tbe1tbd3dLR3dMZisVhXVyKRSqdTlmW7SWe9czU806xX8tlxw9jnpSppy5W3MsFyEPbxDdPwkflcW0CmAz4Lq%2Brk4REYAquO8GefpS2tpAslWIOqVlLKUCj02U9%2B9CM3%2FZ%2BmaSAepPdNdkTtOIHoVpa%2B879s27Ft27TMVCqdSCa7ol2d0WhnNNrW0dHR0dne3tHe0RHtjHpiFk8kk8l0Kp02TcuyHNtxA3y9ftGJqWdEJ%2BRqKLJiW9kSxQH%2BwGz%2Bv1koCpAlIejcTUgYGv9tN25%2FXhyOI7u%2BoStYeZLW4O78vf41V737hnfous4sh5xaHee1nRh0Yzce3%2BufHlnRdU3X9UAgECmMnPhjHcc2TSuVTicSyXg8Hu2Kd0WjnZ3Rto7Ojo6O1rb29o6Orq54Op02Tcu0TMexLcvJmJl0KpNMpdLpdMY0HcsmghBC0zQlW9mxrQCbURzAR%2Bfh3dNR6Du3auUKpC3pqjG8vVV%2Bd63ISIhsp5Xmg2AJIdKZzORJE973nhtKS0rOf9zqPMsZ9fqnlwEvT%2FYtmqYFg3owGCwtKTnxayzLSmfSZsaybMtxHMt1IW0nk0knk%2BloLNbS0nrg4KFdu%2FZs3b6jvv5gV1dcaMIwjHMtW713uI7u3%2FZ6EQ3Fo3Bno1YWozSATy3g98yEIUjyOVYreCd7%2FBq9Yxqva%2BZ%2F7qOAnuXkrHwQLMmsCfGWa984f94cZh7cDcEhomU4RfyrxzQ7zqdzHT3DMAzDQEE%2FvyKdTjU0Hlm9Zv3T%2F372ueUvNjQe0Q1DE%2BJcaFaPSDkOHIZkL1fI%2FaR73IQATUBz9xl69Ct%2F1SrjoKaAP7mA3z0Dgsg592rVM7UsiRGFuHEWb2xGU4r0rObBD%2FkYFhFlTHPG9Kk%2F%2FcF3ZkyfxiyHoWCdpTfdy2DhPke4d%2FgsFoutWPnKr3770H%2F%2B%2B3w6ndY0bXA1i8hNv4YmuDSAEYWoK%2BDyEMIGBCFjo8tER5qaEmhKoj2FjENuApEQ%2BWlwCcBk1IX5Uwv5rVPIpw1%2BiL2fGQIQYDp8%2F8v44XohKGsTdcjHsNzHJohefeXlkydPHJ7m1aB6mnTKCcMAIpHIq6%2B6YvasGT%2F6yS9%2B8evfdXbGdH1wNMs1Ey0bfh3TK%2FmSkVhUw2OLUBZEyIAm3NRtWA5SNndm0BjHzjasbeb1zXQgirRNhgaNPBMsb2xnS2JkAd%2B8mN80iQxxvtWqxzEMGfTWKfzcQd7cSoaWNcdQCxYUD%2BnFZtt2TXX1Jz76obFjxijz6lyPtpv0wCwLCwsXLZzPLFe%2BstZ2nLMf9p4jJhNK%2BP9m41ML%2BZqJmFJK5SEKGqQJEiBBpAkyNCr0UXmQxhbT%2FGpcOgrLRmBEIVIOmpOUtj1pyxNPUGJ0BHcs5bdM8cJ3WZngRHAkqsNoS9OqRpISWbGzdF0f8oJlWdaFy5bc%2BJ4bgsEgBjujXXEy2ZJS%2Bny%2BGdOntrW1rt%2BwSRPaWaqVzfDreMN4eccyvGkSKoIkQbb0YlhuEK7nj5SwGbaEBBka1RbQklpaVsfVBdyWQlOCGBBDfCIQYEpMKuHbLuBrJpGUWVOrHsfQEFRo8KpGHElm58jOkBcsAJqmvfmNb3j1VZcr8%2Bo8y5aUMhgMjh0zes269Q0NjW66wxmrVYkf75%2FFn1mESaXkgCT3JO57YfVj%2FvT6vHtCxWaUBmlOFeZXA4QDMUrZGLp7xe4hwcklfNsFfPU4gIkJWZ7dBGYU%2BXGoi9Y0ZedahrZgEZHjOMXFxe%2B54R1TJk9UgpUNzeKKivJUOv3CipW2bZ9BNgkRbEahwR%2Bdzx%2Bcg7KQl1s08CfZo18SIKK6Qlpcw6UB3t2B1hTpNBQHFpbE1DLcuYyvGktuKkfW78N9N%2Fh1YvDyg4iZWTCydF0f2vlKUsqK8rKxY0YpZzB7jgJedcVl06dMtiz7TOJWDL%2BGm%2BbxB2ZToY%2FsswiOuMaX5SDip%2FfNpC9eyJNLOGMPvXiWaWNGOX%2FpQnn1OOLuHI5ced6MaeWYXsGWzM5ViaG%2BXKqrKisrK5RyZMvIYubRo0YuvWCRruss5ek%2BPo3wzqn8gdnw67B5ENYAEWwJBl49FvdezDMr2ZZDRrNcwZ1fzXdeyBePRNr2jMfcwWGUBTG%2FGkaWjukMbcEioLK8orCgQGlHtgQLYF3XF8ybU1xcdFrbhW7JgaW1%2FIHZXOTaVoM1pwkAJOjSUbh1CU8oZpuHwEQnwJFYUIM7lvJFI8hhyrV9Aze%2FwSdoVjlKA7CdLIjp0BYsIURxScTn9yntyC6TJk6oqa5y5EDDiIJgSdSG8b%2BzeUIpzHOzTW4zXTWGbprHJQHYEjkbM3Cvy3J4UQ3uu1guG5HT6a8MjC9BbQEPikU8jATLTVYMh8OaF%2BtVMaysUVVVOXJEHQ84ZdMt7nrtRHnxSDjnZrOk57zOmyfiHZNlzp7X7lYrXFiHuy%2BSi2pgZTuD4dSX60hUhjAq4g2vEqzT90pUuD3bFIRDdXU1oAGpAhFMBzPKcd0UBHWS5%2BxF7Qb1wz66YQYW1sBycnSmWBKXjuLbL%2BS5VZS2iXK40oib3xsyqK4QejY6gg15wbJtu%2Fsship4kjUMw6iurBxgWgMz%2FBquncRTymDzubWM3Rj8hGK8ZwYX%2ByE557RAMq4YjbuW8dwqOAzK%2FbpIDEOgMpSd8lhDWLDcLap4PG47jpKMbFq4YCG0ktJifQAHoYlgOZhSxq8dB10QzoOCEAC6cgwuGsmOzJlxAwA4kq8czfdcLGdVkiOHhqPgniIo9HntC8%2FzRQ%2F1PCxubW1PpVNKOLJOYUGBYein1isCpIRPw%2BWjMaGErPMSCHcz6StC9MYJXBJgm7PvGJLXmZlfOx53XMiTSsh0hlhgI6h55TGUhXVaYs9Hmpo7O6JKL7KOzzCI%2BpvCBIdRW8CXjGRNnL8ouJtCsagaM8uRM0YWv3EiblvCE0sw5NRqYA08lWCdePVCHGlqPnjoMFTR3qw%2FC00bSKkkBmaWY2rZudocPJkfaktUF2BxLfs0ltlLJRXuDinxNZNw%2B1KeUErOEDxRxkDahpRZkK2hLVi6prW1tW3dvkPpRTanLzMAwzCIiE%2B5Hy8ZhuAFtVwahMPn%2BSJhaFhQjdIAshXydA09ANdOxF0X8NgIHDkkt7glI2ae7yc45AXLbSmaTKZWr12fSqWE0JSRlVU3gQjuvhGdwsypCGFWOTQiPu8bdgwaXYS6guzIhJsQIIivn8q3LOaaQsoMzdP67nNsSsLORk8KkQcLZfWa9Tt27gKg9CrHAx%2B2xOgIRkdct%2Bh8%2F3rJKA1gVCQLJUndjCVd8Lum4zOLuLaQbB6SFbsYEEDc4sNd5zwlJT8FyzCMvfv2PfPsc1JKlUCa%2B4wr5tJQdpwyBoIGqgvOd%2BF31xM0BP%2FPNHx%2BMdcV5GI62MDRCM0JHIoBUEdzTt8rdKsk%2F%2BWvT%2Bzas4dIKK8wlwMfhsDoCEJ6FvxB1wA3BIr8XgLReVpgBJvhE%2FyeGbh5EZeHyBrSjQcYRNjdgYNdpBJHz2gZSOn3%2BbZs2%2F6Xx5%2BwLJNASrJy0x9kwK%2BhIgQtGxOduv%2BtEc5bPTzXtgpq%2BN%2FZ%2FLEFXBwgyxnatZuJkLGxrhkdaegqD%2BtMB5Fs237kscdXrVkHoj5biipywByGLlBggDAsjlF5JxkN%2FuAc%2Fuh8lAXI4aF97NWtX9aU5NVHyJEgdfj5TH0NNgxjx87dP%2FnZr9va24nUdmHuvp8FDYuqGoJgSxT4%2BEOz%2BeMLuCTgVakf4u8cEPHGFmxphZGlFtAiX1YCaUL8459P%2F%2BwXv7Usyz1mqARCkS3bynRQ6MP%2Fm8sfnoewQbYc8mrlHiHsyuCZ%2FdSWQrb6P%2BeJYDEzCbJM88c%2F%2B8UfH37Uth2lWbm5kmkY3KPDKAnwJxbK989GQPPaauSBR29oWNeM5YeA7HXFEPkzUxiaJppbWu%2F%2F5nf%2B%2BrcnpJSA0qyce0XrGpiy89u9f%2FM5DL24TYDKAvjkQn7%2FTISNfOiQ2PPs4iY%2FvosOxkgXWct5FPm0JCSzzzD27a%2B%2F%2B76vPfqXvxORSnTIMc89mxaWW5LclOdKrwRg2igP8KcW8v%2FO6q5NmBcmpZsRsvwQ%2FrE3y0lkIs%2BWBDP7fb79%2B%2Bvv%2BNKXf%2FyTn8fjcVezlGwpepta50KLTYmqMH92Md8wgzUih%2FPBtnLVSifUx%2FjnG%2BlIgnQtm3u8Ig9nJLNu6IcPN37pK9%2B8%2B76v7di1i0goUyt3jKw8vCnAcVBbgFuW8DumwhB5ZFsBREg7%2BOM2Wn4IPi3LKSkiL1cFM%2Bu61tUV%2B8kvfv3Jm2%2F982N%2FTSSTRAIgZiklK5srO7ON2Mi7GScAS2JEhG%2B9gN8xFT7RT8mKoWdeCf5vPf9uK0yHiLKcQqfnreXPrOu6ZH7u%2BZe2bN7%2B1L%2Bffcdb37J44fxQKNQzmZhlzxcfd1xC9ZEefCOEIfJul1AAKRtjivmWJfyWSZBELPPnHiUjoGFzK31vDepj5NOyX19Az%2BM1wswCCPj9ndHY7%2F7wyHPLVyxbuuiKSy%2BZP3d2TXVVOBzWNO0kfgqjz4qABFLNxBS9RNiUGF%2FCt17Arx8PBwTOL9uKcLCLv7GK1jTDp%2BXE8QQ9v6eUKzy6rum61tjY%2BMifH%2F%2FXU%2F8ZM2rklMkTx48bW11VVVQcKS4qKiwsKAiHw%2BFwKBQM%2BP1%2Bv98wdCJx8p96jJqxt1veh2WmLLXjoiFCgDib1zBYtWXcfKuJJXzrBXz1WO%2Bll0%2B2lUZoTfG3V9M%2F9pLImcNU%2BrBYKswAdF13u%2Bys37hp3YZNuq4ZhuH3%2B4PBQDAYKAiHI4WFkUhhJFJYXFRUUlJcUlxcUlJcVBQpjhQVRgojhYXhUCgYDPj9Pl03eivRKUVJRcqOjoQgZDeGJRnWYKQ1uLnsU8v4C8v46rGwJeXXeoEuEMvwD9fh91tJ5tJ2pz6M1gszAE3TXOUC2HGceCLR1dUlpXRD8T1en6bpuq75DMPn9wUDgWAwGA6HCwpCRZFIUSRSVFRUUlJcFIkUFUUikcJIJFJQEA4Fg8FAwOfzGYah65qUMuAPRCKFw0CzCIBlW5Idovwvrk%2BEtIXp5Xz7Un7VGNiSOL9sK10gZfMP19HPNsKS0CmHygkMI8Hqka2eFSXczp%2Badpzj5n4BM5uWlc6Y0VgXmCV7hd%2BIQERCaJomNE3zGYbP5%2FP5fYFAIOj3B4MBfyBg6LrjOKWlJe96x1tffdUV%2Be0XunfnOI4cmLs1pPXMzWCYU8W3L%2BWLR8LhvPIEmd0Dg%2FzDdfSTDZR2oFFuFT8ZdoJ1ojDhJB13yM2UFyf9RtcuM00TiUSPDrpS5367ZdupZGrh%2FLllZWXMMr%2FjWQPZjtAIGg3dGwQAmzG3CrcvxbIRcDivnqgbt4pl%2BMcb8KP1SNrntdKhEqxBk7OTcYrO7K7Y2Y4DgtCEGkx0n0cbooLlXnXGwaIavmMZL6uD6eTVjrFbDzZu8o%2FX0w%2FWUcqGoWWh%2BL0SrKwpWjptTpky6cb33lBSXJL35tVQUR1m2GcWdCdkbF5SgzuX8aJaMmVepey7UfaExT9Yix9voJQNPSfVSgnWuVgVRIBpmnNnzbzlc5981ZWXn5iVOowVI5vrnHvSGvj0rpkBKXHhCNy5lOdUws47tRKEWJp%2FtB4PbqCkjSwWY1CCdf7FCpZtLVww94tfuOXCZRcMH6U6tb3plkUWBH3I9WQHJOOikXz7BTynElZ%2B2cqSoRM6MvzDtfSTDZRyICind0WUYA2mWjGzbTsXLl1yzxe%2FMG%2FObGaJYZMZb9t2ntmSrm2VcXDFaL5jKWZXkukgz9TKJxA1%2Bftr8eAGytjQtVxv7qkEazDVynGcV1156e233Dx71gwpHSGGkSfoeIlseaVWUuJVY%2Fj2pTy9LN%2FUyj15057mB1bTLzeT6QwBtVKCNZhqJSW%2F7jWv%2BsLnPz1t6lQpnVPsIQ5PGNAEslhNiQZ8NMf9SgK%2FZjxuu4AnFJPN%2BWZbuSdvHliDX2%2BmjIRGQ6NxuhKsQVArKSURXXvN6%2B649eaxY0YzS6VWfSKQ5bQGZlhOP4rp9olj4PXjcOsSTCzJtz1BN4OhOcHfXoNfbyZL5mK%2BlRKsc7MCBdm2FILeft21d9x2c011tbKt%2BrWzct0TZDiMayfKWy7AuCLKSIi8i1u1pvnrr9DvtpItoQkMIVdeCdZZ2Va27ei6fsP1b%2FvMpz46zNWqp7jYqeUgl0fHta2EwFsn8OeWYFQhmfmlVm7cqjHBX1%2BFP20nZ%2Bh4gkqwBscTDAT8773hnZ%2F42E3VVVXD3BO0LVv2p1ma1v0%2Bzz0VcNXKEHjzJHnzItQW5E9R9h7bSiMc7OJvvUJ%2F2gG3BsOQ2yVRgnVmnqCwLCscDn3wf9%2FzqY99pLCwUOWyM8D99VPJel%2FCk12kIDgSBH77ZP7MItQWUsbJO09QQ32M719Jf95B7i0PxT1dJVhnYluZphmJRP7fh97%2Fsf%2F3wXAozOycvNqfIodsKGbYfdSRhS0hCDdM488sQlU4D9XKr6E%2Bxve8RI%2FvxtBVKyVYZ2BbkW07paUlH%2F9%2FH7rxfTeEQ2FmqdRqoKNHWRYCxvEhGwIkI6TjndPkJxagLEh2%2FsWtgF3tfN%2FL9OReADR01UoJ1mnbVrbtlJeXfvLj%2F%2B%2FG%2F3lXMBhU5wR7sG2bpaRTRvE0gZwqXSEAmxEy%2BL3T%2BaMLUBrIk7byx6gV8fYOuv9lemIPacJLMRu6KMEauG0lMplMTU315z7ziffecL2maSpu1Xtp2LYztPabiGA58Gl4%2F0z%2ByHwU%2B%2FNQrfwab23Fl17CU%2FuhD321UoJ1GrZVOpMZOaLu1ps%2Fdf3b3qJpQqnVmQxj1tcw4LBX0diWCBv44Bx501xE8lGtdMGbW%2FHFF%2BnZesoPtVKCNTDbisiy7XFjxnzh1k%2B%2F6Q2v03VNeYJnhkbQsr2MbYYAbIkSP%2F5vNn9gDsJGvmUwuLUS1x3BPSvohcNeInt%2BnPNUgtWfUSCEaZqTJ024%2FZab3%2FD6q6m7%2FLEamROMp%2F4XhSAIkdWVw14zwaoAf3guv38WQga5EpY3UsUMn%2BBVjbh3Bb1wCD6N8qkpiBKsfmyrVCo9Y8bUL37h81e%2F6krkaM5jdm0W7q6rY%2Fcbw8ruynHbRdgSlSH%2B9EK%2BYToCel6plTvEAY1XNuKuF2llI%2Fm0fJtvSrBOPr%2BJMqY5d86su27%2F3BWXXuwePVG21cmQsv%2BjOSKrZdAlENDw5kn8lkm4fAx8It9sKwKEwPOH8KUXaW0TfCIPG8wpwepTqgCQ48hFC%2BbddcctFy5d4uYcKrE629lGyNbhJfcJGhpdPY4FkWRI5JtaMfPzB3HvS7ShhQyRn%2B0wlWD1YVgBbJrmsqVL7rnz1gXz5zFLkDKtBs8vy%2FYluCWx8qeZoLuSBT%2B1D%2FeuoE0t8Gt527xXCdbxasXMmYx52SXL7r7ztnlzZkvpKK0awJphx5HDoMd1rqoV8b%2F24osv0vZ2%2BPMryq4Eq5%2FnLx356isvu%2Bv2z8%2BaOYNZCkEqzt6%2F2dQddHcVv891xfByFxWDNlsZRJDMj%2B%2FBfSvEns58tq2UYPVhWzH46ldfcdftn58yaZJKDR10BIZYubhcVyvAkXh8N%2B5fSfujyNe4lRKsPtRKSuk48po3vuau2z4%2FftxYVYDh9K2sAX2RegMMom0liB%2Fehq%2BupPou8mnD4k2gBMtTK5Z83ZvfePstn3WLsiu1Ot0FZDuOimGdV9uK%2BQ9bcf%2FLoikJ37CxW4e7YLmeoGHo1117zS03f3LkiBHKEzyTJQSYttVvmy%2BNVGrI2SIZAkg7%2FNA2fPMV0ZoaGu25lGANAkIIx3F8PuOdb7%2Fuc5%2F5hFvmWKnVmQkWc%2F%2FLRhNQhutZqpVOSNn868343lpqTsInBtS4TAlWPthWtm1rmvbuG67%2F3Kc%2FXl5WptRKkeNqpQmYDn66Ed9dS51pMgTkMBuEYSpYROQ4MuD33%2FjeGz71sf9XXlam2nOdnYnFLKUahnOrVoSuDD%2B4AT9aL%2BImfNrwsq2Gr2ARkeM4hYWF%2F3fjuz%2F64Q%2BUFBer1qdnj23bpw66U3cMS0XmT1utAJ3QluYH1%2BMnGylpQaPhqFbDUbBcTzBSWPjhD73%2FIx%2F8X9XwZvBsrH6HHrqAUEN9%2BgNrCHSk%2BYG19OtNSFqki%2BEr%2BsNLsAQJ07YKwuFPfPSmmz7wvpDXQkItofP1tlBDcPpqpQu0pfhrq%2Bh3W8l0MJzVangJFhFZjlVeWvrJj930%2Fvf%2BTygUUmo1eOuKpYphDbonyNCJD8XwrTX0h63E8GqHDmeGi2C5rU%2Brq6s%2B9bEPv%2Fd%2Frvf7%2FUqtBlewHNs%2B5VcADFKZ7qejVobA%2Fii%2BtZoeGbKNmpVgnaFapdPpmurqz3364%2F%2FzzrcbhqHUKjuzTXj1sNTQ9%2FMCAPwaDkT5yy%2FT33bDYVK21XARLLdwaG1NzR233awa3iiGhFrphN0dfPdL9OReIuUJDh%2FBEkSW7YwbM%2Bq2z3%2Fmzde8QdNEPja8IWbO7j0xs%2BM4ajkNilpphM0t%2FJWX6ekDpJH3SYW3ovPbEzRNe%2Fy4MXfcdvN1116Tl%2B25pOTlL770s1%2F%2BpqMzmkVPS7K0bBunrHmv6ooNYBjh03hjM9%2Fzknj6AAmlVsPHwhJCJJOpSRMnfPGOz7%2Fhta8BOJ%2FUipkJBKK%2F%2Fv2JL95zv6ZrV15%2BSUlxcRbvkQdwANcQXuRYKdcJowcAPoG1TbhzOb3UgLxpfaosrAH4SERmxpw2dfJX7rn9Da%2B9Os%2FUCmAiclj%2B6c%2BP3fmlL2%2FfudvQ9SFxXl%2FtEp7MDQRBCKw4zJ9%2Fll44TLpQttXwsLDchje2bc%2BaPeOu226%2B8vLL3BB7PqkVIDKZzJ8e%2FcuX7%2F9WQ2Oj32fouqbr2WxBxwzbcdQCO2PbShCer%2Bcvv0xrmijvyxwrwTrGtkqnzflzZ991%2B%2Bcvu%2BQit5lgHk1uJiLTNH%2F%2Fx4fv%2F9p3Djc2%2Bv3%2BTMbUhJ7ls5DMUjqq%2BPGZqZUh8MwBvncFbWohn1BqNWwEi4hSqfS8uXPvu%2Fv2ZUuXcH61lWdmIuE4zm9%2B%2F9CXv%2FrtpuZmv9%2FPQ0ojNNWE4li1IoIg%2FHMv3%2FWi2NUJpVbDRbC8bumOs%2FSCxffc9YXFC%2Bd3J1vlzwIhEul0%2Bpe%2F%2Bf3Xv%2FXdltY2n88nZa4klDEzy%2F6D6RpUIPkYtXIkHt%2FDX36Z9kbh14ZpAYZhamFJKS9atuTO2z63cP68PEsNZZZEWjwR%2F%2Fkvf%2FvNB37Y0dmp63pO2VaSpWVZ%2FZaXUXgPFCBASvx5J3%2F7FdoXI6VWw0iwiCiTyVx68YVfuv3WuXNn551aMZGWSqV%2B%2FJNfPvD9H7d3dPp8xjFqxRCCNE3L%2BiJUDNS2AgA8tJ2%2Fvko0xGEIpVbDQ7BcT9A0zcsuvejLd98xY%2Fq0vLStUqn0Az948Ls%2F%2BHEs1uX3%2B46ri8CApmlZFyzFwExRaISMzb%2FbSl97hdpTw6KZoBKsoy8rAK9%2B1RV333HLtClT8tK26uzs%2FP6Pf%2Fr9H%2F08mUoahtFHFRfirPeikVKe%2BmiOm2pkaMO64igzdOIuE7%2FeQt9bQx0Z%2BIZfUfZhKlheo2aWV7%2FqittvvXnalMl5VpRdshSktbe3P%2FCDH%2F%2F4p79KJZNajsWtTkuwAJDbqn64Rt0ZEAJxEw9uwE82oiMNXanVMBEsImKGaVpvfN2rv3jHrRMnjM%2BzouxSSiG0WCz2je98%2F6e%2F%2BE06nTZ0Xaosp6GsVjohmuHvraWfbBjuZY6Hl2C5tpVkftMbX%2FulO24dO3ZM%2FnmCQmht7e1f%2F%2BYDP%2FvV700zo%2FenVpoQWddrN%2BlNrai%2B1UpwcxzfXYufbyJbQqnVcBEsIpLMmqa96XVX33HrZ8eMHp1vnqCUQmgNjUe%2B8e3v%2Ffp3Dzm2o2laP54gk6bp2W3uwFLap644OlyRDEPDoS488Ao9tJ1sCZ2UJzg8BMu1rcD85mted%2BtnPzVm9Oi89AQbGhvv%2F8Z3fvf7h23H7l%2BtcmZZDuQ6h1sAyy1zfCjG96%2Bkx3aS5UBTcathIlhEJKW0Hedtb7nmjls%2FO6JuBLNDlD9qxSyF0Jqamu%2F98tf%2F8Mhj0nGGiloN%2BAnCGDZBdwaY4dOwt4PvWYG%2F7yYiaMoTHCaCRQQppa7rb3%2Frm2%2B%2F5TN1tbXMMr%2FUiom0%2FfX1937lG39%2B7G8ADy21Yqkqjh73QGEIbGrm%2B1fSP%2FeRKm41jASLiJilrhtvf%2Bubbr35U7U1NXkWt3KzQ3fv2fflr37j0b%2F%2BjUjAdX4HrOaaJtxth2xtPkh2VAyrt3mlEVYf4ftfpuWHlVoNJ8FyPUEwv%2BMd197y2U%2FW1tTkZdxq7759X7rvq48%2F8SRAdDpq5S4QTdPcMcliMU9WS7KXWm1o5tuX05om0kip1bARLCKSkpn5Xe%2B47rbPf7q6qirv4lbsqtVtd97z5L%2BeISIhBKt8q6GsVgRYDv64nVY0UoEBZu%2BTx8gWH%2F9diiEvWETkOI7P8L39rdfedstnqisr884TZCKxdeu2u%2B79yr%2BeeVbTdDd5fyjei2NL27JVGha6hckgaIyU1V3TkEDdFaK9f3e78z3fdTIFVAwBwXI9QcMw3vG2az%2F%2F2U9WV1bmpSe4cdPmu%2B%2F72tP%2FflbT9SE9O%2BUAhJbQvUso8zbD1FMrgeuncsZBfRRCwGFkHKRtSjtIWUjbSDswHVgStgOHj0l0OFHRqFvvjhcyHo6KlouC5QZxHCmvf8s1t3z2UzU11Xl3TpCF0DZu3vKFL9773PMvappGA%2Bs6c%2FJlMjTQCMOhgy0DU8vpixdywgIRJMOSsBw2HSRtpC3ELcQtdGUQNRHNoDONaIY6M4hl0GUiYSFlI%2BPAdGAz2RIOH60%2B7SkaeYMp4J0nHyaBBD031UpK%2BdY3v%2FELn%2F90TU21zCPbisFgCBLrNmy85fa7V7y8UtP004%2ByH%2F9TDcNwhyhrEXeWKq2hNzbDr1PQON5uOmbMAGY4DEfCkmw6SFtI2ohbiJmIpdGZQXsGHWm0pxFNe3LWZSJpI2VTulvUJEMXXvlpVoKVhckPvPbqq%2B645ebamloppRB59FJmEGHFylV33XP%2Fipdfccscn33cStNEdkfJcaR0VAr3MUavq0RHPbjjv4B6%2FkMEv46Ajojf%2Byt6eXwOw5bIOMjYnLIRN9FlImZyZwbtKRyIYUc77WpHcxIOkyZAlM%2FWVm4JFhFZlnXB4kWf%2B%2FTHR48elZdR9hdeWnH3vV9dsXL18YVDFXmnWegvpt4rSnCsS3mst68LGAKFPm%2BDnIhdVXIYGRutSd7ZgeWH8Gw97WqH6cDQ8jbNJIcEi4gypjluzKjPfuojs2fNzLMou6dWK16%2B7c57167bYBh63qmVEt%2BzU7dTjqwbZXe8CsvE3YLo0zGyCKOL%2BZJReNsU%2Bfgu%2FHkX7ekgXUDLx1qJuSJYbhJDQTh80wfff%2FklF%2BVZxRj3Fv%2Fz3PNfuOveTZu2GIaRZ9PIcWxbxbDOi5wRHfMZyZASDBKE6eWYVIorxvAvN%2FE%2F91E0Q%2FlXfzm3XMJr3%2Fj6d77tOpFHh37dG2HGU%2F9%2B9u77vrpx89aA3yfzruWAlKzqC2bR8XT1y3QAwsJqGlfEcyr5ZxtpdweM%2FOojnRM%2BFxFZtj1t6pQPf%2BDGoqKivDGv3DxQIvHPp%2F5955e%2BsmnzVr9hnAu1EiSGRb6Aop91BAJMiZIAvWcm3XuxnF%2FNlpNXSW8iB0aZHMcJBoPvesfbZs6cnkdlGNg9avPEk%2F%2B67c57tm7d5jPOVZRd03VNZLNrDjNDMqlU91xY0gSHIQhXjaWvXcYXj2Rb5k812BwQLMCy7KWLF77h9a%2FOm0nDzADZtvPoXx6%2F5fa7d%2B%2FZ4%2FP5zp2fm3XrynGklFIZebljajGQdjCnCnddyBeNhJ0vUQiR7ZEl23GKIpE3vfG1I%2Bvq8sMZdNXKsuxHHnv8i%2Fd%2Bbd%2F%2BA%2BdUrXLI%2B1XkjmYBAkg7NKOCPruY51TClMiDjMbsC5ZpWrNmTbviskvyJm5FRET058ce%2F9KXv7Zn7%2F78VytFDsuWw1hcg08u4JowLDnkQ51ZFiwppd%2Fvf%2FWVV9TV1rhBnzxQK8dxfvP7P97xpS8fPHjY71fZoYpsChYAR9Krx9L7Z3FAg5RDO5iVTcFySzKMHFl32SUXEg35OlBuamg6nf7Vb%2F5w931fbTzSlI%2FZoX1jS5WHldOaJQSun8qXjOKhHsvKsoXlOHLunFkTJ47PC09QmKb5q9%2F84f6vP9DU1Hzu9gRzkEQimc6kVWpFjmoWwZaoKcA7p3J1Ads8hI0skb1BJGb2%2BYxFC%2BaFQ%2BEhHW53UzFs2%2F7pz3%2F1la9%2Fp7HpyHmOWzmOI2U2zx63tLZ2dSXE2ZadUJxTzaKldbh0JMuhXI8smxaWlLKkpHjalEk4q2pQuWBbaYlk8ns%2FfPDer36rvaPDMIzzKR8MinV1pTNpZK8o0sGDh5PJpKZpShpy1jGUjOIAXjMOFSG2HAzRXMdsXrbjONVVlXV1tUPZE5REItoV%2B%2BGDP%2FvGt38QjyeM8%2B4JEtDU1NLW3unJ13l3hDOZzI6du1PpDCkLK7dFSzLNq8LsSjgSPDSNrOy5hICUsrqyorSoGNnrT3WWFiKRFo%2FHf%2FCjnz3w%2FQdjXTHD0M6%2FayYEtbS0HjhQnwW9BgA0NTdv37lTSodUDCvnjayKEC2rY9%2BQPa2bNcFigIjKystC4dAQ9QSF0BLJxDcf%2BMF3vv%2BjaCym63pWTjVrmtbRGd24aUsWCrwwA9i%2Bc%2FeePfv0AfiDpDpeZXfSAprAwhqUByGHZug9q54sUThcMBRrrbiuUFtb21e%2F%2Fp3v%2FegnmXRGz1KFCWYWQpimuWr1mvaOjvOcHSKEcBzn5ZWr2to7BtKqWqrmhVl3CxhjIxhTBKksrNMVeyFEwO8Tmja0Xrtu3KqltfWb3%2FnBgz%2F7tZkxs9xMkFnTxIaNmzdv3naetRKghobG519Y4Tj9%2B4MMmA5UjCvrXmFRAONKuosCKsEa%2BNh1T%2FqhpVZMpLV1tN%2F%2F9e%2F89Je%2FSaVTWrardzGzYRiHGxr%2F%2Fd%2FnTNMkovN5OS%2B9vHLzlq26rvf7HJmRcZSFlX0COkYUsHZsIUAlWANYaZIzGdOxnaEyblIykWhpaf3SvV%2F9%2Ba9%2Bm8lktByoNcheiR75z6f%2Bs3Xbdvc9en6c4vaOjscefyIWiwvRj0q67%2Fa4BSd%2FmxIOkTcuNKLKEAwxJK3drAoWOBbrMk1zqNhWQoiDhw7dfe%2F9v%2F7dnxjQcqYyqmtk7d6z95HH%2FmpZ5nmLZC1%2F4aWXV67WdX0gv00CHSlkbFZ6lWXHkBD2QR%2BaiVjZdAlZytb29mQyNRRsK0kkDh46dN%2F933zokceYpZZjOUdCkO04j%2F31if8%2B%2FyJwbq%2FNjV41tzT%2F%2BS9%2Fa21rH9CRSQKA1jS6LAhSjmGW0WmolprJctC9uam5o7MDuZ3p7mYwHDx06Pa77%2Fvjnx%2BzLEsIkWslzJlZ17T6g4e%2B%2B4MH6w8eFOJcZYS57fKI6Mmn%2Fv3scy8MPLtdAC0JtCQgVHJDtnFY7RKewe%2FWtObmlkOHGnLcEyQSe%2Fbtv%2BULdz%2F62OPEOeQJnnitPsN4bvmLD3z%2FwWg0dq40i5lI27Fz1y9%2F%2FftoNKrrAx0NTaAlRXtjKoSV7WkCJC3YQ7PvbTYFSxOiIxrdsm07cjXT3Y2yb92%2B%2FY677%2Fv7k%2F8yDB9y%2BPQJu%2BNI9NDDj%2F70F79OJJLnQrOIRDQa%2Fd4PH9ywcbOuD7R%2BDjM0gZiJLS0wbSblFWYvFiMlt6dhD81iftlzCZmJyDTNNes2JBIJIpFrOiClFEJs37Hj7nvuf%2FKfT7tdXXP8RAMza0LEurq%2B%2F%2BDPfvHr35qmOYia5d57JpP55W%2F%2F8PCjj0s%2BvYKLBDgSa5uoKQlNWVnZisMApsThLnItrCH32tCCBcVZ03oiKTmdyVx%2B6UVVlZW5VHGUmUkIsW37jltuv%2Fup%2F%2FxXCDGETvZqmhaPJ9as2yA0MWvGdL%2FfzyzP0ox1A%2B1E9KdHH%2FvK174djUYHbl71KBYBXRbmVmFSKUlWvmE2LBRCLIPfbqV9MdKH2gPQdT2bguX6F11dXePGjl64YB5RdwPu7MsViMTadRtuu%2FNL%2F3luuWEYIBpaWSuapiVT6ZWrVnd0dk4YP7a0pJSIzli23EAegx9%2B9C%2F3ffWbhw83%2Bv1nUvBLE4ib5NexdAQHdGJWJf%2FOfxwG%2B6L41SaKZkgowTr9dSVS6TSASy%2B%2BsLCgEJx9I8tdnKteWX3XPfc%2F%2F%2BIKn2EM0eMkmiYsy9q4acv2HTsjhYV1dTU%2Bw08E10Mc4Di7qkQkYrHYr377h69984FDhw7rZ1r62Q1dtSQwoRjTymGzqu9w3mcFsPwQ%2FryT5BAc%2FOwLlktHZ%2Bf0aVOmTZmcXa%2BwZ3GuemXN7V%2B876WXV%2Bna0A62CCFY8t59%2B196aeXhhiORSGFFRbmhGz3u7cl0p%2BfAFJEgoq3bdnzruz%2F4wYM%2Fb2lt1fSzKlSvEbosOpLA%2FGpUh8mWysg6X9MbICDj8O%2B20spG0odgC%2FucECxN07ricV3TL77oglAwyFkzsjy1enHFyptvvWPlK2uHYhmJPowaASG0zljslTVrX3pp5b79B4TQiosjoVCIiFw9OgWHDh9%2B6OE%2Ff%2Flr337iyadM09T1QWirIQiHuuhIAnOquDwEyco3PE8TXNewP4oH11NDggyhBOvMVhQRgJbW1gnjx02bOiUrRlb3IqRn%2F%2Fv87V%2B8d%2B26DYFAIJ%2Fmqq5puq63trWvWbfhv8tfWLHyld2793R2dmZM07FtyY6UUkppO07GNOPxeGPjkdVr1v3hT49853s%2F%2FuPDj9YfPGj4fNrgFaXQCDs76GAMIwtRUwAhqGcjUwnXObS4if%2BxF4%2FsFEN0x0PXdSqpHpN9K4DIsu2rLr%2F0e9%2F%2Bak119XluSNHjCT71zL%2Fvvu%2FrGzdt0fX8rE3ujqpt21KyYeiRwoKystKqysry8tKiSFEwGGRwKplq6%2BhoaGhsaDzS1t5umbaua4NeP8fLdWdMr%2BDrp%2FJVY1BXSLqAw2AGu%2FsevTbd6cTvV9J2mu6DRmhO8Of%2BS3%2FbQ3596AVmmTkQCOSKYLFk3dBv%2B%2FynP%2FbhDwKSSJzHR0kA%2FfPpZ75w5707d%2B3J%2B2aCrmwxs9trp7vJvGfYupEtItI0TQhNCMK5zD6zJUI6z6nky8fgghqML0FRAD5BREdFDcemC7FbCJC7A218rK4pLet7tcOn4eHtfNtyak%2BRrinBOutVZJrWuHGjf%2Fy9by1ZtPD8GFluvIyZ%2F%2Fb3J2%2B%2F6749%2Bw%2F0pCzlPT3De2J%2BWY%2Bi4dwnyhJBSmQc%2BDWuDmNsMSYUY0wRVxWg1I%2BQgZABQ0DXoAG6gKHBL%2BDX4dNgCAjypA2ABNwMWWbIHo07iZE2rBRNAj6Bhi7%2B2DP034NDMnrVI1h67lyNz2fs2bP%2Fuz94cOTIEXU1Nedas1y1sm3nkb88fv%2FXvr13f30g4M9ud7%2FzPODHfXDi%2Fzo%2Fb35BCBmQTA1xHIrjhUMwBPn0XsJE0DXoBEPApyNsoCTAZQGUBVES4JIAivyI%2BBDxIeRDUEdAg6F5BQlcS116hphXtItxvNWWx1rmZrenbf7VZlrZSPoQPxSVKxYWujvXG4bxiY%2Fe9MmP3hQMBs7djqGbbGXZ9kN%2F%2BvNXv%2FlAff3BQdn%2FUpxNVMuVCu5299zFdtwz4e7HJwiagCEQ0BDUETIQ8aHQxxE%2Fiv0oDqA0gJKA93HEjwIDBT7ya%2FBr0AU0AQFva7L7Z3rOZs%2FHfV4eDTW1AkDMf92F21%2Bg1hRpQ1awcsvCQneFvEwm8%2FNf%2Fqa2uvK9774BhEHXrJ4QezQW%2B%2BWvf%2F%2Ft7%2F%2Bora3dUGqVC0ur%2Bwkck4FNfYkEe%2BE2S8J00JkBA1LC3fsigkbQCIbGPoGAjpCBQgMRP4oDKPGjNIjyEHuK5kPEj7CBkHHU09S6nc3eQuYGzmT35fJx5hjlnI3mzmif4GcP4hur6UhiSMbaj0PPrVnLrOt6S2vbV77xHcPwve26aw3DGCzf0NU%2BN5y%2FafOWB3%2F2y4cf%2FWsimfYZSq1y0S44%2Bd%2BPIgAQNAECoB39cldlTIcyNqIm0C003C2AOpGuwa8hqHPBUS3j4iBK%2FSgJoCTAxX5E%2FCj0U1jnsIFAt5zpoidrjHr2NHubacdcMmdHyxgggiH42QO4ZwXtaCe%2Flg8dQHLIJTx6TYJsy66uqvzYRz70zre9paSkRLKkMz27626CEUAkAD7c0PjEk0%2F97qGHN23e6tp0Sq3y1sfs5cf1GES9Nxa5lwfqOoMEaAIawa8hoCNocEhHoQ8RH1xns8SPoiCK%2FSj2c8Tv%2BqEI6QgY8Akv1iboqKId91vOw7am%2Bys0QsrmJ%2FfigTW0vX0Ie4LHuYS5KFhuPMuyrOLiore86Y3%2Fd%2BO7p02dAoBZ9niIpxav3jtcQgh3Phw6fPjZ51549C9%2Fe3nV6kQioeu6WtVK1I7%2FSy9bSbr%2FZu%2BTrqdJBEPAEPBp7NcRNlDoQ6EPET9KvNgZu4GzIj8KDRT4EDIQ1OHX4HPDZ0QgCOr2Mbvl8sSAXW9F69dA6%2Fl2QwDgPZ14aBv9biu1JqGLfKg%2BltOC5UqSbTsAZs6Y%2Bu53veO1V181oq7uBMup72%2Fs%2FWRTmfTOnbuff%2BHFfz31n9Vr10djMb%2FPl7tVQxU5JWR0vCpwr6hWj9HkTiUigFkT0IVnoIV1FPhQ5EeJn0uCKAmgxI%2BSIIp8KOpWtJAPYQOBbmdTENyyJUftvu4sjZ4Je2LGBgGC4JaLaYzzv%2Bvxh220qgEOD9UkhqEnWD1mVCZjBoOBBfPnXnH5JRdesGTihLFFkaJT2kdsmlZnZ3R%2Fff2mzVtfWb129dr1e%2FbutyxTNwxdCM75OnyKoaJlxwtat4HWYzHJbn8QQM%2FOpl9DUEfYYNdAK%2FKjqHtDoCSAogAX%2BRDxo9CHsGud6fAJaARNg0auQB31cxlwJMdNHIhhZQOe3k%2BvHKGYCUMMuapIQ1ywemRLSrZty%2B%2F319XWTJo0furkSePGjq2tqS6KFAaCAV3TpEQmk44nEu3tHYcbG%2Ffvr9%2Bzd9%2Fe%2FfXNLS2JRJIAXdfd3nlKqhTnWdfoBMdN9rLR3Kg8wdMjXcAn4Ne4Z3PTU7QAinwoDnCJH4V%2BRAwU%2BOETSNtoTmJvFFtaaVsbDsQoYUIXECLfmmwPGcHqMbWklI7jSMmaJvx%2BfzgcCgaDfr9f1zRmmclYqXQqlUql0xnLsqSUJIQmRE9bFyVVihzSsj6dTQDdctbbXnMDtgIQxG72bEBDQIdPIOOgy0TchMXkqp6gY%2FxFJVhZli0vfMXsOJLZ7bblhRAEuaWMya2%2FrnRKkTexMxyb4NrjbLpbAaKXl5iv0z3nEkcHcsU9HwshXFWiXinSfPQLlUgphuCa7OOj4%2FGyaslzJPlY6yzvGapb%2B72OwkG15VQMT1EbhvNeqBmgUCiUYCkUCoUSLIVCoQRLoVAolGApFAqFEiyFQqEES6FQKJRgKRQKhRIshUKhBEuhUCiUYCkUCoUSLIVCkdcMscPPfRbhhjr9rFAowcotqSKvtpkrTwy3ny%2FcTuU9%2FcqVcuUHfXZb4MH7aWqeKME6Z14rQTIsBwxo5NVaDOgQBFvCdJCykXHgsFeHn8jTNcUQRTKcE56gALQzDWDYsrsBajcaIFQ4RAnWoFtVzEjZ0AVGFvK0cswox7hiLg8hbMAgWBIJC00J7O6kjS3Y3orGBDHg046W6FcMLRyJURGeXYne7V4EYV8nNrZAnmYjcGbogufXYmTh0deYIGxvx%2FY2MIjUiCvBGiynwHagCcypxGvGystGYVIpIn7SCAD1FBd1XUWbuSOFra145gA%2FtZ%2F2dBIDOinNGmIIQlpifjXfdzEiPtgMApjhN%2FDsAXzyP3QkfhqPVRAyEqMKcOsSXlKHjAUiuO%2Bz76zGzjZy2PuMQgnW2aqVJVEdxlsny%2BumYFIpGQSbYUoIUO%2FOuiy9ov1FAVw0Covq%2BI0T%2BKHt%2BPtuak3B0JR7OARlC9A1GBqR9KxsjTCtnKeV4VAMunYaxrOUmFmJyaUQRIbmyZMhWFOWlRKswVWrKWX8ifl89TgK%2B2A5MNnruJu2OZpBwoLN0MlrvRvUyWaYDgRoQQ3Gl%2FCsCv7uWtrbST5xfPxCMcQg2BLlQcyv4mfraYD1%2BglwJIIGFlVzSYBsOaj94BVKsHqr1cwKvvtCvngkbIZpwxDQBB%2BKYVUj1jRhbye1pmBJ%2BATKghhXzAtqeFENagvIYaQdRPx0w3RUh%2FnOF2hXx5kHaxU5MiWY4ddoQQ1XBNGUhKH133SPCJaDUREsqIYuYDoqXqUEa9CnJsFyMLmEv3ABXzISaUlg%2BDS0p%2Fkfe%2FDoLlrfRJ0Zr7sRdbelJFBJAPOr%2BLopfPU4FBpkOyDCVWPIcuSdL9L%2BKOlChSqGpFa53UaYyAGmlGFKKR%2BOk0%2Fr%2F2m6uS%2BzK3l8CWxW5pUSrHOgVo5EaQAfmMOXjKKMBABBvKMd319LT%2B6ljgx0QlD3puPR1y8Qt%2FCfg7SxlTa0yJvmcG0BSQlL4qqxqO%2Fir66kuAUt73rh5jcMCELMRDSNukJIiYogLazB84cguZ9dYAKkREjD0joU%2BUgykhaDEfapGPvQJrecJVviVWP5jRNAgGQYhB1tuHM5%2FX4bYiZ8wsvJcnt8u3%2FcjzWCT0NHGj%2FdQF9%2BGUcSrAlIQBO4dhIuG8WW7HtaE3l%2Fej4j6OgnBZ3qxex%2B8dGv7%2F6BPZ8ciEb3fG%2FfP7b3Dzx9T%2BqYy%2Bvr5%2FR5Aae%2B4GPu93Ru9sxmZ2caKxuQtECALrC0jitC7AxAdBzGyAgvrmU30L6tFQdiOF1Du%2FcNnsH9ntPn2%2BePol5%2FHdCFnc7vJZzJd%2BWnheU6gyMj%2FM5pXBKkjAOfQHOCv72antpPfr2fN6rbnFATcCQ9vJ2qw%2FJTizioky2pKox3TOUXD6M9Rdqx89WWR%2F%2BqCQhAApbtuZzu%2F9IFTtxRcnMpHIbteG979E61Z%2B8H6uJUl80MWx79gVr3T%2BjJkkX3ZbCbE9t9JTyAiQU329Y%2B5ue4%2F0sX0ATAkIDtHP0uTZxSnQnMsJyjKZ1HXXKCLqAPdod018KSwJommlrOc6oo42B6BaaV4dl6QOvnewHMq8bYIgBIWvzCIVpQcxqbg%2B7dWQ4c6f29p2spCBrBEK7Heqpr6Ble9%2Fl6ph%2BOfy7MIEDXTmMMqVuUbce7BvK6CYO75544yeXxsc9ddHe3H8g7QMqjF5CV0HDOuIQMAi4bhbmVZEu4k%2BFve%2FD0fvg0z7Dq%2F2cwdAHLwSM7aFENv2YcHMCRWFCNi0fyIztI7%2FUIBaE4CENz07gQy8B04NMwtYKnlnHYQDSD%2FTHa00FdFgSOscJsCcmI%2BFAV4qoCLg8i4vMSHZMWOtJoTlJDnFpTkHxMAmTvSzU0lPu892HKQtzyFCRsYHwxj4pwRQhBHRkHHWkcjFF9F0Uz%2FU8v6p6RAR2jIzwqwlVhhHTYEm1JHIjR%2Fi5KmNAEdEJpyFsktkQ0A%2BfkoR7LAQEVQYyIyNowSgLwaTAdtGfQ0EUHu6g95en74LpcusDeTqxtwpwqMKM0gGV1%2FOJh6scfZBT4cPEIDhuQjPoYVjZiYc1p%2FF7TgaGhJoyREa4Oc5EfhkDGQXsKDQk6FEN7mnDyRcsMQ%2BOyAGkEImQcdJlwGJZEUMeYCI8u4soQgjpsifY0DsboYBd1pj1p4%2F7USjIcibAPdQVcV8gVIYQNMCNmoilBB7uoKY60DaMvWdcJ5WHPtyJCwkLCGtCYFBgI%2BzydzTiImSz5fO9k5IRguTvQJQFcORphH9I2DIGDXXh8N8UtMsRp5FJJhi7QmKDHdmJJLUf8ZEuUBnH5KDy1j1M2uavdYRT58fEFPKMcjsTBLnxtFWIZ3DCd3z4FY4qgCZgOmpO8%2Bgj%2BsA2vNFCPFjgSVWFcNIKX1vHUclSHEPbBEJ6OOBIpB9E07%2BrgFw7RM%2Ftpf%2Bx4iRGElIMJJfzx%2BagMQRN4%2FiB%2BsgEpmxbW8DUTsLiW6woR0qELSEbaQVOCNzbzP%2FfRf%2BspaZ90ThPgMDTCohp%2B7TgsruURhQgb0AWYkbTQlOBXjuCvu7CykarC%2FOmFqCsEAXs68K3VaEzQcRtw7i1LxpgIXzEGF4%2FAxFKUBeHvfoukHbSleHsb%2F7eent6PpiQNYooTMzSgy8LLh%2Bm6KezXSCMsqkVlCA0J76b6HAVHYmwRz6kCETHzhibs7fTEdCBaAMKMCr5yDC6o5fHFKPJ3vzWld7%2B7Oui%2F9fxsPQ7GSJxgRxPBdDAqgk8s4LpC6IQ1Tfj%2BWnSkaU4lv2E8ltbxqAhC3c8lI9Gc5M0t%2FPQ%2B%2BvcBipmn0iz3fVnoxwW1fNVozK7k6oKjj9iSiJt8IMYvH6Z%2F7semFnLNc%2B41PQoM%2FvBczCiHJRHQ8cIh%2FHQ9Yhad4pcy4BN453R%2B1RhkHPg1%2FHMPfrUFDiDO75GSXLGwJDCmiGdWsJTk2rRrGrGl5cxn%2F4oG2tLKF42EJcGgedU8thgbW%2BAjz5L3Cyyo5mUjCRJb2zhs0OvG8c2LUeQnUwKAT0NxAFPK%2BGAXrWpgAZIMAl80Eh%2Baw4trEfF3J913BzXc%2BFqIURnC5DJcNopfN56%2F%2BQotP3T8bJCMiB8XjuDRRUQa2tII6njjBP74Ah5TTBoRuh0uyQjoKAtiejmuHMN%2F2MY%2FWEdtyePd257pGND4XdP4xlmYUAJB5PDRwFzYh4owZlTi8lH83bXY2ILFtTytnACUBzmgEx8bzO5evXzVGHxwDi%2BupYAG6XmcnscRBsqCmFKGK0fz1WPxvXV4%2BTAE0dm%2FeXtcbAGsasTBKCaXwWGaXMrTyvlgF%2Bl08uXFmFeFURE4EkkLLzVQ3CRNcL9qZTNCBr95Et43g6eUwa%2BR%2B7IU3WdUw4yyIKaW4fLRvLIBD67HMwdIE32MW4GPlo6Qk0sIApI5qNNFE%2FnTC3lyKWndbzA3AusHSgOYWoYrRvNfdvF3VlNDVx%2FP1%2F3JGQcTivkDc%2FmN41EVJga5XrnonoFFfoyIYHEtv24CfrkJD21Dwib3eIDrZcctIvAVoyEZuo6aAn5mP61rgqb3rT2uPVEb4bdP4fnVZEtYDh7dgYxDA8kvyUPBckswTC1DZQgOoAEZm1cfQUcGfv1MRkQDmpNY2UjL6rwjPiMLMaUUm1qO%2BaWmDdN25zRdPJI%2FOBcRP5nSiz05DGY0JLC6EbaETwMzXjseX1jKk0uRcciW0AUyDsctZBww4BcIGwgY5EhkGIagS0aixM%2BfehZrjtBx7gMz0jZSDnQJMK6fhg%2FN4dpCsiSYYUo2HWiEoA4iMh0AKAvSh%2Beyw%2Fj2K5y0jxFBd1aFfXzTHPy%2FeSjwUcaBJqABCZu7TIAR9qHAgCQaW4LPL%2Ban9pN7VBOMjNOHGevGK94xhT%2BzCGOKkHE8Rylto8vkjA2fhkIfggZZDvw6vXY8xhTxvSvoyb2sYdACs5rAgRjWNWFyKdug0iAWVuO%2F9Se3MSWKAlhYjZBBYOyPYl3TscGtk1su5SG%2BaS7eP5MLfWQ6sCU0gZTNcROWREBDoY8MDWkJv0aXj8b4Ev7GKjy8nU60Ndznm3SgS1iMN03E%2F87mscVkOq4pxBnHO8yvCe%2F5FvnofTOZGfet4Jh5%2FEvOjfPOquA7l%2FElo0CgjOOd5Yhl2N2XCPtQ6COWYKapZbhjGdcU0PfXckfay%2BwRhISFf%2B7DGyZwTQGlMqgNY341NjSfdKG5n55fjfHFiJswBNY18fJDx7%2Fehotgua8jn4YJxRwwvPODrUns6ux%2F9%2Fpk40sEU2JTM%2BIWB3VyGCGDxpfAp8Hho%2BFaN15gA1Vhfs8MjCgkRyJtcVMSlkSxH7UF2NKCTa1kCJgScyv4Ywt4fAklLAhC1OSXDmFlAx3sQtwEg8IGjyjEgmpcNJIrguQwkhaml%2BPtU3hHGxL28VPQLS9hS8yt4kW1KA9R0uS9UaxqoG3t1JlBUMe4Ilw0gqeWQRBZDnwaXTeZVxymZ%2FZD045x3HSBt03mD81F0KC0DV2gPcXPHsCKBjoUI8lcXYCFNbhiNNcWUFEAb5oEAkkJ98xKn4%2Fmmkn8ucWoDlPCgqFxl4mX9tHyQ9gfpaRNQY1HFuHiEVg2got9lLAwuYxuWcJxk547BN8g5ZEIQtKmFYfxuvEc9kETNK%2Baq8Ooj5HvhPcZESzGuGI5u8qz0tY2UX0XFfvBJ8%2FGcmWuwIcPzMb7Z3JQp5QNjbgjjRcO0csNVB9DyqYCH08qwcUjeGENhE4pByMK6dYL2JL86E7Bfe1U6ARHYmopJpdybQGlbD4QxaoG2tJGHRn4BEZHsGwEZlewJshmGExvnMAvHaa%2F7Dpmt8e9wkklfNcyvmQ0LMe1c3lDE%2F5zgDa3UluaBLgihLmVuGIMj40g7ZBfoxtncdrG99chY5PwTiZhRzttbOaRhSyZQgaW1vJjO9GRJv0Ei8l9cxf6%2BKIRHDaQcWBLXtGAg12UlXNvuWJhBXXUFkIjMgEfoS2Nhrg48wIgBGbUd6EthVER2AxN8MhCBDR0maRpx4e9SoNUGmCA1zfjoW1Y30QWozLEF9ZhWzs6U2CCX%2BDayTyzwrMyWlP8%2FTX443ZqTVHPY2MmXeCRHbhyDD69kMeXwJYEosW1PLoIm1u97bkT4251hURA0uK%2F7cavttCONuoyPb0O6Hi4BB%2BZx68fz7ogS6ImjMtH8QuHYMtuz4tg2VhYw%2B%2BeiaIApW3ohL2d%2FMAaenIvdaTd30kAntiLp%2Ffj4%2FN5bhX5hLeZeDJzY3YVPjaP6woo7cCn4VAXfriOHt9FTUnI7s1RAfx9N18zATfN5VFFlHEwpYw%2BNJd3daAxQcZgxODdfJENLdgfxexK2BKTSzG5lPfH6PjgkbeJh7mVGBkBM2IZXtlAcRNlgVNeCcFhXDWa3zWNgzpZEobAzg78cB3%2BsZc60t2jxPSUhr%2Fswtun4n0zuTQAy6GaMH1oDu%2Fp5DVH%2BnaRHEZlmAjIOPyvvfj5JtrcSl0ZOAwB%2BHT8aTt%2FaA6um8x%2BnWyJsiAuH81P70fa9p6vm6JY6MONM%2FmSUbAdEoAp%2BbFd%2BOl62tFBKdsdJQLwxB48uQ8fmcuXjWaHqcCgG6bzllY8sQeuvhsaWlN48TBdNop9BiTTzEqeVIoXD8E4ISOXCI6DcSWYVwUG6YQjCbxwiDIO3A2N4SdYBJYI6igNHH3%2FdabRmYbAmb%2BiCehIoz2F0UWeKJYHEdARM%2FuWTJ%2Bg9c18x3J66XDPdiA9f5AFgQRsBxPL%2BMoxEES2BBH%2BspN%2BuQlxm3ziqHni7lXHTDy0jcoDfMtS%2BDVIRmUIIyPY2HJSg5EBh%2FHIDnzpRWrPkE%2FAEEflbF0TfW0lRhTyBXUwHeiCppdzWRANcRjCi3P5dbxhAk8pRcaGIdAY5%2FtX4pEd5NPh047ueads%2FH0Ptaf4%2Fkt5ZgXZfFKbN2jwWyfxjApkHOgCrUm%2B%2F2X643YCYAgcDS4yWlP0i01I2rhrGRcFyJK4dCReOw4%2F3zQ4%2FoJrPNZ3YU0Tzali6VBFEAtq8Gw93AjdMeogUejjC%2BoQ1KER9kexvpn6TamxHdQU8Lumc2WYMg78OvZH%2Bb4V9Pc9XgYD0dHnuz9G33wFCYs%2FtQAFPqQdzCjH2ybz1laYksTJomqMf%2BzB7cvJ3dnQhbf2JGNrG319FeoK%2BYoxsBwIoqmlXB3Grg4EdE8UbImltfz6iV7UlJkf3Ym7X6TWFPk0BPSjWReOxHMHqT2FgMGXjETaQV0hXT%2BVVzZQe6Y7c4KxshEHYphWDkuirgBLavmlvvZeXb9vcQ2PisCW0AlbW7GpBUaWjo7kROKoBAI6QsbRIUhYSDsDTQ852SxMWYiZR2O3YQN%2B7aT5PmmH%2F7CNVjZSQEfQQNBAUAczOdLz4maUY1QhAC7wcUMX%2F3UX4hb5NW8T7Wg6KzwPa1UjNXZBF5CAX0ORz5u1fWII3tXGv9xEbWkKGd62Ts%2BWVtjAviierYfpeGmQpUGUBGBLL%2Fht2RhbxBeNgButdyQ%2FuhP%2F2Cv8mleMxbs8QABhAysbxc83UTTDfW8MESyJqWW4bBQYRASH8fB2PLKD3ATd3rcs3epjRH%2FZRY%2FvJl0wAwGdXjeeq8PsXuHZC5YmkDBpdSNiGQiCpmFxDcqD7L48el%2B5LTGhBLMrAZBkXn0EB2PQRT9pIAwsrcOCGlcvYEn%2BzWZ6aj8Zgoxe9%2Bs%2BX78GW%2BK3W%2BjJvSAwCER00UhMKWPT7sO5dr2wgzH%2B%2BUY6HKewAQ3HP9%2BGBD1zgNIWC4LDKAmiPOilgHnuqoFXjeWqEFkShsabWvGjddScpKDhyUrP5REhrGNrG%2F1sI7Wl2Y05LKmlhTUs3cfBMAT2dOKVIwBYMvw6LalFZej48SSCzSgN8gV1CBrEQMbhFw9Ta5KMLJ0byQnBcp%2BoTzsmC8Y%2B6xoLbjmao%2FuyOk62r6QLHIjh5QZvBvesRndvyK10ur0N971M31tDj%2BzAn7ZjZzu0vhLz3N%2BgETrS6Mh4v1sQAjqfIr1GMlYfwZ4o%2FBqkPDZ2610S7enwYmcMBHQEde%2FLGGDCnEqMKfY2Bw514Z97KeNAnJAR4m0VCTxbj%2FVN0AX3lSQGAhZU8YgILAmdcLCLn9hLFsONcRCO%2BeOmv7mh3OaEV1hxejmmlA2qIU7Y0IK9URgCjqRJJZhW3rdLckEtasIgoNPEC4cpZR%2Fd1z%2FZ%2BzKoY1kdFxie%2Fm5pwT%2F2ehF32ZcL79PQmaG%2F7qamJAyCLTGyEAuqT15di7G%2BGdvaENDgyOO%2Fxn2T7etEzPT2Xv0CIaNXkoTEmCKeV%2BWlmNsOnt6H3Z0IGnA1qPefnim9uhFrj8DQPAW8oA5%2BHU5P%2BpVJyw%2FCzeyTjJkVmFUJRx6flG87mFaGmeVwGIbAoS683AAHWTubmX3Bou7AqjjWED17%2FaYTR%2FVkpcIJeztwsIu0Y3027rVatrbRj9bTl1%2BmT%2F6bvruW4hZp2jHnKryMTXfvz4bdfQvuS%2B%2BkGYaAIJgOtrZTyqKTLS0GOjPI2N4bUhfwaewqi2QENMyqRKFBDqALbG3Fnk4SJ38%2FaEBzgl45Ql4cmo%2BPuRQYmF6BkOEm2fO2Vuxs9wppONzHH9e13NZKe6PeIi8OYFo5BA3aa1gj1Mdo3RFIMDPKQrS0Dr0zgd3zgyUBLBvBQQME7G7H%2BqZ%2B1Mr9rvIgppZ3G%2BMSrxyBd2D%2B5BtnBGxuwfY2z4gOGTSjAqFuBTnu%2BVqSt7chbp1U0YgQzSBleV6FJqB3J2G4jt7EEowohLsx3ZrCqkbK2CT5VI%2BjKUnrmrrzWoCZFVwS8FLV3Stc20Tb2mAIWBKVISyr8yIY1EuaDYEL6ri2kBwJjbCmCTs7SCBr9XyzH8Pi7hBv73iKJkBnraV6L6uNgIyNPk8UgsCSD3ah65QHpHvyXBKWF%2BuV0jPEvA1HcMBAkR81YYwr5iW1GB2BI%2Fs%2Fd0aEpI2mRD9zwHS6K3C6B9B6zaqIj8cXe3tgzNjTSTGz7wB%2FryWEHe1IWEeDZUeDrBJFIR5VCAK5wbXGOAgo8rE4ecKq1GFLtCY8D0vXMCbCfo3czfuznN5u9mPKxouH6S1TOGhAJyyp5cowNSe7a5ASLAdTynhmOZhJMlY0UEOcNAHH6SciURlCdQgSpAFJm7e1ImUjdIqgMkMQ2jO0vQ1XjWE3rjQmgoiPm5LHJ4i5yVMNCXL4VMmZGcdzCLjn6E%2F3UR5dYGwRwj5yjbuONGImCn3s0081XdM2mpOctmEIkoy6ApQFuClBPV724Tg9fxCLa9wVR8vquLYAB6Lk5se7ob3qMF80ErqA7SBu8vKDFM1kLYCF3Ml0T9mI9wqHh30Iaoif3RQPGYj4jub4xkyk7ZPIJaMtDceBpvdnsgk4Eg7Dr3OxH2UBVIRQFkRFCNUhrilATQFqwigPocBHzJD9HHrzfqzlIG6iT3un530ocVJ3o8CH8pD3laaD5iQsp59TMsxoTSFuoTTQh8tT5EdpsDvCw7hsNMYUcT9%2BAAHAlFLvxSOA8hACOjLOYM6Ttc3Y24mZFZCMiSWYVcFP7SPonq9rCCypQXUYDLSm%2BMVDZEqEBvDmKwl4R1uIkDBxOE79vmUFwXbQkIAlvVEqCaDQh6ZkX89XImH2cw0O99LHXt6Be8qnuoA1Ivf8aVUYdy7jtN2PWyaBqhAEiAEJFPhQ7D%2FmzZSx8fxBvHMa14Td7V3Mq0J97OhNMjC3CtPLvFDDlja8cqR7zQxbC8t9WSVMtKa86AkDJX4UB3AkCf1MM%2F8ZKAmgLNg9CQgtCaS7j%2BYcN58ciaTpbTmd%2Boi1lCgN8MJqXFCHKWVcE0ZRACEdPnffRxyTLskDvNDu4y9nbKIGDYR1bxU5jITV30%2Bj7p2NE%2BI77ggEDG8PhAAGjS3CuOKB7Z%2Bwt%2FCYEdK7U7EG4%2FiGaxQ0dNHKBswoh2SUBXBBLZ476EUbLQdVYV5Uyz6dHMnb2rClbWAhD0bIgKFDetsviGUGYBfDO4JqOSDhBRYDfSaLExyGKc9wDNwQYbEfgrxTR0V%2BWjZioIPmSEg3f0KgwHdsZEBgazu9coSvmcAsqdCHZXX89H6kbNIEHImQjktHcVEApgOH%2BaXD2B%2FtI1drOFpYSRv1MTjMALl5ACMKeWsrkXZGj5lBwOgISgOeT%2B5I1McofZKyk27saSCrcVEN3ziTLxmJ0iARUY%2F5RuSd0ZEM00FzgutjGFeMihCde8GHRsc0rRrgiEnZXYrgBPziGLPfLWUxkB%2BrE4NIMnSdAjoPbosHzys8hOsmc8RHukYLqrkmjP0xcoMvk0sxoxxuKbTVR9CcIGNgpf7csw3ofoIOD3Tk3YIfPTst1M%2BL6cxv%2FOhGJ0GQW3aCBrCy2NDJnSEhhl%2Bn43a62pJYfhBXjoZfBxMW1GBkBFvboAMOY1QRltR6t9aSwHP1yDgI6tnsk5AbMSyCKWlbKxIWBw3YEmVBmlnOzx4gPiP5c1392ZXdJ1QIsQx2dnpVlfmMNNV2cNUYeftSzCgnm2ExjO54quvPdqZxJIG9nbSjDeuayWbcfwlXFwzCdudAXvU9sV4B9okBHeXTxfEBrN7eRI9laktedwSH4%2F1Er3svEmb4dGxsQcYBDar7IIBNrdjdgYU1sCQmlWJKGfZHvXzIhTWoDAGEliReaYTpIGgMoBoPHX%2Fee6DlrtB96J292N85Wsl8rFlUH8PmFtjMYkC1hpi7tf5Q1%2FEiJwgrG2hfJ8%2BshOPQ6AgvqMaWVs%2FuX1iNMRE4TIJ4UyvWNZ1qI2J4WVgC2NJG9TGeVg4bMDRcUIc%2FbufmBGmnb4JKxshCLKn1oqG6wL4odrZ6RtCZKIKDmeX8uSWYVkZpL9eGd3RgYwt2daA%2Bhsa4aEmgI4MuE5ZE2sa4Ij5vo5e0ELe8G%2FcJKvL3F%2BdmMKHQ78WVT8z2SNswHS%2BQ4jD%2BuIP%2BtI10MaCLOeqMMDL2IETcez9WXUNjnF45wvOrWYJKAlhYw88dpKSFukJeWMO6AMDb27C1rXvmDOCJJ23YDoThNQErMPqfcq4KFPigCe%2BdlLKRdgZ%2Fv9%2F1D1I23FBUUMOmZty2nKIZGkjHs548RAmYDnqfqZYMQ8OBKFY2Ylo5S1CBn5bW8V93I5oht5JP2EeWRMrBC4eoLUU%2BXQlWt9IfjGFFA6aVe0Ho%2BdVYUovHd53RMyZcOJKnlnnbapJ5VSPq4%2BR1iKLTmy5ueOLtUzGngkzpndp%2FbBd%2BtYl2tCNuwmHvWISbt6ULGBpCBvznZXSJEM%2FgSMLbMtcFagsQ0PuITx3jRQLV3UWUeg%2BI%2B7e4hajZ0%2F0BJX6kHNAAwucOe%2BaGGysUNPjzJG1hVSPeNgVlQQjCgmpUhXh7B00tw%2BRSgMhyeGUjWpIYeKmP9hQSNkoIjkTYQHV4AFY8YAhUh720ACJ0ZpA0Bz8%2FiQiWREvqqFKUBiEIXWb%2FzTiYvQNAvYvEHv%2B2c2j5QVwzkcuCAGN2JSYWY%2FlhTCzB7Eovrne4CysaIJH9%2FsS5kjgqBOI2%2FrmXWpKskesV4vqpXFvI5umkvAtCxsHYIn7rZC70kSOhCzQl8NQ%2B9GRdnrYzKDGiABeP8CIyhoYVDfyVl2lFAyUsEoJ8Gvk0GBq07mwDR6LQj0Lf%2BXi6bsGQXe3Uc1Z8YimXBNg5iTS7MuTTeEoZgsYJPdAYmkBnhpriAFgCOmFyKUcMpu6qp33%2FEdAIlUGuDnOBr%2FuRnYP7FwJbWml3BzSCwzSxBJNLAcbiGq4IAozWJF5uIFuSGHD1ztYU2lNeMCHsx8QS7udkL0FKFPp4fAlTd72dhi7ELBKDvaaJYEk6GCV3IdgSIyMYUegd3T%2FF4xCEQj%2BPKOTiAPt09Bn0clXMTWrVBSyJURGaW8UaMLeSR0RgS2jEa5toV3tOdCbOoZruOuGVRjyz37NTTIeWjcD7ZnLYYMsZaIl000GhD%2B%2BfxQurvSKZYH7uIFY2kE%2BcYYiBgboIKsLebotp8zP7cSDqnaFBd6ayezCCu4No44rZ3aOkY9OmBl%2FrCRmJtU2Ipr0Eq8klmFEGeZKXr3veYkQhFtcwQDjBwtIFomns6vCO%2FjDRzAqMLfYSFLivP27lk4oQvngR%2F%2FRq%2Fvpl8ksXyleNkYKYeTCNDnfLrCGONUcgmZlRGsTcKtSGeUE1fBoJwqYW2tlOA3zJuQPYmsTOdrhXaxAtqEZtGPbJc%2BgIcIAJJZhWBtudFQ52diBhQRODXCfafcHs7kRrmjWC5aA6hAXV0Ih7MpOP%2B4PuCfnOqfjFa%2FnbV%2FKXL5YfnC1LAyzlCeNJaErSCwfJkQwgqGNBNUZEeG4VgjoI6DLxwiHEzCzvD%2BaWYDFDE4iZ9IdttLOD3aIchqB3TaMPzEaBj726yScxGXqOLBT58eF5%2FNYp0DRyM%2B72RvHQNuqySJzFvQa17rQmginRmTkhGtprQC2JihBfMQqFBqT0vEWfdg4PM2iEDS20uZV1AbfC6psmc2XIOxlHx5pjrtX5unGYWg6rr6C4q%2Ftrm6gt5WUMji7C68bDL45Jgz4xbnXlaH79eCwdQddNovfPxrginIte8AIwHXq5gdrTEASfoNmVfMUYHl8MAKaD5Yfh%2Fq%2BBd7SPW1hxmBIWCYIpMbsSl45iQSe1ShxGSMdrxqG2AJYDTaAlxeubyZGD%2F5TdV8iuDtre6t2UT6NXjeFxxd17Gn1GXSUmlfBbp%2FDiWrx2HP3vLFw%2BGu6%2BNp1owTl46TAOxuBW951ahgtqMbkUzDAEdnVgbVOuNBvKIQvL3eh5pRG%2F2UxdJhsabImSAD4yDzcvxrgiNiXcOmeCjvkjAdOGJTGhhG9ZLD88lyM%2Bsh1ohKTFv9tCKxthnF0qUMr23rfMCOgYGfGO2pzYsMRmCMJbJ%2BPKMZDdrQu8belzo1ju%2BYnDXfjnXoqb7s4RXTUGN87kkI603Z0ZTwCQsSEZbxgvb5jOIYPkcZLTq53HmiZsaIZOLNkrwvXa8ewWs%2B%2FdjMcVxIyNmRX8P9PZLcXFwK4OLD9Mzrmp%2BU3A5hba1Q5NwGFML8cN091EExzq4pUNpzKOTtQDV7FfOIxtbewKdMRP757O8yo5Y%2Fd6yt3zjRmmg1eNlW%2BYwLogCQhg7ZHuGgZ8DtaFQFMSz9ZT0mJBsBjzqnDjTC7yI%2BMc%2Fzg0gsUoNPj6aZhRjqRFtkTMpKf3UUuqbwNQE9jWRquPeFpcW0jXTebaQpJMDF7ZgANR0gVyQbRyq82XIDhMf9iG324FM%2BsabEbEhw%2FO4W9dwf8zncdEACBpIWEibiJhesevxhXx%2B2byt6%2FgG2chZJAtvf3mh7bT77bCkiTO4j1PQEMcrUkvF0kjet04zKtEwkTGhu3AZtgOTBsJE4U%2BvnEmf3IBF%2Fmp930F9HM41u4%2BwBN78GIDArp7uJ9umoc7L%2BTZFawLZGykLQAYU4SPzOe7lmFsMfFJzCU3Q%2BdIHA9vR0cGPg2WxIhC%2BsIF%2FJZJbGhexqnpwHSQspCyMauCP7eY51Z5Nh0Dj%2B%2Bi7W10jhqrCEJTEisawBI2oyKExbVeLtX6JuzsgH6av9fQsKeD%2FrQdKdutIot51bhtKS%2BtZfce3ZtN20haEIS3TOJbF2NEIZkSfg1NCX54B7UkSdfOzaImMONf%2B7DmiHfcz9DoXdNw82IeUYCUjZR99ArjFiI%2B%2Fr85fP1UJninedY18ZP7ILnvYhK6QHsaz9ajy2QAYR8uHYUCH4jQmsR%2F65GykRt6lWOdn90Og10ZemANAfKG6RwxyJIA0dI6zKrg7e28qQX7o2hPUcaGX0d5kMcWY0Y5JpchrJMp4TaLTlj8x230zdXUmTm7YCFDIxzswvLDNLUcArAY08rorgvlrzbT6iOIZtyTOigNYEYZXjOOLxuN4gBZDrt14JhIECL%2BQY5u9BHZSdCP1mFshCeVUsZGUKP3zeBldVjfxAe74DAqg5hRgZkVcGvUpWwO6iD0PTpC0NMH6Ddb%2BIOzWSMyHYwrprsv4qV1%2FMwB2tuJpAVNoDyIhTX8pomYXenVwteJ%2F3MAf9gmbD4nYdqe4%2BIvNdD%2FpLg0QA5Rt2fHLx1GNE3B06kt5ya%2FEOEvu2h2Bb91KghkObSsjr95Bf9lF790mBriMB0EdYwtwhWj%2BfUTUBki04EukLb511vouXqcOxvEfb4HYvTj9RhbxCMilLHh1%2Bj9s3hKKT%2BxlzY0oz0FBgoMTCzB68bzlaMp7IMl4ddwOM4%2F2UB9FmjtPaQvN9DuDp5bCYvh08g1zDe1Yn2z0HLGsMktwUL3CYyONL71imjoku%2BeyZNKINktq0YLqjGvCqbDpsNOd%2F9UvyASMCVM6eVk7%2B3k323F77aiPXWqI3UnhipP9izTNh7ahkXVPKcSpiQbWFRLk0p5fxRHkl5vrqow6gpQHCAhkLT4H3tAhNePd0NvVBPmsIGYeczLv9%2FffooL7tPuWHGY7n0JtyzhSaWQIItpUikml8KW7NqGrlcrmV88jMY4vXkS97QR4l5ROfc4TcLCD9cirOOtUzhkUEaiPEjvmobXjOPmJBImdIGSIKpDCBheKEcjfvkwfWMV6qMwzsLc4GOv50SLgwjbWrGlFZeMhC0Bhq6hPoa1TcR02o%2FbtTJakvTdtRQy5GvHMwmymCYU4%2BPz%2Bfqp3JpExkHIQGUYZQFyw3yGjq4M%2F3YL%2FXwTknYfVvwgPl837PBsPX1lJT67iEdGyJYA6OJRmF%2FDTQlE03AYhQaqClDsh2TYEn4dTQn%2B4Vp6ev8pi08wDA31Maw4TDMqmLobW2RsPFdPLakzTbceDoKF7rMmMdMtJovrp%2FHlo9gtMuvWbNEF9TRcY4YDkIRPAEBzgp89gIe206pGWJJOdQCYvFRvFnD4pKWyembzpmb6yst8yxLMqYJk2IySIJWH0F2xCkQkAMvBrnb%2B4zb8dgtdPBKvHssRH4TA9HKMK8bqI0eTy908aXcq%2BMSpHEbu9t59vb7%2BZNf75F7qzOD9s%2FiSUVwSIPcIq0%2FzYusMtGf4n3vwo%2FW0pBZvm%2BrVk3AkbHl8MEsjNCXpqytxJIEbpvPoInIbc5SHqCLs7S%2F2KEtAR9LG3%2FfhB2uxrgln4xyR8O6U3GqIfY2IIXAkQasa%2BeKR7NPI3XnY2IzdnfCfZGXqBB%2BxFOTrqzmu%2B5R3duCLL1JDnN8ymatCZDMMjUYUYmSk2xRj7x2mEXa08a8244%2FbEDf7bnJjENy9aUP0HxDomQ%2Biuw3K8S9OwJZ4eDuiGfrgHF5cA59GNqPAoMJi9MTT3WJ%2BhgaW2NrKP1hHf9vdf80MQUjZ9PwhvnYSqsOwGDrhQBe%2FcJCYcyD%2FKpcFq2e1SNDyQ9jQQour%2BaqxvKgGIyMo8EHv1UxUApZEl4kDUbzcQP85QKuPUMyEIU7%2BhBgAHInGOPZ2smmDGdHMKbs0A4LwzAHRmuIbpuOyUVwVPtoDwj1DH7f4YAzPHaS%2F7aZ1zWQ62NLKKxswuZQt6W6%2B8Noj3rvLrfDtHp9084BSpzzFQoS0jfooTJsZaEog5dCJSYAgaALLD9H2dlpWxxfWYXIZlwfhE3CA9hS2tuE%2FB2j5QYqauHQUC3gV3dJ2rwrxve7aEGhN0XfXYmUjrpnIF9RiRAECBjQv3MXuvbensbUNf99N%2F9grWpJ99%2B8cqHcGJEzaF%2BMCgwloTCB9QhlPr1iCxAuH6IrRXBZgBkwH%2F62nhNVXIXnqedzIOOzTvDaofYra%2Fhjd8xK9cIjfNAkLq7kyDJ8Gjb0zRw4jbuJADP%2Btp7%2Ftpo0t5PprJ7ZcMyUOdcGnsZSImXC72pwCS%2BJQF%2FwaOxLRDJJW33ctmf6xB9vb8PoJuHosjytGkR%2B6W5OB2M0UTVrYH8V%2F6%2BnRnbSllQbSnNX1bDa1YHML6grYBBHx6iPY3Ul6zqgVACqpHoNcxTWDbQlbImxwTQHGFWNsBFVhLvR7O%2B7RDBoTtC%2BKA1E0xilpe1UTmPsprqIL1BVyyPAeRlMSban%2Bk3dsiUIDE0p4ShlGRbjQD0HI2GhNYV8n7ezAoRilHBjCTXznukIUGN7ufkcKTUkvydDdFx9RyO671GI0dCFh0yla7QV1HlEIg8CAJdEQp4TtFdv13qvwMj%2FcQJuUCBoo8XPED5%2BAw4iZaEsjaZG7a%2FmxeXzLBWw65Nfxt9388WdEzOwj6uRmddsOwgaPLsKkEowpQkmAfTqkRMJCQ4J2t2NXJ1oS5NqtZ7NT5ha3qQl7vqol0RBHwibthH4TEghoqC3ggOadBGqIu033%2Bhg9g1Bb6DWCJqA1Ra2pvjNriSClt0M9tpgnl2BkhCM%2BaAKWg5YU9nbSjnYc6qKM21qZ%2Bu40E9S5tsCryi0Zh09ybT0T0q9zXQECumciNcQRNanPx%2BFW%2FtIJ1WGeVIpxxVwddtvBIeOgLYV9nbSjHfVdlLa9fJqBHKi0HFQE%2BRuX8esmkCWRsPgLz%2BN3W4Vfz376FQBmDgQCOS1YvZ%2BQ25sb8I6qe60r2a38Rz27s27ZYh7Yy7x3MeJ%2BW8D3PFf3jKurR%2B5ldNdU8XqXi14zuHc9XDq2s7nkYwLDGvWzE%2B%2BWCum9FU3HTHeEdaRspBxICU14l9p7NNwXgC7ccrd8%2BwV801ykHPIL%2FGoz3%2FK8cI9x9BlAQa%2BCTYKgk5ewYDMcJjd1Q6OTR51OM4DlcN93OvAxOZFTPItT3C%2BB3Vtzw39294PWRf9C0Pvc%2B%2Bk%2B31NPSPdi3Dsigk4serXydbNJxLFTsd%2BN15SNC%2Bv4gSt5dBEJwupG%2Fvi%2FaVsb5ZRg6ch53MwgAa%2BCCoMkQ%2FY619bb4R%2F43hDh%2BPj3wPcxXQObmXpmWM9yxbGdJk7xK3p%2FCwZ07P6Y4gq9pTblYE4pf2Q%2Bmw4a49jaRk%2FvRyxD2nFVortXmGQU%2BTChxHNOLYnDcaQd%2BLWT7iK5S65HkpxeFep16tVUZlBeUQRjYCNzsjHp290TfdzUKYKG3Q%2BaPAHlEx50fzdiiEF4viebhz13xIDko73meo%2FeaQmNAC%2Bt49oCdxHxygbaH%2FX6B%2BcOQ0CwTnx%2BgvrYWznLn3kG3yWo%2F2vgQb0APpVDgSW1cGfbgSgfjNGLhz3%2F4qhZ0f2R7WBBNWZUwHJII3SmeWc7bAcBrf9lPPB7H6zHff6%2F8gwe9Dl9vqd1hQP%2FOdQ7QupgRAEuHeXFH1uSeLYerkeZS3qVY4mjA39Op7thfK4vI8tPkdCYoP1RmA6lbKoK4zXjOOJD2u4uOd%2FL6UjbmF7B753JFSGyJDSBnR3Y3EqnlYWQO%2Fc%2BrB70IK4IybAkTAlLwnRQYPAN03lWBRwmjXhlAza2kCYo1%2B5Uh2KI4%2B5hN8axsZnmV3m5%2BG%2BZzElL%2FmmHaIwj43hBN02gJIi5lfx%2Fc3hpndfGKmHyE3twKAZD5Jbxrzh3OIxRhTymiDrSbElUhXDlWL5ukte3tTODx3ejPXVWmXRKsBSnsrBSFv6yGxeP5ClllLRQHqSPzOOrxsi1zXQwhrgJQ6AijCllmFfJFWEyHRDBp%2FGfd%2BDRXeRw9otJKs7bbEnbmFzKd1%2FEfg1pGyUBlAbAIEfCp%2BM%2Fe%2FCfehKUQ%2BlXSrDyy2dhGBrWHKFvr8bNS3h0BJJJ12h2FeZUwWEvO1QXEIDN5Ej4BZI2P7oDX10pWhKn6m%2BmyD%2BI0JkhXfDYYnKbXdoMEPw6b2nFTzZQR5oCei5OCSVYeeUb%2FnUXWlL0num8qIZLggT2qkS6W%2FhurhaAjMMb2%2FDYLnp0B5qT%2FTQEU%2BSpYKHL7I7WE3wCYN7Ugm%2BsorVHyK%2FlaMROCVZeYTP9Zz82N2NRLZbU8ZQSVIQQ9nl1jlI2OlLYH8WaZnrpMHZ3wPME1cANM3tcI7Sm8O8D0IgLDEigI411TXhkB607Qkw56At2S23uJ44qTu%2BJApb0Ol%2BWBlAaQKGf%2FYJtRsISHWm0pZCwIbo7vii1GrayFdBRHUZpQAJoSdHhLsq4hzQoNy94iGS6K87A4PeOATAcBndneLtnyvQenWKlVsNds2zp9Q8WwnuBSc7Zqx0ime6KM5iI7qzTCboAacf%2FL6mESgEIgk8%2FmqPHPAQmhhKsvFYuZUYp8mt6CPXYFAqFEiyFQqFQgqVQKJRgKRQKhRIshUKhUIKlUCiUYCkUCoUSLIVCoVCCpVAolGApFAqFEiyFQqFQgqVQKJRgKRQKhRIshUKhUIKlUCiUYCkUCoUSLIVCoVCCpVAolGApFAqFEiyFQqFQgqVQKJRgKRQKhRIshUKhUIKlUCiUYCkUCoUSLIVCoVCCpVAolGApFAqFEiyFQqEES6FQKJRgKRQKhRIshUKhBEuhUCiUYCkUCoUSLIVCoQRLoVAolGApFAqFEiyFQqEES6FQKJRgKRQKhRIshUKhBEuhUCiUYCkUCoUSLIVCoQRLoVAolGApFAqFEiyFQqEES6FQKJRgKRQKhRIshUKhBEuhUCiUYCkUCoUSLIVCoQRLoVAolGApFAqFEiyFQqEES6FQKJRgKRQKJVgKhUKhBEuhUCiUYCkUCiVYCoVCoQRLoVAolGApFAolWAqFQqEES6FQKJRgKRQKJVgKhUKhBEuhUCiUYCkUCiVYCoVCoQRLoVAolGApFAolWAqFQqEES6FQKJRgKRQKJVgKhUKhBEuhUCiUYCkUCiVYCoVCoQRLoVAolGApFAolWAqFQqEES6FQKAAAuiY0NQoKhSLHYWZNiP8PE8B3je2nLKQAAAAASUVORK5CYII%3D%22%2F%3E%3C%2Fsvg%3E" alt="Orange Money"></span>'
    :'<span class="hc-network-logo moov" aria-label="Logo Moov Money"><img src="data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%22225%200%20225%20220%22%20role%3D%22img%22%20aria-label%3D%22Moov%20Money%22%3E%3Cimage%20x%3D%22235%22%20y%3D%2210%22%20width%3D%22200%22%20height%3D%22200%22%20href%3D%22data%3Aimage%2Fpng%3Bbase64%2CiVBORw0KGgoAAAANSUhEUgAAAZAAAAGQCAIAAAAP3aGbAACFiElEQVR42u19d3wdx3X1uXd2X0HvnQ3sVSTVe7FkSVZ1j%2B1UO4kTJ3biJLaT2I4l957enNiJY39x3C3LVm9Wb6REihR7BYjegYdXdmfu98e%2Bh0IAxAMJkChzfvglFoj3dnd25sy9d%2B49l%2FD%2Be2FhYWExF8B2CCwsLCxhWVhYWFjCsrCwsIRlYWFhYQnLwsLCwhKWhYWFJSwLCwsLS1gWFhYWlrAsLCwsYVlYWFhYwrKwsLCwhGVhYWEJy8LCwsISloWFhYUlLAsLC0tYFhYWFpawLCwsLCxhWVhYWMKysLCwsIRlYWFhYQnLwsLCEpaFhYWFJSwLCwsLS1gWFhaWsCwsLCwsYVlYWFhYwrKwsLCEZWFhYWEJy8LCwhKWhYWFhSUsCwsLC0tYFhYWlrAsLCwsLGFZWFhYWMKysLCwhGVhYWFhCcvCwsLiTODYIbA4yyAAkKH%2FKenfDP0SAIkdJgtLWBbnlqcIIiABnWTaj6YnAYQhAMwQlVlYWMKyOItsFVCVA5goPBfJctW7iGIFlAzBpMAxcZuR22zyUiYnCceHAxCggw%2FaAbSwhGVx9mwrgXLJr0LnBtVwkzq6HI2FGCggLwJfQTQoBTUAt1eiTVK%2BA7XP6roGU9GGfCOOpS0LS1gWZ9OwwnJueZOz%2B07euQonCsmLIgEhM8LpI0BBiCRFh25FuJuir2HxA2bdc6b%2BdV0lUAQzxnm0WIAz6v332lGwmDHDigoocRXv%2FgP3mStxKAxfAB%2BsQcjE2mkEDQnAgIJRMAacgLsbtT%2FSm3%2BpNx00FYCQ5ayFDYUL3m1HwWJm2Iorqe%2BP3Sc%2F4dy%2FhRo0OPgBwACnw%2FCjfoJfGrAPFsCBrkPXdWr%2FZnUiDrVXSgWu9QwtYVlYTCcYEFAtt3%2FSfej3%2BckCxJJwRxLTpGSX%2BTPSUAKsRNs16kAlDRyWyi7JtZxlCcvCYrpsKxHi5arx86FfvotfBrSG4tP15ALmSsLNQeoyOrpete6X0kYpthnPlrAsLM7UDQwMrEvV%2Fq%2B597yJdqeEAOYzjjsxRIM90Eq0XsHH9qL4MCoIZE0tS1gWFqdrWIEBeovz6ledH19IR%2BNQjGlLRghMLQ%2BqmnqvUwfbKGeP1BgoGpkqb2EJy8Iia7YyH3Cf%2Foxzz1JqH0RIzcCBHgFJqGIMXq%2F2G%2BJXZVFKQgraZmlZwrKwyNZfEzghJD8RevCj6sFiDKTgqBlLP2DAgwrBu4IOFXPiFVk0IDlsOcsSloVFNmxl4BRw7xfce%2F6Qnwohac4gxJ69naXBDHM%2BHVvCva%2BY6m4UEbT1DS1hWVicmq3cetXytdCP3k3bBQZnKxAeZKUCWEvN61XbayhvlVKGwIa0LGFZWIzhC2HAwL1EHfxb54c30l5%2FRPL62boHADDAMurcok7sQ1GDKQ80ISxnWcKysBhmKwIZOLc5O7%2Fq%2FmgLHfPBdI5IIijWqUPvRXy8k3L2meDo0FjOsoRlYTFUzyy%2F7T7%2FBedny9AWsNU5vSUYoBIDF%2FJxn3i31HpwFYwNw1vCsrBsxUSJD7lPfEo9UIYefa7ZagRnUSHiW%2Fl4lPWrpi6OsD06tIRlscDBFdz7EfehP1eP52PQh5o9JTJB1XQukpupsVTFX5S6uORY39ASlsXCNbDWqJa%2Fdh74fX42DE9PR83NtHOWgCLwNtGJOu57ztTFkMvWN7SEZbGQ3MA0LuGjnwzd92baThADplmpTBX4hgxzHjUtVR0vSW2v5Fu6soRlsVDYSgBAX6%2F23e3edzXtFZDMVrYaaWdpYDM3reHW3ahskSL7Ki1hWSwEtiJFqducHZ9z7t9KR30w5kJMKMixSIHXUesmbjpGZcelVKy6gyUsi%2FnLViLgfBr8Tef5u5wHV1JLCormVASbgBScZdRxPje0ouiQlM%2BSM00LS1gW0wmGCLiKev%2FEffwj6pFK9CXhzEXNPAJScKvQcyEf66fc16XSh7KcZQnLYp7ZVqqe2%2F8mdP97%2BekcpFIzX888o4%2FjQZVg4FI%2B6rHabmq0FYa3hGUxXyaEGDjruOHr7s9up%2B2B1Odc1yMmQEPlIH4FHXXYPG%2FqfITY9jq0hGUxpw0rBWg456s9%2FxH60WV0wAfPm0B1wFku%2FCvoWEQlnpVFnkRtipYlLIu5ylYAG6g73Zf%2BQ%2F1gNTUHQSuaV88IAwbMFXRsMfe%2BgCX9km9VtCxhWcxBN1CUYvlQ6LGvqJ%2BUUX8SDs%2FHjqVBWpkGbaETq7ltB2o6pNhyliUsi7nEVhpOlJNfDN37Z%2FxgGJ6eyyH2bDiLAB%2B0mlo2qpb9UtkopQwRq6JlCctiloMhRtxi1fWvoR%2B9h55NizEsgG7wQUhrMTo384lGKjloqqxaqSUsi9nvHzkrneP%2F6v7gNnrNy%2Fxy4Ty%2BAVVTz1Zu6EDubqlhwHKWJSyLWbhWBSAQrnP3%2FL3zo6voYBLMC2%2BlBrVHpei%2FkBt7KbxD6pA2MC1nWcKymDVsJeAQ9LvdbZ9RP9%2BEE4m5mcU%2BXRBQIWIXc0OceJtZTJazLGFZzCabQuXS4B%2B5z3xEPbgU7al5eiA4VTsrD%2FHL%2BHiczCuyxMCxnGUJy2JWrMwS7vmI%2B%2FgfqSfK0eunV6YdGQgoitSVfJTZe1UWJyVk6coSlsU5W5DB%2F69XzR91Hvpdfj4PgxrKstXIITKgEPTldCyHUzulLiYRW75jCcvi3KxHAi5RRz7h3P9OfsWBNgsjfWGqnKXBCuZiPl7Ig7uktkdyLF1ZwrI4y7YVOdBvcl7%2FpPPLN9BeA7LhmVP6hkwwW%2Bl4BQ%2FukeoOybNjZQnL4mwg8Ggc8t7jbPu4c%2F9mOu6BYYU3s%2BAsgDZQ4yLu24%2FKFimwI2YJy%2BJsLDyX43%2FoPv1X6qElaPfmmmToOR06EtBqal7OXftR0SRFdtwsYVnM3JITAZdz78fch%2F6cnyhGv78gU0PPjLNgwCupZQ2370d5gxTb0bOEZTETL9UYuCtU2xfdn72XnnfgWy3z0%2BOsIAy%2FjDo2Oy0HpOSolNlhtIRlMZ1wYDRCF6qj%2F%2Bj%2B4EZ6zQOLZaszoy0PXIvui5zGAyg6bKociLGmqiUsi%2Bl4naIRuc7Z8U33e5twNAnHBq2mi7Oq0XsFH9uPggNSxxCbEmIJy%2BL0EfS5Eahfc5%2F5pvt%2FlehKwrVBq%2BkbXnhQZRi4io8e55w9ZhFAtnzHEpbFabKVgYoi9bHQA19xfhqWud3nZhbbWaoQ8WvoaC%2B7r5glANtUeEtYFlNdSCJwqrnni6F7PsiPCuCDLVvNEGdpcA6SV9BRn3m7WaLhEIy1syxhWWS1fhgQOGu44e9DP7mTtgV9btgOzUyOuYCi8C6ho4rMNlniIWS771jCssjGsCIBLlL7%2FjH00yuxT4Ng9%2FqzwlkGFIJ%2FPh%2FPYe9lWZqQEENbzrKEZXEKtuIQ%2BXc4r3zBuXcLNfhgeyB4djmLQ9Bb6XghJV40S%2BMIWzvLEpbFRF6JU0Sx33Wf%2FWv1wEpq82ym1bl5C3ChN1FjBQ%2B%2BbJYMIGrjWZawLEaBAQHXcdeH3cf%2FgH9VhV5v7reSn7ucBZCC2UiNdWpgu1nUi1xl7SxLWBbIVIoIaDk3f9x56N38QiEGNZRlq3OL4JRjPTXWqf5XpLZLchn2jNYSlgUIwBZ1%2BG73vtt5ZxgpY4ViZotvSADW04laGnhFarqshJYlrIXtBoqAXeib1e67nV9cS%2FsBI5atZhlnCWQtNS%2Fh%2Fh1S1Sn59u1YwlqgbGXAUUr9hvvSx537zqNG34rwzWLOWk0tS7lnp1R1SL71DS1hLcBlwFEa%2FLDzqz9XD9eh04OyFYKz12MHGWANt9Zzz06papMCy1mWsBbOAhCByqOez7r3fUA9WYCYbysE5wBnwYBWU0s9d78qle1SaHcXS1gLwhMUOCtUy9fdH%2F86v8TQVoRvrnAWARpqFbWv5fZXUNkmRcrWSFvCmtdvRQycy9Shf3b%2F90bak4Bjg1ZzjrZ80ErqWM9t21DZKiXWN7SENW%2F3ZwP1VueVf3W%2FtwENAwgriGWrufgqPdBy6tjCTS9RZaspt3nw0%2BF5WMwuN5CE5P3u4%2F%2FpfqcW7TFElN2Y5%2FLqisO5hI5%2B0%2FnBRmefkOvYt2kJa96wlYHKo8HPhH7%2Bd85PQpJMwmUYOzJz%2FbUOwt2ME%2F%2Blvn%2BZ2uXDsZxlXcL54AYK3OWq9SvuT9%2FPT3tCxorwzZ%2F3Kx64hvou5mOvoeyYqWYY%2B2otYc3VHRggAV%2BmDn7V%2FcnNtDNl253Oxz1Jg8oRu4SP76WSI6aKbFzSEtbcdAMZkFudHV9y7zkfh304dh7PY84qQ%2BxyPnKYig%2BaGqufdRpw7BCcQ0%2FBQEUo8U71wl%2Bqxxajw4ci6wbO5%2F0JGrQUHV9XPxHBg%2F5mhrZBSmthzY39VuBUcs%2Bfuo%2F%2BuXqsmnq0zbRaGO%2FdgEoweCkfO0KF%2B6XW%2BobWwprtUzYQ2F3LTX%2FiPvYW2paLhM1iX1ATwAMvQfs%2FqB%2BFID%2FztgScZU1rS1izlq3oAnX4r5yHr6U9IXiWrRaebygpqEXo%2For6iQD3%2BJvJ0pV1CWelG0hCcoXa%2FQXnvitpv7KyVguXs%2BCByzBwgTrWgOL9UmlngiWs2bWpCjhKqXc6L31W3XceNZgMi1ksYN9QlSO2VTU0oPiQVNhDQ%2BsSzhK2MgZOMQ2%2B33nqD9QTlei1fW4sgm0sDne5tH%2FeuQfAff5GT5QdFmthnWPj30CVU%2Fdd7gPvV08UYtCznSMsRnBWCqqa%2Bs7jEw0oPiTlxhbMWcI6VzZ%2FELeqUS3%2FGPrpO%2BlFB9rW3FiM3dJSUNXo26RONGY4yxrglrDONlsBEOAi59C%2Fu99%2FI%2FakoMQGrSwmmC1JqCr0b1ZpO0usnWUJ66wPrrzd2fEP7g%2B2oGEArk0RtJjUzqpC3xbV2IDi%2FTYGbwnrrEUlBOyS9yfuk591flaDrhhCVoTPIhvO8qAq0RecG%2B4zVbYM%2FiTYU8LpZysDjvDAXc5DH1S%2FgnhxhKwIn0X28yeO0HJp%2F7L6KYB7vC0MsbPHWlgztUMauIu59e%2Fcn%2Fy%2BejYlYmyfG4spgiApOGUYuJiPHqOSvVbXwRLWTEwyAgvUlc7%2Bf3B%2BeCvvGhQHVtHV4nTtLB%2BqFIMX89HjXLTXBDXS9szGuoTT5gYSyLzT2fZxdd9qNA%2BIaw0rizOcVEmoOnR9hX%2FiK%2FqlPp%2FFs1PKEta0sJVyKPEHztN%2Frh6vRHccjg1aWUzL1PKg6tD9ZednGvyAv5nhm4VtZFnCOhM3EIAYOOXc9SHnsffx84UY9KEsW1lMq2%2FIy9DxNecnhvCQt9A1%2F2wM64wIS%2BBsVI13u7%2F4dX4pByljC%2B4tZmCaGVApBi%2Fi47uo%2FKipVgu4h4UlrNObQ0IgAV3r7Lvb%2BcUN9LqCthFRi5njLA0uQ%2BxCPv4ayo6bSgdmYfqG9hTrdNhKwEJ4s7P9S%2Bqnl9M%2BgrFsZTHTvqEHXoOWf1Y%2Futh53V%2Bo9fOWsE6HraKUfK%2FzxBede9ZTw9AeaGFxFjhrHTX%2Fk%2FOTdc7%2BhRl%2FsIQ1tRkjcKq4%2F6%2BcBz6n7luETm2ZyuLs%2BoYJOOeh8d%2Fdn6xXhyTd13IBwcawsp0oQfrCCtV6l%2FvL3%2BZncpCyWuwW52QqpqCWUfd6ansZ1W1SzAupgYUlrGwhoPPU0b9zf3oL7wBgDwQtzqFb5EGtoM5VqnObVLdL0cKpkbaENemGJgAp0lc5u%2F%2FR%2BcmldMgD234BFufczvKgVlDHSurcJjUdUrBA7CxLWJOwlYDyKPke58WvOvesotYEHKv4YTFrOItWUfsy7n5FajqkcCFwls10P9WEEHAZ93%2FQefIP%2BbFCDMbh2ix2i1k1RZPgm2i3cZ2PercdMNU037VoLGGNPw8IYsA13PFp94Ff4xdZdOLsstVkciJTkwM8xbdN6aRJQJL5Nsp8aug%2FacQvz%2FDZT%2FsqwWdP%2FWaneifT9W0zs6ciCbqJd%2Fouf9S77YipYuh5nFNqCWscNxCAAa9XR7%2Fo3vtG7E0Kn31ZKwU90RUFpDE1x5RhFCYsQdPgU%2FNjcEWChOCHgxsjGCgDVvAJBkI%2BOAnlwQlOVE9jJWeuAhd%2BCNqBAYlAaTDDMAwEGpyCSkEJSI25CkFc6FNcQoOy70kjIAeaYSYYahHQpEN3FjgLIE9wC70qLn8kdfsxKWf487X1jiWsk9lKoEByq9r5afXzTTgRg3tONtJuFMYQGntdAbnkF2HQFS%2B7VQcGYsjpRXTcPzCgMvRHkBx34QWWjgs%2FHymfwsek7AgK2kyuh5wYoim4USRzEAtToo4GllF3NbohEkNIT7E5kAEpmHwkQaoRpUek6ITkpEx0ELkJhCJI5WAwRPFKii2lvqXoIPEGEfahhpTyCUjCbURBCmoiCilBPB%2BxbN6mAA50K4oGEBk3NCRABLoc%2FQ682TB1fdAt9IoX4o%2Bm7jwhJfNV18ES1kgzRAyUS%2F7vO898RD1Qi64YQuckMU9AfydveMRfG4I%2FhkeISb9XPfVb9FxqskQwATnwO1Hwj%2FqGR81qNSbAwTAJhL%2Fk%2FPgG2jmA8MiHlfT8MBHoY1T%2BC7N6m798n9TskrJ%2BUwAJZ%2F4qiPXFa7hnHbWtpYar%2BOB1dLAYvXGENHhSdhCQgs6F30FFPzebn9TL98iS16Ws3RTARDN%2BDwEAJ4u4dwN1LKfGC%2FnQHby%2FRjqTUD4UIAzpRe7fm5se1ytc%2BDKOeaWuUvv%2Fin9RgX5vMpOZIAmKfM6%2F7WmzfOy3BclQm%2Bjof7j%2FRyLnXA406CZnYO6kbV7I%2BUvvzhZTyPDmH2dZwhpywUTDyeX%2BjzuP%2FD4%2FFUV88ByxVYCdUv6qvwzwxvgjArhF6L%2FW2V%2BHDh%2FOKRjBACGYXab2P%2FyLuk0xxvFuDBDtVDlMo7jMgBjGhTmGim%2Bbi3%2Fub9olVZAciA%2FSDjyipGRWCoFEqMkvbkL5I7Tx29S7VjW8U217D28rkoEkXExgogbrPAKvDUX%2FZC74idmyS9fFTD6gAe2QJhqQDCcSIMI9ft7TKHoaq7%2BtLvkmNb9FvfoufrEOnR6UDy5Df6l07fUXAckxVRwGcDtN6LdCz1VR%2F6kHX4PzkHhOVj2gVzfqcozrFZK%2BPrQrKvEknNnACsGJtoG8mV5KhNQnU7e3m3wFf54VY1jCQrAYNNwa1fJp9cu38w4FX59rLfYIfEUe4I3dvQn%2BU2bJE7L0fdSWAtTETo0L04vovbKhHzmKkhgTQlYwBo4z%2BkkNKASdhPtDOf9r%2FjW7TS3EJfgKg0JkAB809rJEmuET0CeRF%2FzVr%2BqlD6oNf6Yeu5IOaMjYzLUg2M%2BEB2Tj33pveMYsT0kIMA4NCmBA%2FnhxOiLDSDHEN%2BoVLHlV196jNnzYeexW2hnEmy7lQzVOa4suJKRGDh1BBCaGnJdQvx6NfMp6dQEUzK%2FMohNS4FDyJDsliBuUU887eacMdcudFZwFATHMO%2FBCwnU%2BlbqtV6IEPZ%2F04Bd6LWFGKMa9TO3%2FlvO%2Fv8bbGb4516c%2FAWtokBnvR4MGTf4zZl0LCkMThyoE5MAcQvm9eo0vzkRfqEezmAGFobsp97PmTX%2FhvWW3XgwhhgfAB2uQTHw5DfbBBMPwk%2BI%2B6G%2F4Xe%2Fd%2F2cuBpgxym8SEEMA%2Fqa54r2pX3tcr06JYvgE8cGniGQHgXkPDIDhC%2BhlXf%2Bnqbd%2FybyxHxEBnUfNW%2BiYkXAgIzXiMVkgMYSfMMsGJaQmDKWnY3adVLRX6kXccV%2BBQJarpmVomm1cEHBWCP6v03Mfcx%2FIo6RA0TzKxeEFzlYCEsI73Jf%2Fwf3BlXTAQDDr80KD%2BfeYXrlbap2J5yJDNPgXZlOHlCC7%2FgXBuVgfwp%2F1b%2FpH75ouk0swAYtlP%2BUFZNJOnDSYso97t%2F6fXEogZDhLgn8l%2FqZc8TepWzpMSeZkdkpXgUknOph2Kfiaf90XzQ0xilSg5yI6rDgRHGuePNeF9%2BmqYxT0KJWJtooceDuk%2FAmziKBlnDnDDvQ7eW8p4v7so4NgVkeQeh8%2F9WHn4TB5kkUk0RLW7H9yESgF%2FUfurz6rfrYWJ%2BZOMTMB0mwKH5L1A4iMqz8ZODXNKHlEr41LJLt8wmCF87fl8v%2FnX5KUEJ%2BZsqUADNMsRXd7Nzwqa8OZxW%2BAKPxfmvWf9m7oltzpuIokTfTb%2FmXfMxcZ8BvVgVrqErhjw3WAbkDJc7L0lPwtQup1WdypSyZqVFPD3VvoUAienq1TxIBykPpj9fgfOY8RGYyhb0tYc8y2MnAKaeDjoV98gu%2BvQaeeO29U0lLf7v3%2B6uMoc8ZbVAYUgv%2BgWfu6VGcfYXGhX6Ul%2F%2Bld0Ss5FLQCmoAvg65TI34mXDYMaTSl%2F6CvaUWhC21AYfiNKP0H%2F7pOU6QmVs6cylVAkG6T%2F03%2F8u1Yeh6OreDj45p%2BDNNvcrfpRXFEJjgHgAvdhehjZjWl7cGx94Ur%2BegKaj9F%2FsQs8Q1zkfiIeuT3nKeEQPMiksULj6rSWuyrVPNXQj%2F6c34iH7E5KL1AgByR8nvMOoOxy4ocmG4qfNCs6zG5lJ0JI4CQ%2Bh%2F%2FogOmfCKLjNJ%2FyQJXEBKEBK7AEfBErnQQK3rWX36%2FbAqSVxm4XzY%2Bp1cAosebgSOu4mQuNMlVBCDIa6bmf%2F2tDsw7nT2KPDOBybxXavZJlRq%2FOym5ME1S9LheJjg5XyFwI6OUvJQPVKA%2FNbu75AZbTiEG%2F0bd%2Fy73OQOaB6vdWWhsFey0V6gDH3fvvwZ7fPBcFIoJbIpBiTyo1%2F4mv1yBnpH%2BrAYVInW%2F2fCMWUYTR5dPsj7C8PdLzbNmpYEi6HFO6NLhJ3%2BlajmfWsrQ75A%2FKJETKNppqhpMkWDC8ttBhH%2Fkb3qX%2B7wDPYjQd%2FwtGjwRkwoIMEtV%2B3nUXIPeCFIJuO0ofFEqj%2BtSgTMBn4oR9bys2IfqN%2BL1CuppljKMTnw3IEDvMeWvSvVFdMibgPu2yfJeU4jxr8IbuGUrN%2Bq5UAMfFEiXov8L%2FIteN3Sfd4GCmdOJDguLsARE5N%2Bqdt3lPLAeDT54jmuxywGpfUxW%2FyY9O5iJ%2FgYp2v0UfUiv7zAFnF23AgOKwHsGiw9J8UQcJ0A9t79bvXA171tJPUUYUKQTEm5H%2FiEpuc9s%2FLHe0m7yJzA5aK%2BpPoTqjTiyH7V7TM0pHNVS7n2neuVWfm05dZZjIAQvBacbeXul8Ble%2FR19cYMpnSAGp3ebyhdNzW%2Fxi29QB75rKgAfY5ISYpKzSxb3UF6OxMcYWSKgH5l1MiGfyiY6vo6aU%2BLMiRgCA0moKvT%2Brfr5oAk%2FoTfyXG5gsVAIK%2B3SU%2FxtzkufcB5ZhI6UqDktFCPBAZnJf0Svu9PZGUZi6AwuAu8ls%2Bh%2BvQ7Z1e4H9TcEOajLB03O2KqOwBVaxh2fde%2B9nV4NI5WCYwAIRRFfithKar5EHVlGnV%2FybuiU%2FJMsIAEA04ucV1C3GftewZIEImPvLXhH5dz3Z%2B6jv0vPFGHQAxuQgEJIViGxhFqvUcfWUuvHvNubpPSkc76gCCkuucelQpF%2BM%2B%2F8Li6e6A2%2FbBYfNGUX0NE4RvboJgXdgrJX9NLxPigCVcm9l6nDUUkk4M6VoKeCJKHq0f4P7s8%2BAPdpvZrmrBANLxy2quPuj7iPfEndu0g6k%2BLQPHkyPGOWPS9LovB0OjtJUnAekfWNpoSA7DiZFHSSIj1SOHZKBOwTIv0O59XbaAdgBhEaqr4WkA9nEKF8xH%2BLn71AHZpoLQzAPWoKAP%2BwKU7KROmuuJwPvJeey0N8EK4PNcTCGmoAYYF%2Bq3rlN9xXGDKBdSwdKE4iupGObVBNkHHDTLJLl%2B%2BTipPi0AYIw39QVndKPsYkNDAAUD21Xk5Hfcwx7SmGDMJdjeavuT%2B%2FmA%2FLFNU%2BLGGd1ScUYA233OXc92F%2BpACDydkdK52ikSXHTcmjZm2CwgwjIAXThoIf6M0THHJNxHwSRzg2QYE0QBF4l9GhMKV8KB493QnCMB6cKFIXc1MUnow5ciXAQLUjDJIuCcsEAbIoJTdRUx7iHpyTJB8IomA8OBFJbsVRSgenxnm%2BGEIxhBeh%2B028S%2BCc9K4FACSJ6HYs70LuyNC7AAx%2BSK9OSZjHKztX5J3Hx6rRMRfjngxJwNmMY18K3bvVaZijwZD5T1gGcoE69DX3J%2B%2Fm5xxob76w1UjW%2BrHZ8LqUR%2BFrkAv9mKx%2F3VTLFG0AH%2BxBjf0QpcNDko%2FYKTRqgkzRAqQcMuOuFoB6xQUkQQrjLHgBEILJJw%2BnqjQI8hs8jHcnmTwv8oUilLyC9%2BfxwNizQgYE%2FJhZ0oS8UMaSEpALfYiqdptFkLFJpyJQ1ei7VR0IwcxR8RaCJKAupf2fc365UTXJnKTdeesGCgBF%2BmZ35z%2B7P7qedvsgk64ImW%2F%2B7jFd8aRZ54MZxqfQf%2FgXaHHoVOQyzjqf%2FEoiJDKZ6y2n3Dwm9VGnZwUpkriELuLGC%2FmogcujhyK4yUZdekBqh%2FQkDCgK7wmz9JCUE3knUVJgly1XLWvQSHN5rjAkJepa7P6Uc%2F9q1TbnOIvnK1sJOI9Sf6ie%2BRfnB5txPDGLc%2FzO2CsEgb9vtnQgPx%2Fx%2B2TdbrOYsKB7URMkCbdSOrbygfEOPQkwcUQelRUxuJyuzZYUhbbpZZ7JdUafDwYCOiGkbuIDZYh5oLkunu6B30Svfty9fwl3yZxKgp%2BHhBW0Oy3lgU%2B599%2Ft3FMlPYkxgYz5R1uv6bqnsRqg7%2BitfVKoxsSMFxoUTAruW5x9tdytR29XkjY0Qs%2F4i3uQF8iEheAfRPlzshzjFNwIQOXUdzEdzEXSzP1%2BlEEN%2Bdvw4l8591dwn8ydJ5pXhEWAghi4Ndz6L%2B73%2F4gfCyPpLQC2Ipi4RP7PP287rXhBr8E8VZuc6r6VgHuBHKqjE6CTbaLgP3pR%2BiqWBf%2FlwuwzFbt0LY%2FjDxKAq5yjS6nTmxcd3jLiWfSb%2FNxHnQfzeXCuFEjPH8IiCCAazkXu%2Fu%2BG%2FucO2u4DZn5paww9K40X%2BtlulnzSv7XZFI8nj7swm5ORgv9WZ08YKRnDQQR9QnLv10uDyE4%2Foi%2FIai2h8dw9IvIup3216PHgzI8ZFbRZMcDv8TN%2F4jzKlMRc4Kx5QlgEEWFA%2FZrz4n%2Br%2F7kMh1JQOK1WCHOAl8mTcewFfcKU3O%2Bvo%2FHYKgwvgtTCIyzx4NxKu0qof9xzSSOhJlPZjzwHuhM5T5oloLFqyALwZm7ZSE2Aofk1lzTYgf8h%2FtXvuk8IDM%2F6eNZ8IKwgaOWy%2Fljooa84P1qCjhQcmrOpcZPMMTLl3FLDHeMpNIxzSkcAw2x0TqxQnZj7wZephgg0qBLdV6lDNI7EKAHSIYVHpSwE3YfwblOG8QqeAd7KR9ZRizfvDHaGaFAuEp%2Fkx3%2FHeVqPb79bwpq%2BGckQAzfEvV8N%2Ffij%2FEAxBvT8dAMBQMGIhDZR9818MHsqX8Tdl6jjCzMGr8H5SN1Guwj%2BsDE6wshqRt4RFDGkVUpjJhdj%2BoYJuJj7LuIjeYjPy8hgQOslGPiE88i7nReFLGHNnHMEMXBWqMb%2Fdv73vfSMi5SZR%2BKK4%2Fo4gFMgZisfq6S%2BSS0mAiC8mpo2oHFA3AVJWRCYjXR8nWo7ycAKUquaJHefKQToddQaOBibLyrOGmq%2BjI7P43MMAjRQie6POw%2B%2BxdlhoHi2hjx57g6xgAR8vdrzLee7b%2BEdki4um%2F%2BWxIBENnLbBm7EZFn7GuxQ8ka1n5HowkIkLAYScOu58xo%2BMK5gjpFwl5QOUniXlI9dDgJm8jfwsTp0zO%2BJRYABlqD9E%2Bq%2BN6rXzWwNqszVCoNgJv2W88LfuT%2B4iI6k4GABHIMFQlEDFCnA4MV8yKWkmThKGkSLS7j7DbQ3KdwvkSzFG%2BbZmBlwnsQvpoOF1D8m4UgAakZpixTtMaUY3fw16FNZyn23qv1Bs4%2F5PcECzlqNE59yf3GpOmRm5Xkoz8VhFXCE%2Bz%2FoPPZp5%2BfL0JJKt%2F9dIItRBuHGKHSzOrCUOuVUTfEIkCvUkSXUJuJCnJnOz540uZ6yeLk0%2FRNGEnAu5sbN3DymJRcBclSK96C6WxeMd3FaTS0b0JDd7c8P35A24%2Bjdzs%2FX84lZyFlzj7AEtJTb73Lv%2B2v1cDl6%2FXlac3MqwpJQv0RW48RWdewU8scCcih1B71eSKlBiZ7iXQcD6EC78MfOz6Ha4Bjl6vGqo0f%2BbTfC3ngXCgJGReRBKAwz0ZckQf1wMtKmE96vhoOJtZVPEpMI9HaWoW09HyHyxzamPSiFz5rlHsIY058R8K939hdhcOFYpgRo8BW0%2F27351XcKbMs75rn0DgGuEgd%2B7z78z%2Bip%2FOR8Efb8ABANLWfmdg2Z%2BwegmWfgNuNSD4SN%2FGeHBo%2FR5khBN7MTZvouCc8QLmnvoqAo0jlITHelCDAxMX9lSwfpLALI%2BkA4tBPundDN%2FKeN3UJcWlMcoABKegKSgJcTAmik3k2qGiLS3i7qelFjgM95iqBkp%2FfRznPyAoDNRGv5SIVgjYjjCkCAHMDH1zEPSOHKxjPTpP3qKnvpTBGSM0E2Qyl1Hc19kXhzffDnJPhg26lnXe7v8ihPjN2lVnCyiJoBYK%2Bydn9Rfdnd9ArgPHHnUNiYLL7Cf5yJt5E9vcQ%2FGQtqzA0mVJQLvT5dGQ1t0xkawjoOrVnCXUmEEpOckQoGhRGIo%2F6QHpcR8%2BD821%2Fy%2FfMVg%2BuA8PpH2EYgrjQ7Sj4T3PVK3r5uLFtgHLhLUYfoOqpO4wJJdFfNKu%2BZS7vQe5JV2EYBZ1C%2BD%2F1hd%2FRm2XiqVuB7hzER1b8ESQF5xI6tppaxjp3AudlvajLREeL9gmBr3SOLqVOgWAhsVWwrFLg36YXPuI%2B6NAsyudw5sLwQcAOJ97Kr%2F61enQVmjzw%2BH3WiMDO8IeyMYW0hphpvmN2M%2FFZyerhRE6DOn1QNfpu473b9dKTDA2GaKgi7r2EDuUiEZ9Qlm%2BU9SpCy7g9TIMpCY%2FHWdJmyj6Rum2PU3ut2r8RLUXoBSBQrSh%2BCTW%2F8Dc8rDf2SnSC0D4VYfA8ajJwt9DxKFKJMaeWgb3Tagq%2B7l%2B%2FW1Xcwnu20IkKdAc6Od0o3IGaR%2FWa7%2BjN%2FeN1iAg4OkLxRdRGcnLttwEVYOAyPvwMrRiU8EkizlpC41md5jraU44Bs8ASbofWTwr4CD8Zc3L%2Fzr%2FOlxDNgkMbZy4MHJVT%2F286z%2FwxP1mD3mR69oweOmZJDrr1FzlX%2FAYiOdnaQeFcvetx74Xvw09hGjRDCMbn6jWhq38b%2BSUw2fGgE9KHt%2FlP%2FY8kB7LvwxQUguUhcSnvr%2BBL200xRtgsDGMkcjUdvpBOpLJLo1VAHO611LCcul%2BXGoKWcbKW0CGlf%2B9f%2F2N9%2FlLqykE%2F4AsifcjbL2XdOh90KtqtUK2rqDEuoXppWauanvVXTdT8ptPk%2Fq%2B5%2FCHeuJw6C9BPSAJODPlHpKTJlKS7Po%2F3QYFay22bVWtKXB7jcirIG2nfd3DxYVTS%2BD2%2BRsw6cZY6bVv4uAM%2FNV%2FqB09j6TH0X6lHBpHz797lAXGLJayJV5Fo8HLu%2BDPnkXfxC1GkkhMuP4afpKqVzsVvndolcsv17sdM13Eo54xeBRGMoXC%2Be%2F6dzmXvmtpnU0nPT0710Dw40FlDrdeqQ983l4ygGPGhiFOXOAfK0ZvMzusnmBTCa9G4UR18XSonGgqCD0GjlDRKeVoCQYKJ7Svyx%2B01H9yTS4lfVzsj4sXhRpF6t%2FPKs3o5BDT%2BR4Tgd5j8DilG%2Bk%2BCsJhm%2BDJxSJ5IX8wHN%2BBEfIxoX2BkLaPWLarhiF8uYwUcRk084yN8NR1cg3Zv%2FhZOZDPHfHAU8Y%2Br%2B3sl5%2F%2F8LedcapVnN1up89TRr7s%2F%2Bi1%2BJgTvVMYCAULILYYYaA9GZ%2FfjU%2BUyKqmdJq9Q1OJNzvm3QgTaz%2FYetCedx6BTUw%2F%2FiwZXovcG2l3C3aUcK%2BOBMh6o4IE8Tpyvjt%2FM%2B6eqhWIgf6xeWEadEwkkBZFvhq8o4SDuIOFQXFGCoPV41JMxfPg81fBm2qHBQZD%2BZryyhY8JFE2gdGxADK0o4VDcQcJBXFEiUKEYl60IEKil3PoetU1knBJlgnjgIsRvUPvDSMopDWoDdjmxmQ8UYWCBC%2FUwJAVVip5POffe7Oy1MawJQyoa6mpn15edezejIQWWU6sbG82hXC6sBjEY2fpWYhDOUXXn6cMvn1GvNiIYTdFi55J3UEkdALCanCsCnctEAv2dp3dYGRhZN%2FKe2tB%2FD4ijMsEmD6qcBlZIs5lKcxcCUlAX4fDvuU99PHWLSHgiv8lknS%2FFgAHXcM%2BnnEeqqScujoJJwFlCPXc5D%2F2evKfN5E3UJi%2F7qwSJxGGKv8955iI6nJygY6CAQvA209GlqnOvrpt4pzRawhvV8Zv5aHLBJc2Mbzok4S5F62ecn%2FUg%2FLS%2F4hwGs2YdYTEkOEJ%2Br%2FvUXeqXFehNTlolQASjES3ggsrT4Ea18mJ66fsy2INJkowmYR9n3bXOuqtBlGaiLD%2BXHDS97WPSALK%2BKqgUfW9EJw%2FbNxQYX3GEkL6bbL8NgA%2F%2BAD3VoIr%2B1b9aoE67UTBBGNBQRTTwV879N%2BC1hKRPdRVkUJwbeccn3eK%2FSd3WLTkK2kxooGUVN1Dk%2F7Hz9AfpWU8mpBgGElD11HW9OrRX10404gKAsImPLENLYgH7gyetyjhCG9HwWeenH5B3va4XcTpxZGG7hArGwI2Q%2F%2FnQvX%2BrfliOvmRW8U6C0RTJpcKKESZatrYcL92I3JLTpYwgsONxyWLnorcgt3gqbCUAkBqUvvap3fZo%2BFD9iPYiJ%2FMT7UHOACKnHbNwkfqcc98H3UdDnNRwFWSqaTgKBiCNUA13fy7089%2Flp3zwSaXavvD76FefD91TSb0aocynpraKFETDdSn5F86jf60eUEiZU4XSxYcqlb6NOOjSICZwLQ1UDg3eqXbrhSp7ONFoDyB0JQ592vl5mWo356j7FM8mthIt4Qru%2Bnb4O3%2FCDyvoVNaDIkYjkkeF5adhYVFuibNkK9g5XTtXwMrZ8iZefmHa3JvSh5Mx6W0Zy1eUjj2P%2B3PyOlQwI38cmJMW%2Fym%2F7WR9Ag0VRuLzzi%2F%2FNfT9jeqYhmvE5eFvGH8cR1wCWiJCuFbt%2Fs%2FQ%2F76PnvbBZnRdOgEGrMG%2FQ099M%2FTdK53dAmiJjPySiS8kgflm4Gq4m9TRfw393yfU%2FREkzGT6cwR4UBdR8xXcRGAeZzQMQS2m9iuxX8%2B1bqlnYYUOIHQb7%2F6S88ti7jkncr6zwiUMWrxoOOe5h7%2BufngVHRwUl9PN7LIMIRmK5FJh5ZQNJRGwUisu8F79OXwPzFOjLWKk4mrp%2Bc4Fd5IbxtR71Ui81wx2j10YPljgyOgvFAigPKgpWeNClCIlcMa7igGcMZJ1YkAi5tfx%2FPnuse%2BrrT83m3f7tYCLdFWNDFuIANLeHKUFypC82t3zZt5%2BJ%2B%2BoQncKalz2CeZ6EnwD7dronvgpb%2F6J2fKkroeEJroK0ueDBLDAX6uOv1W9%2Bg7evgbNSahsipMZ4kGtpNaNfPRxvUrGzH8BAHW783oOEjLfq51Pb6mmhN9B2wfc6KdSt%2FZI7ln2DZ3ZMAQCBuTN7ra71T1r0RYTV02NuYUAzitDKDJ1K0kA4roNlFMqfS1TvPUg1l7gXHgnV6%2BaultHAKS3Hdo76ZSAgCXUna%2BaXHgj2SQIqFdTXzHiUynooRweKFJNY%2FdDBUkiHKbEuK2YE3BWo%2BUT%2FODbeftOXvyMrHrKLGowJT5CWthk0g0YxiVRkqh3Ot5ARy%2Bl%2FZu5YRG6NZCcrBKNgQScUul9P%2F%2FqZt65Qy1%2Bzqx82Cw5aso1Ip5QcCwY6KYq0o741ar7am64jPZu5uNr0E7Q8anUuwngQF%2Bn9r%2BCuhbJc8YUYzL4bbxdQbz5SljEp30snjlbNe%2BmF3vc3C97N8QkdOqktummi%2Fffe07ZCgKOUvIDzjMfUg8FIXY1VTuTCF7Svep3w%2B%2B4a0oB78CZBLH0dyX%2F96P%2B649OzcIigp901l0f%2FrUvUHH1FC8d1Br53uP%2Flbz%2Fa%2FAToFEh%2F07k9o7fEAEuSRniOemz%2BawIqxvRnvGSuQlkQNU0kIekHu%2Fug0u40ALqQ7RHwt3Ib0BFKwp6EQ66JRcgWYvuGnQUYLCE4vlIGMBLG1aS5R0G1YgEDCDaJeE%2B5DWh7AQK%2BxBJQSmYPKSq0bcIbYUYKKZEIeIBfeO0RNA8uN2IpMaP0EsV9TtjUmfnD3wPyjkTNhYQw3Qh72v6xn%2Fxr%2FRmXghkVlhYAVsVc9dfq8d%2BWz2Xg7h3GmwVkI4KqZJFp7nbQCivSC3Z5L%2F%2BaPqIKKt7IBhNeeXuJe%2Bkoqp09e7UDDvA99DXCqOD2xj57xXorxpvIQY3pydIR5rIhi1DrJIGZIK3EPTEpgm9dQQt7PMQL6TBxejegEYDCtIOaEQQLcifSoGRvTufuUoQ7wcQRWIRxQk9a9GkwRlnMx23cqARNKMHnUmXlxBS1UhO9MZ88Hxkq6A%2BQqklm03ncYn3nTZnBQfhZej%2FI%2FVYF3K%2B612E0d77fCOs4IEFtE4d%2FzPn4XfQawxPn%2Fb8E4EKUXHNad6NMWDFNWs5t8TEurLN4SKC77sb36hWXXrKrOlT3rhOmd5WGH%2BsZefjVCq1Ux0oDdKnkpeRLIKMMKAg0ZkgPPro0AAmY%2BycfjZbZvf204EqGZutHphUSF%2Fl9BfIiKtMw%2FDOBbIiGAOtQxe9TW29I3Xf1%2FTxV8%2BwHM0H16Hrz9VDrZLzkL9Jweh5SVhB0ErBXO%2Fs%2FbB68Eo6pIEzkO8giJByqKRmykGkoXcJcOUKqliOwx1ZERYR%2FCSXL1cXvgW5RTidCwtA8FOmpxnGB4fHtD%2BYzh1rWr5t5JfIDHz%2F2G8bexWaZWMyd9hKQ4XdS9%2Fm3vRBhHOpZBGOv3qG5bMEeOAVaP2k80CL5O7UK3jmO%2FjyWWcrCFSEkr%2FuvPh556dX0QEzDXuawA1RSdWZDAKV1nHViin5ks75t6ulWyCnpz1CADDYI4M9c1G4mEb%2FzOmrzH%2F4KcorD7%2FxQ6HbPkpFVRTOUWW147SEO60XZEBbcfyzzv31dMLMvNqfc5ZnuYAKqe99zrN%2FpJ6pRmcQpKAzHTNDueXIKTwtSye4LQPH5dp1FC2URP%2FYiNLJYS8%2FyYu3OhfcCTeUluo6vf29rx1%2B%2FLRCCTTJNWUmzAfCFFJiZ5iFs6l8WuAgghgIVN3G0LW%2Fr86%2FFcqB8cEOlSwCq8zUlTNZfEFA4Fra99nQAx9JvfmElBD8mYsAOmeZrZZz2%2FudJ36DXypA3ANPVzchVbqY2Dmzu4OqW0%2FFNdL0%2BikVFgmi4UTdi9%2FOVcunfCg5%2BorS1y5eahJ%2BHEsZQUDJSJoXRt5A%2Bn6GtEzPfN0ShqW9TKZZq4xDGcM3E3yEM7cq089TQwpiJ20Wo%2B5hKjcw1QOTCYvwp%2FQ9MrOrzWiEct1117rXvI%2BXbclckQBQYRVHi81g53RZrgJ5E%2B3odPM%2B7t3WJ5GZS3Rwzg5VBbmFF6ujH3Yevpl2OdD%2BtOquUukisDrTW6xeySWLzIndkznunrP2Smfrm6bhNfe0IpXIbpYHWi4axoAUOSFRLimXQjmIFJByIBA%2FIfEe%2BEnRPvwUfA9MID7dXTS4YqDOKmBFKiRKESuwghOhSD6cSEap0EhiUFL90CkYLb6X1swgPoMbGGsvCHQQ8HThhkk5cEIULkAoh5ghIqmYJHrF96B9eEloH6yy2g%2BmpOPIPH6gUwRGZ0tDFFDqzFgiYkDEpYudi97hXvoOKqxIJ1RT%2BlCECiqpsBKxjuljFVLQ7%2BFnm538L%2Fs3aGE6g2K3c0lYDDEgwNysXv9L9%2BELcCg4lZ9OX1eES%2BsyR3Wnb%2B9QJE%2FVrtP7nxYvMUFCFsEYhPPdq36L8kqmnMpwEowxva2SioNOnfxFIMD4EKZoAfJKVMUKVbuWypdRSQ3lFEKF0svVaHhx6WuX9uPmxB59YpfpbZFYD6DBamq2hhhoH6QQyaVIHuUWqeLFXL6MimuoqAL5ZRTKgRMCK8qYPOJ74icQ60ZPs24%2Fbpr36Y6j6O%2BURF%2FQIPH0ra3gEr4HVpxfgrwyVb1W1a6hssUorKRIPpRLRBCITiEVMz0taD2qj%2B%2FULXtMfwcSA2B1atLk8qWUVwqdRaE3sfS3m%2B7GUTMtkK6NFqrSxVDZbZxGTM8JGejIuGbTZxuIpnCeWn6Ze%2BVvqFWXwHFH%2BQEUEFY5FVbixGsgNU0XFgFF4H1YPXQcBd%2F1LuOZMSBnlrDSiR%2BUeruz7ZPq4WVo8wNqmNaLCCQt6nJG8TABSC3dQrlF0nUCzONHr7xB98K3q9WXn%2BHFAMD40tsCPwE3POHLTZsVhotruHaTs%2BoytfJilNaRGx27MGjkVu8lZaBTH3xR735cH3nR9LZkYekEzKhhNOeUUEktVSxXizaqunVUuZxyCuCEoNxThzPSHrr2xUtI1wlz6GV%2F%2F9Pm%2BA7T3QTmqYlHDI2AMQC4op4Xb3HXXkX153NBOdzwWDMn0zUHMNrxkrqzwex61H%2F9cdPwmvjJ8Tah4BDIDd30p2rDdWmLbJJJwv6T307e%2ByWERrw1YvEG3DVXht%2F1ZYRzspobicHUj%2B9KvXovhXKmx2smgmiCospV7gV3OBe%2FI11ae1LUInAm8ku5sHx6KYUgPjgPiS%2Boe45J%2FlP%2BRj4jzaazTlgEEahCjn3AeeJP%2BIkCxLwZqfAWMKOk5sy%2FBgSqXU2F1eg6Mc7aJoJJcfEi96rfQCgSWN1ndLHBPjPYfarAJxF0ivIqnLXXOltvUSsuRjhndNxgdBBnKIJDjFCESmqdi96strzJ7HnKe%2F6H%2BsDTkoqdaj8XA224vF4t26LqL1b1W6myfpwFHJyKBrc9bvyIGMohlUc1q7lmtXPxW%2FT%2BF%2FxtP%2FN3PSKpgSkbFL5HxYvcTTc5W97E9VtPDthh7AgE0v4K4RxVs1rVrHYvuNN78afei%2F9nOo%2BDRudkEyDCuSVUupiiBVnaxeLFx8m48D0qqKDi6qxnAJmBbppGl1D7lFvibLjevfRdXL91OEZGNI4VoRQKa8Ch6Y0wEiQJtxJ9%2F65%2B8i7J3aHrebo7JswUYTHEwKnl7rvdn%2F8avRiw7%2FSzFRHEUE4Z5xZPT6Qtp1jVbTQNr4no0TxCAEEb55Jf40UbgoKeMyRH6e9EMgYeL8KSMayc5Ve41%2F6uWnsl3FCGpIYM%2ByCyPoGRk1nJ5IbVputV%2FVbv2R%2Bknvov6W2BGqNLQSR%2BiksWha%2F4LV51CdetG2FJyejqYxoRVp%2FYxBq%2BTyAUVRuuUSsvUtsv8x7%2BF91%2BOO2kZGFYkQo5G250rvkdteKik55r%2FDuh8ULaJTXuTX%2FEyzanfvl1feyVMW0JhfLKOJIHkcleqwCEgS7pbT35S0iIHRRUpMNYk5tphHif6TwOds5oRQfzRAwpl1dcFrr8PWr9NQhFM5QY%2FOv4gQsuXcS5xSbWOZUzn8mhYAbhrqKWf3F%2F9jvynv2miqa1yGlGCEvBaLjLVcs%2Fuz%2B8DruScGawrZvxVckiuNHpsQjdsFq62dv2E8T7odSotapTXLvevfxdp%2BPXjHvj%2FR0SHxhnMhHD%2BBSKulf8tvuG36e84kwYlaeQWDDyL8Ugr8S94f1cWpv8xVdMx1E4odHrhEj7zpprnBven7k5nQkJ02nq99Fo2y2c41z6Dq5cmfzBX%2BkTu%2BGET7VQiaB9KqgIXft%2B9%2FJ3IZKbNqamNAJDAysCiFp9eTivLPmjT%2BlDLwwLcwkgQgVlyCkc3gNOxTMkyRj6OkfzGkFrhHO5qHZEr8nJ4hiJfulvPf2TouDteAmwoypXu1e8R21%2BExWUDUXc04VSrABIYgB%2BkvJKR%2FI6F1cjtxADbdNuSCjIANyLsf%2Fu0C%2F%2FJPX2dpM3ja0rpj9xlCAaoZWq6fuh%2F34DXovDlclUis4ogGUMl9ZQJIozj40Fe1HNasovP3mExZATCV3xW1Rcfabm1dBXBvHgk3JmieEnkVMcfutnQ3d8jPKK04d0Z3LFoDqfSJ1%2FW%2Bj2v6TimjES8gZOmMuWphXxg0qEafRWglMFo7l%2BS%2FhdX%2BaSZdATSyEQw%2Fe4fHnknV9w3%2FC7iOTC6LSnedpmCDGM5trV4Tv%2BUlWuTH%2FhkFmdW5LxByd%2FZIkPmP6OUTOaADEUzuHCyuy%2BhABId9PplrIQWMFPIjHAZUtDN3wo8gf%2F5Vz1m1RQBjHprVQAZrCSnjb%2F5Z8nv%2FF73gP%2FPMrqBKi4lnIKZyi1QkFicN%2BKl37beVqgp%2FEazrSzlYizwmn5f6HvbpZDMYRnNvOViIymomq4kWm5ewCqsJLrNpqOI6P05oxW9Rc6l7wlvaKmJfbW12oSfaOOaYKgVWFl5G2fU5tvTJsVzNNGGYCz6Ubpbkn98suik5mlRRBNboSLqjKK%2BDPUDVvBaF6yKXzHx%2BLf%2FVMYf3yZLN%2FjqtXht39GrbokMwJqmkbA8NLNoWvel%2Fj5Z9NN1QQQg%2FxihKNZnMILQJLsl762k%2B%2FcaIRzqagy%2B11TuppPZwwBGC2DfapsqbPlDvfyd1HV8uFwHoYbiZuGPf6ex%2FWOB%2FTR7fATKk2OMmxFFldRILQ7UyFs0uAP8lMvOPVP%2BatlmjKznOllK4CrVN9X3Z9slYMDCKuZr9USrbmkNmNE8DSs6txitXiD%2F%2Bq9gEm%2FXTEUKXSv%2F4P0cd6Zr%2Bd0mnsbkrERAR2CGMoti9z%2BcbX5RhgN5uk0gYPbVsq98A5zbJv30k8RzknnnGiDSITT1eMzWQPDCiJq6y2h1x5ObfsJ2B0dAif4HlcsD7%2F5k2rVJcNe8LSFOwWA2ni9s%2BcJb%2Bf9YABCKpxuBSBmsjN%2BAiCxThPvHh33IRhN4Rwuqsp2ALUxXY3DYabJ1z4NtYOigqrQNb%2FnnH8nL14fxNpBPJyCnYjpvU%2F7rz2kD72o2w4SK0SiSJL0tchgb9qkCjIbnBCXLCY3ImKmJ1FuDBukoKrR%2FQfqied1TUrypyWbdDoJS0AueX%2FoPPomvDqAkDoblaVExCisGhHlOeOHYOaqVVxQaXqb0%2FPAGHfzm9TKi6ZpOxKAkErIYNfoWWLgRENXvVdd9OYgG2RmCF6QX%2BpsvcM%2F%2BKL0t6aD68bADU%2FDSWv2LsPl78auh%2BHFh5cKEbSmgorQ9X%2Bo1l55pl7wKVzj%2FBK18QZ%2F%2F9OSGoAAuUWUn00rAAnOAaS3bew0EDEI56KgPEszDeJLV2NW04kYEEnFyQlxcZ2z6Wb34rdR7SqQgvbACsoBgFTCtB3Wux7zX3%2FctB00sS4iouAkwRgwSTImrYdp2ZaRKRdctgThPMR7Mml6025kIQW%2Bkg7d7uz7oXcBZpWFRQCDruN9v8%2FPetPjxmRD4j7lFlNe2fSZBhS8SK5aZboawQ60x%2BX1zmXvhhueHk4MZmysRwZ6R92zwFl9pXvVr48KGM8QXyy%2FUC3e5O24j4LgtwiFc6moYqYNrGFLq2aNW3%2BRt%2Bex4f61IlAqtOU2Z%2ButmNH%2BwkSqbp2qWeMffgHEFMlPzx%2Ba%2FK3BT6K3Y2zCMBFzflXaDsrGKBajuxqzMQklFWcnrBZtdNa9wTn%2FNqpaMXzIq1xoLR2HdcNr%2BrXH%2FCMvykAH%2FBSIyAmlHdW0gaYkMWBaD6cLdDLPQ6WLKByVwS5AzdD6TEHVoveN%2FNp9tDYmOWf%2BYp3pujMB51PvB9wnS9CfPDutvQkwhgvL%2BTQFXib0m6iklqtXY89jgMCNuOffzos3TN%2BeLwDJYI%2BJdWdCvwRjuGSRe%2FVvI7doerzOU3qjyC1SSy%2FQe58U44MUiLhkMdiZhmzY7Fwzying%2BvOx%2B%2BG0iUeA9tXiLc4l70A4J9sRGKWTQVl9hBgAlS2miuU4%2BByYKSef80uznD%2BSipveFpjRKXhiwA6XL5nCdhUPAmHjen%2FB2aWG78ONOssvcdZf52x8A1WtGjYDiKSjQR971RzZrg%2B%2FrFv3w0%2BlxzZ4iaNsNwEriQ%2BY1oPpQcuUhHBZHUI5MAZqprYIBpJQF9OJC7nlCb0C0Gc4wZxpWQKBuXy9c%2BASHPLPXq%2BRQPOzlHKKp9U0EDiuqlnNeeV6oMNZfr57wZun3JwiCwsLsZ7hUl5mZ%2BMNaumWqQzdyMRRyprj0q%2BLF61DTj76OuAoEHPp4ik%2BhRkOvQUJB9mTrBiQ4orlcPMAL623Ecp1zr%2BdqldlW4I2VOZ98m%2ByGLdwDpfUwQlDpyhaQAWlWcwfAQhewvS2BQw1aj4ol9OCtzT58APoaYGfODk3IjDQfB9EFClQizerjW9wVl9BQ6pH2pe%2BdnPkVX3kZdO4S7fsl2DPGz5ClYkzkJOm42hmS878TX4p5VWAD87cgg2MrHq011PTE1iB2RHDEoBzKP42erUYg3G4Z69hmdHIL0V%2B8bRHi7l2DRXXkJdwL3oLKpZOq9UjACTWJQOZWnkRVVTnrLsuk0DP2S7XkYmj2d9hcFJUugihnHQyFBGXTZGwAi2EM5nK%2BWWcX2r6mkAKxld1653Vl0OpbOV6iJBKSH%2B7JPrhhKmgPNtU9eDTeaUUyTP97cgpRG6280dSCelrOXnrEoHjUmntFLar7pbAdxtOAzZavBQ5ESqudeovUufdrJZvpYIKABLrkd5Wc2KPObJdN7xmelqkrxXGg3KGy7Mm3U3Zkd5WDHQhb8TJoBvhssX66IszKsUjoAiSldSlyNOiZgNhEYCN3LKeT%2BBsgkiMRl7ptEWXRn53%2BVKqXO7kVzjn3TQjb3GgQ5L9QwfVXL%2BVF22YAusSwfeku0livXBDXFKLaP7UGDmviEN5OpOQSaVTUcQ3WjobTW%2BrJGNkfEQKuHxZOgSWvd8dLaBoAXpPgATk8KrLqLJ%2B8vidpE%2FWzPFd%2BpVf%2BAeek1gn3KhastW94j289LyMgTbJOFIkj9wIlEv5FVDZ%2BMIEALEuifdm%2FlhG%2BlwcDGB2r8%2F0tKRrGwN70%2Fcpp1gtWcnLLw5tvJ4q6gUiAz2m8XXTtM807NZNr8tAhyRjSCWCBCs4oSDrNbvZJuS40tduupp5RNE%2BOWEqW0zKlaAHyszQViDyV8XxfCR7kHuGWdfOdDAoAFzEjXXoTUKdPWVIEbDDBRUAYAwUT98IA27EXfcGyitOKyBPo3nFCsagrz0dFBND4VxefB5yC7MPk5mWg%2F4r95lDL0pPK8I5aulm5%2BK38%2BINU3lKBcfNZGIRldZlO%2BZE0tGQuucL%2Buh28eNiDIcL1LKt7jW%2Fw8unchLEDpQTtA7iksVqyWYod3LiIAJg9j%2BX%2BuXX%2FMad8D2IBrFpPywDHeF3fpaKa7JzKkmMYTdHFVZnPymkpxW%2Bd3Itiwi5EcoqKST9KdN9Al4KjgNjuKCKqlaq2nWqZh2iebrjuBx41rQfMa1HTOdxSfZD%2B%2BmcNVZwQ%2BmazSmtehEoR3pbpbsJi9cHAffgl6pskadcpOIzE3YfRgjaoWnQOHXOfHELAPhL0FKIWN9Zyb0aCoVQOJeKqqfbHUy7PCPKsqbTPgYBqbj0dWSCzYaK61T1muz5wjTtS%2F3ya3rPE%2BInA7dCN%2BzUbUei7%2FkKiiqnEDg3Jm2yh%2FKoYApNs03bYf%2FgczLYBeVCxHgJs%2B1nIjpcUkfF1VnfQKbMzfO4YlmmsWMWdNnTknrkX%2F2jL4MDn8gBEfyUPvaKOfqqKq7J6uLGg%2FERzqF0enoWr80Y6Wsfk6NPACi%2FApG8KcyC7hPQSbjuUEzAdB7Xx3dIX4f0tkiyfzgAH8S2VChdRHn6zckdiXVLV8NJD0XFNQjlIt4304s1Jk5SpsGkmB6XMIeTRdyXSQw7WxF3GI7kqSAJK8sEy8SgeHHKL83KbcnJOiYy0AOdQmHWPlEiZvra009hNBdVomxRVtOOCF5cv3yP%2F%2FpjMBrsZA6VjD7ykj68XW29OUu6ED8lXiJYu1SyaLQOxGSf7WqBl4AKgTjd59RxzPHXTNtRVVw9%2BQ2kUwRS6bMtZipbmk4Tz%2BbqR7b7x19Jh%2FnFZGJyDKOlpy3baGYqDi%2BB%2FNIpvDXjS29ruqpp9BznksVZZfIED54cNLFOMYZAYDJ9LehuzAQlOe3xDRFW2p46Y8kDIoHRnccdrdORr%2BBmcku4sFr3Ns%2FcQhWAIc2SO4AQzpgdpseNKkayCCkZLio9O3xlEMmnwilkD5m2w%2FrA8%2BnAwbT4pAD8lNn%2FnG49lL0DbZIx6W0f%2Fl1%2BOaefgia9nPR1%2BYe3pTuDpV2DIPGSJRmbwr3HeiU4qDJGlS5OZ%2B5MPo7BPTRLMp7OwxzSA%2FCSaQLKbhAkEZPkIMRQpIDLliCtcJ2FP3hiL%2FneyTnigSZqeo%2BRSb07PdAp8X4K56VHXrLw5Hzf9LSInxolsEGAiErrR2Y1caWvE%2FF%2BsMrYmAw3jFAEbhjKHRETkNPtbzK%2BOwLlSsdxifcOb34ARfK5tG4yCckzZasYoh2mVCREONN1Nz2E5cKExrT8PksuYWEFsmYs6WwwR1%2Bd3rswTXv9%2Fc9QugWGZMVxyQHT35b%2BeyfMhVVwQtk%2BdDImfa0w5iQtFWLFWRspAKS%2FHX4KxBBNxbVQoeymHwEwfc3iJ06Wpork0lQ8aEn2SbwHYhDN55K6KQx4V5Nof8xoC0UL0hkAk07E5KD0NolOUSQfeSXZ3rBOSl8L%2FDElkASU1Gb19jMjL%2FE%2BGplcHpD%2BNNLTuNa5cqWjAbGekXdK0XwqqZ25vD8BheAfQMV%2BVE9Llt%2F0EFYCKn42w%2B1Dm0YkD%2FllWfMVzGCPaTuIQJV4WlTGIfqV%2B8xgFwVTdvKvJABmIBAOznBuwVSIZqBTUgPjBIQdN1v1uHQqUCu8RHACQKW1QZ1cVo%2BciEl%2F1%2BgBJxhNuSVpJ5qyZUxJ9kOEhgNJWdyA0aa7cUThNAEEI6RcZ%2BXlVL0ymw1DupulvYGcEOVXIJR12fxAd%2BaIcMyiLK3Nmq8g%2FUMW1tlcLALl6M5jJtY9cvYiFOGS2vFF2abJwnKA7aZul6mYlktMT%2Bp2l0Q6060yzuILIEX55VAKYrI6nTGGvIR0NprmQ8F%2Fnrk%2FKE37%2Fdd%2FxYVVFMnPaq0GkY7uluBsK0iY5EDKdtLXSQxA%2BlrTHTxOarwaykVBNtwdJAKJ6W0VL60azMF6m3RAJL3eJNaTSYvPxEeM5oJSzinKLgDMAExPKyAwBuEcKizLYgAEAAZ7TX8rtJfJm9UwPpjUqivca36HQtHJ8tEEgGk9ZJr2wY1yUU262VIWKQ3S1yZBVsFJ%2F8CKg5Of7Bak6Ws3g33TKuWerYklyX7pbBgOPogAoMJqCuefZre6Uz8pKATdTEUPm%2FX9kjMtMnLTU5qTkmivFJuzU5EzfO8hLs4uvTizOSOVMF0Npu0QL9lwplcnAPBe%2BLHpb3WrV2UWSRZ3Ygx6WtNq12IQiU7hhM4Y9LTD98Y0tyIurCUnMvk9pKelSE8zvATcEEXyKbBSszXxuiTWTWr0abDRyC1GbmF2N0DwfelpBTHIUE5xpqdkFlf3Ely2TOID8FMwBq6LvFJ33RucK95NZYsnYatgTaYG9aEXzEA7RfK4sCKTezk5Y0lfJ5KDozLFAyWs3HJkxdRDFlYLkn3IKTwrrd1HXZmIpfUwfA%2FOsDY%2F5ZVyYY2OdU5XQ4rR%2FCJP6eUP6NUjJ9%2B5JKyhSbtXalupoFAGNNRZoS2BE8ooomTrQkoqbuLd0rJveJM5zb1Dg5U5vst%2F7UGw4sr67Hr2CEDQnulpSVuFIghFg4TmyT4dnKz7prcN2ht7GMvFNci%2BM6P2TW8L%2FBQclwqrES3MfkAk1iWx7pPF0UGUX45QNNtJmRqU3hYAYJcLa7O7cwJAxTWR3%2FknadxjupqgPeQVc%2B2ajC88aa6%2FgNg0vu7vfhyi4bhUXJl9vrHpbZPU4Ml%2FL0YV1VAoJ6vtigheSvo7RQydk1bWRLrtqOslMoQV5GSUUlElTuyc3hN%2BAVzoNhT%2Fh7mqX3IxTV2%2FpqWWUAT0uFl8zBRcRD39cGY%2BFYsgQk6ISqqzHTyCGIPEALFjmvZjsA85BaefH08E7Xnbfm5aDqglWxFkOU9aHJNWFvFMbzOMDoQKKFyYzk3N4hFgjPQ2i%2FZG1DamS%2FmouCbbBlMAYr0y2C1EZDQXlFE6Sz6r%2BWT6O9HfhZA73ONANEUKKC3yg%2Bxk8AalpwUAHIeLqykI6GQ5n8M5tPx8tfz8cU3HU8YQWLy499wPTOexdJ1w4ZASFmdBWC2SiI2uKiUYCZq%2FZzkLJd4n%2FZ3pI8KzHfMFiE3LfvESFM0fFsbKL%2BWiyjONkIy3ObiQr%2BornvRXZPzPaSCs6coOlwZT%2BqysSZ21QkIxcFyamoWlTaIfpHTTXtPbmn2UdBzzitg07tGv3AvlcMVyDudNwTP1k7rnRDohQDlcVEVOOOsrJ3UQwzr5oIqouHKUt3LqcEx%2FO%2BL9pBSMpsLKbKvw0p9tM%2F5oQ0NriuRx3hRSTyU1aLqbAJByqagSU%2B3aHbR3NWZ0DXYWY%2F%2FCT%2F2dD6b90nAeZX9EaLT0t8JPnLRkRAwVVaQTjLO5hXgf%2BjvOegBreJ5IbxMGukbcrSCSS4VV03sIoMF5SNwj533Lv9wHy%2FQ1VeVpodKgu9t39eYWFDrT2iTjFCsHTjh9ukRZz%2FJEDESmu0GCyvXTHDMFo%2F3nf2h6muCGqXp59kkJADDQieRAxqsNU2HVFNTD%2BruRGDi5URUAQtotym4ZyEC3JPpBjhifCssRigBZlbMglUBv%2B8kyA2IokpfWPMjyVfS1Sao%2FXVxVVJ05Q8h62qQTLDkrlYhAxI5I737Ce%2Fw%2FJNEbfIoKqzKuXBZhj1g34n3jnKWKRlE5mCc%2F%2BQmOLOK9pr%2BL2DkHbAUBkeikaTtyEsVzUS3nFMPoaYm7a1AOkjtR%2F2n%2F1n4pOPPcqxmxsAS0Vy%2F6H3Px2UrIIpVfSZHcKXxAm3RqpYg5%2Blog6nI6DwqYYzv9HfcHK0dVrkgTVpYxoO4m6FRaedlxubAyLRqZzad7W%2BHFwWMsKSeKIHKf5cl6XzvSB1WEIIKms5qskuiXvnao0R6N0YgWINujAwKArqb0f7mhdI77DJ2qB44Ps975SPKez5mOI6DgWJlVYRWyIazgxvq6EO8bx7AFqyGF5Wxs5Fiv9LdBKcCcC84i%2BL60HTn5bosqkVcKo8%2BcrwwoDL%2BFyv7cu3OnrsM0SblPM2EFFfRxhL7pX%2Fy0rMhFSs%2BokSUCxVS6KL3Us8waFS2JPhgDZn10O3wPp7dQRFJPftvEugBQtIiCLOes5G4BwHS3pAtojYHjUmFFxkGgyd2xvnak4ie%2FNREuqOQs8yrScah2M9gLJg7nqYKq7D4YpKcPmL5WGpkYTSTGp0geF2R31Bhkq3c3BamSnFsukfwZmSGSluQXL%2Bk%2F%2BZ3kT%2B42rQdAGaplRkE5uZEs548MdJrBvtEdsQhGU04x8rJLXQ7%2BPdYl8Z50%2F4uzD2bolG49lCkjlYyFVcV5JXLGFpaAXJh%2B5P6R95bH9FqebrbCNEokBwHl46biy%2FqmererXLpTcGbmtVC6jVFRzdRiH2Ik0R%2BEqAO9jqmFwDLRWbP3ab33yWD3VhX1lFMyte%2FoboafyjTGdmk4CSuLZdPXLqnEmK5pQgXlWRkLGQ9OBtrFT5CTS7mFyLJUILjBREx62kbHOzIJceGpVP92NqSTgIqryQ1PgYaACdVj0h2uMkphIGjfNO7xnvwvf%2FejEu8bsTEYEFHQ7x7ZnRLEOjHYN8oXDnQH80rTjSOzGXmtpa9tunshT23tiNa665ikEhQdfl9UWCl5JWklVTl9tlIwSbh%2FbG67V29VM5O1wdPOJQ%2F6az7n3xSjXHdGg1nMVFw1tdSEVAJ%2BMr3JJ%2FrN8V1TNLAEALyk9%2Bz3pL8dyoEYqliePmKjLIcHpueE%2BKl0R7xoUfalIQBMb6t4g2OD61xQgbR3nMV9xAekvzNdORwt5PwpKOJLvFf6W0Ej9DZFSIW4uC7tX2cl02BM5%2FHAJ6LCKmRPWENMBBkuZxEZPq8kAjOIEOsxR15J3fuVxHf%2B1Nt%2Bj8T7RpXLCUBMRRVZxZ6CuEx%2Fh8R7Tu4uI4ZyiyjQ%2F8tmKnpx6W3HOUloSEc6CQT0NI2WbQAiuVxcS6fubju5j2U01BfNDT%2FwLmeZKVae3q45IEBDfdO7JEzeJ9UDuTLgT3s2KQV%2BMaeFZbJOTZDBHklrg5AYzxx8SZ33xql45wJmvfcpf%2B%2BTcJxAI4FLaxDNzX7BQ4zpbYb24IRBzIXVlG3PagLE9DXDS8AJnVT3y4UVFM7JInAeyMn3yUAXMcMYzilMp61SFjlEAPrbxYtnPPHALTLkhjIdrrILnHtJ03MCQiAZPiTNYsFLbyt8nwrK4IbHuU683%2FR3SE%2BLtBwyR7b7h18w%2FW3wU5mmsKNHLFJIuaVZ3XJwY33tkhoc8eDBlDCcV5KxsCbXHZTUoPS2nqUOLSNvXgAYGA1fcziPy5fTSbYqM5cupkiepAZPTw2cIAbqm3L5P3nXQRRmwBmcfsIacgx9uP%2FoXeWJ8xH1cDW6UlAEmd7bJyeSzrfMOs4rvW3wkulXqH3%2F2HYXWY9q4GgkBvznfyQD7YjkB8LkVFiZde8GAUgGuiXeP7QncWFFdmEUAQjxfsT7xptMgoKydFDs1Ish3QGhVwa6g7amyClIm3jZjIP2TE%2FrCK884yY74fTmkd0Ekf4OSQykE8iKs7Gw0okL%2Fks%2F9%2Fc%2FzWWLEMnnaAGcMKAgPlKDkuiTgW7T2yqdDaa3GToFI2Aa7jGDk5zosnQyB2Xx3lNxGegeNu5GLtLcIkTzsj21T8bT%2BTRnx5gKKp%2BCzvXscOkStWyLWrpVLduabr868qCwuBrhPCT6Ty9HzIDukS1f9W6MSZTSZRyYA4Q1tChEnH%2FzruhAwV%2Bo%2Bzeh0Z923zO%2FbAp6VcEd9bal9QkAgEzPCWk%2FRuVZ67UT6X3PenseQygnOCmnaCHlZbdLD%2F1NbxtSg%2BlIAREKKrJyiILP9nfJ4MDJ6nECOBHKy64aMW1p9pr%2BdjDDgHJL027RJFZq0IIhmc72HLUTCJxQtnXXweToOAHtAYCodIutyXNuBUTSe8LfcR9FgkYvYSgnkMGCn4J4GZeHQQwwgnU3kbGQW5K95J4M9kmsa5yHYUX5ZUHr7GzqWiQVl56mM4kTZUdVyDSzYIRyKFqo6jaolZfyog2qagVOFoOTwHWgynrKyZfuxtO76JOy7vPezU2miKc9A3WmCSszLQ3AP%2FS2NEj%2BR9SD19N%2BB76ePhkLLhhKL84iDYcIxpjeVvGT6U1SOTLYY47uUOVLs2j5CxAh1us9%2Bz1JDlAoBxAYnwvKES3KPv4DkOltlUQMQWMhYsotzKREZPH5dAyOMdSnCQTxubA2LXBMk09mANLfIf3tICYnRMW1mSHKgjG9pOluTjueMuwWwY0MpyZk45N2NQZHtBTJpaxYg4IO1VyxkqL5IAYDYqCTmdlAoAzvGz3cyWriKUHR%2FIwznsWTJ2MY7D158opQKJeDM9Zsia%2FHDHZPj1LI2PcaGDrGh4BCuVRSzmXLuP5Cp34rVdRTQUXG%2Bs7oFKf9QQITvAQG%2BzIap1Nb6Qy8JPV3%2BTfvNdUE38xwhG6mEtiCKUOQ5%2F0VHzD5n3QefTtvz0XcgM90fwm876JKCuVO6WPS0wIvme5YoRQG%2B%2FxjO9SFd2T5eb3nV%2F7%2Bp8lNN7YRoym%2FnLO38kRAkN5WJGPpPEkihHOyyswIIvQFZZRfNkJ%2FUgBDYFV%2FkaoJFJZ58pmtPeluhJeAUghFVEBY2e0jxktKd9M4m0d%2BJbJMiAuKKbsaJbCw3OjJUaEJb5wBqDVXqqUX6MMvgJ2Mg5ZhpsCSMprzy3n1laZ5n2ncBcedyMIiNzyyAHjy8GWmvdBwnxvRiORlUpeziACKoLd1hDDOdFhSyDRnFAMx5OZQWS2XL%2BVFG9XyC7lmDeUUDo9w2lEb1RFOelqlaa8%2B8rK%2F5ynTeQxOKPu4uwAK2CmLPuXftE0vVfD1zJ8nzGzGrQAKutVUfcK%2FvdUp%2Bh1%2Bugq90%2FFUQgVlU1L1hZcw%2FS2iPQpFIABIjC%2Bt%2B%2BAl4YROZRsEzkh%2Fp%2Ffc%2F8GPwwkPmWzIK8leZiAzP1qQiIEzSjzZ1kMQABSUuRe9RbqbdOuB9CoN5avVV7nX%2FDZyCrL0qhDrMU0HAp1MCkUpHSzP7owzNSD9rWP%2BmLh0UVYiLZndRjqPQ6egHBidrQMRtF8tXxy%2B8YOpB8Q%2F%2FiqMPzrMTwhFncXnuRe8WW29RR98IfnjT5uOQ2B3wlZ9NIWRR3ENjAB6WJhF%2BxSKIntJeO2bQKVjGjy%2BjCsHgAQqpEqWcu0arlunajdR3RrKH3H0LCYdfxgZ3xzs1Sf2SeNr%2Bsh2fXSb6W1Ja59m7QIJ4ED2SuUn%2FTc%2BqdfwtGSdnnPCAqBBDL%2FH5H%2FVu%2BG4Kv6Q88gatJyB3Zj2htIm7qRh5hHWOOJ9I96HgROSjkZpPUx1a07pEwlA%2BrVH%2FKPbwO7wbRif8ssymryU5dQ3%2FS3ix4dypsj30rHh7KA23xwuqtYHX5D%2BTkRyVNUqrr%2BQiqumYCV1N%2Bnjr6aDX6EIsg2WB6cWHeLFx%2FAVaApCEUFiR5Non1RIUjHRqazfPAHgtVeGiirVa4%2BaI9t0ZwOS%2FVBhKqxQlSt56Wa1%2FEIqXwJArb82rP3kj%2F7G9JwIOmWc%2FCzGZFWRQQQI5Ra6W2%2BX1kO6dX96%2FTNTtMBZcSlXLJvctk0fn3voaYWcXlwk4KlA%2F8uAGCpETphLFqsl5%2FGSjVyzlivqR0V10%2FqlNNxB0mhJJaTtkD7wgj623TQdkPYjohNgZ5yD1ElC7HAhjSj%2BvLnhEb2JzmJq2dmoaTIggh8X59v%2BJXtQfJd68Eo6KJlmQ6dDWk4ooyGVbX659HVKfICGik4NyAnprgbTekjVrT1VJzsi6W7yXvopEv0I52R2SCFiLihPL4ZsytmY4aXQP6o9vYl1QafA4WwD%2F6y4%2FnyuPx9%2BCsod3u2zuQECtGcOvWx6msAMo2ko9jS5KgtBxPS0QPujsrRFAFIltVmpSgWDkIhJvJeCnCkvjv727Nk2%2BBKuXsXVq9DfaeL90B5YUShKuUXpCuQ0N4nadEPEmMSP7zZ9zWA1ak0REB9AugdHVhNIrbs6UrbEP7INXQ2ifc4v47q1VL2asj5jFR2odJgJDi7H5UpKm0jGh2iQg2gBRXJV2XJVfwEv28rlS6mgHOHosNOXEfgf%2FnhyUOL90tWgD76sD71g2g%2Bb3hZJ9BMzSIHddJAka181sK06kPsVff1P%2FQsYbGDOWnLZWSrCDJwoAl70137QFP6N%2B9Dt9IoL73RCWiKUW5JOosn%2BQ%2F2dSI48YhMoRwY6dcMOtfoKGH%2F8YzIRIfK3%2F9Ic3QY3ktmTCUYjUkD5FVMYAJDEuiXWMxxzFSOdJyQVm0KqdzB9QelQfZCanH37g55mf9fD8BJQLmAor3xkuvNk244vva2ix5vWJTXZpcIJQOhuQiI25Aub1sPKi8PNWkgryHclQn4pn3TglQ4zceYdGd58YxiS%2BMmnpbd5dKibpL9TBvsou5MCAGCmqnq3qn44SXVqoRGCnzTdTTA6035xYksq014X2ofRFM6j4loqrOCyerV0q6rfSmVL4EaG71r7wRnOcIRBjPS2S1%2BrtB3WR3boI9tN%2B0Hxk%2FCSgYlHrChSREVVXLmcC6v1wWd1895sAhQCKJgBRP%2FJXPdd%2F1ItDp1Ftjp7hBVwlgAM%2F5Cp%2FYvUW467Je%2FnJ%2FIxOPUKHqG8UkprSGXri8lAh8QHRuWYGE3hXP%2FV%2B0zLYaIJc0%2FEaNOyT%2FzkcASXAK0pt3gKiWABYt0S60qvKCJoX5%2FYK7Feyi2ZglYBZZrlEKaQgkgEwH%2F1Ib9hZ%2FoblEsli7MimnQ1i5aeZvje6NJrgQpnlLCyMhJNT5skBjLHsqIPb3PiA%2BRGpyDWQDxeRxk6%2BVmYIaI23xQhSvz4bultGv4DItN1XPpbgfVT2ypGbg%2BZWsVsPz7YJ4PdY2wrGjWLxYivyfggpsJqVbmCKuu5eo1Ts5ZqVo4OmEpmu%2BLhsHpvm%2Bk4btoOm9YDpmm%2Fad5vutOCyCJCYgSsiuu4aiVVLld1G9WSTVSzCvGB5A979Ildk5p%2BAmKYFNxvmiu%2F4V0dlzDNWILouSesEe6h1y75n%2FZu3uOW3s33LUFnHM4UMksDCysQpc16upi%2BNon3wVEja0rArulq0G2HJvVAR583BVWv%2BVSQtbKwCAhmoNsMdKcLaIlAJN3HTcMuLl%2BanWDpmBOiKaw0Nkde9V%2F6MRL9cCIwPjkhLplKKaXRpusETAoqOnxkpjUXV2arZx8MQm%2BTJPoz56RsGneZE3tUQfkUpz1l048%2BMMfUeTdGtEn8%2BG9koD1NlMSS6DMn9qo1V6ZXaVaJeHyq%2F5xstzC9bRIcNQSBkHSHtLSeVzC3OL9S1axVtWu4Zg1XLKPSxZlS0%2FFGgBWScelsMK2HTdM%2B03bA9DRLd5PpOiHJ%2FqCdPSkHIArlq5q1atE6WrRJVS7nskUjsrEEoSgF3SQnMzgAYeB7culXvRt6JEpnv1HW2SesjHuoPVH%2Fm7rsoCr7x9DPtsqhOEIytkHl%2BDF3odwiykalc0T8QPrbxRsktxCiR92LcifXzxtWictEtYymaMEUpNCDSTnQIbGMeJsYKEfivXrHQ2rdtWmdnJnYq4Kk0L5O7%2FFv6KbX4YSCIj5RDhdOoZ5GEgMy0C7G0HDgkWB8KqlFODKFQehqwmAvcgsDzVUT6%2Fa3%2FYLrL6RwJFvimBqzMYyvtt4cEZP82WdMfyuIgy3H3%2F%2Bcc9GbqahqWrTGJ5%2B1Pa2I94sXh%2FaIXbghckJwwly8SNWt59q1vGgDlS2m3KKTXbPgLNVo0R4G%2B6TjuOk8btqOmZa9pvO4xPsk3otYj6RiIKJQLqL5nFeEUJ6qWqUWb%2BKl53HVSuQUUTR%2FlHk4VCWuFJcsopxiSQ1gYlfDQHJgfogL70rd1CW5DG3ORVHkORESGwpp0Yt69W%2BkfvNz7i%2FuxMtJKD1av2PCT%2BcWIZKbhYb3kDXej1jP%2BL2MgpOXKRuKGtGpSNZR0MWgDV4CkdxhkUwR%2F9DzavejzgV3zIgEZcBWqUTqoX%2FxX3s4zZWBNccKgcB0lp2i%2B9olFaPRHTfFaC6qJjdrRfNAaNikaKhnB8F%2F%2FVFn97Vq682YiWjIkG6PE4ITGs6ZFDENO%2FW%2B55yL3zLjkz1ocx%2Fr4pxiLqqhwkouXcoV9VyxjCqWUk5R2loUEZ2SjgZJDkpqEN4gBrqlt136O6WvzfS2m65jpq8FflK0B9%2BDl4AxiORxXilVr0JuMeeVcvlyVb2KqlZQ5XLKKTh5gQQCCkExwJDiKEDFtZRfLh2BoMX4jlE%2Beb%2BQTR9N3dYmReeKrc4ZYY0Mae3XVX9o3rk3VPphejwEPwV1Ks4SISfM6a4N2RCWAGQGe0ysm3ja1G6ImPIr4UayKyKTIHYmPS3CTDKCTdiR%2Fjbvqe9wzVquWXX6GvPjXjRQMY%2F3ew%2F8k%2Ffc%2F0pwoD4kgeREMo1Xs5LiQl%2BHJOKjomZEMJqKq7JKiBMBK%2FgpDHQO5xkE7Yj7271f%2FSdX1lPt6mk2stJGhPKf%2B1Hy%2Fq9LT1Om3zKglCR6vRd%2FpFZcRKV1gJl25ZLREUCRvg4oh4rrKK9I%2FJhu3Kkbd8D3xPfgJ6E9pBKSGkRiwCQGJN4Hb1DSuWbDLiNHCiivkvJKqKCMCso5vxyF1VxSS8XVVFwzKv1qtGE7Iq439EvJNAQAl9RwQalu3Ucn1dUHMX1QAbxHZM0fe28%2BYcpmtFRw9hLWiJCW7pC8u1K3vO6Uf0X9shzdCYQIMp57SBCNaDFlXw8RvJRYL4Jy32lhLKPhRlS6w1jW95BKSm8bncxHAlb62Kup%2B%2F42dOfHuawuEIw%2F00UbpKcRSeeJ1EP%2F5G37GXRidDtyovxKhLPsPRF0e25HanB0ZSxBawoEjrOk2oFuM9A5KmlLDJTjH32Ffvk1946%2F5Mr6KQezJzItgy9JxLzHv5V68lsy2D3q5kVApI9u8574L%2Fe2j1BoZhzS4fvxddcxv3kvdR6DnxJjgEycgZiCN05p0Wdyo1xYjZxCzi2i3GLKKURuIeWVUn4p5RRTtICi%2BcEvcVI0Y1TsgkYwHTJDOjL6OdyYjkpqqaCSzDhblw8uQPJJqf89%2F80NuvIc2lazgrCG3EMjzvf8S7uk6PPOvRtxLAFHxs3SEqFIbuY8O%2Bsw%2FWCvxLqnaToG0sbhEeW%2B2WWvJAelt2WC9Dzj73kMrEK3%2FBlX1g%2B7cqe9UJmhfbP%2FhdRj%2F6YPPQ%2BjgdFqUEF1vhuZAgf2tkoyNloq05AT4akclUqsB%2F2dUGNaMBD8vY8LUejmP%2BG6dWc2AjIUETcNr3sP%2F7O%2F%2BxHR3nh9Hwg65b38UxRWhK59H5STfR7ylG8q1kupQad6rVp0HqKFFI4iFEEkj8K5xApOCMqB4yKUi0gOOWEoB%2ByS48INQYXhuOSGR8W2gjBoUOGUrvoekSN6isHxU%2FA90R78pCT60d1sulukp8W0H00nZI2yrTgfyddQ%2Byf%2BW4%2FpRcG%2BdG7p4twTVoazQEIP%2BhtapeiTzr1vol06fYx80k4viAbt6bPrxBGcTA32mFjnRP756diFbkBYkp3JJgAkFTPdzRMuQu35ux6U%2Fs7Qtb%2Br1l2VKXOTjLs2SSvjEbsoAzBN%2B%2F1t9%2Fgv%2F8z0No%2F3Z4GyTRW54WwfwRjpbUEyhkjucBxE%2B5RXipySzJfIJIMGlli39LXTeIlIYrT%2F%2BqMy0OFe%2FV5n%2FbUZN1Oy2BVOGgECIJ2NeseD3rPf89sOEVNa33W87UcGe7xHv0HJuHPVb2ZcqkmHfQp9etK62H1tpq%2FDdB4xqUFVuoQr6ilSi5wCKqjknEJE8hGOUiiKcG62FY5EIAWMDs9rH74HPyleEl5S%2FBS8OLykeHEE8jsD3RjokoEu6Ws3PSdMrJNUGCCkBiRoJz5ilAwoF8nDVP5h72079HKaBWw1WwhrxBQwr%2Bq6P5Z3%2FrFT%2Bvv8Qg4S%2FklheGMoWsDFVekq80kR%2FM1gF5KxUybsTcHAgjZww1y2OFvPhdIJx6av5VSkabQ%2B%2FHyy86iz%2BVZn0xtp2VZSavQMkZNal568bLyUadil9z%2Fj73xIN%2B%2BF8ce7vXQfQ5TUIBQZ8T2nfDupuMS6RPSoftPaV4UVXFgOUBZyFwqAiXWZgQ7kFIwvnytGH90m3Y3m4Atq802q%2FoKT2xGNscsy9c%2FDfyAth%2FSBZ7ydD%2BnDL0MnaUii4BQWc7wr%2Bfg3dPth99JfUysvBo8c9snGPEv0tCLWDe3LYI%2BOdfpHX0r7D25E5Vcgtxg5BRzNo0gBwjlwIwiF4UTYjYBdOC5AUIpIidYQP82%2F2hOdFBOQVAp%2BEqkE%2FIQk40j0m0QsyHFHot8k%2B6FTmSwKAzDllanSRWrZ%2BVy5yjS85u2876RpYEAh%2BCdQ9BHvrY%2F7a89%2BvtVsJ6wh2mLoZlN8l3dLu1v8x%2FxkNbr84SqDtDEibUekpznb%2BgbPM417pv%2F0qeuEJAeyEtgVgRM2h1%2BCn5iENJlNb0vqyW%2F5e3%2Bl6i9wll9MSzdzYQWUC6XGSb8SA60lNYiOBn1spz6%2B3TTsMi0HRHyQmkQ6MtFvGl%2BHn8qiLkdJT4t0NxGPTiwMQubtxyQVg9aTl16rkDm2Q2DolLxm%2BtpSz%2F4%2FdeAZVX%2BhWn4xLTmPS2qg3Ey925ivNVr8FHqazfHd%2BvgO07BTn3hdkgPpErmszl4ZfsJ%2F9Rem4TVn9ZVq7dW89DyKFqZzpmhMfFB70tMsfZ28ZGMWHd7STTck1g3lkhtVZcuofDHCOYgPyGCv6WuVzqPSFNNDaVkBrQilq2eC2KtSQX%2B5TP8IwPhiUmL00IyiIXc4Ew4DM1gRK0QKAhkiLq2hsiVcspiKa6ikhqL5%2FjPf83Y%2FOLLHlwAOdAcK%2FkbfeY9%2FHk1fV8HpiMi8%2F17MMjDEgF34b3d3fEg9vAmNBpQhBqFwHhVNsUP9QKfEeqZtzIOm06WL0yEDyWLGEiHeb3qaszPhJCjs4sIqFFWqkiVcXk8l1ZRXgnBuehF6CYn3o6%2FddDaazqPS0yy9bWagPV2fkY7%2BneLOiAsrkVOYXSs6gk7KcKP2TG2K0RTKpeLqtOaqTO4ZYaDL9LVNllEdjIAGiAsrUFipSpdx5Qoqrqa8YoRywQQReEkk%2BiXWbbqaTMcx6WmU3nbT3w7tQalMrE2msBAI0D5IcXEtldapqjVcsZQKKxHJTR9reknEuk1Pm2k7YNqPqOUXh970p5NIfaQD16nUPZ9PPf6fcCMgptwSzivhsmW8%2BDyuXI5IDpRLRkus0wx0ob9LBnsl3o%2FUIJIxk4whMSB%2BHMYf7rIBjDipG4peEZhJhRDORziPcwoot5hyi5FfyoUVyC%2BlSCFF8ymaP0K5UADydz6c%2FN5HJS3UlV6Avcj5kr75n71r9FBgxRLWqSPbAmbI5erAh51H3kD7GX76FGe4UFOyW%2F9ImxvTawtqfxJf4yR3l3kqPX6CyIcP44MdCuXACcNxhr9BDLQPPyVeEn4iaCKd8TezW6XGT9d2ZDmMaQmqsQaOP6KZzaSDoKaiqCMwGkaDHQpF4YbTdtbQCBgfvi9eEl4cYtJfnmXLtXFmnE7fofZhNNwohaJwQsOW3dCYJ2JwnMjbPuNc9muTnC0G2kQdDckf3%2BXvfAChSKZntYYboZwiKqhQdZu4fquqWkX5ZZRbhHAOjA8%2FJdqH9iEa2hc%2FhVQcYtIFhgC85PDOoVwoByoEN0ShMDgEVmAHjkuBRzl28qc1DgXE5vD25Pf%2FWje%2FDnYFQsAgIv9k3vAV7%2FqEuHQW%2BiLPXZdwpB8S6Ng%2FpVc1ouAv1GNv5VfzMGhARArOVDuby%2FRrPDrhKT%2FTFBaSAIByAhdSvARSg%2BPEU4Kt1QmlGX5KC1W5UHSmN0%2BUvvr0D8JkIzCkRUeUjvJApjwII8iRi%2BoQzjHNe6FcOG66KZyYERKdwydxzpLz1arLhoyUSZ6ks8G0HYZygiRNsBO0XJK%2BNultMSdex7YfUW6Zql5D1StV9UouW0YlNVRUObQ%2FnSlhDM9%2FGqPhJ5RTSPnlaBIhkCCOyLfkir%2F1rpmFbDV7CWvoNTHMEV39KXNrm1v0W%2FxsFbo1WETO%2FSieBQmgoXkWBCNOnrqS%2Fj%2BnR8fTReLTvxmM9%2BXMmcTO6RuBEa%2BSC6rcm%2F5UlS9O%2Feq%2F9b4nJTU41Lth%2BIqZGBOXLXWv%2BA0qXTT5kQUBYkzTXulqHFFokWHAgGeDQGRvs9%2FThD2Pem6USxZxaR0V13DZUi5bSiW1VFxFkXykBWF4vG3gpM1gZE316IMCydgDGdqigjIqrhQRBhII%2F6%2B56Mve9QMSPecpV3OOsIKj8iCztPCr3hsanKIPqkdXo9WffeM44yMhyNYDnZ8DIKN9y2ncFA3lFIWu%2FT3nkreAOFy5XO95Uu94wG%2FYIckY%2BSnRXuA6kRNCKMLVa0NX%2FIba%2BIaMS0Wn2tKI0deuj74iOpXprjTBhjSU72I803pAN%2B%2BBCIXzOK8MeUWUW8TFdVy6lEtqqKgKRZUUyQ%2FMTwpCAexMnoQ1FlrDeAJIOJdgUnB%2FIOd%2Fxr%2BxW%2FJ55tXZ5yFhDbmHBB2T8H95lxyRor9yHroMh0YrbFtYnKZtRaEc9%2FJfd678dRBDNOWXOhe92dlwndt%2BTBp26fZj0t8hfopCESqsUnXredmWtOphdq6abtmvj24fIW18igjfULTBJYQAQLTpPYGuY2IMKRehKLlhuGE4Ycot58JKLiin%2FFLKLaacAkQLEc2DGyIVSvMX80jlGhgNMeJ78BNIDCAeC9LiTF%2B7ObbdqMiPzXl%2F493UaYpmLVvNDcLKcJYB6HF%2FfYMUftp58Bbaoc6wtbbFgqcrKNc9%2F0732vfBDUEElEmDyCnkJZuwZJMaMoVOtqQki86pDC9p9j5t%2BlunplM5MuSkQlAhCk4SjCfxJAYFYqTjmEkX9BDAGdk%2FIhWiUA5COUEknjJRMDEaOgXtSaJfkjHAZLxIIyJEfI%2Bc9wn%2FTR2m5Oz0kpjnhDXC7TYH9aIPy9tOuMXvo19F4U1SLG1hMUFsCSB3wxvdGz9IuUXDyh9DqtMj41MjhWoFJ%2BUFngKm%2BYD3%2BuPwvWxlkccJBcgIC4yheMT9j%2FaUjQAQMyip2HB0b1QtIYYrCtPmIQkpl%2BQXWPcx77ZWUzHL2WouEdaIfc1vNUWfSN26zy39G76vAn3JKWuWWix4vjLirLwsdPOfUnHVOAbUhJGpqUgnal9vu8e0HR5ddn5m03%2FCUCaNSssa12Md81kDisB%2FBGv%2Fyruj2dQQtJ710WGec5NNQAQ%2FKe5%2Fpq5%2Bm%2F7Ng1STi5QGWcayyJau%2FBTXbQjd8hdUveJ029hM5tMRmX3PeDsfhE7NUEH1Kbd1GU7yGPoZXe%2BpwTlIPYvlH%2FPuOKhrGf6cWEE8F2dcENJi6Be9TW9J%2Fd6vsL4ASVjOssjKT%2FO5em341o%2Fwsi1B4dFMsJX0daR%2B9V%2Bm8yjYmRFpxjMcA3AeEi9j6Ue8t%2B7SS2dnBsP8IayAswIxzf265p3J9%2F6rXBMmzbOphsBiVrqCADvOxhvV2qvGd63OdF4aAEjFUw%2F9i3%2Fg2XFSGWYBNCgXiVew5CPe217Wy2jusBUAhQvePXcnoIAYOobII2Z1GyKXc0MOkn72jUktFiRtSV8ryFHVq4KMdgDT4xUGiVci3qP%2F4T39P%2FCTmH1EoEE5SO1G3cf8tz2hV9IsNP%2FmMWFlOMv4UC%2BbZQepdDO3lKNXW86yOMWciXWZo9ulr0OVL6W8kuFeh2fOVqmE%2F%2Fg3U4%2F9uyT6R3dCnCWeIEXhHUDNX%2Bq3PuyvmYtRlDlPWBjS%2FwPtNbW7UbOIepZTu0yhR4XFQrOxGH7SNO42x19j5XBxbVoaDJhin9QRUn9E6G5K3f8Pqae%2FLcn%2BWTj1DCgC7xgq%2FtJ%2F633%2BOjM3V8d8IKwRIQo5Zsq2YXEOpdZQmwNtrKllMdFkgUhPkzn8kmk5TKyoqIqcUCYVM0hrktF%2FPpKnJG3cB1q5XtLsfDj5y6%2F5rz0APzELPUEDCsM%2FgbJP%2BG%2F%2Bmb%2FRzNlQ77wiLAAE0yH5z8qSJNQGbi9AXFs7y2IiMIsXN837zJFt5vguJBMUzScnBOVmtBkyP6CTf0ME7Uusyxx43nvkX72nv2uadgdfOgvZKgS%2Fg4o%2B4d%2F5fX%2BzzNmjNsxaPawz3TrBUYr%2Fhnr5j50nVqLJhxLY40OLieeL0QBRXimX1KqlW3nxJq5cTjlFFM5FKJIWLw2EFb2UpBIS75OeE%2BbYbv%2FIy6Z5j%2FS1Be1%2FZmEIWwAF04v8T%2Bnbv%2BldKiPkGixhzao5SC78m509H1KPXEKHMyEtm6plMdGUAYwPMXAj5IYpUsgli7moAnkl5EagQoDAS8hgr%2Bnvkq5G09%2BCVEICXT3lZK0oebbZiiG9yP%2B8ufnfUleatMTEHIYzL2df0GzXg7rX39Ag%2BR9yHruTdrlImakVoVosHGT0AkEwWhIDEu833Scy%2FuDIP5ThEj9iKAWomRUFO31PEAoYQO5X9PX%2F7F%2BOiXsHzSHMtxjWyD0zmGjNUvyi1IVJVlN7FEljQ1oWk252zOmfcacVZf6VZjUDMNCH3L81b%2Fh7%2FxoRh%2BZFWvU8JqxhW79f8l4wS5IUXs2txRi0WVoW8550GdKP3H801%2Fytd70vLmZNny5LWNlwlkkitM0sPoHiFdxWgz49WXtSC4u5zFboR%2B4%2F6yu%2F7F%2FvSYjmC1stFMIKtEk1%2BHWp3o66eupcTp3GcpbFPGWrQUT%2B2Vz5Jf9GXyI8j9hq4RAWMi0t0GTKfmXq61RsLTUHzcQsZ1nMG7YiIIHwv5orvuzdmJIIz6nCZktY4%2B4%2Fphf5D5nVjsIFdDQEbYulLebL3JYUwv9orvyCf2NCcmZhky5LWKfxXolhkgg9plc1U%2BFFfLQQCctZFnN9VhMEcP5BX%2FFZ%2FyZPcuaZJzgEXoBv14AImiHf9q5%2Bp%2FfevaiLwhPYBC2LuesJCpP6ur7qM%2F6btOTyiE721sKaHyABGH6DqXocy1dw90pqFcAWS1vMRdvKIfqqufKz3ps8yZ2XnqAlrPTLdshvl%2BLHZGUOe5uoyYVvs7Qs5hRbGYfoy%2Baqz3o3eZJH89QTtIQ17B4ydL9EnzDLuyiyhZsLbWapxRxhK4Y4RF8yV33eu8kz%2BQtBInyhE9aQUe3BfcksOUYl67m9En0GZPX%2FLGbxpAUDiuhL5urPezelTP48qBO0hDUFBIpHe0z1flTVcN8ydBLEhrQsZu0W6xB%2F2Vz5Re%2BmpMmjBXNkZAnrZNo6Ysp2mLooJddSawi%2B5SyLWchWLtGXzVVf8G5MmHxeSAfclrDGQZsUvCCLk%2BRsoLY8JKxmqcXs8QQJcIm%2BYq78nHdz0uTTAkvHsYQ1vp0Vk%2BhLelEv5a3i9jIMaBAsbVmca7YC4BJ9zVx%2Bt3eLt%2FDYyhLWhGCIB%2Fc1U3MCpYu5azG6DcjqLFucQ08QAIP%2FXi77lHerb%2FJ4vmcwWMKaaqQAGrzXVO6W6hIeWEkdwbGx5SyLc%2BIJCtS%2FyKV3pW7zJX8e57JbwjpTnJCSJ2RpPnkbqNWBZwUeLM4%2BW%2FlwviEXf8q7LSn58zuX3RLWmYIgg5L3tKkXdjdQU54tlrY462z1H3LRx71bU6ZgIbOVJaxsKSsQeHhW17chfxM3lSBms%2BEtzg5bpeB%2Bw1x6l39L0hTwwmYrS1jZTx0K8kh3mCXbqWo9t9ai16TtLwuLmWOr0DfMpZ%2F2bo1LwfxT47OENbN2FgEMc9xUPmKWreSueuoM5pXlLIuZ8QTdfzOX3uW9KSl5tOBtK0tYpzmTFPweKX5MVpVwYj01udA2G95iutlKfIT%2B2Vz2ae%2BWlORZT9AS1hm5hwwdMzlPmNUJDp1Px%2FOQ8KHshLKYFrZiiIH7d%2Bbqz3pvSkmO9QQtYU0DZxEZD%2BpZvXwflV7AjRXo96Cse2hxxnuhCDlfNdd9PnWjh6j1BC1hTReIIAzZZ%2BpekNp13LmEOgSwWVoWZ8BWxlDoK%2Fq6L3o3eIguzFx2S1gzyFnB6WGTlD0nS8s5sY6aFYzNeLA4DbZyoJOIfEHf8FX%2FDZ5EybKVJayZ4i2YDil4TpZq4k3UFEXKZpZaZA8DcqDjlPN5fePf%2B1elJEoLQDvUEta5dQ9Nv0SflyWNyNvCLSWIadtZ2iIrtmIXOkZ5n9U3%2FYt%2FRUoiZBs4WcI6K5wFT9ydpvYIytZwZy26DJQtlrY4tSfowu9D%2Fmf1zf%2FmXZ5CyLKVJayz7B6qfaZir1RXqf4VaIUNw1tM7AmG4Peg4DPmln%2F3LvUsW1nCOheEBYCOS8mrUhdhbwO1KGgbhrcYy1YudBcK79a3%2Fqd3qQ%2FHjoklrHNJW%2B2S%2F6xZ0k%2FOhaopiqTNhrcY4QnChWmjorv1bd%2FyLrVzwxLWrOCsOCIvyZJeydvIzUUYsHaWRcBWDswJlHxW3%2Fpt79IgM8aeCVrCmg2cJRruNrO4EWUrqL2GeqzO8oL3BOHAHEPF5%2FSt3%2FEuFgA238oS1uyhrGDz3GNqdqC2RnXXo2vI%2FrJYmLbVQVR92r%2Fte%2F75ArG2lSWsWchZIMgJKX3aLCvmwdXU7sK36Q4LEA5kD2ru9m%2F%2Fib%2BFLFtZwprNYJheyf%2BVLI%2BQWU1tuTYMv7BsK3IgO6Xub%2FSdv%2FQ3EgwsW1nCmuVTVsEkJPKUXh6j6FpuLrY6ywsDBuTCbMOSj%2Bs7H%2FHXEYzYqIAlrDnBWQyjoV42Sw5R6Vpur0WvbSs939kKLuQ5LPsL7y3P6tWcZisLS1hzhLMCejpoap%2BSRfWqeyU6DGCFtOYrW0VgHpPVH%2FbftkPXE7QdE0tYc3TcdbuUPGHqKzixnk7YbPj5tzMJKErmF1j%2FJ%2F5bD%2Bg6K3NsCWtuT2gF3S%2F5T5iVIN7Cx3OR9KzO8jx5uQCQA%2F1D2fwB%2Fy3NukZZmWNLWPPCPTRJhJ6RZQ1ctIVPlGMgZTlr7rMVQcKE78iFf5q6s8tUkGUrS1jzBel2hzt17TbUrKe2JdTlg21Ia47CgBiiiL9lLvtL77ZuKbHCoZaw5h1pAQQ0mPKXsGSRGliFFgA2S2uOuvmA%2Bw256i7vpm5TwDbZyhLW%2FDW10CqFL%2BilEaU3c4MLY3WW5xZbOfBTFPknufbzqTf2SD4Blq0sYc1zU6sbOc%2BbpT0UvYAbc2y7wznjCbILfxDRvzU3fs27tk9yCWLzrSxhLQjOiiP0ollyCEUXcVMJBmxIa%2FazVQheL3K%2FZG75p9SVA4iwFQ61hLWgOMuA95i6vVK5VrXXoFusKM0s9gTD8NtQ8Bl9%2B396l8cRsiXNlrAWImcxcEiqdkpdNfctp45gGdh1MMtsKwpBN6Dkbn3H%2F3iXpKAsW1nCWrBbNxhyQkpeksVhSq2h9hC05azZxFZwIYdR8Qn%2F9u%2F7FxqQbSFhCctylumS%2FGfNshTzBmrLQ8Ju4LMEDOxGzV%2F5t9%2BrtwZGsWUrS1iWs4hhEoi8qJf2I7qK24sxYMNZs8Bnpxdl6Z%2Fo25%2FyN5JlKktYFiM5i2A0nFfMokaULOXOWvSa9LKxOAdmL8DPyoq%2F8O94Ra%2BxRYKWsCzG2dGDaO4%2BU7VbaipU3wp0Bpk%2Bdq2cdcLiJ2TNx7w7XjP1Cr62b8ASlsUEnJXWhn%2FGLM3j5HpqCUHbCp6zZlgRxEDdb877S%2F%2F2vWYxwbe2lSUsi0nAMH2S%2F6SpB6tN1JyDuA%2BHbRhlJmFADGioH8uFH%2FfvOGoqGL49%2FbCEZZHNVk8Mk0LoWV3fzgWbqbEC%2FQkotkMzY2zlwHhwvm2uvNu7pUmKlbWtLGFZTJGzRINf1Yt3SO061bKCOpJw7BqaCbYKw0%2FB%2Bbp54xe9m7okny1bWcKyOA3OAkCQY1L%2BkNTXc%2B8GavbBxmaWTh80KAJ%2FANG7zK3%2F4F03KBGyMseWsCzO7P2ZHil8xKwsZH8zNTjQPpQNaU0LW0Xht6Lgz%2FWb%2F9u%2F3BPHSvFZwrKYFvfQDEr0V2ZFnMMX09F8JJM2pHXGnmAOvKOofJ%2F%2F1l%2Fo8yHKiltZwrKYNs4iIAXnRb10P8ou4OMVVhv%2BzNgqCu91LHq%2F%2F%2Fan%2FPUEtvaqJSyLmQC%2FbmqfR%2B0mbqtDtwZZIa0pUj8ARKBfwoo%2F8t%2F%2BvL%2FSKltZwrKYwfXGkBOm4gVZvEgNLEcrw4jNLJ2KoRqCfkw2%2Fpn%2Flu16iVUNtYRlMeOrjiGtUvSCWRohvY5awvDt0WF2XA%2BG%2FEzO%2F5j35tdNjWUrS1gWZ23tmW7Je8EsibG7Dq0FlLCcNSlb%2BVD%2FTy6%2By7vtiKmwXZotYVmcZe%2FGxBF5wSxupfy13FmKgcBesKtwXLaKIfINc8UX%2FJubTTFbAQZLWBZnHcQwBs4uU3McJUupp4Z6GFbfYewCkC7kf81c%2FXfe9T2SxzCWrSxhWZwrO0sI6oCp2ouqch6oR6ciY3WWR9pWTSj5or7u3%2FxrExK1qaGWsCzOsZ0FgCGNUrJd6lz21lBbGL4VpQnY6jAqv%2BC%2F8b%2F9ywxcy1aWsCxmz%2BIMtOGXeswbqdVqwzNkFxZ%2F1r%2Fl%2B%2F5WgG23G0tYFrPOPUwi8oJZ2k1567mlFAN64dlZQQyPIM9hxV3%2B7ff7Gwhi2coSlsXs9A%2BNgfOqqTuCitXcugjdHhQWTBw%2BCN4p4H7Z%2BEn%2Fjuf1coIWexBhCcti1lIWQQA6YCpflCWLVNd6tHoLw84SgEAK9F254OPeHftMTSbZyrKVJSyL2WxmAQRpleKHzKp8TlxKx31gfofhA00LRerrctUnvdvbTYlVtrKEZTHH3MO45Dxk1oDV5XxoHgtpabALX1PkM%2FrGz3s3JyXHspUlLIu5R1kMY6B%2BpVe1cPGldLgYsSSceSakpcFRpHpQ8Al9x997V8OmL1jCspi7jlLQtfgVvXg76raqxsXUkwJjvsR1NDgfiWOo%2BKj%2F9m%2F7F9n0BUtYFnPfNQQIctRUPizLV1DnKuqYB0JaAhhQISW3YcmH%2FHf%2Bwl8%2F8nktLGFZzPV5YLqk8HFZXq4Sa9DqQs%2FdLC0BCSgX%2FoNY%2BwHv117S9WRzFyxhWcwz91DB9Evec3oZMa2j5jwk5iJnBSqGDvADOf8PvbcdMzVsg1aWsCzmJWcRJIbIy2ZxF%2BeuptZSxPSc8g0D2k0i%2FB257KOp2zqlzIbYLWFZzGcQJAl3h6k9iJJ66qqlnsDDmv2L3oAc6G7kf8Nc8zn%2FjT1SYG0rS1gWC4KzDPigVO6RykU8sJg6FWa7KI0ALkwTiv9O3%2FAv%2FtW9kmOVrSxhWSwUyiKAQI1StkuqizhZT%2B2RWawNH7DVHlR%2FTt%2F8Xf%2FimIRtaqglLIsFB4a0SuEOqSXCamrNRWq2heGDwz8GvSDLPqVvuVdv9sWxyVaWsCwWIgQgSI%2FkvmwWdVJ4PbcVIz57wvABWxmox2X1x%2F1bntFrOfN7C0tYFgvWzjIJhLfJohNSeJ5qK0P%2FbLBfgvQFD%2B4vZMunvDe9ZpbZxlyWsCws0jJSBLVHavejYjV31KJLQOcwF1NAChJD%2BLty%2BWe9mw6ZKoaxbGUJy8JipKklh03Fdlm8SPWsRqt%2FjqoODSgE04XcvzPXf927vk0KbGMuS1gWFuPYNQzTIsVPmhV5HL%2BIGvVZJywDCkMfl5K%2FNLd9y798UCL2QNASloXFKdxD0y85D5k1MeY30BFAnzXxPwOKwNuHuj%2Fw33a%2Fv9VY9QVLWBYWk4EIhuA8o1c3U8GV6kgu4h6cGRX%2Fy9Qzp57D6t%2F33vWiXqVgYA8ELWFZWGTDWYAomO16xR5UXsDHq9GTgpohUyewoQqQ%2BKlc8AHvXftMjYKvrWFlCcvCInvOEhCRf8BUPyfLVnL7SurwZiAMb0AKJgr993Ltn6fe1iKFNsRuCcvC4jRpi6GbpeQhrCjk2HnUSjAyTSGtgJXC8OOU%2B2Fzy5e8W%2BIStkErS1iWsCzOyF8LhLQeN8sjbDZSS%2FSMK3iCiJULrSCvYtmf%2B2%2F%2Bnn8JRFm2srCEZTENnMUwKUSeN0vjHFlLLSUYOL12hwIApKCj0CdQ%2Bm1z6ce9257XKyhzITvaCxyOHQKLaXHfCBKT6L94V7ao%2FA87j2xCowbpjJYWTXygN5Q0zxAF40DaUPigWfMjc%2F6jemVKwrBZ7BaWsCym284CQZLi%2FMDfeliK%2FkA9cwvvykccgAZp8FCTHgybSxKQVKC35UG1oOwRs%2Bp%2Bs%2B5JvaJb8gliJUMtLGFZzBxnQYNf0CuOm7JfOavu4B2b6FgJkjlIOjAGNMRYQd5WEqEBhPsQPizVj5sVz5n63aa6QwoACdjNspXFSBDef68dBYvpnlUQMJOuRM9KdeJ6bliHE4XUmwMvRAaAD4qLGpScE6jYhartpuqYLm9HXlIigMlQlYWFJSyLszSxghM9BiQEPwzP4XgFxfJIC5AEd0gkrnN9uEk4GirQtiIYjLDCLCysS2hxdtzDINauBUjBScGFyelG6Xh%2BpBA0Bf%2FLOoAWlrAszhFnpQmIgk7ME1tjYq0qC0tYFrOHuWzjZYtpAdshsLCwsIRlYWFhYQnLwsLCEpaFhYWFJSwLCwsLS1gWFhaWsCwsLCwsYVlYWFhYwrKwsLCEZWFhYWEJy8LCwsISloWFhSUsCwsLC0tYFhYWFpawLCwsLGFZWFhYWMKysLCwsIRlYWFhCcvCwsLCEpaFhYWFJSwLCwtLWBYWFhaWsCwsLCwsYVlYWFjCsrCwsLCEZWFhYWEJy8LCwhKWhYWFhSUsCwsLS1gWFhYWlrAsLCwsLGFZWFhYwrKwsLCwhGVhYWFhCcvCwsISloWFhYUlLAsLC4szwf8HahCyiN8mX9AAAAAASUVORK5CYII%3D%22%2F%3E%3C%2Fsvg%3E" alt="Moov Money"></span>';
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
