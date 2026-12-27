import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const billing = await readFile(new URL('../js/hesed-cloud-billing.js', import.meta.url), 'utf8');
const draftFunction = await readFile(new URL('../supabase/functions/hesed-store-order-draft/index.ts', import.meta.url), 'utf8');

test('la boutique présente les 14 offres et les relie au catalogue Supabase', () => {
  assert.match(billing, /Boutique Hesed/);
  assert.match(billing, /hesedCloudShopPanel/);
  assert.match(billing, /aria-expanded/);
  assert.match(billing, /data-hc-title/);
  assert.equal([...billing.matchAll(/data-hc-code=/g)].length, 14);
  assert.match(billing, /hesed_store_offers/);
  assert.match(billing, /is_active=eq\.true/);
  assert.match(billing, /validation_status=eq\.validated/);
  assert.match(billing, /offer_snapshot->>code=eq/);
});

test('les prix restent non publiés tant que les offres ne sont pas validées', () => {
  assert.match(billing, /Prix à confirmer/);
  assert.match(billing, /À confirmer/);
  assert.match(billing, /amount === null \|\| amount === undefined/);
  assert.match(billing, /tarifs et conditions ne deviennent applicables qu’après validation/);
});

test('le détail du forfait utilise une fenêtre premium centrée et responsive', () => {
  assert.match(billing, /id="hesedCloudOfferDialog"/);
  assert.match(billing, /showModal\(\)/);
  assert.match(billing, /position:fixed;inset:0;margin:auto/);
  assert.match(billing, /hc-modal-hero/);
  assert.match(billing, /hc-modal-benefits/);
  assert.match(billing, /hc-dialog::backdrop/);
  assert.match(billing, /prefers-reduced-motion/);
});

test('la fenêtre explique la contribution à la maintenance de Hesed', () => {
  assert.match(billing, /Votre soutien fait grandir Hesed/);
  assert.match(billing, /hébergement/);
  assert.match(billing, /stockage des documents/);
  assert.match(billing, /sécurité/);
  assert.match(billing, /maintenance technique/);
  assert.match(billing, /continuité du service/);
});

test('la demande boutique crée uniquement un brouillon et ne démarre aucune transaction', () => {
  assert.match(billing, /Demande d’offre/);
  assert.match(billing, /Enregistrer ma demande/);
  assert.match(billing, /functions\/v1\/hesed-store-order-draft/);
  assert.match(billing, /Idempotency-Key/);
  assert.match(billing, /Aucun droit n’est activé tant que le paiement n’est pas confirmé/);
  assert.doesNotMatch(billing, /functions\/v1\/hesed-cloud-checkout/);
  assert.doesNotMatch(billing, /function startCheckout\(/);
  assert.doesNotMatch(billing, /window\.location\.assign\(checkoutUrl/);
});

test('le endpoint de brouillon authentifie le compte et ne crée aucune transaction', () => {
  assert.match(draftFunction, /auth\/v1\/user/);
  assert.match(draftFunction, /SUPABASE_SERVICE_ROLE_KEY/);
  assert.match(draftFunction, /Idempotency-Key/);
  assert.match(draftFunction, /status: "draft"/);
  assert.match(draftFunction, /validation_status === "rejected"/);
  assert.doesNotMatch(draftFunction, /saspay/i);
  assert.doesNotMatch(draftFunction, /checkout-sessions/i);
  assert.doesNotMatch(draftFunction, /hesed_payment_transactions/i);
});

test('le profil affiche les droits actifs remontés par Supabase', () => {
  assert.match(billing, /hesed_user_entitlements/);
  assert.match(billing, /hesedCloudEntitlements/);
  assert.match(billing, /Droits supplémentaires actifs/);
  assert.match(billing, /download_credits/);
});

test('les forfaits restent accessibles au clic et fermables au clavier ou à la souris', () => {
  assert.match(billing, /data-hc-detail=/);
  assert.match(billing, /hcDialogPrice/);
  assert.match(billing, /hcDialogDetail/);
  assert.match(billing, /data-hc-close/);
});


test('le profil affiche un indicateur de crédits séparé et se rafraîchit après un téléchargement', () => {
  assert.match(billing, /class="hc-downloads"/);
  assert.match(billing, /id="hesedDownloadBalance"/);
  assert.match(billing, /id="hesedDownloadTotal"/);
  assert.match(billing, /id="hesedDownloadProgress"/);
  assert.match(billing, /hesed:quota-updated/);
  assert.match(billing, /Crédits de téléchargement/);
});


test('le profil distingue un abonnement de stockage en attente d’un forfait actif', () => {
  assert.match(billing, /status=in\.\(active,pending,grace_period,suspended\)/);
  assert.match(billing, /Activation en attente/);
  assert.match(billing, /activation après confirmation du paiement/);
});


test('le plafond de stockage affiché suit le plus grand droit actif, comme le contrôle serveur', () => {
  assert.match(billing, /sum\.storage = Math\.max\(sum\.storage, quantity\)/);
});


test('le paiement boutique utilise une interface Softpay Hesed avec réseaux dynamiques', async () => {
  const softpay = await readFile(new URL('../supabase/functions/hesed-store-softpay/index.ts', import.meta.url), 'utf8');
  assert.match(billing, /id="hcSoftpayForm"/);
  assert.match(billing, /hcSoftpayNetwork/);
  assert.match(billing, /hcSoftpayPhone/);
  assert.match(billing, /hcSoftpayFeeSummary/);
  assert.match(billing, /functions\/v1\/hesed-store-softpay/);
  assert.match(billing, /pollSoftpayPayment/);
  assert.match(softpay, /\/payments\/softpay\//);
  assert.match(softpay, /\/pricing\/my-rates\//);
  assert.match(softpay, /moov_bf/);
  assert.match(softpay, /orange_bf/);
  assert.match(softpay, /otp_required/);
  assert.match(softpay, /Idempotency-Key/);
});

test('la confirmation Softpay est vérifiée côté serveur avant activation', async () => {
  const status = await readFile(new URL('../supabase/functions/hesed-store-payment-status/index.ts', import.meta.url), 'utf8');
  const webhook = await readFile(new URL('../supabase/functions/hesed-cloud-saspay-webhook/index.ts', import.meta.url), 'utf8');
  assert.match(status, /provider_payload\?\.mode === "softpay"/);
  assert.match(status, /\/payments\/.*\/verify\//);
  assert.match(status, /hesed_apply_store_payment/);
  assert.match(webhook, /provider_payload\?\.mode==="softpay"/);
  assert.match(webhook, /\/payments\/.*\/verify\//);
});

test('le paiement affiche les réseaux, un USSD copiable et le montant exact du forfait', () => {
  assert.match(billing, /hcSoftpayNetworkOptions/);
  assert.match(billing, /hc-network-logo orange/);
  assert.match(billing, /hc-network-logo moov/);
  assert.match(billing, /hcSoftpayUssdCode/);
  assert.match(billing, /method\.code==='orange_bf'/);
  assert.match(billing, /codeCard\.hidden=!command/);
  assert.match(billing, /Copier le code USSD/);
  assert.match(billing, /copySoftpayUssd/);
  assert.match(billing, /expandedInstruction=instruction\.split\('\{amount\}'\)\.join\(/);
  assert.match(billing, /expandedInstruction\.match\(\/\\\*[0-9*]+#\//);
  assert.match(billing, /site-logo-1797084437124-5cxx8j\.png/);
  assert.match(billing, /apollo\.orange\.bf\/assets\/images\/logo-orange\.jpg/);
  assert.match(billing, /yenga\.app\/_next\/static\/media\/moov-money/);
});

test('une commande déjà payée reste visible et ne propose plus un second paiement', () => {
  assert.match(billing, /status=in\.\(draft,pending,failed,cancelled,fulfilled\)/);
  assert.match(billing, /fulfilled\?'Offre activée'/);
  assert.match(billing, /pay\.disabled=fulfilled\|\|pending/);
  assert.match(billing, /fulfilled\|\|closed/);
});

test('la validation Softpay est verrouillée dans le navigateur et conserve une clé par commande', () => {
  assert.match(billing, /if\(!card\|\|softpaySubmitting\)return/);
  assert.match(billing, /softpayIdempotencyKeys\.get\(orderId\)/);
  assert.match(billing, /softpayIdempotencyKeys\.set\(orderId,idempotency\)/);
  assert.match(billing, /button\.disabled=true;button\.textContent='Paiement en cours…'/);
});

test('la fonction de statut conserve la réponse HTTP et le JSON pour valider le paiement sans erreur', async () => {
  const status = await readFile(new URL('../supabase/functions/hesed-store-payment-status/index.ts', import.meta.url), 'utf8');
  assert.match(status, /return \{ response, data, text \}/);
  assert.match(status, /Array\.isArray\(rows\.data\)/);
  assert.match(status, /referenceSaved\.response\.ok/);
  assert.match(status, /applied\.response\.ok/);
  assert.match(status, /applied: applied\.data/);
});

test('une commande Softpay en attente reprend sa vérification après retour ou rechargement', () => {
  assert.match(billing, /resumePendingStorePayment/);
  assert.match(billing, /payment_transaction_id=not\.is\.null/);
  assert.match(billing, /if\(pending&&existing\.payment_transaction_id\)pollSoftpayPayment/);
  assert.match(billing, /resumePendingStorePayment\(\);/);
  assert.match(billing, /Hesed reprendra automatiquement le contrôle/);
});
