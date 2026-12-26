import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const billing = await readFile(new URL('../js/hesed-cloud-billing.js', import.meta.url), 'utf8');

test('le tarif Hesed Cloud provient du catalogue actif Supabase', () => {
  assert.match(billing, /async function readPlanCatalog\(/);
  assert.match(billing, /hesed_storage_plans\?select=/);
  assert.doesNotMatch(billing, /102 FCFA/);
});

test('la carte affiche un tarif provenant du catalogue plutôt qu’un prix figé', () => {
  assert.match(billing, /tarif du catalogue/i);
  assert.match(billing, /price_minor/);
});

test('le bouton de souscription est piloté par le contrôle serveur', () => {
  assert.match(billing, /async function readCheckoutAvailability\(/);
  assert.match(billing, /available === true/);
  assert.match(billing, /functions\/v1\/hesed-cloud-checkout/);
  assert.match(billing, /function startCheckout\(/);
  assert.match(billing, /Idempotency-Key/);
  assert.match(billing, /ALLOWED_CHECKOUT_HOSTS = new Set\(\['pay\.saspay\.me', 'checkout\.saspay\.me'\]\)/);
  assert.match(billing, /!ALLOWED_CHECKOUT_HOSTS\.has\(checkoutUrl\.hostname\)/);
  assert.match(billing, /checkoutUrl\.username \|\| checkoutUrl\.password/);
  assert.doesNotMatch(billing, /Paiement temporairement indisponible/);
});

test('le retour SasPay déclenche la vérification serveur du paiement', () => {
  assert.ok(billing.includes('async function verifyReturnedPayment(active)'));
  assert.ok(billing.includes("params.get('hesed_cloud_return') !== '1'"));
  assert.ok(billing.includes('/functions/v1/hesed-cloud-payment-status'));
  assert.ok(billing.includes('JSON.stringify({ payment_id: paymentId })'));
  assert.ok(billing.includes("paymentStatus === 'succeeded'"));
  assert.ok(billing.includes('hesed_cloud_return'));
});

test('le retour différencie les paiements en attente et les états terminaux', () => {
  assert.ok(billing.includes('La confirmation SasPay est toujours en attente'));
  assert.ok(billing.includes("['failed', 'cancelled', 'expired'].includes(paymentStatus)"));
  assert.ok(billing.includes("paymentStatus === 'review_required'"));
  assert.ok(billing.includes('verifyReturnedPayment(currentSession())'));
});
