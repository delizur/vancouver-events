// Bugs from the first live run (2026-11-29): repeating Showpass series shown
// as one long event, and non-event listings. Uses real records saved in
// fixtures/showpass.json (test data).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as showpass from '../sources/showpass.mjs';
import { makeEvent } from '../lib/event.mjs';
import { runSource } from '../collect.mjs';

const fixture = JSON.parse(readFileSync(new URL('../fixtures/showpass.json', import.meta.url), 'utf8'));
const config = JSON.parse(readFileSync(new URL('../config.json', import.meta.url), 'utf8'));
const ctx = { config, from: '2026-11-29', to: '2027-02-27', env: {}, ua: 'test' };
const evs = showpass.parse(fixture, ctx);
const named = (t) => evs.filter((e) => e.title === t);

test('a repeating series becomes one event per show, each with its own link', () => {
  const shows = named('A Christmas Story');
  assert.equal(shows.length, 13);
  assert.ok(shows.every((e) => !e.endDate), 'each show is a single evening');
  const dec27 = shows.filter((e) => e.date === '2026-12-27').map((e) => `${e.start}-${e.end}`);
  assert.deepEqual(dec27, ['14:00-16:30', '19:30-21:30'], 'matinee and evening stay separate');
  assert.equal(new Set(shows.map((e) => e.sources[0].url)).size, 13);
  assert.match(shows[0].sources[0].url, /^https:\/\/www\.showpass\.com\/a-christmas-story-13-26-12-16/);
  assert.ok(shows.every((e) => !makeEvent(e).longRunning));
});

test('weekly classes become their remaining dates, not a 4-month event with a nonsense time', () => {
  const yoga = named('Yoga at the Museum of Vancouver');
  assert.deepEqual(yoga.map((e) => [e.date, e.start, e.end]), [
    ['2026-12-06', '10:15', '11:15'],
    ['2026-12-13', '10:15', '11:15'],
  ]);
});

test('back-to-back timeslots on one day are one event', () => {
  const raid = named('The Groovy Love Raid');
  assert.equal(raid.length, 1);
  assert.deepEqual([raid[0].date, raid[0].start, raid[0].end], ['2027-02-20', '16:00', '19:20']);
});

test('a series with no individual dates is "multiple dates", not ongoing', () => {
  const tour = makeEvent(named('Gastown Historic Walking Food Tour')[0]);
  assert.equal(tour.multipleDates, true);
  assert.equal(tour.longRunning, false);
  assert.equal(tour.start, null, 'no time is shown for a series');
  assert.equal(tour.endDate, '2026-12-31');

  const fever = makeEvent(named('Candlelight: Peaky Blinders')[0]);
  assert.equal(fever.multipleDates, true);
  assert.equal(fever.longRunning, false);
});

test('memberships, admission passes and other non-events are left out and counted', async () => {
  const titles = evs.map((e) => e.title);
  assert.ok(!titles.includes('DELTA ICE HAWKS SEASONS TICKETS - 2026-27'), 'Showpass type "membership"');
  assert.ok(!titles.includes('VanDusen Botanical Garden - December 2026'), 'a month of garden admission');
  assert.equal(evs.skipped.membership, 1);
  assert.equal(evs.skipped.admission, 1);

  const src = { ...showpass, collect: async () => showpass.parse(fixture, ctx) };
  const r = await runSource(src, ctx, null);
  assert.ok(!r.events.some((e) => e.title === 'World Vision Membership'), 'membership listed as an "event"');
  assert.equal(r.status.skipped.membership, 2);
  assert.match(r.status.message, /listing\(s\) left out \(not events or no date\): membership 2/);
});

test('postponed events are kept and marked; ones with no date yet are left out', () => {
  // Real: postponed with "date to be determined" -> no date, so not shown.
  assert.equal(named('CASA Halloween - Rescheduled').length, 0);
  assert.ok(evs.skipped['no date'] >= 1);
  // Invented [TEST] record: postponed but with a date.
  const [p] = showpass.parse({ results: [{
    item_id: 1, type: 'event', name: '[TEST] Postponed Show', status: 'sp_event_postponed',
    starts_on: '2026-12-10T03:00:00Z', ends_on: '2026-12-10T05:00:00Z', slug: 'test-postponed',
  }] }, ctx);
  assert.equal(p.status, 'postponed');
  assert.deepEqual([p.date, p.start], ['2026-12-09', '20:00']);
});

test('series details: timeslot joining and long "children"', () => {
  const occ = showpass.occurrences([
    { id: 1, slug: 'a', starts_on: '2026-12-05T17:00:00Z', ends_on: '2026-12-05T17:30:00Z' },
    { id: 2, slug: 'b', starts_on: '2026-12-05T17:30:00Z', ends_on: '2026-12-05T18:00:00Z' },
    { id: 3, slug: 'c', starts_on: '2026-12-05T20:00:00Z', ends_on: '2026-12-05T21:00:00Z' },
  ]);
  assert.deepEqual(occ.map((o) => `${o.start}-${o.end}`), ['10:00-11:00', '13:00-14:00']);
  assert.equal(showpass.occurrences([{ id: 9, starts_on: '2025-11-25T22:00:00Z', ends_on: '2027-01-01T02:00:00Z' }]), null);
});

test('an event set up in another time zone gets a warning, not a guessed time', () => {
  // Invented [TEST] record; real listings like this exist (Toronto time zone, Vancouver venue).
  const [e] = showpass.parse({ results: [{
    item_id: 2, type: 'event', name: '[TEST] Comedy in Vancouver', status: 'sp_event_active', timezone: 'America/Toronto',
    starts_on: '2027-02-21T01:00:00Z', ends_on: '2027-02-21T03:00:00Z', slug: 'test-tz',
  }] }, ctx);
  assert.deepEqual([e.date, e.start], ['2027-02-20', '18:00'], 'the time Showpass gives, in Vancouver time');
  assert.match(e.timeNote, /Toronto time, so the time may be off/);
  assert.match(makeEvent(e).timeNote, /Toronto/);
  const [v] = showpass.parse({ results: [{ item_id: 3, type: 'event', name: '[TEST] Local', status: 'sp_event_active', timezone: 'Canada/Pacific', starts_on: '2027-02-21T03:00:00Z', slug: 'x' }] }, ctx);
  assert.equal(v.timeNote, null);
});

test("ids don't depend on Showpass's uuid, which changes on every request", () => {
  const again = JSON.parse(JSON.stringify(fixture));
  for (const p of again.pages) for (const e of p.results) e.uuid = `changed-${e.item_id}`;
  const ids = (d) => showpass.parse(d, ctx).map((e) => makeEvent(e)?.id);
  assert.deepEqual(ids(again), ids(fixture));
  assert.equal(new Set(ids(fixture)).size, ids(fixture).length);
});
