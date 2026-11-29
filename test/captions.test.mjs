// Reading dates from Instagram captions (lib/captions.mjs). The captions
// are invented test data written in the styles promoters use.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readCaption, findTimes, findVenue, captionTitle } from '../lib/captions.mjs';

const posted = '2026-11-20';

test('clearly written dates and times are read', () => {
  assert.deepEqual(readCaption('[TEST] WAREHOUSE PARTY\nSAT DEC 12 · 10PM-3AM\n📍 Secret Location, Vancouver', posted),
    { date: '2026-12-12', endDate: null, start: '22:00', end: '03:00', venue: 'Secret Location, Vancouver' });
  assert.deepEqual(readCaption('[TEST] Saturday, December 12th at 9:30 pm. Venue: The Example Room', posted),
    { date: '2026-12-12', endDate: null, start: '21:30', end: null, venue: 'The Example Room' });
  assert.equal(readCaption('[TEST] 12 December 2026 doors 22:00', posted).start, '22:00');
  assert.deepEqual(readCaption('[TEST] Market weekend Dec 12-13, 11am to 5pm', posted),
    { date: '2026-12-12', endDate: '2026-12-13', start: '11:00', end: '17:00', venue: null });
});

test('a date without a year is the next one after the post', () => {
  assert.equal(readCaption('[TEST] Jan 9 - NYE recovery', '2026-12-20').date, '2027-01-09');
  assert.equal(readCaption('[TEST] see you Nov 21!', '2026-11-20').date, '2026-11-21');
});

test('unclear posts are not put on the calendar', () => {
  for (const [caption, why] of [
    ['[TEST] Thanks to everyone who came out last night!', 'no date written'],
    ['[TEST] This Friday at 10pm 🔥', 'no date written'],
    ['[TEST] 12/12 at the club', 'no date written'],
    ['[TEST] Dec 12 Vancouver, Dec 19 Victoria', 'more than one date'],
    ['[TEST] FRIDAY DEC 12', 'the weekday does not match the date'], // Dec 12 2026 is a Saturday
    ['[TEST] See you August 15', 'a date without a year that is too far from the post'],
  ]) assert.equal(readCaption(caption, posted).reason, why, caption);
});

test('times, venues and titles', () => {
  assert.deepEqual(findTimes('doors 9pm, music till 2am'), { start: '21:00', end: '02:00' });
  assert.deepEqual(findTimes('10 - 2am'), { start: null, end: null }, '"10" alone is not clearly a time');
  assert.deepEqual(findTimes('no time here, 2026 tickets'), { start: null, end: null });
  assert.equal(findVenue('Location - The Red Room #vancouver'), 'The Red Room');
  assert.equal(captionTitle('🔥🔥 \n[TEST] JUNGLE NIGHT w/ Example DJ\nmore', 'x'), '[TEST] JUNGLE NIGHT w/ Example DJ');
  assert.equal(captionTitle('', 'From @example'), 'From @example');
});
