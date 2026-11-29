// Display rules for bugs 3-5 of the first live run (docs/js/format.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fmtDate, fmtTime, timeText, whenText, sourceLinks, moreText, vancouverNow } from '../docs/js/format.js';

const today = '2026-11-29';

test('dates show the year whenever it is not the current year', () => {
  assert.equal(fmtDate('2026-12-05', today), 'Sat, Dec 5');
  assert.equal(fmtDate('2025-02-14', today), 'Fri, Feb 14, 2025');
  assert.equal(fmtDate('2027-02-13', today, { long: true }), 'Saturday, February 13, 2027');
});

test('a long series reads forwards, with years', () => {
  const e = { date: '2025-02-14', endDate: '2027-02-13', multipleDates: true, start: null };
  assert.equal(whenText(e, today), 'Fri, Feb 14, 2025 to Sat, Feb 13, 2027 · Multiple dates – see link');
});

test('multi-day events never show a first-day-start to last-day-end range as a daily time', () => {
  // Real case: "Yoga at the Museum of Vancouver" was shown as "10:15–08:25".
  const e = { date: '2026-08-16', start: '10:15', endDate: '2026-12-27', end: '08:25', multiDay: true, longRunning: true };
  assert.equal(whenText(e, today), 'Sun, Aug 16, 10:15 am to Sun, Dec 27, 8:25 am');
  assert.equal(timeText(e), 'Starts 10:15 am');
  assert.ok(!timeText(e).includes('–'));
  const noTime = { date: '2026-12-01', endDate: '2026-12-24', multiDay: true, start: null };
  assert.equal(whenText(noTime, today), 'Tue, Dec 1 to Thu, Dec 24 · Time not listed');
});

test('single-day and overnight times', () => {
  assert.equal(timeText({ start: '19:30', end: '22:00' }), '7:30 pm – 10 pm');
  assert.equal(timeText({ start: '22:00', end: '03:00', overnight: true }), '10 pm – 3 am (next day)');
  assert.equal(timeText({ start: null }), 'Time not listed');
  assert.equal(fmtTime('00:00'), '12 am');
  assert.equal(fmtTime('12:05'), '12:05 pm');
});

test('one link per source, plus a count of the rest', () => {
  const links = sourceLinks([
    { name: 'Showpass', url: 'https://s.test/1' },
    { name: 'Showpass', url: 'https://s.test/2' },
    { name: 'City of Vancouver', url: 'https://c.test/1' },
    { name: 'Showpass', url: 'https://s.test/3' },
    { name: 'Showpass', url: 'https://s.test/1' },
  ]);
  assert.deepEqual(links, [
    { name: 'Showpass', url: 'https://s.test/1', more: 2 },
    { name: 'City of Vancouver', url: 'https://c.test/1', more: 0 },
  ]);
  assert.equal(moreText(2), '+2 more dates/tickets');
  assert.equal(moreText(1), '+1 more date/tickets');
  assert.equal(moreText(0), '');
});

test('"today" is worked out in Vancouver, not the device zone', () => {
  // 2026-11-30 05:30 UTC is still the 29th in Vancouver (UTC-7).
  assert.deepEqual(vancouverNow(new Date('2026-11-30T05:30:00Z')), { date: '2026-11-29', time: '22:30' });
  assert.deepEqual(vancouverNow(new Date('2026-11-30T07:00:00Z')), { date: '2026-11-30', time: '00:00' });
});

test('long descriptions get a preview cut at a word; short ones are shown whole', async () => {
  const { previewText } = await import('../docs/js/format.js');
  assert.equal(previewText('A short description.'), null);
  const long = `${'word '.repeat(100)}end`;
  const p = previewText(long);
  assert.ok(p.endsWith('…') && p.length <= 281);
  assert.ok(!/wor…$/.test(p), 'not cut mid-word');
  assert.equal(previewText('x'.repeat(330)), null, 'barely longer than the preview: show it all');
});
