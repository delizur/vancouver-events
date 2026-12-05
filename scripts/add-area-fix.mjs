#!/usr/bin/env node
// Saves a neighbourhood correction sent from the app ("Wrong area?" → a
// GitHub issue titled "Area fix: ...") in areas.json. Run by
// .github/workflows/corrections.yml with the issue's text in ISSUE_BODY.
//
// The issue contains a ```json block like:
//   { "venue": "Rio Theatre", "title": "...", "date": "2026-12-05", "area": "Mount Pleasant" }
// With a venue it applies to every event there; without one, to that event's name.

import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { AREA_NAMES, venueKey } from '../docs/js/places.js';
import { ROOT, parseIssueBody, readJson, openPublished, quiet } from './published.mjs';

const str = (s, max) => String(s ?? '').replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, max);

/** { fix } or { error }. */
export function validateAreaFix(raw, today) {
  if (!raw || typeof raw !== 'object') return { error: 'No area fix found' };
  if (!AREA_NAMES.has(raw.area)) return { error: `Unknown area "${str(raw.area, 60)}"` };
  const venue = str(raw.venue, 120) || null;
  const title = str(raw.title, 200) || null;
  if (!venueKey(venue) && !title) return { error: 'An area fix needs the venue or the event name' };
  return { fix: { venue: venueKey(venue) ? venue : null, title: venueKey(venue) ? null : title, area: raw.area, added: today } };
}

/** Add or replace (one fix per venue, or per name). */
export function addAreaFix(file, fix) {
  const same = (x) => (fix.venue ? venueKey(x.venue) === venueKey(fix.venue) : !x.venue && x.title === fix.title);
  return { fixes: [...(file?.fixes || []).filter((x) => !same(x)), fix] };
}

async function main() {
  const { fix, error } = validateAreaFix(parseIssueBody(process.env.ISSUE_BODY), new Date().toISOString().slice(0, 10));
  if (error) {
    console.log(`Not added: ${error}.`);
    process.exit(1);
  }
  const file = path.join(ROOT, 'areas.json');
  const updated = addAreaFix(await readJson(file, { fixes: [] }), fix);
  await writeFile(file, JSON.stringify(updated, null, 1) + '\n');
  // Today's published events get it too, so it shows straight away.
  const pub = await openPublished();
  if (pub) {
    pub.data.areaFixes = updated.fixes.map(({ venue, title, area }) => ({ venue, title, area }));
    await pub.save();
  }
  console.log(quiet(`Added: ${fix.venue ? `everything at "${fix.venue}"` : `"${fix.title}"`} is in **${fix.area}** on every device (menu → Location → Neighbourhoods, and the event's details).`));
}

if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))) main();
