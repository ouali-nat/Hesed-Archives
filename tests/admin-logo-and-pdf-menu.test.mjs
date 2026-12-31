import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const config = await readFile(new URL('../js/site-config.js', import.meta.url), 'utf8');
const css = await readFile(new URL('../css/aurore-pdf-menu.css', import.meta.url), 'utf8');
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');

test('la sélection du logo est lue une seule fois via FileReader pour Android WebView', () => {
  assert.match(config, /function lireOctetsLogo\(fichier\)/);
  assert.match(config, /reader\.readAsArrayBuffer\(fichier\)/);
  assert.match(config, /detecterTypeImage\(fichier, octets\)/);
  assert.match(config, /const fichierStable = new Blob\(\[octets\], \{ type: typeFichier \}\)/);
  assert.doesNotMatch(config, /const octets = await fichier\.arrayBuffer\(\)/);
});

test('les deux objets R2 du logo utilisent les en-têtes authentifiés administrateur', () => {
  assert.match(config, /headers: \{ \.\.\.headersAdmin\(\), 'Content-Type': typeFichier \}/);
  assert.match(config, /headers: \{ \.\.\.headersAdmin\(\), 'Content-Type': 'image\/png' \}/);
});

test('le menu PDF est ancré à gauche et son panneau reste dans la largeur mobile', () => {
  assert.match(css, /\.pdf-reader-menu-wrap\{[\s\S]*?left:10px!important/);
  assert.match(css, /\.pdf-reader-menu-panel\{[\s\S]*?left:0!important/);
  assert.match(css, /max-width:calc\(100vw - 16px\)!important/);
  assert.match(html, /aurore-pdf-menu\.css\?v=20261231-mobile-left-menu-v1/);
});
