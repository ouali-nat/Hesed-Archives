import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const navigation = await readFile(new URL('../js/aurore-navigation.js', import.meta.url), 'utf8');
const parcours = await readFile(new URL('../js/aurore-admin-parcours.js', import.meta.url), 'utf8');
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');

test('le retour sur un semestre restaure explicitement la feuille pédagogique active', () => {
  assert.match(navigation, /if\(Array\.isArray\(dernier\?\.matieres\)\)\s*\{[\s\S]*?etat\.feuilleArbre=dernier;[\s\S]*?afficherCategoriesPourSousNiveau\(\)/);
});

test('le fil d’Ariane restaure les matières quand il revient directement sur une feuille', () => {
  assert.match(navigation, /etat\.feuilleArbre = Array\.isArray\(noeud\.matieres\) \? noeud : null;[\s\S]*?if \(etat\.feuilleArbre\) afficherCategoriesPourSousNiveau\(\)/);
});

test('le contexte catalogue privilégie la dernière feuille du chemin au nœud parent', () => {
  assert.match(navigation, /const pathLeaf=\(Array\.isArray\(etat\.cheminArbre\)\?etat\.cheminArbre:\[\]\)\.at\(-1\)/);
  assert.match(navigation, /const activeTreeLeaf=Array\.isArray\(pathLeaf\?\.matieres\)\?pathLeaf:null/);
  assert.match(navigation, /etat\.classe \|\| activeTreeLeaf \|\| etat\.feuilleArbre \|\| etat\.sousNiveau/);
});

test('une branche sans matières efface l’ancienne feuille sélectionnée', () => {
  assert.match(navigation, /etat\.feuilleArbre=null;\s*if \(Array\.isArray\(enfant\.matieres\)\)/);
});

test('la reconstruction du catalogue conserve la clé canonique de chaque nœud', () => {
  assert.match(parcours, /obj=\{id:compat\.legacy_id\|\|n\.node_key,node_key:n\.node_key,nom:n\.name\}/);
});

test('les associations pédagogiques sont paginées avec un ordre déterministe', () => {
  assert.match(parcours, /const linksPath='\/rest\/v1\/'\+LINK_TABLE\+'\?select=\*&order=node_id\.asc,subject_id\.asc,sort_order\.asc'/);
});

test('les deux scripts modifiés utilisent une nouvelle clé de cache', () => {
  assert.match(html, /aurore-navigation\.js\?v=20261230-catalogue-subject-context-v2/);
  assert.match(html, /aurore-admin-parcours\.js\?v=20261230-catalogue-subject-context-v2/);
});
