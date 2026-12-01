#!/usr/bin/env node
// Removes an event (or brings one back) from an issue the app opened. Run by
// .github/workflows/corrections.yml with ISSUE_TITLE and ISSUE_BODY set.
// "Remove event: …" adds to removals.json; "Restore event: …" takes it out.

import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { validateRemoval, addRemoval, restoreRemoval, applyRemovals, matches, explainRemoval, evidence, publicList, isError, REASONS } from '../lib/removals.mjs';
import { todayLocal } from '../lib/time.mjs';
import { ROOT, parseIssueBody, readJson, openPublished, collectedEvents, quiet } from './published.mjs';

const FILE = path.join(ROOT, 'removals.json');
// The reply is posted on GitHub, where "@name" in an event's title or source
// would notify whoever has that name.
const say = (text) => console.log(quiet(text));

async function main() {
  const today = todayLocal();
  const { removal, error } = validateRemoval(parseIssueBody(process.env.ISSUE_BODY), today);
  if (error) {
    say(`Not saved: ${error}.`);
    process.exit(1);
  }
  const current = await readJson(FILE, { removals: [] });
  const what = `"${removal.title}" (${removal.scope === 'all' ? 'every date' : removal.date})`;
  const pub = await openPublished();

  if (/^Restore event:/i.test(process.env.ISSUE_TITLE || '')) {
    const { file, found } = restoreRemoval(current, removal);
    if (!found) {
      say(`${what} isn't on the list of removed events, so there was nothing to restore.`);
      return;
    }
    await writeFile(FILE, `${JSON.stringify(file, null, 1)}\n`);
    if (pub) {
      pub.data.removals = publicList(file);
      await pub.save();
    }
    say(`Restored ${what}. It comes back with the next collection, if it's still listed.`);
    return;
  }

  const published = pub?.data?.events || [];
  const collected = await collectedEvents();
  const event = published.find((e) => matches(e, removal)) || null;
  const { text, twin } = explainRemoval(removal, event, published, collected);
  if (isError(removal)) removal.evidence = evidence(event, twin, collected);
  const updated = addRemoval(current, removal, today);
  await writeFile(FILE, `${JSON.stringify(updated, null, 1)}\n`);
  let n = 0;
  if (pub) {
    const res = applyRemovals(published, updated);
    n = res.removed.length;
    pub.data.events = res.events;
    pub.data.removals = publicList(updated);
    await pub.save();
  }
  say(`Removed ${what} on every device (${n} event${n === 1 ? '' : 's'} taken off the calendar now).\nReason: ${REASONS[removal.reason]}.`);
  if (isError(removal)) say(`\n${text}\n\nKept in removals.json so the cause can be looked into.`);
  say('\nTo undo this: Menu → Removed → Restore in the app.');
}

main();
