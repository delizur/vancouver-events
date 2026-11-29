import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeEvent, priceLabel } from '../lib/event.mjs';
import { dedupe, titlesMatch } from '../lib/dedupe.mjs';

const src = (name, url) => [{ name, url }];

test('events need a title, a valid date and a link', () => {
  assert.equal(makeEvent({ title: 'X', date: '2026-12-01', sources: [] }), null);
  assert.equal(makeEvent({ title: '', date: '2026-12-01', sources: src('A', 'https://a.test/1') }), null);
  assert.equal(makeEvent({ title: 'X', date: 'Dec 1', sources: src('A', 'https://a.test/1') }), null);
  assert.equal(makeEvent({ title: 'X', date: '2026-12-01', sources: src('A', 'javascript:alert(1)') }), null);
});

test('times are never invented', () => {
  const e = makeEvent({ title: 'X', date: '2026-12-01', start: null, end: '22:00', sources: src('A', 'https://a.test/1') });
  assert.equal(e.start, null);
  assert.equal(e.end, null);
});

test('a club night past midnight is one night, not a multi-day event', () => {
  const e = makeEvent({ title: 'X', date: '2026-12-05', start: '22:00', endDate: '2026-12-06', end: '03:00', sources: src('A', 'https://a.test/1') });
  assert.equal(e.overnight, true);
  assert.equal(e.multiDay, false);
  const f = makeEvent({ title: 'Y', date: '2026-12-05', start: '10:00', endDate: '2026-12-07', end: '17:00', sources: src('A', 'https://a.test/2') });
  assert.equal(f.multiDay, true);
  assert.equal(f.longRunning, false);
});

test('price labels', () => {
  assert.equal(priceLabel({ min: 0, max: 0 }), 'Free');
  assert.equal(priceLabel({ min: 25, max: 40 }), '$25–$40');
  assert.equal(priceLabel({ min: 22.99, max: 22.99 }), '$22.99');
  assert.equal(priceLabel({ text: 'Free' }), 'Free');
  assert.equal(priceLabel(null), null);
});

test('title matching ignores case, punctuation, years and filler words', () => {
  assert.ok(titlesMatch('VANDUSEN FESTIVAL OF LIGHTS', 'VanDusen Festival of lights'));
  assert.ok(titlesMatch('Example Night Market 2026', 'Example Night Market'));
  assert.ok(!titlesMatch('Example Night Market', 'Example Night Run'));
  // Real pair from Showpass (2026-11-29) that was wrongly merged.
  assert.ok(!titlesMatch('UBC REC x GSS: Yoga Class Fall 2026', 'UBC REC x GSS: Pilates Class Fall 2026'));
});

test('the same event from two sources becomes one, keeping both links', () => {
  const a = makeEvent({ title: 'Example Night Market', date: '2026-12-12', start: '17:00', venue: 'Example Hall', sources: src('Ticketmaster', 'https://a.test/1') });
  const b = makeEvent({ title: 'Example Night Market 2026', date: '2026-12-12', start: '17:00', end: '22:00', venue: 'Example Hall', price: { min: 5, max: 5 }, sources: src('Showpass', 'https://b.test/1') });
  const out = dedupe([a, b]);
  assert.equal(out.length, 1);
  assert.deepEqual(out[0].sources.map((s) => s.name).sort(), ['Showpass', 'Ticketmaster']);
  assert.equal(out[0].end, '22:00');
  assert.equal(out[0].price.min, 5);
});

test('early and late shows of the same act stay separate', () => {
  const a = makeEvent({ title: 'Comedy Night', date: '2026-12-12', start: '19:00', venue: 'Club', sources: src('A', 'https://a.test/1') });
  const b = makeEvent({ title: 'Comedy Night', date: '2026-12-12', start: '21:30', venue: 'Club', sources: src('A', 'https://a.test/2') });
  assert.equal(dedupe([a, b]).length, 2);
});

test('same name at different venues stays separate', () => {
  const a = makeEvent({ title: 'Holiday Market', date: '2026-12-12', venue: 'Robson Square', sources: src('A', 'https://a.test/1') });
  const b = makeEvent({ title: 'Holiday Market', date: '2026-12-12', venue: 'Shipyards Plaza', sources: src('B', 'https://b.test/1') });
  assert.equal(dedupe([a, b]).length, 2);
});

test('a long-running listing and nightly listings of the same thing are linked', () => {
  const long = makeEvent({ title: 'VANDUSEN FESTIVAL OF LIGHTS', date: '2026-11-28', start: '16:00', endDate: '2027-01-03', end: '21:00', venue: 'VanDusen Botanical Garden', sources: src('Showpass', 'https://b.test/lights') });
  const n1 = makeEvent({ title: 'VanDusen Festival of lights', date: '2026-11-28', start: '16:00', end: '22:00', venue: 'VanDusen Botanical Garden', sources: src('City of Vancouver', 'https://c.test/1') });
  const n2 = makeEvent({ title: 'VanDusen Festival of lights', date: '2026-11-29', start: '16:00', end: '22:00', venue: 'VanDusen Botanical Garden', sources: src('City of Vancouver', 'https://c.test/2') });
  const out = dedupe([long, n1, n2]);
  assert.equal(out.length, 3);
  const L = out.find((e) => e.longRunning);
  assert.deepEqual(L.coveredDates, ['2026-11-28', '2026-11-29']);
  for (const e of out.filter((x) => !x.longRunning)) {
    assert.deepEqual(e.sources.map((s) => s.name), ['City of Vancouver', 'Showpass']);
  }
});

test('descriptions are kept whole (up to a safety cap), with their paragraphs', () => {
  const html = '<p>First paragraph &amp; more.</p><p>Second   paragraph.</p>Line one<br>Line two\n\n\n\nEnd';
  const e = makeEvent({ title: 'X', date: '2026-12-01', description: html + ' ' + 'long '.repeat(400), sources: src('A', 'https://a.test/1') });
  assert.ok(e.description.startsWith('First paragraph & more.\nSecond paragraph.\nLine one\nLine two\n\nEnd'));
  assert.ok(e.description.length > 2000, 'not cut at 300 characters any more');
  const huge = makeEvent({ title: 'Y', date: '2026-12-01', description: 'z'.repeat(20000), sources: src('A', 'https://a.test/2') });
  assert.equal(huge.description.length, 5000);
});
