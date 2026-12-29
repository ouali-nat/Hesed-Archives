import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const script = await readFile(new URL('../js/hesed-library-cards.js', import.meta.url), 'utf8');
const css = await readFile(new URL('../css/hesed-library-cards.css', import.meta.url), 'utf8');
const migration = await readFile(new URL('../supabase/migrations/20261229165834_hesed_library_cards.sql', import.meta.url), 'utf8');

test('la page Bibliothèque contient les deux onglets et leurs panneaux accessibles', () => {
  assert.match(html, /data-hesed-library-tab="library"[^>]*role="tab"/);
  assert.match(html, /data-hesed-library-tab="cards"[^>]*role="tab"/);
  assert.match(html, /data-hesed-library-page="library"/);
  assert.match(html, /data-hesed-library-page="cards"/);
  assert.match(html, /id="hesedCardsCarousel"/);
});

test('le carrousel permet de passer de carte en carte et d’ouvrir les options de téléchargement', () => {
  assert.match(script, /pointerup/);
  assert.match(script, /start\.screen === 'screen-home'/);
  assert.match(script, /typeof allerLivres === 'function'/);
  assert.match(script, /hesed:library-inner-page/);
  assert.match(script, /stepSlot|setPage/);
  assert.match(script, /current === 'cards' && event\.target\.closest\('\.hesed-library-card'\)/);
  assert.match(script, /Options de téléchargement/);
  assert.match(script, /Télécharger/);
  assert.match(script, /URL\.createObjectURL\(blob\)/);
});

test('l’administration expose le CRUD, les limites de fichiers et la publication contrôlée', () => {
  assert.match(html, /data-tab="library-cards"/);
  assert.match(html, /data-panel="library-cards"/);
  assert.match(script, /MAX_COVER = 8 \* 1024 \* 1024/);
  assert.match(script, /MAX_FILE = 60 \* 1024 \* 1024/);
  assert.match(script, /session\.role !== 'admin'/);
  assert.match(script, /published_at: publish ?/);
  assert.match(script, /method: editingId \? 'PATCH' : 'POST'/);
  assert.match(script, /method: 'DELETE'/);
});

test('la table limite les lectures publiques aux cartes publiées et protège les mutations', () => {
  assert.match(migration, /using \(status = 'published'\)/);
  assert.match(migration, /with check \(public\.is_admin\(\) and created_by = \(select auth\.uid\(\)\)\)/);
  assert.match(migration, /using \(public\.is_admin\(\)\)/);
});

test('le design conserve les visuels entiers et propose une navigation tactile', () => {
  assert.match(css, /object-fit:contain/);
  assert.match(css, /touch-action:pan-y/);
  assert.match(css, /hesedCardEnter/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /hesed-library-card-menu-button/);
});
