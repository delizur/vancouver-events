// Venue calendars and the private calendar (sources/ical.mjs), using
// fixtures/ical.json (test data).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as ical from '../sources/ical.mjs';
import { runSource } from '../collect.mjs';

const fixture = JSON.parse(readFileSync(new URL('../fixtures/ical.json', import.meta.url), 'utf8'));
const config = JSON.parse(readFileSync(new URL('../config.json', import.meta.url), 'utf8'));
const ctx = { config, from: '2026-11-28', to: '2027-02-26', env: {}, ua: 'test' };

test('venue feeds: events link to their own page, or the venue page', () => {
  const evs = ical.parse(fixture, ctx).filter((e) => e.sources[0].name === 'Example Venue');
  const jazz = evs.find((e) => e.title.includes('Jazz'));
  assert.deepEqual([jazz.date, jazz.start, jazz.end, jazz.venue], ['2026-12-10', '20:00', '23:00', 'Example Hall']);
  assert.equal(jazz.sources[0].url, 'https://example.org/events/jazz');
  const real = evs.find((e) => e.title === 'Mini Pop-up Recycling Event');
  assert.equal(real.sources[0].url, 'https://example.org/events/', 'no link in the feed: the venue page');
});

test('private calendar: only Bandsintown events are kept, nothing personal', () => {
  const evs = ical.parse(fixture, ctx).filter((e) => e.sources[0].name === 'Bandsintown');
  assert.deepEqual(evs.map((e) => e.title), ['[TEST] Example Band at Example Club']);
  assert.equal(evs[0].sources[0].url, 'https://www.bandsintown.com/e/1000000001');
  assert.deepEqual([evs[0].date, evs[0].start], ['2026-12-11', '21:00']);
  assert.equal(evs[0].description, null, 'descriptions from your own calendar are not published');
  const all = JSON.stringify(ical.parse(fixture, ctx));
  assert.ok(!all.includes('Dentist') && !all.includes('calendar.example'), 'private details never appear');
});

test('the private link comes from a secret; no feeds means "not set up"', async () => {
  assert.equal(ical.feedsFor({ ...ctx, env: {} }).length, (config.sources.ical?.feeds || []).length);
  assert.ok(ical.feedsFor({ ...ctx, env: { PRIVATE_ICAL_URL: 'https://calendar.example/x.ics' } }).some((f) => f.private));
  const empty = { ...ctx, config: { ...config, sources: { ...config.sources, ical: { feeds: [] } } } };
  const r = await runSource(ical, empty, null);
  assert.equal(r.status.status, 'not_configured');
});
