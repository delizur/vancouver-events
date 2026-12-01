// This Week in Van slides read by OCR (lib/twiv.mjs), using real OCR output in
// fixtures/thisweekinvan-ocr.json (test data).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseSlide, slideDate } from '../lib/twiv.mjs';

const fx = JSON.parse(readFileSync(new URL('../fixtures/thisweekinvan-ocr.json', import.meta.url), 'utf8'));
const real = parseSlide(fx.slides[0].text, fx.postDate);

test('every listing on the real slide is read, with date, venue and type', () => {
  assert.equal(real.date, '2026-11-23');
  assert.equal(real.events.length, 28, '12 live music + 11 trivia/games + 5 film');
  const byType = {};
  for (const e of real.events) byType[e.type] = (byType[e.type] || 0) + 1;
  assert.deepEqual(byType, { concert: 12, trivia: 11, film: 5 });
  const amanda = real.events[0];
  assert.deepEqual([amanda.title, amanda.venue, amanda.category], ['AMANDA MARSHALL w/ Kellie Loder', 'Orpheum', 'LIVE MUSIC']);
});

test('OCR noise is cleaned: bullets, stray end marks, *Early / *Late', () => {
  const find = (t) => real.events.find((e) => e.title.startsWith(t));
  assert.deepEqual([find('RHYS').venue, find('RHYS').note], ['Guilt & Co.', 'Early show']);
  assert.deepEqual([find('MARK HOEPNER').venue, find('MARK HOEPNER').note], ['The Lobby Lounge & Rawbar', 'Late show']);
  assert.equal(find('THE PORTUGUESE').venue, 'The Cinematheque', 'trailing "rs" removed');
  assert.equal(find('JAKE').title, 'JAKE MCINTYRE-PAUL TRIO', 'a hyphen inside a name is kept');
  assert.equal(find('PETUNIA').venue, 'Princeton Pub');
});

test('no clear date heading: nothing is put on the calendar', () => {
  assert.deepEqual(parseSlide(fx.slides[1].text, fx.postDate), { date: null, events: [] });
  assert.equal(slideDate('TUESDAY, NOV 23', '2026-11-22'), null, 'Nov 23 2026 is a Monday');
  assert.equal(slideDate('MONDAY, NOV 23', '2026-04-01'), null, 'too far after the post to know the year');
  assert.equal(slideDate('FRIDAY, JAN 1', '2026-12-28'), '2027-01-01');
});

test('OCR cache keeps recent results only', async () => {
  const { writeOcrCache, readOcrCache } = await import('../lib/ocr.mjs');
  const { tmpdir } = await import('node:os');
  const file = `${tmpdir()}/ve-ocr-test-${process.pid}.json`;
  const now = Date.parse('2026-11-29T00:00:00Z');
  await writeOcrCache(file, { a: { text: 'x', at: '2026-11-20T00:00:00Z' }, old: { text: 'y', at: '2026-09-01T00:00:00Z' } }, now);
  assert.deepEqual(Object.keys(await readOcrCache(file)), ['a']);
  assert.deepEqual(await readOcrCache(`${file}.missing`), {});
});
