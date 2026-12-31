import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const navigation = await readFile(new URL('../js/aurore-navigation.js', import.meta.url), 'utf8');
const documents = await readFile(new URL('../js/aurore-documents.js', import.meta.url), 'utf8');
const sidebar = await readFile(new URL('../js/aurore-sidebar.js', import.meta.url), 'utf8');
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');

test('le menu latéral présente l’assistant sous le nom IA Hesed', () => {
  assert.match(sidebar, /id:\s*'aurora',\s*label:\s*'IA Hesed'/);
  assert.doesNotMatch(sidebar, /label:\s*'Aurora'/);
  assert.match(sidebar, /label:\s*'Hesed flottant'/);
});

test('le bouton Bibliothèque de l’accueil ouvre un écran dédié, sans intégrer les rayons à l’accueil', () => {
  assert.match(documents, /document\.getElementById\('btnLivres'\)\.addEventListener\('click', allerLivres\)/);
  assert.match(documents, /afficherEcran\('screen-livres'\)/);
  assert.doesNotMatch(documents, /afficherEcran\('screen-home'\);\s*window\.HesedLibraryCards\?\.show\('library'\)/);
  const homeStart = html.indexOf('id="screen-home"');
  const libraryStart = html.indexOf('id="screen-livres"');
  assert.ok(homeStart >= 0 && libraryStart > homeStart);
  const homeMarkup = html.slice(homeStart, libraryStart);
  assert.doesNotMatch(homeMarkup, /id="hesedLibraryExperience"|id="genreGrid"|id="hesedCardsCarousel"/);
  assert.match(html.slice(libraryStart), /id="hesedLibraryExperience"/);
});

test('la vue bibliothèque mémorise le rayon ou le genre sélectionné dans la session', () => {
  assert.match(documents, /CLE_VUE_BIBLIOTHEQUE_RECHARGEMENT/);
  assert.match(documents, /memoriserVueBibliothequeRechargement\(\{view:'genres'\}\)/);
  assert.match(documents, /memoriserVueBibliothequeRechargement\(\{view:'genre',genre:String\(genre\?\.nom\|\|''\)\.trim\(\)\}\)/);
});

test('le rechargement reconstruit les rayons et le genre de livres ouvert', () => {
  assert.match(navigation, /if \(ecran === 'screen-livres'\)[\s\S]*?await allerLivres\(\)/);
  assert.match(navigation, /vueBibliotheque\?\.view==='genre'[\s\S]*?await allerDocumentsLivre\(genre\)/);
  assert.match(navigation, /vueBibliotheque\?\.view==='genres'[\s\S]*?await allerLivres\(\)/);
});

test('les vues de documents scolaires et ressources effacent le contexte de genre', () => {
  assert.match(documents, /async function allerDocuments\(matiere\)\s*\{\s*oublierVueBibliothequeRechargement\(\)/);
  assert.match(documents, /function ouvrirVueRessourceAurore\(type, titre\)\s*\{\s*oublierVueBibliothequeRechargement\(\)/);
});

test('les scripts modifiés reçoivent une nouvelle version de cache', () => {
  assert.match(html, /aurore-documents\.js\?v=20261231-pdf-cover-independent-loading-v2/);
  assert.match(html, /aurore-pdf-grids\.css\?v=20261229-menu-portal-mobile-v2/);
  assert.match(html, /aurore-navigation\.js\?v=20261231-card-carousel-swipe-guard-v4/);
});

test('le menu PDF est déplacé dans body et reste intégralement visible sur mobile', () => {
  assert.match(documents, /auroreCarteActionsPortailActif/);
  assert.match(documents, /document\.body\.appendChild\(actions\)/);
  assert.match(documents, /window\.innerWidth - width - margin/);
  assert.match(documents, /fermerCarteActionsDocument\(r\)/);
});
