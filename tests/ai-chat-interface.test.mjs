import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const core = await readFile(new URL('../js/aurore-ia-core.js', import.meta.url), 'utf8');
const css = await readFile(new URL('../css/hesed-ai-chat-polish.css', import.meta.url), 'utf8');
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');

test('les réponses IA conservent uniquement copier et partager', () => {
  assert.match(core, /Copier la réponse d’Hesed/);
  assert.match(core, /Partager la réponse d’Hesed/);
  assert.doesNotMatch(core, /Copier mon message/);
  assert.doesNotMatch(core, /Partager mon message/);
  assert.doesNotMatch(core, /J’aime/);
  assert.doesNotMatch(core, /Je n’aime pas/);
  assert.doesNotMatch(core, /Autres options/);
});

test('les réponses occupent toute la largeur et les deux actions sont groupées', () => {
  assert.match(css, /aurore-ia-message\.assistant/);
  assert.match(css, /width:100%!important/);
  assert.match(css, /aurore-ia-message-actions/);
  assert.match(css, /border-radius:14px/);
});

test('le champ de saisie est lisible sur mobile et conserve son auto-agrandissement', () => {
  assert.match(css, /min-height:42px/);
  assert.match(css, /font-size:16px/);
  assert.match(css, /max-height:120px/);
  assert.match(core, /Math\.min\(input\.scrollHeight,170\)/);
});

test('la feuille de style IA est chargée dans la page', () => {
  assert.match(html, /hesed-ai-chat-polish\.css\?v=20261231-compact-message-actions-v3/);
});

test('la capsule des actions et ses icônes sont compactes sur mobile', () => {
  assert.match(css, /min-height:32px!important;[\s\S]*?padding:2px 4px!important;[\s\S]*?border-radius:12px!important/);
  assert.match(css, /flex:0 0 28px!important;[\s\S]*?height:28px!important;[\s\S]*?min-height:28px!important/);
  assert.match(css, /copy-action span:first-child\{font-size:15px!important/);
  assert.match(css, /chat-action svg\{width:15px!important;height:15px!important/);
});
