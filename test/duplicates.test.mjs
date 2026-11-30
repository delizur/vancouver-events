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
