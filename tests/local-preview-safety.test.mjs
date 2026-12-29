import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const config = readFileSync(new URL('../api/supabase-config.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const auth = readFileSync(new URL('../js/aurore-auth-bootstrap.js', import.meta.url), 'utf8');

test('la configuration Supabase de production reste injectée côté serveur', () => {
  assert.match(config, /process\.env\.SUPABASE_URL/);
  assert.match(config, /process\.env\.SUPABASE_ANON_KEY/);
  assert.doesNotMatch(config, /HES_LOCAL_PREVIEW\s*=\s*true/);
  assert.doesNotMatch(config, /eyJhbGciOi/);
});

test('la page charge la configuration Supabase depuis son propre domaine', () => {
  assert.match(html, /src="\/api\/supabase-config\.js"/);
  assert.doesNotMatch(html, /src="https:\/\/hesed-archives\.vercel\.app\/api\/supabase-config\.js"/);
});

test('les garde-fous de prévisualisation ne s’activent que si le drapeau local existe', () => {
  assert.match(html, /if \(window\.HES_LOCAL_PREVIEW\)/);
  assert.match(auth, /window\.HES_SUPABASE_URL/);
  assert.match(auth, /window\.HES_SUPABASE_ANON_KEY/);
});
