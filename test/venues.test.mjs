// Venue website readers (sources/venues.mjs, lib/venues/*). The fixture is
// real data copied from the venues on 2026-11-29 (see fixtures/index.json).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as venues from '../sources/venues.mjs';
import * as admitone from '../lib/venues/admitone.mjs';
import { makeEvent, doorsFromText } from '../lib/event.mjs';
import { timeText, shortTime } from '../docs/js/format.js';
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
  assert.equal(e.doors, '17:00', 'only a door time on the page');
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

// Strawberry Guy at the Vogue (real, 2026-11-29): the page says "Doors: 7:00
// p.m. - Show: 8:00 p.m."; the feed says doors "6:00 PM", show 03:00Z.
const strawberry = { title: 'Strawberry Guy', url: 'https://admitone.com/events/strawberry-guy-vancouver-165872', doors: '6:00 PM', sort_date: '2026-12-06T03:00:00.000Z' };
const summer = { title: '[TEST] Summer', url: 'https://admitone.com/events/t', doors: '7:00 PM', sort_date: '2027-07-10T03:00:00.000Z' };

test('AdmitONE door times: the old Pacific winter time in the feed is corrected', () => {
  assert.equal(admitone.feedDoors(strawberry, 'old'), '19:00');
  assert.equal(admitone.feedDoors(strawberry, 'bc'), '18:00');
  assert.equal(admitone.feedDoors(summer, 'old'), '19:00', 'summer: same either way');
  assert.equal(admitone.feedDoors(strawberry, null), null);
});

test('AdmitONE door rule: checked against one event page, else no door times', async () => {
  const ctx = { ua: 'test' };
  const yes = async () => true; // robots.txt (no network in tests)
  const page = (doors) => async () => `<div>Time</div><div>Doors: ${doors} - Show: 8:00 p.m.</div>`;
  assert.equal(await admitone.doorsRule([summer, strawberry], ctx, yes, page('7:00 p.m.')), 'old');
  assert.equal(await admitone.doorsRule([strawberry], ctx, yes, page('6:00 p.m.')), 'bc', 'if AdmitONE fixes its clock');
  assert.equal(await admitone.doorsRule([strawberry], ctx, yes, page('9:00 p.m.')), null);
  assert.equal(await admitone.doorsRule([strawberry], ctx, yes, async () => { throw new Error('HTTP 500'); }), null);
  assert.equal(await admitone.doorsRule([summer], ctx, yes, page('x')), 'bc', 'no page needed when the rules agree');
  const [ev] = admitone.parse({ events: [strawberry] }, { name: 'Vogue Theatre' }, 'old');
  assert.deepEqual([ev.date, ev.start, ev.doors], ['2026-12-05', '20:00', '19:00']);
});

test('door times in descriptions, and how they are shown', () => {
  assert.equal(doorsFromText('Doors 7pm / Show 8pm'), '19:00');
  assert.equal(doorsFromText('doors open at 7:30 p.m.'), '19:30');
  assert.equal(doorsFromText('Come indoors at 7pm'), null);
  const ev = (start, description, doors) => makeEvent({ title: '[TEST] Show', date: '2026-12-05', start, doors, description, sources: [{ name: 'x', url: 'https://x.test' }] });
  const both = ev('20:00', 'Doors 7pm / Show 8pm');
  assert.equal(both.doors, '19:00');
  assert.equal(timeText(both), '8 pm · doors 7 pm');
  assert.equal(shortTime(both), '8 pm');
  const only = ev(null, null, '19:00');
  assert.deepEqual([only.start, only.doors], ['19:00', '19:00']);
  assert.equal(timeText(only), 'doors 7 pm');
  assert.equal(shortTime(only), 'doors 7 pm');
  assert.equal(ev('20:00', 'Doors 9pm').doors, null, 'after the start: not this show');
  assert.equal(ev('20:00', 'Doors 1pm').doors, null, 'too early: not this show');
  assert.equal(ev('20:00', 'Doors 7pm', false).doors, null, 'source says no');
});

test('Squarespace venues: times from the calendar link, past listings skipped', () => {
  const fox = raw.filter((r) => r.venue === 'Fox Cabaret');
  assert.equal(fox.length, 5, 'the past listing is left out');
  const party = fox.find((r) => r.title === 'Cheap Thrills Dance Party');
  assert.deepEqual([party.date, party.start, party.endDate, party.end], ['2026-12-04', '22:30', '2026-12-05', '02:00']);
  const malkin = find('Saint Levant');
  assert.deepEqual([malkin.date, malkin.start, malkin.end], ['2027-05-12', '18:00', '22:00']);
  assert.equal(malkin.description, null, '"BUY NOW" / "RSVP" link text is dropped');
});

test('sorting venue listings: promoters, comedy and decade nights', () => {
  const c = (title, description, hints = []) => classify({ title, description, _hints: hints });
  assert.equal(c('Ruby Haunt', 'MODO-LIVE presents Ruby Haunt with special guests.'), 'concert');
  assert.equal(c('Mark Simmons', 'Just For Laughs VANCOUVER is proud to present Mark Simmons'), 'stage');
  assert.equal(c('80s vs 90s Night', 'A throwback dance night'), 'rave');
  assert.notEqual(c('[TEST] Canucks vs Oilers', ''), 'rave');
  // A title that says what it is wins over "MRG Live presents".
  assert.equal(c("Sorry We're Funny: The History of Vancouver Comedy", 'MRG Live presents\n19+', ['live music']), 'stage');
});

test('Rickshaw: door time from the show page, not its "11:59pm" placeholder', () => {
  const e = find('The Meteors');
  assert.deepEqual([e.date, e.start, e.doors], ['2026-12-03', '19:00', '19:00']);
  assert.match(e.description, /With Billy and The Parole Models/);
  assert.match(e.description, /\$28/);
  assert.doesNotMatch(e.description, /DOORS/);
  assert.equal(find('Insomnium & Amorphis').start, null, 'page not read yet: no time');
});

test('Rio: listings with start and door times; films marked as films', () => {
  const film = find("Kevin Smith's Sunday Cinema Side Hustle: Chasing Amy");
  assert.deepEqual([film.date, film.start, film.doors], ['2026-11-29', '13:00', '12:00']);
  assert.deepEqual(film.hints, ['film']);
  assert.match(film.description, /chasing Amy/i);
  const show = find('Alistair Ogden');
  assert.equal(show.doors, null);
  assert.equal(show.description, 'Sold out');
});

test('Civic Theatres: start and doors for one show; every performance of a run', () => {
  const one = find('FCM: Escher String Quartet');
  assert.deepEqual([one.venue, one.date, one.start, one.doors], ['Vancouver Playhouse', '2026-12-01', '19:30', '18:30']);
  assert.equal(one.address, '600 Hamilton St, Vancouver');
  const run = raw.filter((r) => r.title === "Broadway Across Canada: Disney's Beauty & The Beast");
  assert.equal(run.length, 8);
  assert.deepEqual(run.filter((r) => r.date === '2026-11-28').map((r) => r.start), ['14:00', '19:30']);
  assert.ok(run.every((r) => r.hints.includes('Broadway')));
});

test('Film is its own type', () => {
  const c = (title, description = '', hints = []) => classify({ title, description, _hints: hints });
  assert.equal(c('Christmas Double Feature: A Muppets Christmas Movie & Eyes Wide Shut'), 'film');
  assert.equal(c('Chasing Amy', '', ['film']), 'film');
  assert.equal(c('Astra Lumina at Stanley Park', '', ['music', 'film_media_and_entertainment']), 'festival', 'a broad media category is not a film');
  assert.equal(c('Petunia & The Vipers', 'a triple-header live music night'), 'concert');
  assert.equal(c('Susan Rice', 'welcome legendary comic Susan Rice'), 'stage');
});

test('VIFF: every showing, with the year from the weekday and the end from the running time', async () => {
  const { viffDate } = await import('../lib/venues/viff.mjs');
  const shows = raw.filter((r) => r.title === 'The Wrong Man');
  assert.ok(shows.length >= 2);
  const first = shows.find((r) => r.date === '2026-11-30');
  assert.deepEqual([first.start, first.end, first.venue], ['11:00', '12:45', 'VIFF Centre - VIFF Cinema']);
  assert.equal(first.address, '1181 Seymour St, Vancouver');
  assert.match(first.description, /Dir\. Alfred Hitchcock · 105 min/);
  assert.equal(viffDate('Mon Nov 30', '2026-11-29'), '2026-11-30');
  assert.equal(viffDate('Sat Jan 09', '2026-11-29'), '2027-01-09', 'next year, by the weekday');
  assert.equal(viffDate('Fri Nov 30', '2026-11-29'), null, 'no nearby year has that weekday: no guess');
});

test('the Rio\'s own "movie" listings are films; its other events are sorted as usual', () => {
  const film = find("Kevin Smith's Sunday Cinema Side Hustle: Chasing Amy");
  assert.deepEqual([film.type, film.typeFixed], ['film', true]);
  const show = find('Alistair Ogden');
  assert.equal(show.type, undefined, 'not a movie listing: the sorter decides');
});

test('The Cinematheque: every screening from its calendar, all films', () => {
  const host = find('The Host');
  assert.deepEqual([host.date, host.start, host.type], ['2026-11-29', '18:00', 'film']);
  assert.match(host.description, /^Dir\. Bong Joon Ho · South Korea 2006 · 119 min/);
  assert.ok(raw.filter((r) => r.venue === 'The Cinematheque').length >= 2);
});
