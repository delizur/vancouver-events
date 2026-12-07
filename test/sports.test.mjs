// Pro and university sports: NHL schedule data (Canucks), the Warriors' page,
// BC Place's event pages, PNE's Goldeneyes schedule table (tribe reader), and
// university iCal feeds (home games only). TEST DATA: made-up games in the
// same shape as the real sources (checked against them on 2026-12-06).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as nhl from '../lib/venues/nhl.mjs';
import * as warriors from '../lib/venues/warriors.mjs';
import * as bcplace from '../lib/venues/bcplace.mjs';
import * as tribe from '../lib/venues/tribe.mjs';
import { parseFeed } from '../sources/ical.mjs';
import { locate, venueKey } from '../docs/js/places.js';
import { classify } from '../lib/classify.mjs';
import { makeEvent } from '../lib/event.mjs';

const team = (place, name, abbrev) => ({ abbrev, placeName: { default: place }, commonName: { default: name } });

test('NHL: home games only, in Vancouver time; postponed left out; "TBD" has no time', () => {
  const data = { games: [
    { id: 1, gameType: 2, gameDate: '2026-12-07', startTimeUTC: '2026-12-08T02:00:00Z', gameScheduleState: 'OK', venue: { default: 'Rogers Arena' },
      awayTeam: team('[TEST] Washington', 'Capitals', 'WSH'), homeTeam: team('Vancouver', 'Canucks', 'VAN'), gameCenterLink: '/gamecenter/wsh-vs-van/2026/12/07/1' },
    { id: 2, gameType: 2, gameDate: '2026-12-09', startTimeUTC: '2026-12-10T03:00:00Z', gameScheduleState: 'OK', venue: { default: 'Away Arena' },
      awayTeam: team('Vancouver', 'Canucks', 'VAN'), homeTeam: team('[TEST] Seattle', 'Kraken', 'SEA') },
    { id: 3, gameType: 2, gameDate: '2026-12-12', startTimeUTC: '2026-12-13T03:00:00Z', gameScheduleState: 'PPD', venue: { default: 'Rogers Arena' },
      awayTeam: team('[TEST] Boston', 'Bruins', 'BOS'), homeTeam: team('Vancouver', 'Canucks', 'VAN') },
    { id: 4, gameType: 1, gameDate: '2026-12-14', startTimeUTC: '2026-12-14T08:00:00Z', gameScheduleState: 'TBD', venue: { default: 'Rogers Arena' },
      awayTeam: team('[TEST] Calgary', 'Flames', 'CGY'), homeTeam: team('Vancouver', 'Canucks', 'VAN') },
  ] };
  const out = nhl.parse(data, { name: 'Vancouver Canucks', team: 'VAN', test: true });
  assert.deepEqual(out.map((e) => [e.title, e.date, e.start]), [
    ['[TEST] Washington Capitals at Vancouver Canucks', '2026-12-07', '19:00'],
    ['Preseason: [TEST] Calgary Flames at Vancouver Canucks', '2026-12-14', null],
  ]);
  assert.equal(out[0].sources[0].url, 'https://www.nhl.com/gamecenter/wsh-vs-van/2026/12/07/1');
  assert.equal(classify(makeEvent(out[0])), 'sports');
});

const warriorsPage = (games) => `<html><script>self.__next_f.push([1,"${JSON.stringify({ events: games }).replace(/"/g, '\\"')}"])</script></html>`;

test('Warriors: home games from the page data, read with the old Pacific clock, with a note', () => {
  const html = warriorsPage([
    { id: 1, game_date: '2026-12-19T03:00:00.000Z', game_status: 'Upcoming', status: 'published', location: 'Rogers Arena',
      away_team: '[TEST] Georgia Swarm', home_team: 'Vancouver Warriors', community_night: 'Home Opener', warriors_game_note: null },
    { id: 2, game_date: '2026-12-21T02:00:00.000Z', game_status: 'Upcoming', status: 'published', location: 'Away Centre',
      away_team: 'Vancouver Warriors', home_team: '[TEST] Saskatchewan Rush' },
  ]);
  assert.equal(warriors.gamesIn(html).length, 2);
  const out = warriors.parse(html, { name: 'Vancouver Warriors', team: 'Vancouver Warriors', url: 'https://www.vancouverwarriors.com/schedule/', test: true });
  assert.equal(out.length, 1);
  // 03:00 UTC on the old winter clock (UTC-8) is 7 PM, as Rogers Arena lists it.
  assert.deepEqual([out[0].title, out[0].date, out[0].start], ['[TEST] Georgia Swarm at Vancouver Warriors', '2026-12-18', '19:00']);
  assert.equal(out[0].description, 'Home Opener');
  assert.match(out[0].timeNote, /hour off/);
  assert.equal(warriors.parse('<html>no data</html>', { team: 'Vancouver Warriors' }), null);
});

test('BC Place: dates and times from the event page', () => {
  const page = (date, time) => `<h1 class="page-header-title white">[TEST] Match</h1>
    <span class="event-nav-date md white">${date}</span><span class="event-nav-time md white">${time}</span>`;
  assert.deepEqual(bcplace.parseDetail(page('Monday October 18, 2027', '7:00 PM PT')), { title: '[TEST] Match', date: '2027-10-18', endDate: null, time: '19:00' });
  assert.deepEqual(bcplace.parseDetail(page('March 6-7, 2027', '10:00 AM')), { title: '[TEST] Match', date: '2027-03-06', endDate: '2027-03-07', time: '10:00' });
  assert.equal(bcplace.parseDetail(page('April 24, 2027', '7:00 pm PCT')).time, '19:00');
  assert.equal(bcplace.parseDetail(page('April 24, 2027', 'TBD')).time, null);
  assert.deepEqual(bcplace.readDates('Dec 30 - Jan 2, 2027'), { date: '2026-12-30', endDate: '2027-01-02' });
  const out = bcplace.parse({ records: [{ link: 'https://www.bcplace.com/?event=test', title: { rendered: '[TEST] Match' } }],
    pages: { 'https://www.bcplace.com/?event=test': page('April 24, 2027', '7:00 pm PCT') } }, { name: 'BC Place', test: true });
  assert.deepEqual([out[0].date, out[0].start, out[0].venue], ['2027-04-24', '19:00', 'BC Place']);
});

test('BC Place is a venue (not read as a street address) in Downtown', () => {
  assert.equal(venueKey('BC Place'), 'bc place');
  assert.equal(venueKey('1234 Fake Place'), null);
  const e = { title: '[TEST] Match', venue: 'BC Place', address: null };
  assert.equal(locate([e]).get(e).area, 'Downtown');
  const p = { title: '[TEST] Game', venue: 'Pacific Coliseum', address: null };
  assert.equal(locate([p]).get(p).area, 'Hastings-Sunrise');
});

test('Tribe: the date again after a game is dropped; a season\'s schedule table names each game', () => {
  const row = (d, t, team) => `<tr><td class="date_with_day">${d}</td><td class="game_status">${t}</td><td><div><img src="x.png"/></div><p><a href="#">${team}</a></p></td></tr>`;
  const table = `<p>The season.</p><table><tbody><tr><th>Date</th><th>Time</th><td><strong>Visiting Team</strong></td></tr>
    ${row('Sat, Dec 12', '7:00 pm PST', '[TEST] Las Vegas')}${row('Tues, Jan 12', '7:00 pm PST', '[TEST] Montreal')}${row('Sat, Apr 17', 'TBD', '[TEST] Detroit')}</tbody></table>`;
  const ev = (id, start, end, title = '[TEST] Goldeneyes 2026-27 Season') => ({ id, title, url: `https://pne.ca/event/x/${start.slice(0, 10)}/`, start_date: start, end_date: end, timezone: 'America/Vancouver', description: table, categories: [] });
  const site = { name: 'PNE', schedules: [{ match: 'Goldeneyes', home: 'Vancouver Goldeneyes' }], test: true };
  const out = tribe.parse({ events: [
    ev(1, '2026-12-12 19:00:00', '2026-12-12 22:00:00'),
    ev(2, '2027-01-12 07:00:00', '2027-01-12 22:00:00'), // the feed's typo: the table says 7 PM
    ev(3, '2027-04-17 19:00:00', '2027-04-17 22:00:00'),
    ev(4, '2026-12-07 19:00:00', '2026-12-07 22:00:00', '[TEST] Capitals at Vancouver Canucks &#8211; Mon.Dec.07'),
  ] }, site);
  assert.deepEqual(out.map((e) => [e.title, e.start, e.end]), [
    ['Vancouver Goldeneyes vs [TEST] Las Vegas', '19:00', '22:00'],
    ['Vancouver Goldeneyes vs [TEST] Montreal', '19:00', null],
    ['Vancouver Goldeneyes vs [TEST] Detroit', null, null],
    ['[TEST] Capitals at Vancouver Canucks', '19:00', '22:00'],
  ]);
});

test('University iCal feeds: home games only, venue after the city, long name shortened', () => {
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0',
    'BEGIN:VEVENT', 'UID:t1', 'DTSTART:20270109T040000Z', 'DTEND:20270109T060000Z', 'SUMMARY:[TEST] Simon Fraser University Basketball - W vs Western',
    'LOCATION:Burnaby\\, B.C., West Gym', 'URL:https://athletics.sfu.ca/calendar.aspx?game_id=1&amp;sport_id=2', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:t2', 'DTSTART:20270110T040000Z', 'DTEND:20270110T060000Z', 'SUMMARY:[TEST] Simon Fraser University Basketball - W at Alaska',
    'LOCATION:Anchorage\\, Alaska', 'URL:https://athletics.sfu.ca/calendar.aspx?game_id=2', 'END:VEVENT',
    'END:VCALENDAR'].join('\r\n');
  const out = parseFeed(ics, { name: 'SFU Red Leafs', onlyAt: '^Burnaby, B\\.C\\.', location: 'city-first', rename: ['Simon Fraser University', 'SFU'] }, { from: '2027-01-01', to: '2027-02-01' });
  assert.equal(out.length, 1);
  assert.deepEqual([out[0].title, out[0].venue, out[0].address, out[0].start], ['[TEST] SFU Basketball - W vs Western', 'West Gym', 'Burnaby, B.C.', '21:00']);
  assert.equal(out[0].sources[0].url, 'https://athletics.sfu.ca/calendar.aspx?game_id=1&sport_id=2');
  assert.equal(classify(makeEvent(out[0])), 'sports');
});

test('Rugby sevens and lacrosse are sports', () => {
  assert.equal(classify(makeEvent({ title: '[TEST] HSBC Vancouver SVNS', date: '2027-03-06', sources: [{ name: 'BC Place', url: 'https://example.com/' }] })), 'sports');
});
