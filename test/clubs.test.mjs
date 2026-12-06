// Outdoor clubs (lib/venues/eventorg.mjs for ACC Vancouver, lib/venues/bcmc.mjs
// for BCMC). TEST DATA: made-up trips in the same shape as the real feed and
// pages (checked against them on 2026-12-06).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as eventorg from '../lib/venues/eventorg.mjs';
import * as bcmc from '../lib/venues/bcmc.mjs';
import { isNearby, tripTimes, cleanTitle, isTrip } from '../lib/venues/trips.mjs';
import { makeEvent } from '../lib/event.mjs';

const ACC = { name: 'ACC Vancouver', hints: ['usually:sports'], test: true };
const BCMC = { name: 'BCMC', url: 'https://bcmc.ca/events', hints: ['usually:sports'], test: true };

const vevent = (f) => [
  'BEGIN:VEVENT',
  `UID:${f.uid}`,
  'DTSTAMP:20261206T163433Z',
  `LAST-MODIFIED:${f.modified || '20261119T181251Z'}`,
  f.allDay ? `DTSTART;VALUE=DATE:${f.start}` : `DTSTART;TZID=America/Whitehorse:${f.start}`,
  f.allDay ? `DTEND;VALUE=DATE:${f.end}` : `DTEND;TZID=America/Whitehorse:${f.end}`,
  `SUMMARY:${f.title}`,
  'DESCRIPTION:Short text cut off […]',
  f.html ? `X-ALT-DESC;FMTTYPE=text/html:${f.html}` : null,
  `CATEGORIES:${f.cats || 'Skiing'}`,
  f.location ? `LOCATION:${f.location}` : null,
  f.geo ? `GEO:${f.geo}` : null,
  `URL;VALUE=URI:https://accvancouver.ca/events/event/${f.uid}/`,
  'END:VEVENT',
].filter(Boolean).join('\r\n');

const feed = ['BEGIN:VCALENDAR', 'VERSION:2.0', ...[
  { uid: 'test-grouse', title: '[TEST] Morning Hike: Grouse', start: '20261209T080000', end: '20261209T100000', location: 'Grouse Mountain', geo: '49.38;-123.08', cats: 'Hiking', html: '<p>Meet at the trailhead\\, bring poles.</p><p>Time: 0800</p>' },
  { uid: 'test-squamish', title: '[TEST] Gym Night', start: '20261208T183000', end: '20261208T203000', location: 'Ground Up Climbing Centre\\, Squamish', geo: '49.70;-123.15', cats: 'Climbing' },
  { uid: 'test-canmore', title: '[TEST] Ice Week in Canmore', start: '20261215', end: '20261222', allDay: true, location: 'Canmore area', geo: '51.09;-115.35' },
  { uid: 'test-seatosky', title: '[TEST] Ski Day', start: '20261219T070000', end: '20261219T170000', location: 'Sea to Sky Corridor', geo: '0;0' },
  { uid: 'test-rogers', title: '[TEST] Ski Week', start: '20261218', end: '20261225', allDay: true, location: 'Rogers Pass', geo: '0;0' },
  { uid: 'test-lost', title: '[TEST] Old Trip', start: '20261206T170000', end: '20261206T180000', modified: '20210322T044054Z', location: 'Cypress', geo: '49.39;-123.20' },
  { uid: 'test-volunteer', title: '[TEST] Course ***Volunteer Instructor Sign-Up***', start: '20261210T180000', end: '20261210T200000', location: 'Cypress', geo: '49.39;-123.20', cats: 'Training' },
  { uid: 'test-student', title: '[TEST] Course  ***STUDENT SIGN-UP***', start: '20261210T180000', end: '20261210T200000', location: 'Cypress', geo: '49.39;-123.20', cats: 'Training' },
  { uid: 'test-night', title: '[TEST] Night Ski Program', start: '20261211T180000', end: '20261211T180000', location: 'Cypress', geo: '49.39;-123.20' },
  { uid: 'test-hut', title: '[TEST] Christmas Week at the Hut', start: '20261220T080000', end: '20261227T150000', location: 'Pebble Creek', geo: '0;0' },
].map(vevent), 'END:VCALENDAR'].join('\r\n');

const acc = eventorg.parse(feed, ACC, '2026-12-06', '2027-03-06');
const accT = (t) => acc.find((e) => e.title === t);

test('ACC: trips near Vancouver kept, by map position or by a nearby place named', () => {
  const titles = acc.map((e) => e.title);
  assert.ok(titles.includes('[TEST] Morning Hike: Grouse'));
  assert.ok(titles.includes('[TEST] Gym Night'));
  assert.ok(titles.includes('[TEST] Ski Day'), 'GEO 0,0 is no position; "Sea to Sky" is nearby');
  assert.ok(!titles.includes('[TEST] Ice Week in Canmore'), 'Canmore is 590 km away');
  assert.ok(!titles.includes('[TEST] Ski Week'), 'Rogers Pass, no position: not a nearby place');
});

test('ACC: old events with lost dates (dated the feed day, unchanged for years) left out', () => {
  assert.equal(accT('[TEST] Old Trip'), undefined);
});

test('ACC: volunteer instructor sign-ups left out; the student one kept with a tidy title', () => {
  assert.ok(!acc.some((e) => /volunteer/i.test(e.title)));
  assert.ok(accT('[TEST] Course (student sign-up)'));
});

test('ACC: times, place and the full description (not the cut-off one)', () => {
  const e = accT('[TEST] Morning Hike: Grouse');
  assert.deepEqual([e.date, e.start, e.end, e.endDate], ['2026-12-09', '08:00', '10:00', null]);
  assert.equal(e.venue, 'Grouse Mountain');
  assert.equal(e.lat, 49.38);
  assert.equal(e.description, 'Meet at the trailhead, bring poles.\nTime: 0800');
  assert.equal(e.sources[0].url, 'https://accvancouver.ca/events/event/test-grouse/');
  const g = accT('[TEST] Gym Night');
  assert.deepEqual([g.venue, g.address], ['Ground Up Climbing Centre', 'Squamish']);
  assert.equal(accT('[TEST] Ski Day').lat, undefined, 'no 0,0 position');
});

test('ACC: an end at the very moment of the start is no end', () => {
  const e = makeEvent(accT('[TEST] Night Ski Program'));
  assert.deepEqual([e.start, e.end, e.endDate], ['18:00', null, null]);
});

test('A week at a hut is one trip on each of its days, not "ongoing" or "multiple dates"', () => {
  const e = makeEvent(accT('[TEST] Christmas Week at the Hut'));
  assert.deepEqual([e.date, e.start, e.endDate, e.end], ['2026-12-20', '08:00', '2026-12-27', '15:00']);
  assert.equal(e.trip, true);
  assert.equal(e.multiDay, true);
  assert.equal(e.longRunning, false);
  assert.equal(e.multipleDates, false);
  // A course over weeks is still separate meetings.
  assert.equal(isTrip(['Skiing', 'Training'], 'Ski Touring Course'), false);
  assert.equal(isTrip(['Backcountry Skiing'], 'Ski Mountaineering Course'), false);
  assert.equal(isTrip(['Mountaineering'], 'The Black Tusk'), true);
  assert.equal(isTrip([], 'Anything'), false);
});

// --- BCMC ---

const card = (slug, day) => `<div class="list-group-item p-0"><div class="row"><img src="/images/events/x.svg" />
  <p class="m-0 fw-bold mt-2 lh-sm">${day}</p><span>9 hrs</span>
  <h5 class="mb-1"><a class="fw-bold text-decoration-none" href="https://bcmc.ca/events/${slug}">[TEST] ${slug}</a></h5></div></div>`;

test('BCMC list: trip links with their day, and the next page', () => {
  const html = `<h4 class="p-0 m-0 fw-600">December 2026</h4>${card('test-climb', 'Sat 19')}${card('test-hut', 'Sun 20')}
    <a class="page-link" href="https://bcmc.ca/events/past">Past</a>
    <li class="page-item"><a class="page-link" href="https://bcmc.ca/events?page=2" rel="next">Next &raquo;</a></li>`;
  const { items, next } = bcmc.parseList(html, BCMC);
  assert.deepEqual(items, [
    { url: 'https://bcmc.ca/events/test-climb', day: 'Sat 19' },
    { url: 'https://bcmc.ca/events/test-hut', day: 'Sun 20' },
  ]);
  assert.equal(next, 2);
  assert.equal(bcmc.parseList(card('x', 'Mon 1'), BCMC).next, null);
});

const page = ({ title, start, end, meeting, category = 'Rock Climbing', members = true, text = 'Bring gear.' }) => `<html><body>
<div class="text-center p-3 bg-body-tertiary rounded-4 mb-4">
<h2 class="text-primary">${title}</h2>
<div class="lead d-flex flex-column flex-sm-row justify-content-center">
<div>${start}</div>
<div class="mx-2 d-none d-sm-block"><i class="bi bi-arrow-right"></i></div>
<div>${end}</div>
</div>
</div>
<h4>Meeting Point</h4>
<p class="mb-0"><i class="bi bi-geo-alt-fill"> ${meeting}</i></p>
<div class="d-flex mb-1 flex-wrap"><span class="me-2 fw-bold">Category:</span><div class="border border-body rounded-5 px-2 py-1 text-body fw-700" style="font-size: 0.685rem">${category}</div></div>
<ul class="list-unstyled mb-0 ps-3">${members ? '<li><i class="bi bi-person-circle"></i> Members Only</li>' : ''}</ul>
<h4>Trip Description</h4>
<div class="mb-4"><div>${text}<br><br>Second paragraph.</div></div>
<div class="mb-2"><h4>Participant List</h4></div>
</body></html>`;

const pages = {
  'https://bcmc.ca/events/test-climb': page({ title: '[TEST] Christmas Climb', start: 'Dec 19, 2026 - 9:00 AM', end: 'Dec 19, 2026 - 6:00 PM', meeting: 'St Davids church' }),
  'https://bcmc.ca/events/test-talk': page({ title: '[TEST] Slideshow', start: 'Dec 8, 2026 - 7:00 PM', end: 'Dec 8, 2026 - 9:00 PM', meeting: 'Anza Club, 3 W 8th Ave, Vancouver, BC', category: 'Social' }),
  'https://bcmc.ca/events/test-wfa': page({ title: '[TEST] First Aid (Vancouver)', start: 'Dec 11, 2026 - 6:00 PM', end: 'Dec 20, 2026 - 6:00 PM', meeting: '8168 Granville St., Unit 209', category: 'Instructional Program', members: false }),
  'https://bcmc.ca/events/test-hut': page({ title: '[TEST] Ski Week at Pebble Creek Hut', start: 'Dec 20, 2026 - 2:44 PM', end: 'Dec 27, 2026 - 2:44 PM', meeting: 'TBD', category: 'Backcountry Skiing' }),
  'https://bcmc.ca/events/test-japan': page({ title: '[TEST] Japow', start: 'Jan 23, 2027 - 9:00 AM', end: 'Feb 3, 2027 - 6:00 PM', meeting: 'Tokyo', category: 'Backcountry Skiing' }),
  'https://bcmc.ca/events/test-off': page({ title: '[TEST] Icefield Chalet CANCELLED', start: 'Dec 19, 2026 - 8:00 AM', end: 'Dec 19, 2026 - 6:00 PM', meeting: 'Whistler' }),
};
const b = bcmc.parse({ pages }, BCMC, '2026-12-06', '2027-03-06');
const bT = (t) => b.find((e) => e.title === t);

test('BCMC page: dates and times, meeting point, members-only note', () => {
  const e = bT('[TEST] Christmas Climb');
  assert.deepEqual([e.date, e.start, e.end, e.endDate], ['2026-12-19', '09:00', '18:00', null]);
  assert.equal(e.venue, 'St Davids church');
  assert.match(e.description, /^BCMC members only\.\n\nMeeting point: St Davids church\n\nBring gear\.\n\nSecond paragraph\.$/);
  assert.ok(e.hints.includes('Rock Climbing'));
  assert.equal(e.sources[0].url, 'https://bcmc.ca/events/test-climb');
});

test('BCMC: meeting point split into venue and street address', () => {
  const t = bT('[TEST] Slideshow');
  assert.deepEqual([t.venue, t.address], ['Anza Club', '3 W 8th Ave, Vancouver, BC']);
  const w = bT('[TEST] First Aid (Vancouver)');
  assert.deepEqual([w.venue, w.address], [null, '8168 Granville St., Unit 209']);
  assert.doesNotMatch(w.description, /members only/);
});

test('BCMC: placeholder times (2:44 PM) not used; dates kept; "TBD" isn\'t a place', () => {
  const e = bT('[TEST] Ski Week at Pebble Creek Hut');
  assert.deepEqual([e.date, e.start, e.endDate, e.end], ['2026-12-20', null, '2026-12-27', null]);
  assert.equal(e.venue, null);
  assert.equal(e.trip, true);
});

test('BCMC: far away and cancelled trips left out', () => {
  assert.equal(bT('[TEST] Japow'), undefined);
  assert.equal(b.find((e) => /CANCELLED/.test(e.title)), undefined);
});

test('Trip rules', () => {
  assert.equal(isNearby({}, { pos: { lat: 50.12, lon: -122.95 }, text: '' }), true); // Whistler
  assert.equal(isNearby({}, { pos: { lat: 49.5, lon: -119.58 }, text: '' }), false); // Penticton
  assert.equal(isNearby({ maxKm: 50 }, { pos: { lat: 50.12, lon: -122.95 }, text: '' }), false);
  assert.equal(isNearby({}, { pos: null, text: 'Lost Moose Campground' }), false);
  assert.equal(isNearby({}, { pos: null, text: "Meet at St. David's" }), true);
  assert.equal(isNearby({ nearby: ['skaha'] }, { pos: null, text: 'Skaha Bluffs' }), true);
  assert.deepEqual(tripTimes({ date: '2026-12-09', time: '00:23' }, { date: '2026-12-13', time: '18:24' }),
    { date: '2026-12-09', start: null, endDate: '2026-12-13', end: null });
  assert.equal(cleanTitle('Course (STGT)  ***STUDENT SIGN-UP***'), 'Course (STGT) (student sign-up)');
});
