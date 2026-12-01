#!/usr/bin/env node
// Adds a type correction sent from the app (as a GitHub issue) to
// corrections.json. Run by .github/workflows/corrections.yml with the
// issue's text in the ISSUE_BODY environment variable.
//
// The issue contains a ```json block like:
//   { "title": "...", "url": "https://...", "type": "other", "was": "rave" }

import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { TYPES, explain } from '../lib/classify.mjs';
import { findEvent, caseFrom, saveCase } from '../lib/fixcases.mjs';
import { validateCorrection, addCorrection, applyCorrections } from '../lib/corrections.mjs';
import { ROOT, parseIssueBody, readJson, openPublished, collectedEvents, quiet } from './published.mjs';

export { parseIssueBody };

async function main() {
  const raw = parseIssueBody(process.env.ISSUE_BODY);
  const { correction, error } = validateCorrection(raw, TYPES.map((t) => t.id));
  if (error) {
    console.log(`Not added: ${error}.`);
    process.exit(1);
  }
  const file = path.join(ROOT, 'corrections.json');
  const current = await readJson(file, { corrections: [] });
  const updated = addCorrection(current, correction);
  await writeFile(file, JSON.stringify(updated, null, 1) + '\n');
  // Also fix today's published events so the change shows straight away
  // (decrypting and re-encrypting them when the site is password-protected).
  const pub = await openPublished(); // none yet: the next daily collection applies it
  if (pub && applyCorrections(pub.data.events || [], updated)) await pub.save();
  const label = TYPES.find((t) => t.id === correction.type).label;
  console.log(quiet(`Added: "${correction.title || correction.url}" is now "${label}". It applies from now on.`));

  // Why the rules got it wrong, and the event kept as a test case.
  const event = findEvent(correction, await collectedEvents());
  if (!event) {
    console.log('\nThis event wasn\'t in the latest collected data, so there\'s no explanation or test case for it.');
    return;
  }
  console.log(quiet(`\n**Why it was sorted that way**\n\n${explain(event, correction.type)}`));
  const n = await saveCase(path.join(ROOT, 'fixtures', 'type-fixes.json'), caseFrom(event, correction));
  console.log(`\nSaved as test case ${n} in fixtures/type-fixes.json: the tests now check whether the sorting rules get this event right on their own.`);
}

if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))) main();
