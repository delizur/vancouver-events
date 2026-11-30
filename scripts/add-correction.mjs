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
import { TYPES } from '../lib/classify.mjs';
import { validateCorrection, addCorrection, applyCorrections } from '../lib/corrections.mjs';
import { keyFromPassword, encryptJson, decryptJson } from '../docs/js/crypto.js';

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
}

if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))) main();
