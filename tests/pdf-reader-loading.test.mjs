import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const reader = await readFile(new URL('../js/aurore-pdf-reader.js', import.meta.url), 'utf8');

test('le rendu de la première page est rattaché au jeton et au document courant', () => {
  assert.ok(reader.includes('async function rendrePagePDF(numero, jetonOuverture=PDF_JETON_OUVERTURE)'));
  assert.ok(reader.includes('const pdfSession = PDF_EN_COURS;'));
  assert.ok(reader.includes('jetonOuverture !== PDF_JETON_OUVERTURE || PDF_EN_COURS !== pdfSession'));
});

test('le lecteur ne passe pas à l’état prêt si la première page n’a pas été rendue', () => {
  assert.ok(reader.includes('await rendreUnePagePDF(1,true);'));
  assert.ok(reader.includes('if (!pdfPagesRendues.has(numero)) throw new Error'));
  assert.ok(reader.includes('await rendrePagePDF(1,jeton);'));
});

test('une erreur de rendu remonte au gestionnaire d’ouverture', () => {
  const start = reader.indexOf('async function rendrePagePDF');
  const end = reader.indexOf('function pagePDFVisibleCible', start);
  const renderFunction = reader.slice(start, end);
  assert.ok(renderFunction.includes('throw err;'));
  assert.ok(!renderFunction.includes('afficherErreurLecteur('));
});
