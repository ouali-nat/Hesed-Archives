import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const script = await readFile(new URL('../js/hesed-library-cards.js', import.meta.url), 'utf8');
const css = await readFile(new URL('../css/hesed-library-cards.css', import.meta.url), 'utf8');
const migration = await readFile(new URL('../supabase/migrations/20261229165834_hesed_library_cards.sql', import.meta.url), 'utf8');
const gifMigration = await readFile(new URL('../supabase/migrations/20261229173500_hesed_library_cards_gif_support.sql', import.meta.url), 'utf8');

test('l’accueil affiche un seul accès à la bibliothèque et garde ses rayons hors de l’accueil', () => {
  const homeStart = html.indexOf('id="screen-home"');
  const libraryStart = html.indexOf('id="screen-livres"');
  const experience = html.indexOf('id="hesedLibraryExperience"');
  assert.ok(homeStart >= 0 && libraryStart > homeStart && experience > libraryStart);
  const homeMarkup = html.slice(homeStart, libraryStart);
  assert.doesNotMatch(homeMarkup, /hesedLibraryExperience|genreGrid|hesedCardsCarousel/);
  assert.match(homeMarkup, /id="btnLivres"/);
  assert.equal((html.match(/id="hesedLibraryExperience"/g) || []).length, 1);
  assert.match(html.slice(libraryStart), /class="hesed-home-library"/);
  assert.match(html.slice(libraryStart), /id="genreGrid"/);
  assert.match(html.slice(libraryStart), /id="hesedCardsCarousel"/);
  assert.match(html.slice(libraryStart), /data-back="home"/);
});

test('les liens de partage /s/ chargent les ressources du site depuis la racine', () => {
  assert.match(html, /<base href="\/">/);
  const sharedUrl = new URL('/s/35a0e1cd4031ccb09540', 'https://hesed-archives.vercel.app');
  const documentBase = new URL('/', sharedUrl);
  assert.equal(new URL('css/aurora-base.css', documentBase).pathname, '/css/aurora-base.css');
  assert.equal(new URL('js/aurore-section-sharing-runtime.js', documentBase).pathname, '/js/aurore-section-sharing-runtime.js');
  assert.equal(new URL('api/supabase-config.js', documentBase).pathname, '/api/supabase-config.js');
  assert.match(html, /aurore-section-sharing-runtime\.js\?v=20261229-shared-route-root-assets-v1/);
});

test('les deux espaces gardent leurs onglets et panneaux accessibles', () => {
  assert.match(html, /data-hesed-library-tab="library"[^>]*role="tab"/);
  assert.match(html, /data-hesed-library-tab="cards"[^>]*role="tab"/);
  assert.match(html, /data-hesed-library-page="library"/);
  assert.match(html, /data-hesed-library-page="cards"/);
  assert.match(html, /id="hesedCardsCarousel"/);
  assert.match(html, /id="hesedCardImagesInput"[^>]*multiple/);
  assert.doesNotMatch(html, /hesedCardCoverInput|hesedCardFileInput/);
});

test('la galerie masonry affiche les images en continu et conserve le téléchargement individuel', () => {
  assert.match(script, /pointerup/);
  assert.match(script, /activeScreen\?\.id !== 'screen-livres'/);
  assert.match(script, /libraryExperience\?\.dataset\.page !== 'library'/);
  assert.match(script, /if \(current !== 'library'\) return;/);
  assert.match(script, /\.hesed-card-carousel-stage,\.hesed-cards-masonry,#hesedCardsCarousel/);
  assert.doesNotMatch(script, /current === 'cards' && dx > 0/);
  assert.match(script, /Les rayons sont chargés uniquement lorsque l’utilisateur ouvre Bibliothèque/);
  assert.doesNotMatch(script, /void allerLivres\(\)/);
  assert.match(script, /hesed:library-inner-page/);
  assert.match(script, /hesed-cards-masonry/);
  assert.match(script, /groupCardSlides/);
  assert.match(script, /collections\.forEach/);
  assert.match(script, /collection\.slides/);
  assert.match(script, /async function showSlide/);
  assert.match(script, /showSlide\(activeSlide \+ \(dx < 0 \? 1 : -1\)\)/);
  assert.match(script, /hesed-card-carousel-dots/);
  assert.match(script, /created_at/);
  assert.match(script, /is-image-unavailable/);
  assert.match(script, /hesed-card-loading/);
  assert.match(script, /media\.setAttribute\('aria-busy', 'true'\)/);
  assert.match(script, /loading\.remove\(\)/);
  assert.match(script, /image\.loading = absoluteIndex < 4 \? 'eager' : 'lazy'/);
  assert.match(script, /Image indisponible/);
  assert.doesNotMatch(script, /CARDS_PER_PAGE|setPage|hesedCardsPrevious|hesedCardsNext/);
  assert.doesNotMatch(html, /hesed-cards-navigation|hesedCardsPrevious|hesedCardsNext|hesedCardsDots/);
  assert.match(script, /Options de '\s*\+ \(collection\.title/);
  assert.match(script, /Télécharger/);
  assert.match(script, /URL\.createObjectURL\(blob\)/);
});

test('l’administration expose le CRUD, les limites de fichiers et la publication contrôlée', () => {
  assert.match(html, /data-tab="library-cards"/);
  assert.match(html, /data-panel="library-cards"/);
  assert.match(script, /MAX_IMAGE = 8 \* 1024 \* 1024/);
  assert.match(script, /MAX_IMAGES_PER_BATCH = 10/);
  assert.match(script, /const files = Array\.from\(\$\('hesedCardImagesInput'\)\?\.files \|\| \[\]\)/);
  assert.match(script, /const assets = await Promise\.all\(files\.map/);
  assert.match(script, /cover_url: asset\.url[\s\S]*file_url: asset\.url/);
  assert.match(script, /session\.role !== 'admin'/);
  assert.match(script, /published_at: publish ?/);
  assert.match(script, /method: wasEditing \? 'PATCH' : 'POST'/);
  assert.match(script, /method: 'DELETE'/);
});

test('la table limite les lectures publiques aux cartes publiées et protège les mutations', () => {
  assert.match(migration, /using \(status = 'published'\)/);
  assert.match(gifMigration, /'image\/gif'/);
  assert.match(migration, /with check \(public\.is_admin\(\) and created_by = \(select auth\.uid\(\)\)\)/);
  assert.match(migration, /using \(public\.is_admin\(\)\)/);
});

test('le design conserve les visuels entiers et propose une navigation tactile', () => {
  assert.match(css, /object-fit:contain/);
  assert.match(css, /touch-action:pan-y/);
  assert.match(css, /hesedCardEnter/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /hesed-library-card-menu-button/);
  assert.match(css, /hesed-card-selected-image/);
  assert.match(css, /column-count:2/);
  assert.match(css, /break-inside:avoid/);
  assert.match(css, /height:auto!important/);
  assert.match(css, /aspect-ratio:auto!important/);
  assert.match(css, /hesed-card-image-fallback/);
  assert.match(css, /hesed-card-carousel-stage/);
  assert.match(css, /hesed-card-carousel-dots/);
  assert.match(css, /touch-action:pan-y pinch-zoom/);
  assert.match(css, /object-fit:contain/);
  assert.match(css, /hesedCardDownloadSpin/);
  assert.match(css, /hesedCardShimmer/);
  assert.match(css, /hesed-card-loading-shimmer/);
  assert.match(css, /hesedCardReveal/);
  assert.match(css, /prefers-reduced-motion:reduce/);
  assert.match(css, /html\[data-theme=\"dark\"\]/);
});
