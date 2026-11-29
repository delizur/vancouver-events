import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseIcs, expandAll } from '../lib/ics.mjs';

const fixture = readFileSync(new URL('../fixtures/city-of-vancouver.ics', import.meta.url), 'utf8');

test('reads UTC, TZID and all-day start times', () => {
  const items = parseIcs(fixture);
  const recycling = items.find((i) => i.title === 'Mini Pop-up Recycling Event');
  assert.deepEqual(recycling.start, { date: '2026-11-28', time: '10:00' });
  assert.deepEqual(recycling.end, { date: '2026-11-28', time: '13:00' });

  const lights = items.find((i) => i.title === 'VanDusen Festival of lights');
  assert.deepEqual(lights.start, { date: '2026-11-28', time: '16:00' });

  const fair = items.find((i) => i.title.includes('Craft Fair'));
  assert.deepEqual(fair.start, { date: '2026-12-05', time: null });
  // DTEND for all-day events is the day after the last day.
  assert.deepEqual(fair.end, { date: '2026-12-06', time: null });
});

test('reads Trumba custom fields, escaped text and status', () => {
  const items = parseIcs(fixture);
  assert.equal(items[0].custom['Event type'], 'Community');
  assert.equal(items[0].custom['Ticket price'], 'Free');
  const weekly = items.find((i) => i.uid === 'test-weekly-1');
  assert.equal(weekly.location, 'Example Community Centre\n100 Example Ave, Vancouver');
  assert.equal(items.find((i) => i.uid === 'test-cancelled-1').status, 'CANCELLED');
});

test('repeating events expand, skipping excluded dates, and COUNT includes them', () => {
  const items = expandAll(parseIcs(fixture), '2026-11-28', '2027-02-26');
  const dates = items.filter((i) => i.uid === 'test-weekly-1').map((i) => i.start.date);
  assert.deepEqual(dates, ['2026-12-02', '2026-12-09', '2026-12-23']);
});

test('folded lines are joined', () => {
  const ics = 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:A very long\r\n  title\r\nDTSTART:20261201T030000Z\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n';
  const [item] = parseIcs(ics);
  assert.equal(item.title, 'A very long title');
  assert.deepEqual(item.start, { date: '2026-11-30', time: '20:00' });
});

test('an edited occurrence replaces the original date', () => {
  const ics = [
    'BEGIN:VCALENDAR',
    'BEGIN:VEVENT', 'UID:x', 'SUMMARY:Market', 'DTSTART;TZID=America/Vancouver:20261205T100000', 'RRULE:FREQ=WEEKLY;COUNT=3', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:x', 'RECURRENCE-ID;TZID=America/Vancouver:20261212T100000', 'SUMMARY:Market (moved)', 'DTSTART;TZID=America/Vancouver:20261213T110000', 'END:VEVENT',
    'END:VCALENDAR',
  ].join('\n');
  const items = expandAll(parseIcs(ics), '2026-11-28', '2027-01-31');
  assert.deepEqual(items.map((i) => `${i.start.date} ${i.start.time} ${i.title}`).sort(), [
    '2026-12-05 10:00 Market',
    '2026-12-13 11:00 Market (moved)',
    '2026-12-19 10:00 Market',
  ]);
});

test('monthly and daily rules, and an UNTIL date', () => {
  const ics = [
    'BEGIN:VCALENDAR',
    'BEGIN:VEVENT', 'UID:m', 'SUMMARY:First Friday', 'DTSTART;VALUE=DATE:20261204', 'RRULE:FREQ=MONTHLY;BYMONTHDAY=4;UNTIL=20270301T000000Z', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:d', 'SUMMARY:Daily', 'DTSTART;TZID=America/Vancouver:20261201T090000', 'RRULE:FREQ=DAILY;INTERVAL=2;COUNT=3', 'END:VEVENT',
    'END:VCALENDAR',
  ].join('\n');
  const items = expandAll(parseIcs(ics), '2026-11-28', '2027-02-26');
  assert.deepEqual(items.filter((i) => i.uid === 'm').map((i) => i.start.date), ['2026-12-04', '2027-01-04', '2027-02-04']);
  assert.deepEqual(items.filter((i) => i.uid === 'd').map((i) => i.start.date), ['2026-12-01', '2026-12-03', '2026-12-05']);
});
