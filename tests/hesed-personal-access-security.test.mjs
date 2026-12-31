import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const ui=await readFile(new URL('../js/aurore-personal-actions.js',import.meta.url),'utf8');
const sql=await readFile(new URL('../supabase/migrations/20261231081045_hesed_personal_access_codes.sql',import.meta.url),'utf8');
const edge=await readFile(new URL('../supabase/functions/hesed-personal-access-code/index.ts',import.meta.url),'utf8');
test('le code personnel est vérifié côté serveur et lié au JWT authentifié',()=>{assert.match(ui,/functions\/v1\/hesed-personal-access-code/);assert.match(edge,/auth\.getUser\(\)/);assert.match(edge,/p_user_id:user\.id/);});
test('le code est stocké sous forme bcrypt et inaccessible aux clients',()=>{assert.match(sql,/extensions\.crypt\(p_new_code,extensions\.gen_salt\('bf',12\)\)/);assert.match(sql,/enable row level security/);assert.match(sql,/to service_role/);assert.match(sql,/revoke all on table public\.hesed_personal_access_codes from anon, authenticated, public/);});
test('cinq échecs déclenchent un verrouillage serveur temporaire',()=>{assert.match(sql,/failed_attempts\+1>=5 then now\(\)\+interval '15 minutes'/);});
test('l’espace se verrouille après cinq minutes et au retour de l’arrière-plan',()=>{assert.match(ui,/CODE_PERSONNEL_IDLE_MS=5\*60\*1000/);assert.match(ui,/securityRelock/);assert.match(ui,/visibilitychange/);assert.match(ui,/pagehide/);assert.match(ui,/pageshow/);assert.match(ui,/verrouillerEspacePersonnel\('resume'\)/);});
test('les anciennes empreintes locales sont migrées puis supprimées',()=>{assert.match(ui,/await appelerCodePersonnel\('set',value\)/);assert.match(ui,/localStorage\.removeItem\(KEY_CODE\+userKey\(\)\)/);});

test('les nouveaux codes utilisent six à huit chiffres et les modifications vérifient l’ancien code',()=>{assert.match(ui,/\^\[0-9\]\{6,8\}\$/);assert.match(ui,/appelerCodePersonnel\('change',normalizedCurrent,value\)/);});

test('la création transmet le nouveau code dans le champ attendu par Supabase',()=>{
  assert.match(ui,/code:action==='set'\?undefined:code/);
  assert.match(ui,/nouveau_code:nouveauCode\|\|\(action==='set'\?code:undefined\)/);
});
