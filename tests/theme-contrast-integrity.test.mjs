import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const foundation = readFileSync(new URL('../css/aurore-theme-foundation.css', import.meta.url), 'utf8');
const contrast = readFileSync(new URL('../css/hesed-contrast-integrity.css', import.meta.url), 'utf8');

test('la feuille de contraste est chargée après les feuilles de style du site', () => {
  const cleanup = html.indexOf('hesed-editorial-cleanup.css');
  const audit = html.indexOf('hesed-contrast-integrity.css');
  assert.ok(cleanup >= 0 && audit > cleanup, 'la feuille de contraste doit être la dernière couche de présentation');
});

test('le thème clair ne force plus une encre noire sur toutes les surfaces', () => {
  assert.doesNotMatch(foundation, /\[data-theme="light"\]\s*:not\(#pdfViewerOverlay\):not\(#pdfViewerOverlay \*\)\s*\{\s*color:\s*#111318\s*!important/i);
  assert.doesNotMatch(foundation, /\[data-theme="light"\]\s*:not\(#pdfViewerOverlay\):not\(#pdfViewerOverlay \*\)\s*svg\s*\{/i);
  assert.doesNotMatch(foundation, /\[data-theme="light"\]\s*\[style\*="#fff"\][\s\S]{0,250}?color:\s*#111318\s*!important/i);
});

test('les espaces volontairement sombres gardent une encre claire en thème clair', () => {
  for (const selector of ['#screen-aurore-ia .aurore-ia-app', '.aurore-ia-attachment-viewer-card', '.aurore-ia-image-editor-panel']) {
    assert.ok(contrast.includes(selector), `sélecteur manquant : ${selector}`);
  }
  assert.match(contrast, /#F1F3F4\s*!important/);
  assert.match(contrast, /#E8EAED\s*!important/);
});

test('les actions principales gardent un contraste clair sur leurs fonds colorés', () => {
  assert.match(contrast, /\.deposer-btn[\s\S]{0,240}color:\s*#FFFFFF\s*!important/);
  assert.match(contrast, /\.form-submit[\s\S]{0,240}color:\s*#FFFFFF\s*!important/);
});

test('les contrôles désactivés restent lisibles dans les deux thèmes', () => {
  assert.match(contrast, /\[data-theme="light"\][\s\S]{0,180}:disabled[\s\S]{0,140}color:\s*#5B5663/);
  assert.match(contrast, /\[data-theme="dark"\][\s\S]{0,180}:disabled[\s\S]{0,140}color:\s*#BDBDBD/);
});


test('les badges et surfaces violets foncés utilisent une encre blanche en thème clair', () => {
  assert.match(foundation, /\.books-banner[\s\S]{0,220}color:\s*#FFFFFF\s*!important/);
  assert.match(foundation, /\.violet-card[\s\S]{0,220}color:\s*#FFFFFF\s*!important/);
  assert.doesNotMatch(foundation, /\.text-white,\.white-text,\.light-text,\.text-light\)\{color:#0F1115/i);
});
