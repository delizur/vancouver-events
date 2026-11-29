// Calendar app logic (docs/js/calendar.js). Events here are invented test data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  startOfWeek, daysOfWeek, monthGrid, addMonths, kind, forDate, seriesIn, ongoingIn, span, layoutDay,
  gridStartHour, filterTypes, layoutCapped,
} from '../docs/js/calendar.js';

const ev = (o) => ({ title: o.title || 'X', type: 'other', sources: [], ...o });

test('weeks start on Monday; month grids cover whole weeks', () => {
  assert.equal(startOfWeek('2026-11-29'), '2026-11-23'); // Sunday -> previous Monday
  assert.equal(startOfWeek('2026-11-30'), '2026-11-30');
  assert.deepEqual(daysOfWeek('2026-12-02').slice(0, 2), ['2026-11-30', '2026-12-01']);
  const dec = monthGrid('2026-12-15');
  assert.equal(dec[0][0], '2026-11-30');
  assert.equal(dec.at(-1)[6], '2027-01-03');
  assert.equal(dec.length, 5);
  assert.equal(addMonths('2026-12-15', 1), '2027-01-01');
  assert.equal(addMonths('2026-01-31', -1), '2025-12-01');
});

test('timed, all-day, ongoing and series events go to the right place', () => {
  const timed = ev({ title: 'Show', date: '2026-12-05', start: '19:00', end: '21:00' });
  const noTime = ev({ title: 'No time', date: '2026-12-05', start: null });
  const weekend = ev({ title: 'Weekend', date: '2026-12-05', endDate: '2026-12-06', start: '10:00', end: '17:00', multiDay: true });
  const lights = ev({ title: 'Lights', date: '2026-12-01', endDate: '2026-12-31', start: '16:00', multiDay: true, longRunning: true, coveredDates: ['2026-12-05'] });
  const series = ev({ title: 'Candlelight', date: '2026-11-01', endDate: '2027-02-01', multipleDates: true });
  const all = [timed, noTime, weekend, lights, series];

  assert.deepEqual([kind(timed), kind(noTime), kind(weekend), kind(lights), kind(series)], ['timed', 'allday', 'allday', 'ongoing', 'series']);
  const d5 = forDate(all, '2026-12-05');
  assert.deepEqual(d5.timed.map((e) => e.title), ['Show']);
  assert.deepEqual(d5.allday.map((e) => e.title), ['No time', 'Weekend']);
  assert.deepEqual(d5.ongoing, [], 'hidden on a date another listing covers');
  const d6 = forDate(all, '2026-12-06');
  assert.deepEqual(d6.allday.map((e) => e.title), ['Weekend']);
  assert.deepEqual(d6.ongoing.map((e) => e.title), ['Lights']);

  assert.deepEqual(seriesIn(all, '2026-12-01', '2026-12-07').map((e) => e.title), ['Candlelight']);
  assert.deepEqual(ongoingIn(all, '2026-12-05', '2026-12-05'), []);
  assert.deepEqual(ongoingIn(all, '2026-12-05', '2026-12-06').map((e) => e.title), ['Lights']);
});

test('time grid spans: missing end, past midnight', () => {
  assert.deepEqual(span({ start: '19:00', end: '21:30' }), { start: 1140, end: 1290 });
  assert.deepEqual(span({ start: '19:00', end: null }), { start: 1140, end: 1200 });
  assert.deepEqual(span({ start: '22:00', end: '03:00', overnight: true }), { start: 1320, end: 1440 });
  assert.deepEqual(span({ start: '23:30', end: null }), { start: 1410, end: 1440 });
});

test('overlapping events sit side by side', () => {
  const a = ev({ title: 'A', start: '19:00', end: '21:00' });
  const b = ev({ title: 'B', start: '20:00', end: '22:00' });
  const c = ev({ title: 'C', start: '21:00', end: '23:00' });
  const d = ev({ title: 'D', start: '23:30', end: null });
  const l = layoutDay([a, b, c, d]);
  const at = (t) => l.find((x) => x.event.title === t);
  assert.deepEqual([at('A').col, at('B').col, at('C').col], [0, 1, 0]);
  assert.equal(at('A').cols, 2);
  assert.equal(at('D').cols, 1);
  assert.equal(gridStartHour(l), 8);
  assert.equal(gridStartHour(layoutDay([ev({ start: '06:30' })])), 6);
});

test('type filters', () => {
  const evs = [ev({ title: 'r', type: 'rave' }), ev({ title: 'c', type: 'concert' }), ev({ title: 'o', type: null })];
  assert.deepEqual(filterTypes(evs, ['rave', 'other']).map((e) => e.title), ['r', 'o']);
  assert.equal(filterTypes(evs, null).length, 3);
  assert.equal(filterTypes(evs, []).length, 0);
});

test('busy evenings: at most N side by side, the rest behind "+N"', () => {
  const at = (title, start, end) => ({ title, type: 'other', sources: [], start, end });
  const evs = [at('A', '19:00', '21:00'), at('B', '19:00', '21:00'), at('C', '19:30', '21:00'), at('D', '20:00', '22:00'), at('E', '12:00', '13:00')];
  const l = layoutCapped(evs, 3);
  const shown = l.filter((x) => x.event).map((x) => x.event.title).sort();
  assert.deepEqual(shown, ['A', 'B', 'E']);
  const more = l.find((x) => x.more);
  assert.deepEqual(more.more.map((e) => e.title).sort(), ['C', 'D']);
  assert.deepEqual([more.col, more.cols, more.start, more.end], [2, 3, 1170, 1320]);
  assert.equal(layoutCapped(evs, 4).some((x) => x.more), false, 'fits: nothing hidden');
  assert.ok(layoutCapped([at('A', '19:00', '20:00'), at('B', '19:00', '20:00'), at('C', '19:00', '20:00')], 2).every((x) => x.event || x.more.length > 1));
});
