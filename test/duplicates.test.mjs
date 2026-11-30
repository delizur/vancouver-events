// The same event listed twice on the same day (lib/dedupe.mjs). Modelled on
// a real case: Showpass "PYRAMIDO AT AURA NIGHTCLUB (Dec 4)" (club night,
// 10 pm) also came in as a separate, unsorted listing. Titles marked [TEST]
// are invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeEvent } from '../lib/event.mjs';
import { dedupe, sameEvent, eventWords, sourceRank } from '../lib/dedupe.mjs';

const ev = (src, name, url, fields) => ({ ...makeEvent({ sources: [{ name, url }], ...fields }), _src: src });
const showpass = ev('showpass', 'Showpass', 'https://www.showpass.com/pyramido-at-aura-nightclub-dec-4/', {
  title: 'PYRAMIDO AT AURA NIGHTCLUB (Dec 4)', date: '2026-12-04', start: '22:00', end: '04:00', venue: 'Aura Nightclub', type: 'rave',
});
const insta = ev('instagram', 'Instagram @example.collective', 'https://www.instagram.com/p/TEST1/', {
  title: 'Pyramido', date: '2026-12-04', start: '22:00', venue: 'Aura', description: '[TEST] Pyramido returns to Aura this Friday, tickets at the link', type: 'other',
});

test('the venue name and the date in a title are not what names the event', () => {
  assert.deepEqual([...eventWords(showpass, insta)], ['pyramido']);
  assert.ok(sameEvent(showpass, insta));
});

test('Showpass leads the merged event: its title, type and ticket link come first', () => {
  const [m] = dedupe([insta, showpass]);
  assert.equal(m.title, 'PYRAMIDO AT AURA NIGHTCLUB (Dec 4)');
  assert.equal(m.type, 'rave');
  assert.equal(m.sources[0].url, 'https://www.showpass.com/pyramido-at-aura-nightclub-dec-4/');
  assert.equal(m.sources.length, 2, 'both links kept');
  assert.equal(m.description, insta.description, 'gaps filled from the other listing');
});

test('precedence: Showpass, then venue and ticket sites, then calendars and web search, Instagram last', () => {
  const r = (s) => sourceRank({ _src: s });
  assert.ok(r('showpass') < r('venues') && r('venues') < r('cityofvancouver') && r('cityofvancouver') < r('tavily') && r('tavily') < r('instagram'));
  assert.equal(sourceRank({ sources: [{ name: 'Instagram @x' }] }), 5, 'older saved events without a source id');
});

test('the leading listing without a time takes one from the other', () => {
  const sp = ev('showpass', 'Showpass', 'https://www.showpass.com/test-a/', { title: '[TEST] Moonbeam Sessions', date: '2026-12-05', venue: 'The Pearl' });
  const v = ev('venues', 'The Pearl', 'https://thepearl.test/moonbeam', { title: '[TEST] Moonbeam Sessions', date: '2026-12-05', start: '21:00', doors: '21:00', venue: 'The Pearl' });
  const [m] = dedupe([v, sp]);
  assert.equal(m.sources[0].name, 'Showpass');
  assert.deepEqual([m.start, m.doors], ['21:00', '21:00']);
});

test('not merged: different events at one venue, or one name at two venues', () => {
  const at = (title, venue, start) => ev('showpass', 'Showpass', `https://www.showpass.com/${encodeURIComponent(title + venue)}/`, { title, date: '2026-12-06', start, venue });
  assert.equal(dedupe([at('[TEST] Karaoke Night', 'The Cobalt', '20:00'), at('[TEST] Trivia Night', 'The Cobalt', '20:00')]).length, 2);
  assert.equal(dedupe([at('Pyramido', 'Aura Nightclub', '22:00'), at('Pyramido', 'Fox Cabaret', '22:00')]).length, 2);
  assert.equal(dedupe([at('Pyramido', 'Aura Nightclub', '16:00'), at('Pyramido', 'Aura Nightclub', '22:00')]).length, 2, 'matinee and night show');
  // Invented titles, unlabelled so the "[TEST]" label doesn't count as a shared word.
  assert.equal(dedupe([at('DJ', 'Aura Nightclub', '22:00'), at('DJ Snake', 'Aura Nightclub', '22:00')]).length, 2, 'too little to go on');
});

test('real leftovers from the Nov 30 run now merge', () => {
  const at = (src, title, venue, start, extra = {}) => ev(src, src, `https://${src}.test/${encodeURIComponent(title)}`, { title, date: '2026-12-01', start, venue, ...extra });
  // Showpass and a concert listing site, same arena, an hour apart.
  assert.ok(sameEvent(at('showpass', 'Olivia Rodrigo - Rogers Arena', 'Rogers Arena Vancouver', '18:00'), at('tavily', 'Olivia Rodrigo: The Unraveled Tour', 'Rogers Arena', '19:00')));
  assert.ok(sameEvent(at('tavily', 'An Evening with Lord Huron', 'Orpheum Theatre', '20:00'), at('tavily', 'Lord Huron @ Orpheum Theatre', 'Orpheum Theatre', '20:00')));
  // Instagram gives no venue; Showpass and Instagram agree on 10 pm.
  const ig = at('instagram', 'PYRAMIDO at SAGA Fridays 🔥🌴', null, '22:00');
  assert.ok(sameEvent(at('showpass', 'PYRAMIDO AT AURA NIGHTCLUB (Dec 4)', 'Aura Nightclub', '22:00'), ig));
  assert.ok(!sameEvent(at('showpass', 'PYRAMIDO AT AURA NIGHTCLUB (Dec 4)', 'Aura Nightclub', '20:00'), ig), 'two hours apart: maybe not');
  assert.ok(!sameEvent(at('showpass', 'Karaoke at The Cobalt', 'The Cobalt', '22:00'), at('instagram', 'KARAOKE Fridays', null, '22:00')), 'a generic word is not a name');
});

test('not merged: weekly nights at two different bars or clubs (real Nov 2026 listings)', () => {
  const at = (title, venue) => ev('instagram', 'Instagram @thisweekinvan', `https://www.instagram.com/p/${encodeURIComponent(title + venue)}/`, { title, date: '2026-11-28', venue });
  assert.ok(!sameEvent(at('KARAOKE', "Donnellan's"), at('KARAOKE WEDNESDAY: For the Greater Vancouver Food Bank', "Hero's Welcome")));
  assert.ok(!sameEvent(at('LATIN SATURDAYS (Reggaeton/Latin Infused Dance Party)', 'Aura Nightclub'), at('MANSION SATURDAYS', 'Mansion Nightclub')));
  assert.ok(sameEvent(at('KARAOKE', 'Portside Pub'), at('KARAOKE WEDNESDAYS', 'Portside Pub')), 'same pub, same night: one event');
});

test('real leftovers from the second Nov 30 run', () => {
  const sp = (title, venue, start, extra = {}) => ev('showpass', 'Showpass', `https://www.showpass.com/${encodeURIComponent(title)}/`, { title, date: '2027-02-20', start, venue, ...extra });
  const site = (name, title, venue, start, extra = {}) => ev('venues', name, `https://${name.toLowerCase().replace(/[^a-z]+/g, "-")}.test/${encodeURIComponent(title)}`, { title, date: '2027-02-20', start, venue, ...extra });
  // Showpass gives the Hollywood's street address as the venue.
  assert.ok(sameEvent(sp('The Bad Plus - Farewell Tour', '3123 West Broadway', '20:00'), site('Hollywood Theatre', 'The Bad Plus', 'Hollywood Theatre', '20:00', { address: '3123 W Broadway, Vancouver' })));
  // One showing on each site, two hours apart: one show, with the other time noted.
  const merged = dedupe([site('Vancouver Civic Theatres', 'Sugar Sammy', 'Orpheum', '20:00', { doors: '19:00' }), sp('Sugar Sammy in Vancouver - 2027', 'Orpheum', '18:00')]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].sources[0].name, 'Showpass');
  assert.equal(merged[0].timeNote, 'Vancouver Civic Theatres lists 8 pm. Check the link.');
  // A matinee and an evening show from one source stay two events.
  const shows = dedupe([
    sp('[TEST] Nutcracker', 'Centennial Theatre', '14:00'),
    ev('showpass', 'Showpass', 'https://www.showpass.com/test-nutcracker-evening/', { title: '[TEST] Nutcracker', date: '2027-02-20', start: '19:30', venue: 'Centennial Theatre' }),
    site('Centennial Theatre', '[TEST] Nutcracker', 'Centennial Theatre', '19:30'),
  ]);
  assert.equal(shows.length, 2);
});

test('times in titles are not names; a time flagged as off gives way to the venue\'s', () => {
  const sp = (title, start, extra = {}) => ev('showpass', 'Showpass', `https://www.showpass.com/${encodeURIComponent(title)}/`, { title, date: '2026-12-10', start, venue: 'Annex', ...extra });
  const civic = ev('venues', 'Vancouver Civic Theatres', 'https://vancouvercivictheatres.test/le-nutcracker', { title: 'Le Nutcracker Showgirl Spectacular', date: '2026-12-10', start: '20:00', venue: 'ANNEX' });
  const out = dedupe([sp('5PM | Le Nutcracker Showgirl Spectacular', '17:00'), sp('8pm | Le Nutcracker Showgirl Spectacular', '20:00'), civic]);
  assert.equal(out.length, 2, 'two shows that day');
  assert.equal(out.find((e) => e.start === '20:00').sources.length, 2);
  assert.equal(out.find((e) => e.start === '17:00').sources.length, 1);

  const [m] = dedupe([
    sp('[TEST] Comic in Vancouver', '18:00', { timeNote: 'Showpass lists this in Toronto time, so the time may be off. Check the link.' }),
    ev('venues', 'Vancouver Civic Theatres', 'https://vancouvercivictheatres.test/comic', { title: '[TEST] Comic', date: '2026-12-10', start: '20:00', doors: '19:00', venue: 'ANNEX' }),
  ]);
  assert.equal(m.sources[0].name, 'Showpass', 'Showpass still leads (title, link)');
  assert.deepEqual([m.start, m.doors], ['20:00', '19:00']);
  assert.equal(m.timeNote, 'Time from Vancouver Civic Theatres. Showpass shows 6 pm, set in another time zone.');
});

test('ticket listings: kept when several places sell it, not for mentions', () => {
  const sell = (name, src, title, extra = {}) => ev(src, name, `https://${name.toLowerCase().replace(/[^a-z]+/g, '-')}.test/${encodeURIComponent(title)}`, { title, date: '2026-12-19', start: '20:00', venue: 'Burrard Queen', price: { min: 40, max: 65, currency: 'CAD' }, ...extra });
  // Real Dec 19 listings: one cruise sold under several names.
  const boat = dedupe([
    sell('Showpass', 'showpass', 'Vancouver Christmas Nightlife Party 2026 | Xmas Boat Cruise'),
    sell('Showpass', 'showpass', 'Ugly Sweater Christmas Party Vancouver 2026 | Xmas Boat Cruise'),
    sell('Showpass', 'showpass', 'Corporate Christmas Party Vancouver | Holiday Boat Party 2026'),
    sell('Showpass', 'showpass', 'Christmas on the Waves | Annual Xmas Boat Cruise Vancouver 2026', { start: '19:00' }),
  ]);
  assert.equal(boat.length, 2, 'the 7 pm sailing stays separate');
  const eight = boat.find((e) => e.start === '20:00');
  assert.equal(eight.listings.length, 3);
  assert.deepEqual(eight.listings.map((l) => l.title).slice(0, 1), ['Vancouver Christmas Nightlife Party 2026 | Xmas Boat Cruise']);

  // Showpass + an Instagram post: one ticket page, so no listings.
  const [m] = dedupe([showpass, insta]);
  assert.equal(m.listings, undefined);

  // A generic name inside another is not the same thing.
  const cls = (title, url) => ({ ...makeEvent({ title, date: '2026-09-30', endDate: '2026-12-21', series: true, venue: 'UBC', lat: 49.26658, lon: -123.24983, sources: [{ name: 'Showpass', url }] }), _src: 'showpass' });
  assert.equal(dedupe([cls('Term 1 Classes', 'https://www.showpass.com/term-1-classes/'), cls('UBC Taekwondo Term 1 Classes', 'https://www.showpass.com/ubc-taekwondo-classes/')]).length, 2);
});

test('a Showpass listing that sends you elsewhere is named after that site', async () => {
  const { linkName } = await import('../sources/showpass.mjs');
  assert.equal(linkName('https://www.showpass.com/the-bad-plus-farewell-tour/'), 'Showpass');
  assert.equal(linkName('https://eluveitie-rickshaw-2026.eventbrite.ca'), 'Eventbrite');
  assert.equal(linkName('https://riotheatretickets.ca/events/45289-shaun-majumder'), 'riotheatretickets.ca');
});
