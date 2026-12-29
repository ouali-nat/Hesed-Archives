import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const script = await readFile(new URL('../js/hesed-ad-crossfade.js', import.meta.url), 'utf8');

test('les deux images et toutes les variantes d’une campagne sont préchargées avant le premier glissement', () => {
  assert.match(script, /function prechargerImagesAlternance\(groups\)/);
  assert.match(script, /image\.decoding='async'/);
  assert.match(script, /image\.loading='eager'/);
  assert.match(script, /prechargerImagesAlternance\(\[\.\.\.paidGroups,\.\.\.regularGroups\]\)/);
  assert.match(script, /media\.style\.touchAction='pan-y'/);
  assert.match(script, /stepSlot\(slot,dx<0\?1:-1\)/);
});
