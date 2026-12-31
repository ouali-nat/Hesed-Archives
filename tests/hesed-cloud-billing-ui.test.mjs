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


const cancelFunction = await readFile(new URL('../supabase/functions/hesed-store-order-cancel/index.ts', import.meta.url), 'utf8');

test('la boutique permet d’annuler une demande en brouillon', () => {
  assert.match(billing, /id="hcCancelOrder"/);
  assert.match(billing, /functions\/v1\/hesed-store-order-cancel/);
  assert.match(billing, /Annuler cette demande/);
  assert.match(billing, /Créer une nouvelle demande/);
});

test('l’annulation est authentifiée, limitée au propriétaire et aux brouillons sans paiement', () => {
  assert.match(cancelFunction, /auth\/v1\/user/);
  assert.match(cancelFunction, /user_id=eq\./);
  assert.match(cancelFunction, /status=eq\.draft/);
  assert.match(cancelFunction, /payment_transaction_id=is\.null/);
  assert.match(cancelFunction, /status: "cancelled"/);
  assert.match(billing, /ORDER_NOT_CANCELLABLE/);
});

const softpay = await readFile(new URL('../supabase/functions/hesed-store-softpay/index.ts', import.meta.url), 'utf8');
const paymentStatus = await readFile(new URL('../supabase/functions/hesed-store-payment-status/index.ts', import.meta.url), 'utf8');

test('la boutique expose le formulaire SoftPay intégré avec les réseaux BF et leurs champs requis', () => {
  assert.match(billing, /id="hcSoftpay"/);
  assert.match(billing, /id="hcPayPhone"/);
  assert.match(billing, /id="hcMethodOrange"/);
  assert.match(billing, /id="hcMethodMoov"/);
  assert.match(billing, /id="hcPayOtp"/);
  assert.match(billing, /functions\/v1\/hesed-store-softpay/);
  assert.doesNotMatch(billing, /window\.location\.assign\(checkout/);
});

test('SoftPay serveur vérifie propriétaire, offre, numéro BF, réseau, idempotence et ne renvoie pas de checkout', () => {
  assert.match(softpay, /auth\/v1\/user/);
  assert.match(softpay, /SUPABASE_SERVICE_ROLE_KEY/);
  assert.match(softpay, /payments\/softpay\//);
  assert.match(softpay, /orange_bf/);
  assert.match(softpay, /moov_bf/);
  assert.match(softpay, /Idempotency-Key/);
  assert.match(softpay, /NETWORK_REQUIRES_HOSTED_CHECKOUT/);
  assert.match(softpay, /checkout_url:""/);
});

test('la confirmation SoftPay vérifie le paiement fournisseur avant activation des droits', () => {
  assert.match(paymentStatus, /payments\/" \+ encodeURIComponent\(payment\.provider_reference\) \+ "\/verify\//);
  assert.match(paymentStatus, /providerStatus === "SUCCESS"/);
  assert.match(paymentStatus, /hesed_apply_store_payment/);
  assert.match(paymentStatus, /PAYMENT_AMOUNT_MISMATCH/);
  assert.match(paymentStatus, /PAYMENT_CURRENCY_MISMATCH/);
});

test('les moyens de paiement ont des marques compactes, un code USSD copiable et un total frais inclus', () => {
  assert.match(billing, /assets\/payment\/orange-money-logo\.webp/);
  assert.match(billing, /assets\/payment\/moov-money-logo\.webp/);
  assert.match(billing, /object-fit:contain/);
  assert.match(billing, /grid-template-columns:minmax\(0,1fr\)/);
  assert.match(billing, /grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(billing, /Orange Money ajoute les frais opérateur au débit/);
  assert.match(billing, /Total estimé \(offre \+ frais opérateur\)/);
  assert.match(billing, /hc-softpay-logo-orange/);
  assert.match(billing, /hc-softpay-logo-moov/);
  assert.match(billing, /id="hcUssdCode"/);
  assert.match(billing, /id="hcCopyUssd"/);
  assert.match(billing, /\*144\*4\*6\*/);
  assert.match(billing, /\*555\*6#/);
  assert.match(billing, /Math\.ceil\(base\*rate\)/);
  assert.match(billing, /id="hcSoftpayFees"/);
  assert.match(billing, /id="hcSoftpayAmount"/);
});

test('tous les logos de marque Hesed Cloud reprennent le logo administrateur actif', () => {
  assert.match(billing, /hc-brand-logo-image/);
  assert.match(billing, /AURORE_LOGO_URL\(\)/);
  assert.match(billing, /aurore_logo_url/);
  assert.match(billing, /eneles:logo-updated/);
  assert.match(billing, /appliquerLogoMarqueCloud\(obtenirLogoMarqueCloud\(\)\)/);
  assert.match(billing, /hc-shop-mark[^]*hc-brand-logo-image/);
  assert.match(billing, /hc-modal-mark[^]*hc-brand-logo-image/);
});
