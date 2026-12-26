(function () {
  'use strict';

  const PLAN_CODE = 'cloud-4g-monthly';
  const BASE_QUOTA = 1000000000;
  const SUPABASE_URL = String(window.HES_SUPABASE_URL || '').replace(/\/+$/, '');
  const ANON_KEY = window.HES_SUPABASE_ANON_KEY || '';
  let card = null;
  let refreshTimer = null;
  let busy = false;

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
      @media(max-width:520px){#hesedCloudBillingCard{padding:15px}#hesedCloudBillingCard .hc-plan{align-items:flex-start}#hesedCloudBillingCard .hc-status{max-width:42%}}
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
      </div>
      <div class="hc-plan">
        <div>
          <span class="hc-plan-name">Hesed Cloud · 4 Gio</span>
          <span class="hc-plan-detail">Quota de stockage personnel étendu · renouvellement mensuel</span>
        </div>
        <div class="hc-price">102 FCFA<small>par mois · tarif enregistré</small></div>
      </div>
      <div class="hc-actions">
        <button class="hc-button primary" id="hesedCloudCheckout" type="button">Lancer le test Sandbox</button>
        <button class="hc-button" id="hesedCloudRefresh" type="button">Actualiser</button>
      </div>
      <p class="hc-message" id="hesedCloudMessage" role="status" aria-live="polite">Les paiements sont désactivés tant que les secrets Sandbox ne sont pas installés.</p>
      <div class="hc-sandbox">Environnement de test : aucune facturation réelle n'est effectuée. L'activation du paiement réel nécessitera une configuration distincte par le titulaire adulte du compte marchand.</div>
    `;
    anchor.insertAdjacentElement('afterend', section);
    card = section;
    section.querySelector('#hesedCloudRefresh')?.addEventListener('click', () => refresh(true));
    section.querySelector('#hesedCloudCheckout')?.addEventListener('click', startCheckout);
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

  async function refresh(showErrors) {
    if (!card) createCard();
    if (!card || !SUPABASE_URL) return;
    const active = currentSession();
    const button = card.querySelector('#hesedCloudRefresh');
    if (!active || !active.id || !active.access_token) {
      card.querySelector('#hesedCloudStatus').textContent = 'Connexion requise';
      card.querySelector('#hesedCloudUsage').textContent = 'Connectez-vous';
      card.querySelector('#hesedCloudQuota').textContent = 'Votre quota apparaîtra ici après connexion.';
      card.querySelector('#hesedCloudCheckout').disabled = true;
      return;
    }
    if (button) button.disabled = true;
    try {
      const [usage, subscription] = await Promise.all([readUsage(active), readSubscription(active)]);
      const used = Number(usage.bytes_used) || 0;
      const limit = Number(usage.storage_limit_bytes) || BASE_QUOTA;
      const count = Number(usage.documents_count) || 0;
      const percent = limit > 0 ? Math.min(100, used / limit * 100) : 0;
      card.querySelector('#hesedCloudUsage').textContent = formatBytes(used) + ' / ' + formatBytes(limit);
      card.querySelector('#hesedCloudQuota').textContent = 'Quota actuel : ' + formatBytes(limit);
      card.querySelector('#hesedCloudDocs').textContent = count + (count > 1 ? ' documents' : ' document');
      card.querySelector('#hesedCloudProgress').style.width = percent.toFixed(1) + '%';
      card.querySelector('#hesedCloudTrack').setAttribute('aria-valuenow', String(Math.round(percent)));
      const isActive = subscription && subscription.status === 'active' && subscription.current_period_end && Date.parse(subscription.current_period_end) > Date.now();
      const status = card.querySelector('#hesedCloudStatus');
      status.textContent = isActive ? 'Forfait actif' : 'Quota de base';
      if (isActive) {
        card.querySelector('#hesedCloudQuota').textContent = 'Hesed Cloud actif jusqu’au ' + new Date(subscription.current_period_end).toLocaleDateString('fr-FR');
        card.querySelector('#hesedCloudCheckout').textContent = 'Renouveler le test Sandbox';
      } else {
        card.querySelector('#hesedCloudCheckout').textContent = 'Lancer le test Sandbox';
      }
      card.querySelector('#hesedCloudCheckout').disabled = false;
      if (showErrors) setMessage('Informations de stockage actualisées.', 'success');
    } catch (error) {
      console.warn('[Hesed Cloud] actualisation impossible', error);
      if (showErrors) setMessage('Impossible de charger le quota. Réessayez dans un instant.', 'error');
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function verifyPayment(paymentId, silent) {
    const active = currentSession();
    if (!active || !active.access_token) {
      setMessage('Reconnectez-vous pour vérifier ce paiement.', 'error');
      return null;
    }
    if (!silent) setMessage('Vérification du paiement auprès de SasPay…');
    const response = await fetch(SUPABASE_URL + '/functions/v1/hesed-cloud-payment-status', {
      method: 'POST',
      headers: { ...authHeaders(), 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ payment_id: paymentId }),
      cache: 'no-store'
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.ok) throw new Error(data.error || 'Vérification indisponible.');
    if (data.status === 'succeeded') {
      setMessage('Paiement de test confirmé. Votre quota a été actualisé.', 'success');
      await refresh(false);
    } else if (data.status === 'pending') {
      setMessage('Paiement en attente de confirmation. Utilisez Actualiser dans quelques instants.');
    } else {
      setMessage('État du paiement : ' + data.status + '.', data.status === 'failed' ? 'error' : '');
    }
    return data;
  }

  async function startCheckout() {
    const active = currentSession();
    const button = card?.querySelector('#hesedCloudCheckout');
    if (!active || !active.access_token || busy) {
      setMessage('Connectez-vous avant de lancer le test.', 'error');
      return;
    }
    busy = true;
    if (button) button.disabled = true;
    setMessage('Préparation de la session Sandbox…');
    try {
      const response = await fetch(SUPABASE_URL + '/functions/v1/hesed-cloud-checkout', {
        method: 'POST',
        headers: {
          ...authHeaders(),
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'Idempotency-Key': crypto.randomUUID()
        },
        body: JSON.stringify({ plan_code: PLAN_CODE }),
        cache: 'no-store'
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok || !data.checkout_url) {
        throw new Error(data.error || 'Le paiement Sandbox n’est pas prêt.');
      }
      setMessage('La session est prête. Ouverture de la page de test…', 'success');
      window.location.assign(data.checkout_url);
    } catch (error) {
      const message = String(error?.message || error);
      if (/payment n'est pas encore configuré|secrets|configuration/i.test(message)) {
        setMessage('Le parcours est installé. Il manque les secrets Sandbox côté Supabase.', 'error');
      } else {
        setMessage(message, 'error');
      }
    } finally {
      busy = false;
      if (button) button.disabled = false;
    }
  }

  function handleReturn() {
    const params = new URLSearchParams(window.location.search);
    if (params.get('hesed_cloud_return') !== '1') return;
    const paymentId = params.get('payment_id');
    if (!paymentId) {
      setMessage('Retour du prestataire reçu. Ouvrez Actualiser pour vérifier le paiement.');
      return;
    }
    let attempts = 0;
    const poll = async function () {
      attempts += 1;
      try {
        const result = await verifyPayment(paymentId, attempts > 1);
        if (result?.status === 'succeeded' || ['failed', 'cancelled', 'expired'].includes(result?.status) || attempts >= 12) return;
      } catch (error) {
        if (attempts >= 3) setMessage(String(error?.message || error), 'error');
        if (attempts >= 12) return;
      }
      window.setTimeout(poll, 5000);
    };
    window.setTimeout(poll, 1200);
  }

  function init() {
    createCard();
    refresh(false);
    handleReturn();
    if (refreshTimer) window.clearInterval(refreshTimer);
    refreshTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') refresh(false);
    }, 30000);
  }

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
