#!/usr/bin/env node
// The web app can only load files inside docs/, so the collector's iCal
// reader, time helpers and fix rules (lib/ics, time, corrections, dedupe,
// removals .mjs) are copied to
// docs/js/shared/ for importing calendar files and showing approved fixes.
//
//   node scripts/sync-shared.mjs          write the copies
//   (test/shared-copies.test.mjs fails if they are out of date)

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SHARED = ['ics', 'time', 'corrections', 'dedupe', 'removals'];

/** The browser copy of lib/<name>.mjs: .js imports, plus a header. */
export async function sharedCopy(name) {
  const src = await readFile(path.join(ROOT, 'lib', `${name}.mjs`), 'utf8');
  const body = src.replace(/\r\n/g, '\n').replace(/from '\.\/(\w+)\.mjs'/g, "from './$1.js'");
  return `// COPY of lib/${name}.mjs for the web app. Edit lib/${name}.mjs, then run\n// node scripts/sync-shared.mjs.\n\n${body}`;
}

async function main() {
  const dir = path.join(ROOT, 'docs', 'js', 'shared');
  await mkdir(dir, { recursive: true });
  for (const name of SHARED) await writeFile(path.join(dir, `${name}.js`), await sharedCopy(name));
  console.log(`Copied ${SHARED.map((n) => `lib/${n}.mjs`).join(', ')} to docs/js/shared/`);
}

if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))) main();
