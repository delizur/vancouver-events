// Google Calendar link, .ics export and import (docs/js/gcal.js). Invented test data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { googleCalendarUrl, buildIcs, importIcs, span } from '../docs/js/gcal.js';

const show = {
  id: 'a1', title: '[TEST] Jazz, Night; Live', date: '2026-12-12', start: '20:00', end: '23:00',
  venue: 'Example Hall', address: '100 Example St, Vancouver', description: 'Line one\nLine two',
  sources: [{ name: 'Showpass', url: 'https://www.showpass.com/test-jazz/' }],
};
const club = { id: 'a2', title: '[TEST] Club night', date: '2026-12-12', start: '22:00', end: '03:00', endDate: '2026-12-13', overnight: true, sources: [] };
const noTime = { id: 'a3', title: '[TEST] Market', date: '2026-12-13', start: null, sources: [] };
const festival = { id: 'a4', title: '[TEST] Lights', date: '2026-12-01', endDate: '2026-12-24', start: '16:00', end: '21:00', multiDay: true, longRunning: true, sources: [] };
const series = { id: 'a5', title: '[TEST] Candlelight', date: '2026-11-01', endDate: '2027-02-01', multipleDates: true, sources: [] };

test('times are written in UTC from Vancouver time (UTC-7 all year)', () => {
  assert.deepEqual(span(show), { allDay: false, start: '20261213T030000Z', end: '20261213T060000Z' });
  assert.deepEqual(span(club), { allDay: false, start: '20261213T050000Z', end: '20261213T100000Z' }, 'ends 3 AM the next day');
  assert.deepEqual(span(noTime), { allDay: true, start: '20261213', end: '20261214' });
  assert.deepEqual(span(festival), { allDay: true, start: '20261201', end: '20261225' }, 'open every day: whole days');
});

test('"Add to Google Calendar" opens Google\'s form filled in', () => {
  const u = new URL(googleCalendarUrl(show));
  assert.equal(u.origin + u.pathname, 'https://calendar.google.com/calendar/render');
  assert.equal(u.searchParams.get('action'), 'TEMPLATE');
  assert.equal(u.searchParams.get('text'), '[TEST] Jazz, Night; Live');
  assert.equal(u.searchParams.get('dates'), '20261213T030000Z/20261213T060000Z');
  assert.equal(u.searchParams.get('location'), 'Example Hall, 100 Example St, Vancouver');
  assert.match(u.searchParams.get('details'), /Line two\n\nShowpass: https:\/\/www\.showpass\.com\/test-jazz\//);
  assert.ok(!googleCalendarUrl(show).includes('+'), 'spaces as %20');
  assert.match(new URL(googleCalendarUrl(noTime)).searchParams.get('details'), /Time not listed/);
});

test('calendar file: valid lines, escaped text, series left out', () => {
  const { text, count, skipped } = buildIcs([show, club, noTime, festival, series], { now: new Date('2026-11-29T12:00:00Z') });
  assert.equal(count, 4);
  assert.equal(skipped, 1);
  assert.match(text, /^BEGIN:VCALENDAR\r\n/);
  assert.match(text, /SUMMARY:\[TEST\] Jazz\\, Night\\; Live\r\n/);
  assert.match(text, /DTSTART;VALUE=DATE:20261213\r\nDTEND;VALUE=DATE:20261214/);
  assert.ok(text.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75), 'long lines are folded');
  assert.ok(!text.includes('Candlelight'));
});

test('importing a calendar file: Vancouver times, repeats, and the same ids on re-import', () => {
  const ics = [
    'BEGIN:VCALENDAR', 'VERSION:2.0',
    'BEGIN:VEVENT', 'UID:test-1@example', 'SUMMARY:[TEST] Dinner', 'DTSTART:20261212T030000Z', 'DTEND:20261212T050000Z',
    'LOCATION:Example Bistro\\, 12 Main St', 'URL:https://example.org/dinner', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:test-2@example', 'SUMMARY:[TEST] Weekly class', 'DTSTART;TZID=America/Vancouver:20261201T180000',
    'DTEND;TZID=America/Vancouver:20261201T190000', 'RRULE:FREQ=WEEKLY;COUNT=3', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:test-3@example', 'SUMMARY:[TEST] Holiday', 'DTSTART;VALUE=DATE:20261225', 'DTEND;VALUE=DATE:20261226', 'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
  const evs = importIcs(ics, { from: '2026-11-29', to: '2027-05-28', type: 'concert' });
  const dinner = evs.find((e) => e.title === '[TEST] Dinner');
  assert.deepEqual([dinner.date, dinner.start, dinner.end, dinner.venue, dinner.address, dinner.type, dinner.mine], ['2026-12-11', '20:00', '22:00', 'Example Bistro', '12 Main St', 'concert', true]);
  assert.deepEqual(dinner.sources, [{ name: 'Calendar link', url: 'https://example.org/dinner' }]);
  assert.deepEqual(evs.filter((e) => e.title === '[TEST] Weekly class').map((e) => e.date), ['2026-12-01', '2026-12-08', '2026-12-15']);
  const holiday = evs.find((e) => e.title === '[TEST] Holiday');
  assert.deepEqual([holiday.start, holiday.endDate], [null, null]);
  assert.deepEqual(importIcs(ics, { from: '2026-11-29', to: '2027-05-28' }).map((e) => e.id), evs.map((e) => e.id), 'stable ids');
  assert.throws(() => importIcs('not a calendar'), /isn’t a calendar/);
});

test('an exported file can be imported back unchanged', () => {
  const { text } = buildIcs([show, club, noTime]);
  const back = importIcs(text, { from: '2026-11-29', to: '2027-05-28' });
  const b = back.find((e) => e.title === show.title);
  assert.deepEqual([b.date, b.start, b.end], [show.date, show.start, show.end]);
  const c = back.find((e) => e.title === club.title);
  assert.deepEqual([c.date, c.start, c.end, c.overnight], ['2026-12-12', '22:00', '03:00', true]);
});
