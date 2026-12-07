// Weekly club runs (lib/venues/weekly.mjs): shown on each such day while the
// club's own page still states the schedule. TEST DATA: a made-up page in the
// same shape as Vancouver Running Co.'s (checked 2026-12-06).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as weekly from '../lib/venues/weekly.mjs';
import { makeEvent } from '../lib/event.mjs';
import { classify } from '../lib/classify.mjs';

const site = {
  name: '[TEST] Run Shop', url: 'https://example.com/run-club', hints: ['usually:sports'], test: true,
  runs: [{ title: '[TEST] Thursday Run Club', day: 'Thursday', time: '18:15', check: 'Weekly Thursday (6:15pm)', venue: '[TEST] Run Shop', address: '1 Test St, Vancouver' }],
};
const page = (when) => `<html><body><p>Each Thursday evening at 6:15pm we offer a run leader led 3K, 5K &amp; 10K route. You're welcome to join any distance.</p>
  <div>Start Location 2033 W4th Ave</div><div>Date &amp; Time ${when}</div></body></html>`;

test('Weekly: every Thursday in the window, at the stated time, with the page\'s own words', () => {
  const { events, missing } = weekly.parse(page('Weekly Thursday   (6:15pm)'), site, '2026-12-06', '2026-12-31');
  assert.deepEqual(missing, []);
  assert.deepEqual(events.map((e) => e.date), ['2026-12-10', '2026-12-17', '2026-12-24', '2026-12-31']);
  const e = makeEvent(events[0]);
  assert.deepEqual([e.start, e.venue, e.multipleDates, e.longRunning], ['18:15', '[TEST] Run Shop', false, false]);
  assert.match(e.description, /^Every Thursday \(as the club's page says; check it for holiday changes\)\.\n\nEach Thursday evening at 6:15pm/);
  assert.equal(classify(e), 'sports');
});

test('Weekly: when the page stops stating the schedule, the runs drop out', () => {
  const { events, missing } = weekly.parse(page('Weekly Wednesday (6:00pm)'), site, '2026-12-06', '2026-12-31');
  assert.deepEqual(events, []);
  assert.deepEqual(missing, ['[TEST] Thursday Run Club']);
});
