import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const runtime=await readFile(new URL('../js/aurore-personal-end-runtime.js',import.meta.url),'utf8');
const wiki=await readFile(new URL('../js/aurore-wikipedia-feature.js',import.meta.url),'utf8');
const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
const css=await readFile(new URL('../css/hesed-category-cards-responsive.css',import.meta.url),'utf8');
test('la recherche accueil utilise le parcours Hesed prioritaire à chaque validation',()=>{
 assert.match(html,/auroreRechercherAvecPrioriteHesed\(value\)/);
 assert.match(html,/form\.addEventListener\('submit'/);
 assert.match(html,/input\.addEventListener\('keydown'/);
});
test('le moteur global générique ne concurrence plus la recherche accueil',()=>{
 assert.match(runtime,/\['headerSearchInput'\]\.forEach/);
 assert.match(runtime,/\['headerSearchInput'\]\.forEach/);
 assert.match(runtime,/\['headerSearchInput','homeSearchInput'\]\.forEach/); // synchronisation des champs uniquement, sans écouteur de recherche d'accueil
});
test('les résultats Hesed sont groupés par catégorie',()=>{
 assert.match(wiki,/hesed-search-groups/);
 assert.match(wiki,/hesed-search-category-heading/);
 assert.match(wiki,/categoryOf=doc=>String/);
});
test('le chargement et les catégories ont une animation accessible',()=>{
 assert.match(css,/hesedSearchGroupIn/);
 assert.match(css,/prefers-reduced-motion:reduce/);
});
