// This Week in Van featured slides and mislabelled headings, borrowed
// addresses, "Ongoing" only for drop-in runs, area fixes and price bands.
// Slide text is real OCR output (shortened); events marked [TEST] are invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseFeature, parseSlide, resolveDateOptions } from '../lib/twiv.mjs';
import { makeEvent, isContinuous } from '../lib/event.mjs';
import { borrowLocations } from '../lib/location.mjs';
import { locate, AREA_NAMES } from '../docs/js/places.js';
import { priceBand } from '../docs/js/calendar.js';
import { validateAreaFix, addAreaFix } from '../scripts/add-area-fix.mjs';

const FEATURE = `THis
WEEK
4 VAY
DEC 2 @ Main St. Brewing+
Buds and Suds Comedy
Local Beer Bush ‘
ARYA AFSHAR CHARLIE DEMERS ERICA SIGURDSON
= 6) lens «| =
MAIN ST. BREWING * DECEMBER 2 © 8:00PM
A monthly showcase produced by Bradley Fung and Bryn
Evans. Located at Main St. Brewing in the heart of Mt.
Pleasant.
SWIPE FOR MORE`;

test('a featured slide: date, venue, name, and the time from the line that gives the date', () => {
  const [f] = parseFeature(FEATURE, '2026-11-30');
  assert.deepEqual([f.date, f.venue, f.title, f.start], ['2026-12-02', 'Main St. Brewing', 'Buds and Suds Comedy', '20:00']);
  assert.match(f.description, /^A monthly showcase/);
  // Doors, or a time on a line without the date: no time.
  const doors = 'THis\nWEEK\nDEC 3 @ Red Gate\nIn Pieces Album Release Show\no3 DECEMBER 2026\nWITH SPECIAL GuEsTs "20S poors at 8PM\nSWIPE FOR MORE';
  assert.equal(parseFeature(doors, '2026-11-30')[0].start, null);
  const two = parseFeature('DEC 4 & 5 @ Wise Hallj+\nVancouver Winter Blues Fest\n', '2026-11-30');
  assert.deepEqual(two.map((x) => [x.date, x.venue]), [['2026-12-04', 'Wise Hall'], ['2026-12-05', 'Wise Hall']]);
  assert.deepEqual(parseFeature('THis\nWEEK\nWANT YOUR EVENT HERE?', '2026-11-30'), []);
});

test("a heading whose weekday doesn't fit: kept on the day other sources confirm, or not at all", () => {
  const slide = 'THIS WEEK IN VAN\nFRIDAY, DEC 5 Cont’d\nLIVE MUSIC\n- FROST CHILDREN w/ Kuru - The Pearl\n- STRAWBERRY GUY - Vogue Theatre\n- JOHN CRAIGIE - Hollywood Theatre\n- [TEST] NOBODY - Nowhere Hall\n';
  const p = parseSlide(slide, '2026-11-30');
  assert.deepEqual([p.date, p.options, p.events.length], [null, ['2026-12-05', '2026-12-04'], 4]);
  const ig = p.events.map((e, i) => makeEvent({ sourceId: `s|${i}`, title: e.title, venue: e.venue, date: p.options[0], dateOptions: p.options, slide: 's', sources: [{ name: 'Instagram @thisweekinvan', url: `https://x.test/${i}` }] }));
  const site = (title, venue, date) => makeEvent({ title, venue, date, start: '20:00', sources: [{ name: 'Venue', url: `https://v.test/${title}` }] });
  const others = [site('Frost Children', 'The Pearl', '2026-12-05'), site('Strawberry Guy', 'Vogue Theatre', '2026-12-05'), site('John Craigie', 'Hollywood Theatre', '2026-12-05')];
  const kept = resolveDateOptions([...others, ...ig]).filter((e) => ig.includes(e));
  assert.deepEqual([kept.length, kept[0].date, '_dateOptions' in kept[0]], [4, '2026-12-05', false]);
  // Too little to go on: dropped rather than guessed.
  const ig2 = ig.map((e) => ({ ...e, date: '2026-12-05', _dateOptions: p.options, _slide: 's' }));
  assert.equal(resolveDateOptions([others[0], ...ig2]).filter((e) => ig2.includes(e)).length, 0);
});

test('a venue named without an address gets it from its other listings, unless they disagree', () => {
  const ev = [
    { title: '[TEST] A', venue: 'The Painted Ship', address: '2884 W Broadway, Vancouver', lat: 49.26, lon: -123.17 },
    { title: '[TEST] B', venue: 'Painted Ship' },
    { title: '[TEST] C', venue: 'Chain Pub', address: '1 A St, Burnaby' },
    { title: '[TEST] D', venue: 'Chain Pub', address: '9 B St, Surrey' },
    { title: '[TEST] E', venue: 'Chain Pub' },
  ];
  assert.equal(borrowLocations(ev), 1);
  assert.deepEqual([ev[1].address, ev[1].lat, ev[4].address], ['2884 W Broadway, Vancouver', 49.26, undefined]);
});

test('"Ongoing" is for drop-in runs; a theatre run or a competition is "Multiple dates"', () => {
  for (const [title, type, venue] of [['VANDUSEN FESTIVAL OF LIGHTS', 'festival'], ['Kwantlen Farmers Market', 'market'], ['Outdoor Skating at Surrey Civic Plaza', 'sports'],
    ['Noel Surrey with the Magic of Bright Nights', 'other', 'Noël Holiday Light Festival'], ['[TEST] Paintings of the Coast', 'arts', 'Vancouver Art Gallery']]) assert.ok(isContinuous({ title, type, venue }), title);
  for (const [title, type] of [['42nd Street', 'stage'], ['Elf: The Musical', 'stage'], ['UBC Real Estate Club x Grosvenor | Inaugural Case Competition', 'other'], ['The Elvis Christmas Comeback Special', 'concert']]) assert.ok(!isContinuous({ title, type }), title);
});

test('your area fixes win, for every event at the venue', () => {
  const ev = [{ id: 'a', title: '[TEST] A', venue: 'Rio Theatre' }, { id: 'b', title: '[TEST] B', venue: 'The Rio Theatre' }, { id: 'c', title: '[TEST] C', venue: null }];
  const w = locate(ev, [{ venue: 'Rio Theatre', area: 'Mount Pleasant' }, { title: '[TEST] C', area: 'Burnaby' }, { venueKey: 'x', area: 'Atlantis' }]);
  assert.deepEqual(ev.map((e) => w.get(e).area), ['Mount Pleasant', 'Mount Pleasant', 'Burnaby']);
  assert.ok(AREA_NAMES.has('Commercial Drive (Grandview-Woodland)') && AREA_NAMES.has('North Vancouver') && AREA_NAMES.has('UBC'));
  assert.match(validateAreaFix({ venue: 'Rio Theatre', area: 'Atlantis' }, 'x').error, /Unknown area/);
  assert.match(validateAreaFix({ area: 'Burnaby' }, 'x').error, /venue or the event name/);
  const { fix } = validateAreaFix({ venue: 'Rio Theatre', title: 'x', area: 'Mount Pleasant' }, '2026-12-03');
  const file = addAreaFix(addAreaFix({ fixes: [] }, fix), { ...fix, venue: 'The Rio Theatre', area: 'Kitsilano' });
  assert.deepEqual(file.fixes.map((f) => f.area), ['Kitsilano'], 'one fix per venue');
  const yml = readFileSync(new URL('../.github/workflows/corrections.yml', import.meta.url), 'utf8');
  assert.ok(yml.includes("'Area fix:'") && yml.includes('areas.json'));
});

test('price bands from the cheapest ticket, or "free" in the name', () => {
  const b = (price, title = '[TEST] Show', description = '') => priceBand({ price, title, description });
  assert.deepEqual([b({ min: 0, max: 0 }), b({ min: 10, max: 30 }), b({ min: 10.5 }), b({ min: 36.5, max: 69.5 }), b({ min: 101.73 })], ['free', '10', '25', '50', 'more']);
  assert.deepEqual([b(null), b(null, 'Free Walking Tour'), b(null, '[TEST] Drug-free night'), b(null, '[TEST] Jam', 'Admission is free.'), b({ text: 'By donation' }), b({ text: '$15 at the door' })], ['none', 'free', 'none', 'free', 'none', '25']);
});
