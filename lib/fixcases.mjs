// Your "Wrong type" fixes, kept as test cases (fixtures/type-fixes.json):
// each one is the real event as it was collected (title, description, source
// categories) and the type you chose. The tests then report how many past
// fixes the sorting rules get right on their own, so a rules change can be
// checked against every mistake you've corrected.

import { readFile, writeFile } from 'node:fs/promises';
import { norm } from './corrections.mjs';
import { classify } from './classify.mjs';

export const NOTE = 'Real events collected by this app whose type was corrected from the app ("Wrong type?"). '
  + 'expected = the type chosen; the rest is the event as collected. Added automatically by scripts/add-correction.mjs.';

/** The collected event a correction is about (same link, or same name). */
export function findEvent(correction, events) {
  const byUrl = correction.url && events.find((e) => (e.sources || []).some((s) => s.url === correction.url));
  if (byUrl) return byUrl;
  const t = norm(correction.title);
  return (t && events.find((e) => norm(e.title) === t)) || null;
}

/** A test case from a collected event and the fix. */
export function caseFrom(e, correction) {
  return {
    title: e.title,
    description: e.description ? String(e.description).slice(0, 1500) : null,
    hints: e._hints || [],
    venue: e.venue || null,
    source: e._src || e.sources?.[0]?.name || null,
    url: correction.url || e.sources?.[0]?.url || null,
    expected: correction.type,
    added: correction.added,
  };
}

export async function loadCases(file) {
  try {
    const j = JSON.parse(await readFile(file, 'utf8'));
    return Array.isArray(j.cases) ? j.cases : [];
  } catch {
    return [];
  }
}

/** Add or replace a case (same link or name: the newest wins). */
export async function saveCase(file, c) {
  const cases = (await loadCases(file)).filter((x) => !((x.url && x.url === c.url) || norm(x.title) === norm(c.title)));
  cases.push(c);
  await writeFile(file, `${JSON.stringify({ note: NOTE, cases }, null, 1)}\n`);
  return cases.length;
}

/** How the current rules do on every saved fix: { right: [...], wrong: [{ case, got }] }. */
export function checkCases(cases) {
  const right = [];
  const wrong = [];
  for (const c of cases) {
    const got = classify({ title: c.title, description: c.description || '', _hints: c.hints || [] });
    if (got === c.expected) right.push(c);
    else wrong.push({ case: c, got });
  }
  return { right, wrong };
}
