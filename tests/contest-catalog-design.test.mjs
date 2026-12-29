import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const js = await readFile(new URL('../js/hesed-contests-community.js', import.meta.url), 'utf8');
const css = await readFile(new URL('../css/hesed-category-cards-responsive.css', import.meta.url), 'utf8');
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');

test('les cartes de concours reprennent la structure épurée des portes pédagogiques', () => {
  assert.match(js, /className='home-five-level hesed-contest-door'/);
  assert.match(js, /home-door-cover-stack hesed-contest-cover-stack/);
  assert.doesNotMatch(js, /Préparation · '\+\(c\.symbol/);
  assert.match(css, /#homeContestCards\.home-five-levels\{display:grid!important;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
});

test('les aperçus utilisent les couvertures réelles des documents de concours', () => {
  assert.match(js, /hesed_list_contest_resources/);
  assert.match(js, /p_resource_type:'Document'/);
  assert.match(js, /auroreAppliquerCouverturePremierePage/);
});

test('les ressources de concours ne sont pas supprimées de la navigation', () => {
  assert.match(js, /function openCategory\(c\)/);
  assert.match(js, /function openResources\(type\)/);
  assert.match(html, /homeContestCards/);
});
