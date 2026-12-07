// Recreation catalogues on ACTIVENet (lib/venues/activenet.mjs): Metro
// Vancouver parks programs, city community centre programs. TEST DATA:
// made-up activities in the same shape as the real list (checked 2026-12-06).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as activenet from '../lib/venues/activenet.mjs';
import { makeEvent } from '../lib/event.mjs';
import { classify } from '../lib/classify.mjs';

const item = (o) => ({
  id: o.id, name: o.name, only_one_day: o.oneDay ?? true, date_range_start: o.date ?? '2027-01-16', date_range: 'January 16, 2027',
  time_range: o.time ?? '6:00 PM - 7:30 PM', location: { label: o.place ?? 'Burnaby Lake Regional Park, Burnaby' }, ages: o.ages ?? '8+',
  age_max_year: o.maxAge ?? 0, desc: '<div><p>Owls are amazing! Join us.</p></div>',
  detail_url: `https://ca.apm.activecommunities.com/mvregionalparks/Activity_Search/test/${o.id}?locale=en-US`,
  enroll_now: { href: 'https://anc.ca.apm.activecommunities.com/mvregionalparks/activity/search/enroll/1' },
  urgent_message: { status_description: o.full ? 'Full' : '' },
});

const parks = { name: 'Metro Vancouver Parks', org: 'mvregionalparks', hints: ['usually:sports'], test: true };

test('ACTIVENet: a one-day program with its time, park and notes', () => {
  const [e] = activenet.parse({ items: [item({ id: 1, name: '[TEST] Wonders of Owls: Webinar & Walk', full: true })] }, parks);
  assert.deepEqual([e.title, e.date, e.start, e.end, e.venue, e.address], ['[TEST] Wonders of Owls: Webinar & Walk', '2027-01-16', '18:00', '19:30', 'Burnaby Lake Regional Park', 'Burnaby']);
  assert.equal(e.description, 'Ages 8+. Full: waitlist only. Sign up through the link.\n\nOwls are amazing! Join us.');
  assert.equal(e.sources[0].url, 'https://ca.apm.activecommunities.com/mvregionalparks/Activity_Search/test/1');
  assert.equal(classify(makeEvent(e)), 'sports');
});

test('ACTIVENet: courses over weeks, cancelled ones, permits and children\'s programs left out', () => {
  const out = activenet.parse({ items: [
    item({ id: 2, name: '[TEST] Ten-week Course', oneDay: false }),
    item({ id: 3, name: 'Cancelled - [TEST] Love is in the Forest' }),
    item({ id: 4, name: '2027 Commercial Use Photography Permits', date: '' }),
    item({ id: 5, name: '[TEST] Pro-D Day Camp: Outdoor Rec', maxAge: 12 }),
    item({ id: 6, name: '[TEST] Family Day Hike', maxAge: 0 }),
  ] }, parks);
  assert.deepEqual(out.map((e) => e.title), ['[TEST] Family Day Hike']);
});

test('ACTIVENet: in a big catalogue, a keyword has to be in the activity\'s name', () => {
  const city = { name: 'Vancouver community centres', org: 'vancouver', keywords: ['bird walk', 'paddl', 'snowshoe'], test: true };
  const out = activenet.parse({ items: [
    item({ id: 7, name: '[TEST] Bird Walk', place: 'Kerr Street Parking Lot' }),
    item({ id: 8, name: '[TEST] Snowshoeing at Seymour Mountain' }),
    item({ id: 9, name: '[TEST] Introduction to Vertical Gardening (Indoor and Outdoor)' }),
    item({ id: 10, name: 'Court Booking - Pickleball [TEST]' }),
  ] }, city);
  assert.deepEqual(out.map((e) => [e.title, e.venue]), [['[TEST] Bird Walk', 'Kerr Street Parking Lot'], ['[TEST] Snowshoeing at Seymour Mountain', 'Burnaby Lake Regional Park']]);
});
