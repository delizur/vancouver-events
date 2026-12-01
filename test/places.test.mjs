// Venues and neighbourhoods (docs/js/places.js). Invented events are marked
// [TEST]; places and coordinates are real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { venueKey, areaAt, cityIn, streetKey, locate, groupVenues, groupAreas, UNKNOWN_AREA } from '../docs/js/places.js';
import { TYPES, classify } from '../lib/classify.mjs';
import { FALLBACK_TYPES } from '../docs/js/config.js';

const ev = (venue, o = {}) => ({ title: '[TEST] Show', date: '2026-12-05', venue, ...o });
const areas = (list) => {
  const w = locate(list);
  return list.map((e) => w.get(e).area);
};

test('one venue, however a site writes it', () => {
  for (const [a, b] of [['Orpheum', 'Orpheum Theater Vancouver'], ['The Roxy', 'Roxy Cabaret'], ['Mansion Nightclub', 'Mansion Night Club Vancouver'], ['Astoria', 'Astoria >)'],
    ['VIFF Centre - VIFF Cinema', 'VIFF Centre - Lochmaddy Studio Theatre'], ["Frankie’s Jazz Club", "Frankie's Jazz Club"], ['Guilt & Co.', 'Guilt and Company']]) assert.equal(venueKey(a), venueKey(b), a);
  assert.notEqual(venueKey('Vogue Theatre'), venueKey('Rio Theatre'));
  assert.notEqual(venueKey('Vancouver Art Gallery'), venueKey('Little Mountain Gallery'));
  for (const v of ['Vancouver', 'Location TBA (Downtown)', '1860 East Mall', 'East Pender Street', '', null]) assert.equal(venueKey(v), null, String(v));
  for (const v of ['2nd Floor Gastown', '8EAST', '604 Studios', 'English Bay Beach']) assert.ok(venueKey(v), v);
});

test("neighbourhoods follow the city's map, with a few borders moved; Stanley Park and UBC are outside it", () => {
  assert.equal(areaAt(49.2836, -123.104), 'Downtown'); // Gastown
  for (const [la, lo] of [[49.26233, -123.0706], [49.262027, -123.070483], [49.2735, -123.0695]]) assert.equal(areaAt(la, lo), 'Commercial Drive (Grandview-Woodland)'); // the Rio's two pins; the Drive
  assert.equal(areaAt(49.2768, -123.1004), 'Strathcona'); // Main Street's west side
  assert.equal(areaAt(49.2712, -123.134), 'Fairview'); // Granville Island
  assert.equal(areaAt(49.2827, -123.038), 'Hastings-Sunrise'); // PNE
  assert.equal(areaAt(49.3017, -123.1417), 'Stanley Park');
  assert.equal(areaAt(49.2665, -123.2498), 'UBC');
  assert.equal(areaAt(49.2561, -122.9221), null); // Burnaby
});

test('cities from the address, not from street names', () => {
  assert.equal(cityIn('2300 Lonsdale Ave, North Vancouver'), 'North Vancouver');
  assert.equal(cityIn('4360 Gallant Ave, Deep Cove, BC'), 'North Vancouver');
  assert.equal(cityIn('100 Richmond St, Vancouver'), null);
  assert.equal(cityIn('1657 140 St, Surrey, BC'), 'Surrey');
  assert.equal(streetKey('1660 East Broadway, Vancouver'), streetKey('1660 E Broadway'));
});

test('a place another source locates; a known venue; otherwise not known', () => {
  const located = ev('The Pearl', { lat: 49.2806, lon: -123.1208 });
  assert.deepEqual(areas([located, ev('Pearl'), ev("Baaad Anna's"), ev('[TEST] Nowhere Hall'), ev(null)]), ['Downtown', 'Downtown', 'Hastings-Sunrise', UNKNOWN_AREA, UNKNOWN_AREA]);
  // Same building, other name.
  assert.deepEqual(areas([ev('[TEST] Hall A', { address: '500 Main St, Vancouver', lat: 49.2712, lon: -123.134 }), ev('[TEST] Hall B', { address: '500 Main Street, Vancouver' })]), ['Fairview', 'Fairview']);
  // A chain in two places says nothing about a third.
  const chain = [ev('[TEST] Pub', { address: 'x, Burnaby' }), ev('[TEST] Pub', { address: 'y, Surrey' }), ev('[TEST] Pub')];
  assert.deepEqual(areas(chain), ['Burnaby', 'Surrey', UNKNOWN_AREA]);
});

test('lists: busiest venue first, areas in three groups', () => {
  const list = [ev('The Roxy'), ev('Roxy Cabaret'), ev('Fox Cabaret'), ev('[TEST] Nowhere Hall'), ev('[TEST] Rink', { address: '1 A St, Burnaby' })];
  const w = locate(list);
  const v = groupVenues(list, w);
  assert.deepEqual([v[0].events.length, v[0].area, v.length], [2, 'Downtown', 4]);
  const g = groupAreas(list, w);
  assert.deepEqual([g.vancouver.map((a) => a.label), g.around.map((a) => a.label), g.unknown.length], [['Downtown', 'Mount Pleasant'], ['Burnaby'], 1]);
});

test('the app ships the same types as the collector, and works offline with the new files', () => {
  assert.deepEqual(FALLBACK_TYPES, TYPES);
  const read = (f) => readFileSync(new URL(`../docs/${f}`, import.meta.url), 'utf8');
  for (const f of ['js/places.js', 'js/areas.js']) assert.ok(read('sw.js').includes(`'${f}'`), f);
  for (const t of TYPES) {
    assert.ok(read('app.css').includes(`.type-${t.id} {`), t.id);
    assert.ok(new RegExp(`^  ${t.icon}:`, 'm').test(read('js/icons.js')), t.icon);
  }
});

test('trivia and games are their own type', () => {
  const t = (title, hints = [], description = '') => classify({ title, description, _hints: hints });
  assert.equal(t('TRIVIA NIGHT', ['food_and_drink']), 'trivia');
  assert.equal(t('Throne of Glass Trivia Series: Night 5', ['arts_and_theatres']), 'trivia');
  assert.equal(t('TG Poker Night', ['community_and_culture']), 'trivia');
  assert.equal(t('Comedy Bingo!', ['comedy']), 'stage', 'a comedy show');
  assert.equal(t('Karaoke Night'), 'other');
});
