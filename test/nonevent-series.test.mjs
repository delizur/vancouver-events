import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nonEventReason } from '../lib/nonevent.mjs';
import { makeEvent, looksLikeSeries } from '../lib/event.mjs';

test('non-event listings from the first live run are recognised', () => {
  // Real titles from Showpass on 2026-11-29.
  const nonEvents = {
    'VOC Hut Fees': 'fee',
    'World Vision Membership': 'membership',
    'Membership 2026-27': 'membership',
    'Membership Info': 'membership',
    'Alice by Heart - 26/27 MTT Production Fee': 'fee',
    'Season Pass - Vancouver Christmas Market': 'pass',
    'Life Drawing Series: Winter Pass - 18+': 'pass',
    'Richmond Sockeyes Season Packages': 'pass',
    '2026/27 Richmond Sockeyes Regular Season Tickets': 'pass',
    'Global Dance Connections 3-Show Subscription 2026-27': 'subscription',
    'MISA Merch 2026-2027': 'merchandise',
    'VSEUS Merchandise Sale 2026–27': 'merchandise',
    '(2026W) Term 1/Full Term Locker Rentals': 'rental',
    'SUS Wellness Exam Care Packages': 'package',
    'BioSoc BIOL234 Final Review Package': 'package',
    'GSS GradsEatWell Meal Subsidy Program': 'program',
    'UBC Muay Thai First Class Free-Trial (2026/27)': 'trial',
    'UNGA Delegate Registration': 'registration',
    'testing-showpass2': 'test listing',
    'InFocus Film School FP73 Graduating Screening TEST': 'test listing',
  };
  for (const [title, why] of Object.entries(nonEvents)) assert.equal(nonEventReason(title), why, title);
});

test('real events are not mistaken for non-events', () => {
  for (const title of [
    'A Christmas Story', 'Test Drive with Bria Hiebert',
    'Ams Ubc Saturday Pass at Mansion Club, 1 Comp Drink & Free Entry ALL Night',
    'Coffee & Comedy', '10th Annual Movember Fundraiser at The Roxy', 'Vancouver Christmas Market 2026',
    'Passion Pit', 'Enactus UBC Samosa Sale', '[TEST] Example Night Market 2026',
  ]) assert.equal(nonEventReason(title), null, title);
});

test('long listings that are really a series of dates', () => {
  assert.ok(looksLikeSeries('Ballet Vancouver’s 2026/27 Season', 240));
  assert.ok(looksLikeSeries('Mixed Media Sketchbook: A Process-Led Practice Fall 2026', 21));
  assert.ok(looksLikeSeries('Orpheum 100: Centennial Programming Lineup', 266));
  assert.ok(looksLikeSeries('AUS Purple Card 2026/27', 212), 'months long and not an exhibition');
  assert.ok(!looksLikeSeries('VANDUSEN FESTIVAL OF LIGHTS', 35));
  assert.ok(!looksLikeSeries('Vancouver Christmas Market 2026', 25));
  assert.ok(!looksLikeSeries('Emily Carr: A New Exhibition', 180));
});

test('a series keeps its date range but never shows a time', () => {
  const src = [{ name: 'A', url: 'https://a.test/1' }];
  const e = makeEvent({ title: 'Candlelight: Example', date: '2025-02-14', start: '20:45', endDate: '2027-02-13', end: '22:45', sources: src });
  assert.equal(e.multipleDates, true);
  assert.deepEqual([e.date, e.endDate, e.start, e.end, e.longRunning, e.multiDay], ['2025-02-14', '2027-02-13', null, null, false, false]);
  const f = makeEvent({ title: 'Example Festival', date: '2026-12-01', start: '16:00', endDate: '2026-12-20', end: '21:00', series: false, sources: src });
  assert.equal(f.multipleDates, false);
  assert.equal(f.longRunning, true);
});
