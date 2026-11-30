// Your "Wrong type" fixes as test cases (fixtures/type-fixes.json, real
// collected events). Rules don't have to get every fix right on their own
// (that's what the fixes are for), so this reports rather than fails: run
// `node scripts/check-fixes.mjs` for the full list.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { loadCases, checkCases } from '../lib/fixcases.mjs';
import { TYPES } from '../lib/classify.mjs';

const FILE = fileURLToPath(new URL('../fixtures/type-fixes.json', import.meta.url));

test('past type fixes: how many the sorting rules now get right on their own', async (t) => {
  const cases = await loadCases(FILE);
  const ids = TYPES.map((x) => x.id);
  for (const c of cases) assert.ok(ids.includes(c.expected), `unknown type "${c.expected}" for "${c.title}"`);
  const { right, wrong } = checkCases(cases);
  t.diagnostic(`${right.length} of ${cases.length} past fixes sorted right by the rules alone`);
  for (const w of wrong) t.diagnostic(`still wrong: "${w.case.title}" -> ${w.got} (fixed to ${w.case.expected})`);
});
