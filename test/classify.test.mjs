import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify } from '../lib/classify.mjs';

const t = (title, hints = [], description = null) => classify({ title, _hints: hints, description });

test('club nights and raves', () => {
  assert.equal(t('Fortune Sound Club presents: Deep House Sundays'), 'rave');
  assert.equal(t('Bass Coast Warehouse Rave'), 'rave');
  assert.equal(t('Drum & Bass Night w/ Example DJ'), 'rave');
  assert.equal(t('Example Artist', ['segment:music', 'genre:dance/electronic']), 'rave');
});

test('concerts', () => {
  assert.equal(t('Example Band - Live in Concert'), 'concert');
  assert.equal(t('VSO: Holiday Symphony'), 'concert');
  assert.equal(t('Example Singer', ['segment:music', 'genre:rock']), 'concert');
});

test('markets and craft fairs', () => {
  assert.equal(t('Vancouver Christmas Market 2026', ['fairs_and_festivals', 'seasonal_and_holiday']), 'market');
  assert.equal(t('Example Craft Fair', ['Community']), 'market');
  assert.equal(t('Eastside Flea'), 'market');
});

test('arts workshops and art crawls', () => {
  assert.equal(t('Eastside Culture Crawl'), 'arts');
  assert.equal(t('Pottery Wheel Workshop for Beginners'), 'arts');
  assert.equal(t('Weekly Life Drawing', ['Workshop', 'class']), 'arts');
});

test('suggested extra types', () => {
  assert.equal(t('VanDusen Festival of Lights', ['fairs_and_festivals']), 'festival');
  assert.equal(t('Stand-Up Comedy Showcase'), 'stage');
  assert.equal(t('Canucks vs. Oilers'), 'games');
  assert.equal(t('Something', ['segment:sports']), 'games');
});

test('look-alike words do not mislead', () => {
  assert.notEqual(t('Open House at Example Community Centre'), 'rave');
  assert.notEqual(t('Walking Tour of Gastown'), 'concert');
  assert.notEqual(t('Martial Arts Demo'), 'arts');
  assert.equal(t('Neighbourhood Meeting'), 'other');
});

test('types reviewed against the first live run (real titles and Showpass categories)', () => {
  assert.equal(t('Gastown Historic Walking Food Tour', ['travel_and_outdoor', 'community_and_culture', 'family_friendly']), 'tours');
  assert.equal(t('Dinner with Santa – Christmas Dinner Cruise', ['food_and_beverage', 'family_friendly']), 'tours');
  assert.equal(t('Orpheum Tours 100th Anniversary Edition', ['Education', 'lecture']), 'tours');
  assert.equal(t('The Bad Plus - Farewell Tour', ['music']), 'concert');
  assert.equal(t("YUK YUK'S", ['comedy', 'community_and_culture']), 'stage');
  assert.equal(t('A Christmas Story', ['arts_and_theatres', 'community_and_culture']), 'stage');
  assert.equal(t('Classical Masters', ['music', 'community_and_culture']), 'concert');
  assert.equal(t('Hatha Yoga Class (Sundays)', ['health_and_wellness', 'community_and_culture']), 'sports');
  assert.equal(t('FLAMES @ STEELERS', ['community_and_culture']), 'games');
  assert.equal(t('Sauder Capital Markets Challenge 2027', ['business_and_professional']), 'other');
  assert.equal(t('Fifty-Third Annual General Meeting: Dec 8, 2026 | 6 PM', ['arts_and_theatres']), 'other');
  assert.equal(t('Musical Murder Mystery Dinner Theatre', ['comedy', 'arts_and_theatres', 'food_and_beverage']), 'stage');
  assert.equal(t('Vancouver Christmas Boat Party 2026 | Xmas After Dark', ['automotive_boats_air', 'travel_and_outdoor']), 'rave');
  // Plain titles, club-night descriptions (paraphrased from real listings).
  assert.equal(t('Opiuo at SUBculture Saturdays', ['film_media_and_entertainment', 'music'], 'Heavy beats and bass all night, a true electronic rave.'), 'rave');
  assert.equal(t('The Bad Plus - Farewell Tour', ['music'], 'Piano, bass and drums that fill the dance floor.'), 'concert');
  assert.equal(t('Handel\'s Messiah', ['music', 'arts_and_theatres']), 'concert');
  assert.equal(t('Astra Lumina at Stanley Park', ['music', 'film_media_and_entertainment']), 'festival');
});

test('one stray word in a description does not decide the type', () => {
  // Real listing (2026-11-29): a TA marking session, called a rave because its
  // description says "breaks are mandatory".
  assert.equal(t('GSSXCUPE2278: Marking Party', ['hobbies_and_special_interests'],
    'Join your fellow graduate TAs for an afternoon of focused marking. Snacks and drinks. Marking is better together, and breaks are mandatory!'), 'other');
});

test('theatre credits in a description mark a stage show', () => {
  assert.equal(t('A Christmas Story', ['community_and_culture'], "Adapted by Philip Grecian. Directed by Karen Hamm. Ralphie's quest for a Red Ryder BB gun."), 'stage');
});

test('a title that is just a name: the description decides (real web-search fixes, Nov 30)', () => {
  assert.equal(t('Theatresports™', [], 'Two teams of highly skilled improv comedians vie for the laughs and support of audience judges.'), 'stage');
  assert.equal(t('42nd Street', [], 'The song-and-dance musical returns for the holidays.'), 'stage');
  assert.equal(t('Jack and the Beanstalk', [], 'Traditional British Panto at its rambunctious best!'), 'stage');
  // "rave reviews" is praise; "capital markets" is finance.
  assert.notEqual(t('STUART LITTLE', [], 'After rave reviews in 2025, this musically charged reimagining of the play returns.'), 'rave');
  assert.notEqual(t('Sauder Capital Markets Challenge 2027', [], 'Teams compete in a capital markets case.'), 'market');
  // A source category still outweighs one description word.
  assert.equal(t('All of a Sudden', ['film'], 'A play on memory set in a theatre.'), 'film');
});

test('account types: Vantek always a rave; vanravecommunity usually; fun runs; case competitions', async () => {
  const { accountType } = await import('../sources/instagram.mjs');
  const ctx = { config: JSON.parse((await import('node:fs')).readFileSync(new URL('../config.json', import.meta.url), 'utf8')) };
  assert.deepEqual(accountType(ctx, 'vantekgroup'), { type: 'rave', always: true });
  assert.equal(accountType(ctx, 'VanRaveCommunity').type, 'rave');
  assert.equal(accountType(ctx, 'thisweekinvan'), null);
  assert.equal(t('VANTEK — 7 YEAR ANNIVERSARY', ['usually:rave']), 'rave');
  assert.equal(t('[TEST] Late Night Theatre Workshop', ['usually:rave'], 'An improv comedy theatre workshop.'), 'stage', 'clearly something else still wins');
  assert.equal(t('The Big Elf Run', [], 'A festive run with DJs and a dance party at the finish line.'), 'sports');
  assert.notEqual(t('Run DMC Tribute'), 'sports');
  assert.equal(t('Sauder Capital Markets Challenge 2027', [], 'Teams from across Canada compete.'), 'other');
});

test('Fitness / Outdoors (taking part) and Sports Matches (watching) are apart', () => {
  // Watching: teams, "vs", "AWAY @ HOME", viewing parties, fight nights.
  for (const title of ['Washington Capitals at Vancouver Canucks', "UBC Women's Basketball vs University of Victoria",
    'TSUNAMI @ STEELERS', 'MAN U VIEWING PARTY - Sunday, December 13th', 'WWE', 'Vancouver Goldeneyes vs Boston Fleet']) {
    assert.equal(t(title), 'games', title);
  }
  // Taking part: classes, drop-ins, runs, club trips.
  for (const [title, hints] of [['Vinyasa Yoga Class (Tuesdays)', []], ['Archery Drop-In', []], ['Dodgeball Faculty Face-Off', []],
    ['Morning Hike/Scramble: Grouse Mountain', []], ['Ski Tour/Split Board @ Heliotrope Ridge', ['Skiing']], ['Thursday Run Club', []],
    ['NSMBA Trail Day', []], ['Drop-in Volleyball', []], ['The Big Elf Run', []]]) {
    assert.equal(t(title, hints), 'sports', title);
  }
  // A film's running time isn't running.
  assert.notEqual(t('[TEST] Some Film', [], 'Running time: 95 min. A documentary.'), 'sports');
});

test("A university team's away game in town is a game too", () => {
  assert.equal(t("UBC Men's Rugby at Meraloma RC", ['usually:games'], 'UBC Men\'s Rugby at Meraloma RC'), 'games');
  assert.equal(t("Women's Hockey Drop-In"), 'sports');
});
