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

test('aucun bouton de la carte ne peut démarrer une session d’encaissement', () => {
  assert.match(billing, /Paiement temporairement indisponible/);
  assert.doesNotMatch(billing, /functions\/v1\/hesed-cloud-checkout/);
  assert.doesNotMatch(billing, /function startCheckout\(/);
});
