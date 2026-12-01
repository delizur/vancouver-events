#!/usr/bin/env node
// Events removed because of an error, grouped by reason, to find causes:
//   node scripts/check-removals.mjs
// Duplicates are checked against the merging rules as they are now.

import path from 'node:path';
import { REASONS, checkDuplicates, isError, whyNotMerged } from '../lib/removals.mjs';
import { ROOT, readJson } from './published.mjs';

const file = await readJson(path.join(ROOT, 'removals.json'), { removals: [] });
const errors = file.removals.filter(isError);
console.log(`${file.removals.length} removed, ${errors.length} because of an error.`);
for (const [reason, text] of Object.entries(REASONS)) {
  const list = errors.filter((r) => r.reason === reason);
  if (!list.length) continue;
  console.log(`\n## ${text} (${list.length})`);
  for (const r of list) {
    console.log(`- "${r.title}" ${r.date}${r.start ? ` ${r.start}` : ''}${r.venue ? ` @ ${r.venue}` : ''} [${(r.evidence?.event?.sources || []).map((s) => s.name).join(', ')}]${r.note ? ` (${r.note})` : ''}`);
    const t = r.evidence?.twin;
    if (reason === 'duplicate' && t) console.log(`    of "${t.title}" ${t.date} ${t.start || ''} @ ${t.venue}: ${whyNotMerged({ ...r.evidence.event, _src: r.evidence.event.src }, { ...t, _src: t.src }).join('; ')}`);
  }
}
const { pairs, merged } = checkDuplicates(file);
if (pairs.length) console.log(`\n${merged.length} of ${pairs.length} removed duplicates would be merged by the rules now.`);
