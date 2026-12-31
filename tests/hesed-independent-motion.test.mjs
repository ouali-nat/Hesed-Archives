import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const progressive = await readFile(new URL('../js/hesed-site-progressive.js', import.meta.url), 'utf8');
const componentLoading = await readFile(new URL('../js/hesed-progressive-loading.js', import.meta.url), 'utf8');
const motionCss = await readFile(new URL('../css/hesed-site-progressive.css', import.meta.url), 'utf8');
const docs = await readFile(new URL('../js/aurore-documents.js', import.meta.url), 'utf8');
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');

test('l’animation d’accueil utilise une révélation par élément via IntersectionObserver', () => {
  assert.match(progressive, /new IntersectionObserver/);
  assert.match(progressive, /hesed-reveal-pending/);
  assert.match(progressive, /hesed-reveal-ready/);
  assert.match(progressive, /#screen-home \.home-five-level/);
  assert.match(progressive, /#screen-home \.ad-slot-card/);
});

test('les squelettes de composants disparaissent rapidement dès que le contenu réel est prêt', () => {
  assert.match(componentLoading, /MINIMUM_VISIBLE_MS=420/);
  assert.doesNotMatch(componentLoading, /MINIMUM_VISIBLE_MS=5000/);
});

test('le démarrage ne dépend plus de la fin des chargements réseau ni d’un délai de cinq secondes', () => {
  assert.doesNotMatch(progressive, /HOME_MINIMUM_MS/);
  assert.doesNotMatch(progressive, /resourcesReady/);
  assert.doesNotMatch(progressive, /activeHomeHosts/);
  assert.match(progressive, /aurore:layout-skeleton-ready/);
});

test('les animations respectent la réduction des mouvements', () => {
  assert.match(motionCss, /prefers-reduced-motion:reduce/);
  assert.match(motionCss, /hesed-element-enter/);
});

test('chaque couverture PDF a un squelette individuel et un chargement différé proche de l’écran', () => {
  assert.match(docs, /is-cover-loading/);
  assert.match(docs, /COUVERTURES_OBSERVER\.observe\(row\)/);
  assert.match(docs, /COUVERTURES_OBSERVER\.unobserve\(row\)/);
  assert.match(docs, /wrap\.classList\.remove\('is-cover-loading'\)/);
});

test('le HTML utilise les versions indépendantes des ressources d’animation et de couvertures', () => {
  assert.match(html, /hesed-site-progressive\.css\?v=20261231-independent-motion-v2/);
  assert.match(html, /hesed-site-progressive\.js\?v=20261231-independent-motion-v2/);
  assert.match(html, /aurore-documents\.js\?v=20261231-pdf-cover-independent-loading-v2/);
});
