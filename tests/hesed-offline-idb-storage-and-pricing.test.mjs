import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const offline = await readFile(new URL('../js/hesed-offline-documents.js', import.meta.url), 'utf8');
const billing = await readFile(new URL('../js/hesed-cloud-billing.js', import.meta.url), 'utf8');
const migration = await readFile(new URL('../supabase/migrations/20261231135050_improve_hesed_cloud_offer_value_and_offline_storage.sql', import.meta.url), 'utf8');
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');

test('la copie hors ligne est conservée comme Blob dans IndexedDB, Cache API en secours seulement', () => {
  assert.match(offline, /blob:blob/);
  assert.match(offline, /rec\.blob instanceof Blob/);
  assert.match(offline, /actual Blob so offline reading still works/);
  assert.match(offline, /Cache API is a secondary acceleration layer only/);
  assert.match(offline, /if\(!blob&&\('caches'in window\)\)/);
  assert.match(offline, /await tx\('readwrite',s=>s\.delete\(url\)\)/);
});

test('l’enregistrement hors ligne ne dépend plus de CacheStorage pour réussir', () => {
  assert.doesNotMatch(offline, /if\(!\('caches'in window\)\)throw Error/);
  assert.match(offline, /await tx\('readwrite',s=>s\.put\(rec\)\)/);
  assert.match(offline, /Cache secondaire indisponible ; copie IndexedDB conservée/);
});

test('les offres stockage incluent des quotas progressifs', () => {
  const expected = [
    ['storage-4gb-monthly', 200, 50],
    ['storage-8gb-monthly', 300, 75],
    ['storage-16gb-monthly', 450, 100],
    ['storage-32gb-monthly', 700, 150],
    ['storage-64gb-monthly', 1200, 250],
    ['storage-128gb-monthly', 2000, 400]
  ];
  for (const [code, price, credits] of expected) {
    assert.match(migration, new RegExp("WHEN '" + code + "' THEN " + price));
    assert.match(migration, new RegExp("WHEN '" + code + "' THEN " + credits));
  }
  assert.match(billing, /\+50 quotas de téléchargement/);
  assert.ok(billing.includes("+75 quotas de téléchargement"));
  assert.match(billing, /download_credits/);
});

test('les packs de téléchargement proposent 100 quotas pour 200 F et une progression cohérente', () => {
  for (const [code, price] of [['downloads-40',100],['downloads-60',150],['downloads-100',200],['downloads-200',350],['downloads-300',500],['downloads-400',650]]) {
    assert.match(migration, new RegExp("WHEN '" + code + "' THEN " + price));
  }
});

test('les nouvelles versions des modules sont chargées sans ancien cache', () => {
  assert.match(html, /hesed-offline-documents\.js\?v=20261231-idb-blob-v2/);
  assert.match(html, /hesed-cloud-billing\.js\?v=20261231-cloud-offer-value-v2/);
});
