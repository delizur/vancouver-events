// Arts, workshop and food sources: the Events Calendar feeds, BC Ale Trail,
// Dirty Apron, farmers markets and the guides with event data in their pages.
// The fixtures are real listings copied on 2026-11-30 (fixtures/index.json).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as venues from '../sources/venues.mjs';
import * as guides from '../sources/guides.mjs';
import { readCost, toRaw } from '../lib/venues/tribe.mjs';
import { joinRuns, eventLinks } from '../lib/venues/jsonld.mjs';
import { parseMarket } from '../lib/venues/farmersmarket.mjs';
import { isSeller } from '../lib/dedupe.mjs';
import { classify } from '../lib/classify.mjs';
import { carryOver } from '../collect.mjs';
import { makeEvent } from '../lib/event.mjs';
import { dedupe } from '../lib/dedupe.mjs';
import * as gcal from '../lib/venues/gcal.mjs';

const read = (f) => JSON.parse(readFileSync(new URL(`../fixtures/${f}`, import.meta.url), 'utf8'));
const ctx = { test: true, from: '2026-11-30', to: '2027-02-28' };
const v = venues.parse(read('venues.json'), ctx);
const g = guides.parse(read('guides.json'), ctx);
const by = (list, name) => list.filter((e) => e.sources[0].name === name);
const type = (r) => r.type || classify({ title: r.title, description: r.description, _hints: r.hints });

test('Events Calendar feeds: times as written, categories as hints, placeholder ends dropped', () => {
  const comic = by(v, 'Roundhouse').find((e) => /COMIC MAKER/.test(e.title));
  assert.deepEqual([comic.date, comic.start, comic.end, comic.venue], ['2026-12-02', '19:00', '21:30', 'Roundhouse Arts & Recreation Centre']);
  assert.deepEqual(comic.price, { min: 0, max: 0 });
  assert.equal(type(comic), 'arts');
  const choir = by(v, 'Evergreen Cultural Centre').find((e) => /Coastal Sound/.test(e.title));
  assert.deepEqual([choir.endDate, choir.end], [null, null], '"ends" 24 hours later is a placeholder');
  assert.equal(type(by(v, 'Evergreen Cultural Centre').find((e) => /Life Drawing/.test(e.title))), 'arts');
  assert.equal(toRaw({ title: '[TEST] x', url: 'https://x.test/1', start_date: '2026-12-02 19:00:00', timezone: 'America/Toronto' }, { name: 'x' }), null, 'another time zone is not guessed at');
  assert.deepEqual(readCost('$10 – $20'), { min: 10, max: 20 });
  assert.deepEqual(readCost('By Donation'), { text: 'By Donation' });
});

test('BC Ale Trail: breweries near Vancouver, exact times, weekly trivia, no promos', () => {
  const l = by(g, 'BC Ale Trail');
  const paint = l.filter((e) => e.title === 'Paint Night');
  assert.ok(paint.length >= 2);
  assert.deepEqual([paint[0].date, paint[0].start, paint[0].end, paint[0].venue], ['2026-12-08', '18:00', '20:00', 'Mariner Brewing']);
  assert.deepEqual(paint[0].price, { min: 39, max: 39 });
  assert.equal(type(paint[0]), 'arts');
  assert.ok(!l.some((e) => /gift card/i.test(e.title)));
  const trivia = l.filter((e) => /^Trivia with Joe/.test(e.title));
  assert.ok(trivia.length > 4, 'every week');
  assert.deepEqual([trivia[0].date, trivia[0].start, type(trivia[0])], ['2026-11-30', '18:30', 'trivia']);
  assert.ok(l.every((e) => e.lon < -122.3 && e.lat > 49), 'nothing from Kelowna or Chilliwack');
  const run = l.find((e) => /Miracle on Main/.test(e.title));
  assert.deepEqual([run.date, run.start, run.endDate], ['2026-11-30', undefined, '2026-12-11'], 'all day, every day: one run');
});

test('Dirty Apron: every public class, as food & drink; private bookings left out', () => {
  const l = by(v, 'The Dirty Apron');
  assert.equal(l.length, 2);
  assert.ok(l.every((e) => e.type === 'tours' && /\(cooking class\)$/.test(e.title) && e.start));
});

test('farmers markets: one event per market day, closures skipped', () => {
  const l = by(v, 'Vancouver Farmers Markets').filter((e) => /Riley/.test(e.title));
  assert.deepEqual([l[0].title, l[0].date, l[0].start, l[0].end], ['Riley Park Farmers Market', '2026-12-05', '10:00', '14:00']);
  assert.equal(l[0].address, '50 E 30th Ave & Ontario St, Vancouver');
  const dates = l.map((e) => e.date);
  assert.ok(!dates.includes('2026-12-26') && !dates.includes('2027-01-02'), 'closed');
  assert.ok(dates.includes('2027-01-09'));
  assert.equal(parseMarket('<p>Opening hours to be announced</p>').market, null, 'unclear: no guess');
});

test('guides with event data: runs joined, filler prices and site names dropped', () => {
  const skate = by(g, 'Discover Surrey').filter((e) => /Outdoor Skating/.test(e.title));
  assert.equal(skate.length, 1, '25 pieces of one run');
  assert.deepEqual([skate[0].date, skate[0].start, skate[0].endDate], ['2026-11-21', null, '2027-02-15']);
  const musical = by(g, 'Visit Richmond')[0];
  assert.deepEqual([musical.title, musical.price, musical.venue], ['42nd Street', null, 'Gateway Theatre'], 'a price of 0 here means "not given"');
  const shows = Array.from({ length: 9 }, (_, i) => ({ date: `2026-12-${String(1 + i * 3).padStart(2, '0')}`, start: '19:30', endDate: null }));
  assert.equal(joinRuns(shows).length, 9, 'separate dates stay separate');
  assert.deepEqual(eventLinks('<a href="/events/a-fair/">x</a><a href="/about/">y</a><a href="https://other.test/events/b/">z</a>', { url: 'https://s.test/events/', links: '^/events/[^/]+/$' }), ['https://s.test/events/a-fair/']);
});

test('a guide mentions events; it does not sell tickets', () => {
  assert.equal(isSeller({ _src: 'guides' }), false);
  assert.equal(isSeller({ _src: 'venues' }), true);
});

test('web search finds are kept for two weeks, unless their page was read again', () => {
  const ev = (title, date, url, found) => ({ ...makeEvent({ title, date, sources: [{ name: 'x.test', url }] }), _found: found });
  const prev = [
    ev('[TEST] Pottery Night', '2026-12-10', 'https://x.test/pottery', '2026-11-29'),
    ev('[TEST] Over', '2026-11-28', 'https://x.test/over', '2026-11-27'),
    ev('[TEST] Found long ago', '2026-12-20', 'https://x.test/old', '2026-11-10'),
    ev('[TEST] Moved', '2026-12-12', 'https://x.test/moved', '2026-11-29'),
    ev('[TEST] Again', '2026-12-13', 'https://x.test/again', '2026-11-29'),
  ];
  const now = [ev('[TEST] Again', '2026-12-13', 'https://x.test/again')];
  assert.deepEqual(carryOver(prev, now, ['https://x.test/moved'], '2026-11-30', 14).map((e) => e.title), ['[TEST] Pottery Night']);
});

test('crafts and food words sort where you would look for them', () => {
  const c = (title, description = '') => classify({ title, description, _hints: [] });
  assert.equal(c('Gingerbread House Decorating'), 'arts');
  assert.equal(c('Holiday Wreath Workshop'), 'arts');
  assert.equal(c('KRAMPUSMRKT'), 'market');
  assert.equal(c('MINI POP-UP RECYCLING EVENT', 'Bring your electronic items.'), 'other');
  assert.equal(c('[TEST] Tuesday Stand-Up', 'Three comics and a headliner, all stand-up comics.'), 'stage');
});

test('Google Calendar: documented response layout (invented [TEST] entries)', async () => {
  const site = { name: '[TEST] Studio', homepage: 'https://studio.test/classes', address: '1 Test St', hints: ['workshop'], exclude: ['closed'] };
  const data = { items: [
    { id: 'a1', status: 'confirmed', summary: '[TEST] Intro to Laser Cutting', description: 'Bring <b>files</b>', start: { dateTime: '2026-12-08T18:00:00-07:00' }, end: { dateTime: '2026-12-08T21:00:00-07:00' } },
    { id: 'a2', status: 'confirmed', summary: '[TEST] Open House Weekend', start: { date: '2026-12-12' }, end: { date: '2026-12-14' } },
    { id: 'a3', status: 'confirmed', summary: '[TEST] Closed for the holidays', start: { date: '2026-12-25' }, end: { date: '2026-12-26' } },
    { id: 'a4', status: 'cancelled', summary: '[TEST] Off', start: { date: '2026-12-25' } },
    { id: 'a5', status: 'confirmed', start: { dateTime: '2026-12-09T18:00:00-07:00' } },
  ] };
  const l = gcal.parse(data, site);
  assert.deepEqual(l.map((e) => [e.date, e.start, e.endDate, e.end]), [['2026-12-08', '18:00', null, '21:00'], ['2026-12-12', null, '2026-12-13', null]]);
  assert.equal(l[0].sources[0].url, 'https://studio.test/classes');
  await assert.rejects(gcal.collect(site, { env: {} }), /GOOGLE_CALENDAR_KEY/);
  // "Register Here" becomes the event's link.
  assert.equal(gcal.registerLink('<a href="https://book.test/laser?x=1&amp;y=2"><b>Register Here</b></a><br>Learn to use it'), 'https://book.test/laser?x=1&y=2');
  assert.equal(gcal.registerLink('<a href="https://www.google.com/url?q=https://book.test/a&amp;sa=D">Register here</a>'), 'https://book.test/a');
  assert.equal(gcal.registerLink('<a href="javascript:alert(1)">Register</a>'), null);
  assert.equal(gcal.registerLink('See <a href="https://x.test/">our shop</a>'), null);
  const c = (title, hints = ['workshop']) => classify({ title, description: '', _hints: hints });
  assert.equal(c('MIG Welding & Metal Fabrication 101'), 'arts');
  assert.equal(c('Bandsaw Box Workshop'), 'arts');
  assert.equal(c('[TEST] Death Metal Night', []), 'concert');
});

test('a site that fails keeps the events it had; the others carry on', async () => {
  const { tmpdir } = await import('node:os');
  const old = [makeEvent({ title: '[TEST] Pottery', date: '2026-12-10', start: '18:00', hints: ['workshop'], sources: [{ name: 'Down', url: 'https://down.test/1' }] }),
    makeEvent({ title: '[TEST] Over', date: '2026-11-01', sources: [{ name: 'Down', url: 'https://down.test/2' }] })];
  const saved = venues.READERS.tribe;
  venues.READERS.tribe = { collect: async (s) => { if (s.name === 'Down') throw new Error('HTTP 403'); return [{ title: '[TEST] Up', date: '2026-12-01' }]; } };
  try {
    const out = await venues.collect({ from: '2026-11-30', previousEvents: old, config: { sources: { venues: { sites: [{ name: 'Down', reader: 'tribe' }, { name: 'Up', reader: 'tribe' }] } } } }, { cacheFile: `${tmpdir()}/ve-keep-${process.pid}.json` });
    assert.deepEqual(out.map((e) => e.title), ['[TEST] Pottery', '[TEST] Up']);
    assert.match(out.warnings.join('; '), /Down: HTTP 403 \(kept 1 from before\)/);
    const again = makeEvent(out[0]);
    assert.deepEqual([again.id, again.start, again._hints], [old[0].id, '18:00', ['workshop']], 'unchanged');
  } finally {
    venues.READERS.tribe = saved;
  }
});

test('one website, one name, several times: separate shows', () => {
  const at = (start, src = 'venues', name = 'Evergreen Cultural Centre') => ({ ...makeEvent({ title: '2026 CYO Holiday Concert', date: '2026-12-05', start, venue: 'Evergreen Cultural Centre', sources: [{ name, url: `https://${src}.test/${start}` }] }), _src: src });
  assert.equal(dedupe([at('11:30'), at('12:45'), at('14:15')]).length, 3);
  const merged = dedupe([at('11:30'), at('12:45'), at('12:45', 'showpass', 'Showpass')]);
  assert.equal(merged.length, 2, 'the Showpass page joins its own show');
  assert.equal(merged.find((e) => e.start === '12:45').sources.length, 2);
});

test('a post without a time does not bridge two showings', () => {
  const at = (src, name, start) => ({ ...makeEvent({ title: 'The Bicycle Film Festival', date: '2026-12-03', start, venue: 'Rio Theatre', sources: [{ name, url: `https://${src}.test/${start}` }] }), _src: src });
  const post = at('instagram', 'Instagram @x', null);
  for (const order of [[post, at('venues', 'Rio Theatre', '18:15'), at('venues', 'Rio Theatre', '20:30')], [at('venues', 'Rio Theatre', '18:15'), post, at('venues', 'Rio Theatre', '20:30')]]) {
    assert.deepEqual(dedupe(order).map((e) => e.start).sort(), ['18:15', '20:30']);
  }
});
