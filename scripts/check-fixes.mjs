#!/usr/bin/env node
// How the sorting rules do on every "Wrong type" fix you've sent:
//   node scripts/check-fixes.mjs
// Lists the fixes the rules still get wrong on their own, with the reasons,
// so a rules change can be checked against all of them.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCases, checkCases } from '../lib/fixcases.mjs';
import { explain } from '../lib/classify.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cases = await loadCases(path.join(ROOT, 'fixtures', 'type-fixes.json'));
const { right, wrong } = checkCases(cases);
console.log(`${right.length} of ${cases.length} past fixes are sorted right by the rules alone.`);
for (const w of wrong) {
  const c = w.case;
  console.log(`\n## "${c.title}" (fixed to ${c.expected}, added ${c.added})`);
  console.log(explain({ title: c.title, description: c.description || '', _hints: c.hints || [] }, c.expected));
}
