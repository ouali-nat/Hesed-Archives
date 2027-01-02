import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const association = await readFile(new URL('../js/hesed-admin-association.js', import.meta.url), 'utf8');
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');

test('l’espace Association sépare les documents en attente des documents traités', () => {
  assert.match(association, /renderSection\(list,'En attente'/);
  assert.match(association, /renderSection\(list,'Traités'/);
  assert.match(association, /item\.status !== 'published'/);
  assert.match(association, /item\.status === 'published'/);
  assert.match(association, /sort\(newestFirst\)/);
  assert.match(html, /id="associationCountPublished"[\s\S]*?Traités/);
});

test('les documents sont présentés en deux colonnes horizontales', () => {
  assert.match(association, /\.hesed-association-section-items\{display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(association, /\.hesed-association-item\.doc-row\{display:flex;flex-direction:column/);
});

test('la vérification admin attend la restauration de session et vérifie le rôle dans Supabase', () => {
  assert.match(association, /async function attendreAuthReady\(\)/);
  assert.match(association, /aurore:auth-ready/);
  assert.match(association, /Profils\?select=id,role,banni/);
  assert.match(association, /typeof rafraichirSession === 'function'/);
  assert.match(association, /admin-tab\[data-tab="association"\]/);
  assert.match(association, /associationPanel\?\.classList\.contains\('active'\)/);
  assert.match(association, /\['admin','administrateur'\]\.includes\(role\)/);
  assert.match(association, /profile\.banni === true/);
});

test('le cache navigateur du module Association est renouvelé', () => {
  assert.match(html, /hesed-admin-association\.js\?v=20270102-association-two-column-auth-v3/);
});
