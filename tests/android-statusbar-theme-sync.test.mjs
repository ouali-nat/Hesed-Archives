import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const ui = readFileSync(new URL('../js/aurore-system-ui.js', import.meta.url), 'utf8');
const config = JSON.parse(readFileSync(new URL('../android-app/capacitor.config.json', import.meta.url), 'utf8'));
const workflow = readFileSync(new URL('../.github/workflows/android-apk.yml', import.meta.url), 'utf8');
const nativePatch = readFileSync(new URL('../.github/scripts/fix_android_statusbar_theme.py', import.meta.url), 'utf8');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('la barre native suit le thème : fond réel et contraste des icônes', () => {
  assert.match(ui, /style:c\.sombre\?'DARK':'LIGHT'/);
  assert.match(ui, /setBackgroundColor\(\{color:c\.fond\}\)/);
  assert.match(ui, /setOverlaysWebView\(\{overlay:false\}\)/);
  assert.match(ui, /function hexColor/);
});

test('la méta theme-color suit le fond de surface, pas la couleur d’accentuation', () => {
  assert.match(ui, /theme\.setAttribute\('content',c\.fond\)/);
  assert.match(ui, /meta\('color-scheme'\)/);
});

test('la configuration native démarre en sombre avec fond noir et texte clair', () => {
  assert.equal(config.plugins.StatusBar.style, 'DARK');
  assert.equal(config.plugins.StatusBar.backgroundColor, '#000000');
  assert.equal(config.plugins.StatusBar.overlaysWebView, false);
});

test('le workflow Android corrige les thèmes de lancement et principal', () => {
  assert.match(workflow, /android:statusBarColor">#000000/);
  assert.match(workflow, /android:windowLightStatusBar">false/);
  assert.match(workflow, /fix_android_statusbar_theme\.py/);
  assert.match(nativePatch, /AppTheme\.NoActionBar/);
  assert.match(nativePatch, /android:windowLightStatusBar/);
});

test('le script système utilise une nouvelle version de cache', () => {
  assert.match(html, /aurore-system-ui\.js\?v=20261231-theme-aware-statusbar-v2/);
});
