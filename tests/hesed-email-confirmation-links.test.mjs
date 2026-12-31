import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const workflow = readFileSync(new URL('../.github/workflows/android-apk.yml', import.meta.url), 'utf8');
const assetLinks = JSON.parse(readFileSync(new URL('../.well-known/assetlinks.json', import.meta.url), 'utf8'));
const capacitor = JSON.parse(readFileSync(new URL('../android-app/capacitor.config.json', import.meta.url), 'utf8'));
const template = readFileSync(new URL('../supabase/templates/confirmation.html', import.meta.url), 'utf8');
const auth = readFileSync(new URL('../js/aurore-access-lock.js', import.meta.url), 'utf8');

test('le domaine de confirmation est déclaré comme Android App Link vérifié', () => {
  assert.match(workflow, /<intent-filter android:autoVerify="true">[\s\S]*?<data android:scheme="https" android:host="hesed-archives\.vercel\.app"\s*\/>[\s\S]*?<\/intent-filter>/);
  assert.equal(capacitor.server.url, 'https://hesed-archives.vercel.app');
});

test('les Digital Asset Links ciblent exactement le package Android Hesed', () => {
  assert.ok(assetLinks.some(entry => entry.target?.namespace === 'android_app' && entry.target.package_name === capacitor.appId && entry.relation?.includes('delegate_permission/common.handle_all_urls')));
});

test('le modèle e-mail utilise le logo public et le lien de confirmation Supabase', () => {
  assert.match(template, /<img[^>]+src="https:\/\/pub-[^\"]+\.r2\.dev\/site-logo-[^\"]+\.png"/);
  assert.match(template, /href="\{\{ \.ConfirmationURL \}\}"/);
  assert.match(template, /alt="Logo Hesed Archives"/);
});

test('inscription et renvoi utilisent le même callback de confirmation', () => {
  assert.equal((auth.match(/emailRedirectTo:redirectConfirmation\(\)/g) || []).length, 2);
  assert.match(auth, /const redirectConfirmation=\(\)=>window\.location\.origin\+window\.location\.pathname/);
});
