import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as ticketmaster from '../sources/ticketmaster.mjs';
import * as showpass from '../sources/showpass.mjs';
import * as cityofvancouver from '../sources/cityofvancouver.mjs';
import { makeEvent } from '../lib/event.mjs';
import { runSource } from '../collect.mjs';
import { parseRobots, isAllowed, redact } from '../lib/http.mjs';

const read = (f) => readFileSync(new URL(`../fixtures/${f}`, import.meta.url), 'utf8');
const config = JSON.parse(readFileSync(new URL('../config.json', import.meta.url), 'utf8'));
const ctx = { config, from: '2026-11-28', to: '2027-02-26', env: {}, ua: 'test' };

test('Ticketmaster: times, overnight end, prices, skipped listings', () => {
  const evs = ticketmaster.parse(JSON.parse(read('ticketmaster-events.TEST.json')), ctx);
  const titles = evs.map((e) => e.title);
  assert.ok(!titles.some((t) => t.includes('Cancelled')), 'cancelled events are skipped');
  assert.ok(!titles.some((t) => t.includes('To Be Announced')), 'events with no date are skipped');

  const techno = evs.find((e) => e.title.includes('Techno'));
  assert.deepEqual([techno.date, techno.start, techno.endDate, techno.end], ['2026-12-05', '22:00', '2026-12-06', '03:00']);
  assert.ok(techno.hints.includes('genre:dance/electronic'));

  const band = evs.find((e) => e.title.includes('Band'));
  assert.deepEqual(band.price, { min: 35, max: 66, currency: 'CAD' });

  const comedy = evs.find((e) => e.title.includes('Comedy'));
  assert.equal(comedy.start, null, 'time to be announced stays empty');

  assert.equal(evs.find((e) => e.title.includes('FC')).status, 'postponed');
});

test('Showpass: real sample converts to Vancouver time with prices and links', () => {
  const evs = showpass.parse(JSON.parse(read('showpass-discovery.json')), ctx);
  const market = evs.find((e) => e.title.startsWith('Vancouver Christmas Market'));
  assert.deepEqual([market.date, market.start, market.endDate, market.end], ['2026-11-28', '11:30', '2026-12-24', '20:00']);
  assert.deepEqual(market.price, { min: 0, max: 22.99, currency: 'CAD' });
  assert.equal(market.sources[0].url, 'https://tickets.vancouverchristmasmarket.com/');
  assert.equal(market.venue, 'Vancouver Christmas Market');
  assert.equal(market.address, '1055 Canada Pl, Vancouver');

  const lights = evs.find((e) => e.title.includes('VANDUSEN'));
  assert.equal(lights.start, '16:00');
  assert.equal(lights.price, null, 'no price published');
  assert.equal(makeEvent(lights).longRunning, true);
});

test('City of Vancouver: excludes civic meetings and cancelled events, keeps links', () => {
  const evs = cityofvancouver.parse(read('city-of-vancouver.ics'), ctx);
  const titles = evs.map((e) => e.title);
  assert.ok(!titles.some((t) => /hearing/i.test(t)));
  assert.ok(!titles.some((t) => /cancelled/i.test(t)));
  const r = evs.find((e) => e.title === 'Mini Pop-up Recycling Event');
  assert.equal(r.price.text, 'Free');
  assert.match(r.sources[0].url, /eventid%3D190000001$/);
  const w = evs.find((e) => e.title.includes('Life Drawing'));
  assert.equal(w.venue, 'Example Community Centre');
  assert.equal(w.address, '100 Example Ave, Vancouver');
});

test('a failing source keeps its previous events and reports the error', async () => {
  const broken = { id: 'x', name: 'Broken', keyName: null, collect: async () => { throw new Error('HTTP 503 for https://x.test/?apikey=SECRET'); } };
  const previous = {
    lastSuccess: '2026-11-27T11:00:00.000Z',
    events: [
      makeEvent({ title: 'Kept', date: '2026-12-01', sources: [{ name: 'Broken', url: 'https://x.test/1' }] }),
      makeEvent({ title: 'Old', date: '2026-11-01', sources: [{ name: 'Broken', url: 'https://x.test/2' }] }),
    ],
  };
  const r = await runSource(broken, ctx, previous);
  assert.equal(r.status.status, 'error');
  assert.equal(r.status.lastSuccess, '2026-11-27T11:00:00.000Z');
  assert.deepEqual(r.events.map((e) => e.title), ['Kept']);
  assert.ok(!r.status.message.includes('SECRET'), 'API keys are hidden in messages');
});

test('a source that suddenly returns nothing is treated as broken', async () => {
  const empty = { id: 'y', name: 'Empty', keyName: null, collect: async () => [] };
  const events = Array.from({ length: 12 }, (_, i) => makeEvent({ title: `E${i}`, date: '2026-12-01', sources: [{ name: 'Empty', url: `https://y.test/${i}` }] }));
  const r = await runSource(empty, ctx, { lastSuccess: 'earlier', events });
  assert.equal(r.status.status, 'error');
  assert.equal(r.events.length, 12);
});

test('a source without its API key is skipped, not an error', async () => {
  const r = await runSource(ticketmaster, ctx, null);
  assert.equal(r.status.status, 'not_configured');
});

test('robots.txt rules', () => {
  const rules = parseRobots('User-agent: *\nDisallow: /private\nAllow: /private/events\n\nUser-agent: BadBot\nDisallow: /');
  assert.equal(isAllowed(rules, '/events'), true);
  assert.equal(isAllowed(rules, '/private/x'), false);
  assert.equal(isAllowed(rules, '/private/events/1'), true);
  assert.equal(redact('https://a.test/?apikey=abc&x=1'), 'https://a.test/?apikey=***&x=1');
});
