import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const css = await readFile(new URL('../css/aurora-ia.css', import.meta.url), 'utf8');
const marker = 'HESED IA — fondation visuelle moderne (phase 1)';
const start = css.lastIndexOf(marker);
const foundation = start >= 0 ? css.slice(start) : '';

test('la fondation IA définit les tokens de surface et de hiérarchie', () => {
  assert.ok(start >= 0, 'la section de fondation visuelle doit exister');
  for (const token of ['--ia-surface:', '--ia-surface-raised:', '--ia-border:', '--ia-content-width:']) {
    assert.ok(foundation.includes(token), 'token manquant : ' + token);
  }
});

test('les principales surfaces IA sont couvertes par la fondation', () => {
  for (const selector of ['.aurore-ia-topbar', '.aurore-ia-conversation', '.aurore-ia-message.assistant', '.aurore-ia-composer', '.aurore-ia-history-panel']) {
    assert.ok(foundation.includes(selector), 'surface non couverte : ' + selector);
  }
});

test('les modes clair, mobile et réduction des animations sont prévus', () => {
  assert.ok(foundation.includes('[data-theme="light"] .aurore-ia-app'));
  assert.ok(foundation.includes('@media(max-width:700px)'));
  assert.ok(foundation.includes('@media(prefers-reduced-motion:reduce)'));
});

test('les blocs de contenu préservent les noms longs et les tableaux', () => {
  assert.ok(foundation.includes('overflow-wrap:anywhere'));
  assert.ok(foundation.includes('.aurore-ia-markdown table'));
  assert.ok(foundation.includes('.aurore-ia-attachment-info strong'));
});
