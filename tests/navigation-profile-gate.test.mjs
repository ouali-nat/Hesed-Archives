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
  assert.match(html, /js\/aurore-navigation\.js\?v=20261231-card-carousel-swipe-guard-v4/);
});
