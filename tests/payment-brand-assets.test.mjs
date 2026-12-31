import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const navigation = await readFile(new URL('../js/aurore-navigation.js', import.meta.url), 'utf8');
const cardsScript = await readFile(new URL('../js/hesed-library-cards.js', import.meta.url), 'utf8');
const billing = await readFile(new URL('../js/hesed-cloud-billing.js', import.meta.url), 'utf8');
const vercel = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));

test('Vercel publie le dossier statique qui contient les trois logos', async () => {
  assert.ok(vercel.builds.some(build => build.src === 'assets/**' && build.use === '@vercel/static'));
  for (const asset of ['orange-money-logo.webp', 'moov-money-logo.webp', 'hesed-logo.png']) {
    const info = await stat(new URL('../assets/payment/' + asset, import.meta.url));
    assert.ok(info.size > 0, asset + ' doit exister et ne pas être vide');
    assert.match(html, new RegExp('/assets/payment/' + asset.replaceAll('.', '\\.') + ''));
  }
});

test('les trois logos sont préchargés et disposent d’une image locale de secours', () => {
  for (const asset of ['orange-money-logo.webp', 'moov-money-logo.webp', 'hesed-logo.png']) {
    assert.match(html, new RegExp('rel="preload"[^>]+/assets/payment/' + asset.replaceAll('.', '\\.') ));
    assert.match(billing, new RegExp('/assets/payment/' + asset.replaceAll('.', '\\.') ));
  }
  assert.match(billing, /hc-logo-fallback/);
  assert.match(billing, /data-logo-state="error"/);
  assert.match(html, /id="brandLogo"><img src="\/assets\/payment\/hesed-logo\.png"/);
});

test('les commandes de thème et de couleur restent dans l’en-tête global', () => {
  const start = html.indexOf('<header class="hesed-organic-site-header">');
  const end = html.indexOf('</header>', start);
  assert.ok(start >= 0 && end > start);
  const header = html.slice(start, end);
  assert.match(header, /id="themeSwitch"/);
  assert.match(header, /id="colorThemePicker"/);
  assert.doesNotMatch(html, /id="homeThemeControls"|id="libraryThemeControls"/);
  assert.doesNotMatch(navigation, /synchroniserCommandesApparence|homeThemeControls|libraryThemeControls/);
});

test('les actions de paiement restent espacées dans une colonne sur mobile', () => {
  assert.match(billing, /<div class="hc-payment-actions">/);
  assert.match(billing, /hc-payment-actions\{display:grid;grid-template-columns:minmax\(0,1fr\);gap:11px/);
  assert.match(billing, /hc-payment-actions>\.hc-order-button[^}]*margin:0/);
});

test('le balayage du carrousel des cartes ne commute jamais vers les onglets de bibliothèque', () => {
  assert.match(cardsScript, /\.hesed-card-carousel-stage,\.hesed-cards-masonry,#hesedCardsCarousel/);
  assert.match(cardsScript, /libraryExperience\?\.dataset\.page !== 'library'/);
  assert.match(cardsScript, /if \(current !== 'library'\) return;/);
  assert.doesNotMatch(cardsScript, /else if \(current === 'cards' && dx > 0\) switchLibraryPage\('library'\)/);
  assert.match(html, /aurore-navigation\.js\?v=20261231-card-carousel-swipe-guard-v4/);
});
