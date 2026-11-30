#!/usr/bin/env node
// Adds a type correction sent from the app (as a GitHub issue) to
// corrections.json. Run by .github/workflows/corrections.yml with the
// issue's text in the ISSUE_BODY environment variable.
//
// The issue contains a ```json block like:
//   { "title": "...", "url": "https://...", "type": "other", "was": "rave" }

import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TYPES, explain } from '../lib/classify.mjs';
import { findEvent, caseFrom, saveCase } from '../lib/fixcases.mjs';
import { readdir } from 'node:fs/promises';
import { validateCorrection, addCorrection, applyCorrections } from '../lib/corrections.mjs';
import { keyFromPassword, encryptJson, decryptJson, isEnvelope } from '../docs/js/crypto.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function parseIssueBody(body) {
  const m = String(body || '').match(/```(?:json)?\s*([\s\S]*?)```/);
  if (!m) return null;
  try {
    return JSON.parse(m[1]);
  } catch {
    return null;
  }
}

async function main() {
  const raw = parseIssueBody(process.env.ISSUE_BODY);
  const { correction, error } = validateCorrection(raw, TYPES.map((t) => t.id));
  if (error) {
    console.log(`Not added: ${error}.`);
    process.exit(1);
  }
  const file = path.join(ROOT, 'corrections.json');
  let current = { corrections: [] };
  try {
    current = JSON.parse(await readFile(file, 'utf8'));
  } catch {
    // first correction
  }
  const updated = addCorrection(current, correction);
  await writeFile(file, JSON.stringify(updated, null, 1) + '\n');
  // Also fix today's published events so the change shows straight away
  // (decrypting and re-encrypting them when the site is password-protected).
  const plainFile = path.join(ROOT, 'docs', 'data', 'events.json');
  const encFile = path.join(ROOT, 'docs', 'data', 'events.enc.json');
  try {
    if (process.env.DATA_PASSWORD && existsSync(encFile)) {
      const key = await keyFromPassword(process.env.DATA_PASSWORD);
      const data = await decryptJson(JSON.parse(await readFile(encFile, 'utf8')), key);
      if (applyCorrections(data.events || [], updated)) await writeFile(encFile, JSON.stringify(await encryptJson(data, key)));
    } else {
      const data = JSON.parse(await readFile(plainFile, 'utf8'));
      if (applyCorrections(data.events || [], updated)) await writeFile(plainFile, JSON.stringify(data, null, 1));
    }
  } catch {
    // no published events yet: the next daily collection applies it
  }
  const label = TYPES.find((t) => t.id === correction.type).label;
  console.log(`Added: "${correction.title || correction.url}" is now "${label}". It applies from now on.`);

  // Why the rules got it wrong, and the event kept as a test case.
  const event = findEvent(correction, await collectedEvents());
  if (!event) {
    console.log('\nThis event wasn\'t in the latest collected data, so there\'s no explanation or test case for it.');
    return;
  }
  console.log(`\n**Why it was sorted that way**\n\n${explain(event, correction.type)}`);
  const n = await saveCase(path.join(ROOT, 'fixtures', 'type-fixes.json'), caseFrom(event, correction));
  console.log(`\nSaved as test case ${n} in fixtures/type-fixes.json: the tests now check whether the sorting rules get this event right on their own.`);
}

/** Every event from the latest collection, with its source categories (decrypted if needed). */
async function collectedEvents() {
  const dir = path.join(ROOT, 'docs', 'data', 'sources');
  const key = process.env.DATA_PASSWORD ? await keyFromPassword(process.env.DATA_PASSWORD) : null;
  const out = [];
  for (const name of await readdir(dir).catch(() => [])) {
    try {
      let data = JSON.parse(await readFile(path.join(dir, name), 'utf8'));
      if (isEnvelope(data)) data = key ? await decryptJson(data, key) : null;
      for (const e of data?.events || []) out.push({ ...e, _src: e._src || data.id });
    } catch {
      // unreadable source file: skip it
    }
  }
  return out;
}

if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))) main();
