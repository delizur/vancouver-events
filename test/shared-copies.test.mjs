// The web app's copies of lib/ics.mjs and lib/time.mjs must match the originals.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SHARED, sharedCopy } from '../scripts/sync-shared.mjs';

test('docs/js/shared/ is up to date (run node scripts/sync-shared.mjs if not)', async () => {
  for (const name of SHARED) {
    const copy = readFileSync(new URL(`../docs/js/shared/${name}.js`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    assert.equal(copy, await sharedCopy(name), `docs/js/shared/${name}.js is out of date`);
  }
});
