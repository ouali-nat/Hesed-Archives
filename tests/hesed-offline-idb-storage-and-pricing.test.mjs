import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const offline = await readFile(new URL('../js/hesed-offline-documents.js', import.meta.url), 'utf8');
const documents = await readFile(new URL('../js/aurore-documents.js', import.meta.url), 'utf8');
const billing = await readFile(new URL('../js/hesed-cloud-billing.js', import.meta.url), 'utf8');
const pricing = await readFile(new URL('../supabase/migrations/20261231135050_improve_hesed_cloud_offer_value_and_offline_storage.sql', import.meta.url), 'utf8');
const removal = await readFile(new URL('../supabase/migrations/20261231170000_remove_sub_200_saspay_offers.sql', import.meta.url), 'utf8');
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const hero = await readFile(new URL('../js/hesed-hero-controls.js', import.meta.url), 'utf8');
const homeCss = await readFile(new URL('../css/hesed-home-layout-refresh.css', import.meta.url), 'utf8');

test('la copie hors ligne est conservée comme Blob dans IndexedDB', () => {
  assert.match(offline, /blob:blob/);
  assert.match(offline, /rec\.blob instanceof Blob/);
  assert.match(offline, /await tx\('readwrite',s=>s\.put\(rec\)\)/);
  assert.match(offline, /await tx\('readwrite',s=>s\.delete\(url\)\)/);
  assert.match(offline, /signature\[0\]!==37/);
  assert.match(offline, /La copie a été téléchargée mais sa vérification dans IndexedDB a échoué/);
});

test('le téléchargement hors ligne passe par le Worker R2 et valide le PDF', () => {
  assert.match(offline, /hesed-archives-r2\.oualikevin9\.workers\.dev/);
  assert.match(offline, /function r2Url/);
  assert.match(offline, /saveBtn\.closest\('\.doc-actions'\)/);
  assert.match(documents, /actions\._auroreDocument = row\._auroreDocument \|\| null/);
  assert.match(offline, /credentials:'omit'/);
  assert.ok(offline.includes('application'));
});

test('les offres de stockage conservent les quotas progressifs et les tarifs validés', () => {
  const expected = [
    ['storage-4gb-monthly', 200, 50],
    ['storage-8gb-monthly', 300, 75],
    ['storage-16gb-monthly', 450, 100],
    ['storage-32gb-monthly', 700, 150],
    ['storage-64gb-monthly', 1200, 250],
    ['storage-128gb-monthly', 2000, 400]
  ];
  for (const [code, price, credits] of expected) {
    assert.match(pricing, new RegExp("WHEN '" + code + "' THEN " + price));
    assert.match(pricing, new RegExp("WHEN '" + code + "' THEN " + credits));
  }
  assert.match(billing, /\+50 quotas de téléchargement/);
  assert.match(billing, /Quotas inclus selon le forfait/);
});

test('les packs de téléchargement inférieurs à 200 FCFA sont retirés', () => {
  assert.match(pricing, /WHEN 'downloads-40' THEN 100/);
  assert.match(pricing, /WHEN 'downloads-60' THEN 150/);
  assert.match(removal, /WHERE code IN \('downloads-40','downloads-60'\)/);
  assert.match(removal, /price_minor < 200/);
  assert.doesNotMatch(billing, /data-hc-code="downloads-40"/);
  assert.doesNotMatch(billing, /data-hc-code="downloads-60"/);
  assert.match(billing, /12 offres au catalogue/);
});

test('les trois points de réglage de l’accueil sont supprimés et le bloc est réparti sur la largeur', () => {
  assert.doesNotMatch(hero, /hesed-hero-menu-trigger/);
  assert.match(hero, /row&&row\.classList\.contains\('hesed-hero-controls'\)\)row\.remove\(\)/);
  assert.match(homeCss, /grid-template-columns:minmax\(0,1fr\)/);
  assert.match(homeCss, /max-width:920px/);
  assert.match(html, /hesed-home-layout-refresh\.css/);
});

test('les versions des modules modifiés sont renouvelées', () => {
  assert.match(html, /hesed-offline-documents\.js\?v=20261231-offline-portal-fix-v4/);
  assert.match(html, /hesed-cloud-billing\.js\?v=20261231-cloud-offer-value-v2/);
  assert.match(html, /hesed-hero-controls\.js\?v=20261231-no-floating-dots-v5/);
});
