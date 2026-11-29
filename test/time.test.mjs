import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toLocal, zonedToDate, zonedToLocal, addDays, daysBetween, todayLocal } from '../lib/time.mjs';

test('B.C. is UTC-7 all year from March 8, 2026', () => {
  assert.deepEqual(toLocal('2026-11-28T23:00:00Z'), { date: '2026-11-28', time: '16:00' });
  assert.deepEqual(toLocal('2027-01-15T20:00:00Z'), { date: '2027-01-15', time: '13:00' });
  assert.deepEqual(toLocal('2026-07-01T20:00:00Z'), { date: '2026-07-01', time: '13:00' });
});

test('before the switch, winter was UTC-8', () => {
  assert.deepEqual(toLocal('2026-02-01T20:00:00Z'), { date: '2026-02-01', time: '12:00' });
});

test('UTC times late at night land on the right Vancouver date', () => {
  assert.deepEqual(toLocal('2026-12-06T05:00:00Z'), { date: '2026-12-05', time: '22:00' });
});

test('Vancouver wall-clock time converts back to the same instant', () => {
  assert.equal(zonedToDate('2026-12-05', '22:00').toISOString(), '2026-12-06T05:00:00.000Z');
  assert.equal(zonedToDate('2026-02-01', '12:00').toISOString(), '2026-02-01T20:00:00.000Z');
});

test('other time zones are converted to Vancouver time', () => {
  // 8 PM in Toronto (UTC-5 in December) is 6 PM in Vancouver (UTC-7).
  assert.deepEqual(zonedToLocal('2026-12-05', '20:00', 'America/Toronto'), { date: '2026-12-05', time: '18:00' });
  // Los Angeles is UTC-8 in winter, an hour behind Vancouver now.
  assert.deepEqual(zonedToLocal('2026-12-05', '20:00', 'America/Los_Angeles'), { date: '2026-12-05', time: '21:00' });
});

test('date arithmetic', () => {
  assert.equal(addDays('2026-12-30', 3), '2027-01-02');
  assert.equal(daysBetween('2026-11-28', '2027-01-03'), 36);
  assert.equal(todayLocal(new Date('2026-11-29T06:30:00Z')), '2026-11-28');
});
