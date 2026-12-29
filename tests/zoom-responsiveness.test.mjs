import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../js/aurore-zoom-control.js', import.meta.url), 'utf8');
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');

test('le zoom du site utilise une transformation visuelle du contenu principal', () => {
  assert.match(source, /document\.querySelector\('main\.wrap'\)/);
  assert.match(source, /contenu\.style\.transform='scale\('\+facteur\+'\)'/);
  assert.match(source, /contenu\.style\.transformOrigin='top center'/);
  assert.doesNotMatch(source, /document\.documentElement\.style\.zoom/);
});

test('la sauvegarde du zoom ne bloque pas la réaction immédiate des boutons', () => {
  assert.match(source, /requestAnimationFrame\(\(\)=>/);
  assert.match(source, /setTimeout\(\(\)=>ecrireZoomSauvegarde\(zoomActuel\),180\)/);
  assert.match(source, /PAS=2/);
});

test('la page charge la version optimisée du contrôle de zoom', () => {
  assert.match(html, /aurore-zoom-control\.js\?v=20261229-zoom-compositor-v3/);
});
