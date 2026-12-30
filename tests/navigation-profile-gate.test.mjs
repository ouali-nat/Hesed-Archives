import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const navigation = await readFile(new URL('../js/aurore-navigation.js', import.meta.url), 'utf8');
const personal = await readFile(new URL('../js/aurore-personal-actions.js', import.meta.url), 'utf8');
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');

test('une rubrique publique ne force pas globalement la complétion du profil', () => {
  assert.match(navigation, /function afficherEcran\(id, options=\{\}\)/);
  assert.doesNotMatch(navigation, /profilEstComplet\s*\(\s*session\s*\)/);
  assert.doesNotMatch(navigation, /id\s*=\s*['"]screen-profil['"]/);
});

test('le profil reste ouvert explicitement par le parcours personnel', () => {
  assert.match(
    personal,
    /function ouvrirEspaceInterne\(options=\{\}\)[\s\S]*?afficherEcran\(['"]screen-profil['"]\)/
  );
});

test('les deux parcours de code ouvrent l’espace avant l’enrôlement facultatif', () => {
  const calls = personal.match(/ouvrirEspaceInterne\(options\);\s*programmerEnrolementBiometrique\(\);/g) || [];
  assert.equal(calls.length, 2);
});

test('l’enrôlement différé reste lié à la session ayant validé le code', () => {
  assert.match(
    personal,
    /function programmerEnrolementBiometrique\(\)[\s\S]*?const sessionId=userKey\(\);[\s\S]*?userKey\(\)!==sessionId/
  );
});

test('le script de navigation utilise la version de cache du correctif', () => {
  assert.match(html, /js\/aurore-navigation\.js\?v=20261230-catalogue-restored-leaf-key-v2/);
});

test('la restauration du catalogue compare la feuille par identifiant stable, pas par référence', () => {
  assert.match(navigation, /const dernierNoeudId = String\\(nodes\\[nodes\\.length - 1\\]\\?\\.id \\|\\| nodes\\[nodes\\.length - 1\\]\\?\\.nom \\|\\| ''\\)\\.trim\\(\\)/);
  assert.match(navigation, /const feuilleArbreId = String\\(etat\\.feuilleArbre\\?\\.id \\|\\| etat\\.feuilleArbre\\?\\.nom \\|\\| ''\\)\\.trim\\(\\)/);
  assert.match(navigation, /if\\(dernierNoeudId !== feuilleArbreId\\) nodes\\.push\\(etat\\.feuilleArbre\\)/);
  assert.doesNotMatch(navigation, /nodes\\[nodes\\.length-1\\]!==etat\\.feuilleArbre/);
});

test('la simulation d’un snapshot restauré conserve une seule occurrence du semestre', () => {
  const etatOriginal = {
    niveau: {id:'superieur'},
    sousNiveau: {id:'licence'},
    cheminArbre: [{id:'lic-sciences'},{id:'lic-maths'},{id:'lic-maths-1'},{id:'s1'}],
    feuilleArbre: {id:'s1'}
  };
  const snapshot = JSON.parse(JSON.stringify(etatOriginal));
  const nodes = [snapshot.niveau, snapshot.sousNiveau, ...snapshot.cheminArbre];
  const stableId = node => String(node?.id || node?.nom || '').trim();
  if (stableId(nodes[nodes.length - 1]) !== stableId(snapshot.feuilleArbre)) {
    nodes.push(snapshot.feuilleArbre);
  }
  assert.deepEqual(nodes.map(stableId), ['superieur','licence','lic-sciences','lic-maths','lic-maths-1','s1']);
  assert.equal(nodes.filter(node => stableId(node) === 's1').length, 1);
});
