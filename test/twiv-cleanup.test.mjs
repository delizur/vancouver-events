// This Week in Van clean-up (Dec 5 collection): marks after venue names, OCR
// noise in category headings, a misspelt name merging with the venue's own
// listing, and a featured slide's paragraph winning over the listing note.
// Text is real slide OCR (shortened); "[TEST]" names are invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSlide } from '../lib/twiv.mjs';
import { makeEvent } from '../lib/event.mjs';
import { dedupe } from '../lib/dedupe.mjs';

test('venue marks and category noise are cleaned off', () => {
  const p = parseSlide('THIS WEEK IN VAN\nSATURDAY, DEC 5\n5, TRIVIA/GAMES\n- [TEST] QUIZ - The Junction\nPERFORMANCE/DANCE\n- BURLYESQUE UNWRAPPED - The Waldorf++\n2FILM/MOVIE\n- WINTER BLUES FEST NIGHT 2 - Wise Hall,+\n', '2026-11-30');
  assert.deepEqual(p.events.map((e) => [e.venue, e.category, e.type]), [
    ['The Junction', 'TRIVIA/GAMES', 'trivia'],
    ['The Waldorf', 'PERFORMANCE/DANCE', null],
    ['Wise Hall', 'FILM/MOVIE', 'film'],
  ]);
});

const ig = (fields) => ({ ...makeEvent({ fromImage: true, sources: [{ name: 'Instagram @thisweekinvan', url: `https://www.instagram.com/p/x/?img_index=${fields.title.length}` }], ...fields }), _src: 'instagram' });
const site = (fields) => ({ ...makeEvent({ sources: [{ name: 'Roundhouse', url: 'https://roundhouse.ca/event/concord-christmas' }], ...fields }), _src: 'venues' });

test('a name read with one letter wrong still merges with the venue\'s own listing', () => {
  const slide = ig({ title: 'Concord Christnas', venue: 'Roundhouse', date: '2026-12-06', description: 'Celebrate the season at the Roundhouse.' });
  const own = site({ title: 'Concord Christmas', venue: 'Roundhouse Arts & Recreation Centre', date: '2026-12-06', start: '13:00' });
  const out = dedupe([slide, own]);
  assert.equal(out.length, 1);
  assert.deepEqual([out[0].title, out[0].start, out[0].sources.length], ['Concord Christmas', '13:00', 2]);
  // Typed text (not read from a picture) has to match exactly.
  assert.equal(dedupe([{ ...slide, _ocr: undefined }, own]).length, 2);
});

test("a featured slide's paragraph beats the listing note", () => {
  const listed = ig({ title: 'BUDS AND SUDS COMEDY', venue: 'Main St. Brewing', date: '2026-12-02', description: 'Listed by @thisweekinvan under COMEDY/IMPROV (read from the post\'s image).' });
  const featured = ig({ title: 'Buds and Suds Comedy', venue: 'Main St. Brewing', date: '2026-12-02', start: '20:00', description: 'A monthly showcase produced by Bradley Fung and Bryn Evans.\n\nFeatured by @thisweekinvan (read from the post\'s image).' });
  for (const order of [[listed, featured], [featured, listed]]) {
    const [e] = dedupe(order);
    assert.equal(e.start, '20:00');
    assert.match(e.description, /^A monthly showcase/);
  }
});
