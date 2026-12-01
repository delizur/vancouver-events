// "Remove…" in the app → removals.json (lib/removals.mjs). Invented events are
// marked [TEST]; a few use real titles from earlier duplicates.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateRemoval, addRemoval, restoreRemoval, matches, applyRemovals, explainRemoval, evidence, checkDuplicates, whyNotMerged, publicList, REASONS } from '../lib/removals.mjs';
import { buildOutput } from '../collect.mjs';
import { makeEvent } from '../lib/event.mjs';

const ev = (title, date, start, venue, ...links) => makeEvent({ title, date, start, venue, sources: links.map((u) => ({ name: new URL(u).hostname, url: u })) });
const send = (e, extra = {}) => validateRemoval({ id: e.id, title: e.title, date: e.date, start: e.start, venue: e.venue, urls: e.sources.map((s) => s.url), scope: 'date', reason: 'not-interested', ...extra }, '2026-11-30').removal;
const A = 'https://a.test/1';
const B = 'https://b.test/2';

test('a removal needs a name, a date and a known reason; the rest is cleaned', () => {
  assert.match(validateRemoval(null, 'x').error, /No removal/);
  assert.match(validateRemoval({ title: 'x', date: 'Dec 1', reason: 'other' }).error, /date/);
  assert.match(validateRemoval({ title: 'x', date: '2026-12-01', reason: 'constructor' }).error, /Unknown reason/);
  const { removal } = validateRemoval({ title: ' x ', date: '2026-12-01', reason: 'other', urls: ['javascript:alert(1)', A], id: '../../x', note: 'a\nb', scope: 'everything' }, '2026-11-30');
  assert.deepEqual([removal.title, removal.urls, removal.id, removal.note, removal.scope, removal.added], ['x', [A], null, 'a b', 'date', '2026-11-30']);
});

test('one date, or every date at that place', () => {
  const d5 = ev('[TEST] Weekly Jam', '2026-12-05', '20:00', 'The Pearl', A);
  const d12 = ev('[TEST] Weekly Jam', '2026-12-12', '20:00', 'The Pearl', B);
  const elsewhere = ev('[TEST] Weekly Jam', '2026-12-12', '20:00', 'Fox Cabaret', 'https://c.test/3');
  const left = (r) => applyRemovals([d5, d12, elsewhere], { removals: [r] }).events.map((e) => `${e.date} ${e.venue}`);
  assert.deepEqual(left(send(d5)), ['2026-12-12 The Pearl', '2026-12-12 Fox Cabaret']);
  assert.deepEqual(left(send(d5, { scope: 'all' })), ['2026-12-12 Fox Cabaret']);
});

test('two showings in a day: only the removed one', () => {
  const early = ev('[TEST] Film', '2026-12-05', '15:00', 'Rio Theatre', A);
  const late = ev('[TEST] Film', '2026-12-05', '20:00', 'Rio Theatre', A);
  assert.deepEqual(applyRemovals([early, late], { removals: [send(early)] }).events.map((e) => e.start), ['20:00']);
});

test('removing a duplicate never removes the good event, even once they merge', () => {
  const good = ev('[TEST] Pyramido at Aura', '2026-12-04', '22:00', 'Aura Nightclub', A);
  const copy = ev('[TEST] Pyramido', '2026-12-04', '22:00', null, B);
  const r = send(copy, { reason: 'duplicate' });
  assert.deepEqual(applyRemovals([good, copy], { removals: [r] }).events, [good]);
  const merged = { ...copy, sources: [...copy.sources, ...good.sources] }; // same name, more links
  assert.equal(matches(merged, r), false);
});

test('wrong info: gone while it says the same; back once the site corrects it', () => {
  const wrong = ev('[TEST] Choir', '2026-12-06', '08:00', 'Orpheum', A);
  const r = send(wrong, { reason: 'wrong-info' });
  assert.equal(matches(wrong, r), true);
  assert.equal(matches({ ...wrong, start: '20:00' }, r), false);
  assert.equal(matches({ ...wrong, venue: 'Vancouver Playhouse' }, r), false);
});

test('names in other scripts are not all the same name', () => {
  const a = ev('運動会', '2026-12-05', '10:00', 'UBC', A);
  const b = ev('音楽祭', '2026-12-05', '10:00', 'UBC', B);
  assert.deepEqual(applyRemovals([a, b], { removals: [send(a)] }).events, [b]);
});

test('add, replace, forget long past ones, restore', () => {
  const e = ev('[TEST] Show', '2026-12-05', '20:00', 'The Pearl', A);
  let f = addRemoval({ removals: [] }, send(e), '2026-11-30');
  f = addRemoval(f, send(e, { reason: 'not-real' }), '2026-11-30');
  assert.deepEqual(f.removals.map((r) => r.reason), ['not-real']);
  const later = addRemoval(f, send(ev('[TEST] New', '2027-03-01', null, null, B)), '2027-02-28');
  assert.deepEqual(later.removals.map((r) => r.title), ['[TEST] New']);
  // The app restores from the published list, which has no links.
  const back = validateRemoval({ ...publicList(f)[0], note: '' }, '2026-12-01').removal;
  assert.deepEqual(restoreRemoval(f, back), { file: { removals: [] }, found: 1 });
});

test('the collector leaves removed events out and publishes the list', () => {
  const e = ev('[TEST] Show', '2026-12-05', '20:00', 'The Pearl', A);
  const keep = ev('[TEST] Other', '2026-12-05', '20:00', 'Fox Cabaret', B);
  const ctx = { from: '2026-11-30', to: '2027-02-28', corrections: { corrections: [] }, removals: { removals: [{ ...send(e), note: 'private note', evidence: {} }] } };
  const out = buildOutput([{ status: { id: 'x' }, events: [e, keep] }], ctx);
  assert.deepEqual(out.events.map((x) => x.title), ['[TEST] Other']);
  assert.deepEqual([out.removals.length, out.removals[0].title, 'note' in out.removals[0], 'evidence' in out.removals[0]], [1, '[TEST] Show', false, false]);
});

test('the reply says where it came from, what it copies and why they were not merged', () => {
  const good = { ...ev('[TEST] Lumen Garden Walk', '2026-12-04', '18:00', 'VanDusen Garden', A), _src: 'showpass' };
  const copy = { ...ev('[TEST] Lumen Garden Walk', '2026-12-04', '21:00', 'Oak Street', B), _src: 'tavily' };
  const r = send(copy, { reason: 'duplicate' });
  const { text, twin } = explainRemoval(r, copy, [good, copy], [good, copy]);
  assert.equal(twin, good);
  assert.match(text, /b\.test: "\[TEST\] Lumen Garden Walk", 2026-12-04 21:00, Oak Street/);
  assert.match(text, /places look different.*more than 90 minutes apart/);
  assert.match(explainRemoval(r, null, [], []).text, /isn't in the published events/);
  // Kept, and checked against the merging rules as they are now.
  r.evidence = evidence(copy, twin, [good, copy]);
  const now = checkDuplicates({ removals: [r] });
  assert.deepEqual([now.pairs.length, now.merged.length], [1, 0]);
  assert.deepEqual(whyNotMerged(good, { ...good, sources: [{ name: 'b', url: B }] }), ['the rules would merge them now']);
});

test('the app offers the same reasons, and the workflow reads its issue titles', () => {
  const app = readFileSync(new URL('../docs/js/app.js', import.meta.url), 'utf8');
  const block = app.match(/const REMOVE_REASONS = \{([\s\S]*?)\};/)[1];
  const ids = [...block.matchAll(/^\s+'?([a-z-]+)'?:/gm)].map((m) => m[1]);
  assert.deepEqual(ids, Object.keys(REASONS));
  const yml = readFileSync(new URL('../.github/workflows/corrections.yml', import.meta.url), 'utf8');
  for (const t of ['Type fix:', 'Remove event:', 'Restore event:']) assert.ok(yml.includes(`'${t}'`), t);
});

test('removed duplicates: how many the merging rules now get right (a report)', (t) => {
  const { pairs, merged } = checkDuplicates(JSON.parse(readFileSync(new URL('../removals.json', import.meta.url), 'utf8')));
  t.diagnostic(`${merged.length} of ${pairs.length} removed duplicates would be merged now`);
});

test('one link, one name, two bars (a weekly guide): only the removed one', () => {
  const slide = 'https://www.instagram.com/p/TEST/?img_index=5';
  const a = ev('KARAOKE', '2026-12-01', null, 'Ivanhoe Pub', slide);
  const b = ev('KARAOKE', '2026-12-01', null, 'The Cobalt', slide);
  for (const reason of Object.keys(REASONS)) {
    for (const scope of ['date', 'all']) assert.deepEqual(applyRemovals([a, b], { removals: [send(a, { reason, scope })] }).events, [b], `${reason} ${scope}`);
  }
});
