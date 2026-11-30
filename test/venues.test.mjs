// Venue website readers (sources/venues.mjs, lib/venues/*). The fixture is
// real data copied from the venues on 2026-11-29 (see fixtures/index.json).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as venues from '../sources/venues.mjs';
import * as admitone from '../lib/venues/admitone.mjs';
import { readTime, guessDate, parseDetail } from '../lib/venues/webflow.mjs';
import { classify } from '../lib/classify.mjs';

const fx = JSON.parse(readFileSync(new URL('../fixtures/venues.json', import.meta.url), 'utf8'));
const raw = venues.parse(fx, { test: true, from: '2026-11-29' });
const find = (t) => raw.find((r) => r.title === t);

test('AdmitONE venues: start time from the feed, in Vancouver time', () => {
  const e = find('Father Of Peace');
  assert.equal(e.venue, 'Biltmore Cabaret');
  assert.equal(e.date, '2026-12-05');
  assert.equal(e.start, '19:30'); // sort_date 2026-12-06T02:30Z
  assert.match(e.sources[0].url, /^https:\/\/admitone\.com\/events\//);
  assert.ok(e.hints.includes('live music'));
});

test('AdmitONE: cancelled shows left out; "presents" not doubled', () => {
  const site = { name: 'Test Venue', hints: [] };
  const out = admitone.parse({ events: [
    { title: '[TEST] Gone', url: 'https://admitone.com/events/x', sort_date: '2026-12-06T04:00:00.000Z', cancelled: true },
    { title: '[TEST] On', url: 'https://admitone.com/events/y', sort_date: '2026-12-06T04:00:00.000Z', promoter_presents: 'Example Live Presents', age_limit: '19+' },
  ] }, site);
  assert.deepEqual(out.map((e) => e.title), ['[TEST] On']);
  assert.equal(out[0].description, 'Example Live Presents\n19+');
});

test('Hollywood Theatre: date and year from the event page, doors time noted', () => {
  const e = find('DJ Raphi');
  assert.equal(e.date, '2026-11-30');
  assert.equal(e.start, '17:00');
  assert.match(e.timeNote, /doors open/);
  assert.match(e.description, /HYPE TOUR/);
  // "12m" on the page isn't a clear time: no guess.
  assert.equal(find('Kits Joy on Broadway').start, null);
});

test('event page not read yet: date from the list, year guessed, no time', () => {
  const e = find('The Jayhawks');
  assert.equal(e.date, '2026-12-02');
  assert.equal(e.start, null);
  assert.equal(guessDate(1, 8, '2026-11-29'), '2027-01-08');
  assert.equal(guessDate(11, 20, '2026-11-29'), '2026-11-20', 'a show a few days ago stays this year');
});

test('times: clear ones only', () => {
  assert.equal(readTime('5PM'), '17:00');
  assert.equal(readTime('7:30 pm'), '19:30');
  assert.equal(readTime('12 a.m.'), '00:00');
  assert.equal(readTime('12m'), null);
  assert.equal(readTime('TBA'), null);
  assert.equal(parseDetail('<div>nothing here</div>').date, null);
});

test('a band\'s tour is a concert, not a guided tour', () => {
  for (const title of ['strongboi headline tour 2027', 'XLOV NORTH AMERICA TOUR 2026: VANCOUVER']) {
    assert.notEqual(classify({ title, description: '', _hints: ['live music'] }), 'tours', title);
  }
  assert.equal(classify({ title: '[TEST] Gastown Walking Tour', description: '', _hints: [] }), 'tours');
});

test('one venue failing doesn\'t stop the others; counts are reported', async () => {
  const ctx = {
    ua: 'test',
    config: { sources: { venues: { sites: [
      { name: 'Good', reader: 'admitone', venueId: 'a' },
      { name: 'Broken', reader: 'admitone', venueId: 'b' },
    ] } } },
  };
  const saved = venues.READERS.admitone;
  venues.READERS.admitone = { collect: async (site) => {
    if (site.name === 'Broken') throw new Error('HTTP 500');
    return [{ title: '[TEST] x' }];
  } };
  try {
    const out = await venues.collect(ctx, { cacheFile: `${tmpdir()}/ve-venue-cache-${process.pid}.json` });
    assert.equal(out.length, 1);
    assert.deepEqual(out.warnings, ['Good 1', 'Broken: HTTP 500']);
  } finally {
    venues.READERS.admitone = saved;
  }
});
