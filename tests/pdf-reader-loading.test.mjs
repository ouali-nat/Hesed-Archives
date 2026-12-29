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
  assert.ok(reader.includes("!pdfPagesRendues.has(1) && !premierePageWrapper?.classList.contains(\'pdf-page-rendered\')"));
  assert.ok(reader.includes('await rendrePagePDF(1,jeton);'));
});

test('une erreur de rendu remonte au gestionnaire d’ouverture', () => {
  const start = reader.indexOf('async function rendrePagePDF');
  const end = reader.indexOf('function pagePDFVisibleCible', start);
  const renderFunction = reader.slice(start, end);
  assert.ok(renderFunction.includes('throw err;'));
  assert.ok(!renderFunction.includes('afficherErreurLecteur('));
});

test('chaque rendu PDF conserve sa session et son jeton pendant les attentes asynchrones', () => {
  const start = reader.indexOf('async function rendreUnePagePDF');
  const end = reader.indexOf('function installerRenduProgressifPDF', start);
  const renderFunction = reader.slice(start, end);
  assert.match(renderFunction, /const pdfSession = PDF_EN_COURS;/);
  assert.match(renderFunction, /const jetonSession = PDF_JETON_OUVERTURE;/);
  assert.match(renderFunction, /await pdfSession\.getPage\(n\)/);
  assert.match(renderFunction, /PDF_EN_COURS !== pdfSession \|\| PDF_JETON_OUVERTURE !== jetonSession/);
});


test('le premier rendu PDF expose les interruptions au lieu de les masquer comme une page non rendue', () => {
  const start = reader.indexOf('async function rendreUnePagePDF');
  const end = reader.indexOf('function installerRenduProgressifPDF', start);
  const renderFunction = reader.slice(start, end);
  assert.match(renderFunction, /pagesRoot\?\.contains\(wrapper\)/);
  assert.match(renderFunction, /if \(force\) throw new Error\('Rendu page '\+n\+' interrompu/);
  assert.match(renderFunction, /diagLogLecteurPDF\('→ Rendu page '\+n\+' interrompu/);
});

test('la page charge une version actualisée du moteur PDF', async () => {
  assert.match(reader, /async function rendreUnePagePDF/);
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /aurore-pdf-reader\.js\?v=20261229-reader-render-v11/);
});


test('le rendu prioritaire attend un rendu déjà en cours et relance s’il n’a pas validé la page', () => {
  const start = reader.indexOf('async function rendreUnePagePDF');
  const end = reader.indexOf('function installerRenduProgressifPDF', start);
  const renderFunction = reader.slice(start, end);
  assert.match(renderFunction, /if \(pdfRendusEnCours\.has\(n\)\)/);
  assert.match(renderFunction, /await renduExistant/);
  assert.match(renderFunction, /le rendu précédent ne l’a pas validée, nouvelle tentative/);
});


test('le diagnostic du rendu trace chaque étape du canvas et du moteur PDF.js', () => {
  for (const phase of ['getPage_début','getPage_ok','viewport_prêt','canvas_context','page_render_début','page_render_ok','page_render_erreur','validée']) {
    assert.ok(reader.includes("'"+phase+"'"), 'étape manquante : '+phase);
  }
});

test('les callbacks IntersectionObserver sont isolés par session et conteneur PDF', () => {
  assert.match(reader, /const jetonObserve = PDF_JETON_OUVERTURE;/);
  assert.match(reader, /PDF_JETON_OUVERTURE !== jetonObserve/);
  assert.match(reader, /racineObservee\.contains\(e\.target\)/);
});


test('le rendu principal utilise un canvas neuf en 1x comme les miniatures', () => {
  const start = reader.indexOf('async function rendreUnePagePDF');
  const end = reader.indexOf('function installerRenduProgressifPDF', start);
  const fn = reader.slice(start, end);
  assert.match(fn, /document\.createElement\('canvas'\)/);
  assert.match(fn, /cible\.getContext\('2d'\)/);
  assert.match(fn, /page\.render\(\{canvasContext:contexte, viewport\}\)/);
  assert.doesNotMatch(fn, /transform:densite/);
  assert.match(fn, /setProperty\('width',[\s\S]*'important'\)/);
});


test('le moteur de rendu utilise un logger accessible hors de la portée de ouvrirLecteurPDF', () => {
  const start = reader.indexOf('async function rendreUnePagePDF');
  const end = reader.indexOf('function installerRenduProgressifPDF', start);
  const fn = reader.slice(start, end);
  assert.match(reader, /function diagLogLecteurPDF\(message\)/);
  assert.match(fn, /diagLogLecteurPDF\(/);
  assert.doesNotMatch(fn, /(^|[^A-Za-z])diagLog\(/);
});

test('un ancien rendu ne peut pas supprimer la tâche du nouveau document', () => {
  assert.match(reader, /if \(pdfRendusEnCours\.get\(n\) === promesse\) pdfRendusEnCours\.delete\(n\)/);
  assert.match(reader, /pdfPagesRendues\.clear\(\);[\s\S]*pdfRendusEnCours\.clear\(\);/);
});


test('la première page accepte aussi la validation du moteur PDF+ lors des ouvertures suivantes', () => {
  assert.match(reader, /premierePageWrapper\?\.classList\.contains\('pdf-page-rendered'\)/);
  assert.match(reader, /ni le moteur standard ni PDF\+ ne l’ont validée/);
});


test('le panneau des miniatures ne bloque plus les gestes sur la page de lecture', async () => {
  const plus = await readFile(new URL('../js/aurore-pdf-reader-plus.js', import.meta.url), 'utf8');
  assert.match(plus, /apx-side-back\{display:none;pointer-events:none\}/);
  assert.match(plus, /document\.addEventListener\('pointerdown',[\s\S]*if \(panel && !panel\.contains\(event\.target\)\) fermerPanneau\(\)/);
});


test('le chargeur dynamique invalide le cache de Lecteur PDF+ après correction', async () => {
  const zoom = await readFile(new URL('../js/aurore-zoom-control.js', import.meta.url), 'utf8');
  assert.match(zoom, /aurore-pdf-reader-plus\.js\?v=20261229-readerplus-dock-v3/);
});


test('le panneau pages/plan est rattaché à la barre de titre et disparaît avec le mode immersif', async () => {
  const plus = await readFile(new URL('../js/aurore-pdf-reader-plus.js', import.meta.url), 'utf8');
  assert.match(plus, /var topbar = ov\.querySelector\('\.pdf-reader-topbar'\)/);
  assert.match(plus, /if \(topbar\) topbar\.appendChild\(sd\)/);
  assert.match(plus, /apxDockOutline/);
  assert.match(plus, /pdf-immersive \.apx-side/);
  assert.match(plus, /var\(--violet\)/);
});
