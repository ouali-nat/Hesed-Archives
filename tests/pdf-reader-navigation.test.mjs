import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const js = await readFile(new URL('../js/hesed-reader-enhancements.js', import.meta.url), 'utf8');
const css = await readFile(new URL('../css/hesed-reader-enhancements.css', import.meta.url), 'utf8');
const reader = await readFile(new URL('../js/aurore-pdf-reader.js', import.meta.url), 'utf8');

test('l’ancienne navigation séparée est désactivée pour éviter le doublon', () => {
  assert.match(js, /function nav\(\)\{return;/);
  assert.match(js, /toneState\(\);\}/);
  assert.ok(css.includes('#pdfViewerOverlay #hesedPdfNavigation{display:none!important;}'));
});

test('les miniatures observent leur propre panneau défilant et non la zone PDF', () => {
  assert.match(js, /const scrollRoot=g\.closest\('\.hesed-pdf-nav-panel'\)/);
  assert.match(js, /root:scrollRoot/);
});

test('le panneau de plan et miniatures reste ancré au lecteur et lisible en thème sombre', () => {
  assert.match(css, /\.hesed-pdf-navigation\{[\s\S]*?position:absolute!important/);
  assert.match(css, /color:#F8F7FF!important/);
  assert.match(css, /\.hesed-pdf-nav-panel\{[\s\S]*?overscroll-behavior:contain!important/);
});

test('le message d’erreur masque la progression de chargement devenue obsolète', () => {
  const start = reader.indexOf('function afficherErreurLecteur');
  const end = reader.indexOf('function afficherVisionneuseNativePDF', start);
  assert.match(reader.slice(start, end), /progressDock\.classList\.remove\('is-visible'\)/);
  assert.match(reader.slice(start, end), /progressDock\.setAttribute\('aria-hidden', 'true'\)/);
});
