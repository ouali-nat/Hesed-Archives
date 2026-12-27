import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const billing = await readFile(new URL('../js/hesed-cloud-billing.js', import.meta.url), 'utf8');

test('la boutique présente les forfaits dans le profil Hesed Cloud', () => {
  assert.match(billing, /Boutique Hesed/);
  assert.match(billing, /hesedCloudShopPanel/);
  assert.match(billing, /aria-expanded/);
  assert.match(billing, /data-hc-title/);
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

test('le bloc de paiement reste explicitement indisponible et ne déclenche aucune transaction', () => {
  assert.match(billing, /Paiement &amp; activation/);
  assert.match(billing, /Bientôt disponible/);
  assert.match(billing, /Paiement indisponible pour le moment/);
  assert.match(billing, /disabled aria-disabled="true"/);
  assert.doesNotMatch(billing, /functions\/v1\/hesed-cloud-checkout/);
  assert.doesNotMatch(billing, /function startCheckout\(/);
  assert.doesNotMatch(billing, /window\.location\.assign\(checkoutUrl/);
});

test('les forfaits conservent un prix et un détail accessibles au clic', () => {
  assert.match(billing, /data-hc-price="200 F CFA"/);
  assert.match(billing, /data-hc-detail=/);
  assert.match(billing, /hcDialogPrice/);
  assert.match(billing, /hcDialogDetail/);
  assert.match(billing, /data-hc-close/);
});
