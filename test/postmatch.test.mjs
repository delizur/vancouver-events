// Finding the event behind an unclear Instagram post (lib/postmatch.mjs,
// lib/postsearch.mjs). Posts are invented [TEST] data; the web page is the
// real Cultch JSON-LD saved in fixtures/tavily.json.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { matchScore, bestMatch, searchQuery, linkToCollected, keyWords } from '../lib/postmatch.mjs';
import { findPostDetails } from '../lib/postsearch.mjs';
import { tokens } from '../lib/dedupe.mjs';
import { makeEvent } from '../lib/event.mjs';

const config = JSON.parse(readFileSync(new URL('../config.json', import.meta.url), 'utf8'));
const tav = JSON.parse(readFileSync(new URL('../fixtures/tavily.json', import.meta.url), 'utf8'));
const pantoUrl = 'https://thecultch.com/event/theatre-replacements-east-van-panto-hercules/';

const post = (id, caption, posted = '2026-11-25') => ({ id, account: 'example.collective', url: `https://www.instagram.com/p/${id}/`, posted, caption, text: caption });
const ev = (title, date, extra = {}) => makeEvent({ title, date, start: '20:00', sources: [{ name: 'Showpass', url: `https://s.test/${encodeURIComponent(title)}/${date}` }], ...extra });

test('only distinctive words count, and at least two must match', () => {
  assert.deepEqual(keyWords('NYE Party 2026 at the Club'), [], 'all generic');
  assert.equal(matchScore('Jungle Cakes feat Deekline', tokens('[TEST] Jungle Cakes is back with Deekline!')), 1);
  assert.equal(matchScore('Jungle Cakes feat Deekline', tokens('[TEST] cakes!')), 0);
  assert.equal(matchScore('Trivia', tokens('trivia trivia')), 0, 'one-word titles never match');
});

test('a post is linked to the event already listed, once it clearly names it', () => {
  const listed = [ev('[TEST] Neon Steve with Burchill', '2026-12-05'), ev('[TEST] Other Gig', '2026-12-05')];
  const posts = [
    post('P1', '[TEST] This Saturday!! NEON STEVE w/ Burchill — grab tickets 🔥'),
    post('P2', '[TEST] Thank you for an amazing weekend'),
  ];
  const { left, linked } = linkToCollected(posts, listed);
  assert.equal(linked, 1);
  assert.deepEqual(left.map((p) => p.id), ['P2']);
  assert.ok(listed[0].sources.some((s) => s.url === 'https://www.instagram.com/p/P1/'), 'the post link is added');
});

test('events before the post, or too far after it, are not matched', () => {
  const p = post('P3', '[TEST] Neon Steve with Burchill', '2026-12-10');
  assert.equal(bestMatch(p, [ev('[TEST] Neon Steve with Burchill', '2026-12-05')]).status, 'none');
  assert.equal(bestMatch(p, [ev('[TEST] Neon Steve with Burchill', '2027-06-05')]).status, 'none');
});

test('two different events matching about as well: only a "possible" match', () => {
  const p = post('P4', '[TEST] Holiday jazz with the Example Trio and the Sample Quartet');
  const r = bestMatch(p, [ev('[TEST] Example Trio Holiday Jazz', '2026-12-06'), ev('[TEST] Sample Quartet Holiday Jazz', '2026-12-07')]);
  assert.equal(r.status, 'possible');
});

test('search queries come from the post\'s first line; vague posts are not searched', () => {
  assert.equal(searchQuery(post('Q1', '🔥 [TEST] EAST VAN PANTO: HERCULES @thecultch #panto\nmore')), 'TEST EAST VAN PANTO: HERCULES Vancouver event');
  assert.equal(searchQuery(post('Q2', 'this saturday!! 🔥🔥')), null);
});

test('web search: a matching event page becomes events with both links; results are cached', async () => {
  const p = post('P5', '[TEST] Our favourite holiday show is back: Theatre Replacement\'s East Van Panto: Hercules. Grab tickets!', '2026-11-25');
  const ig = { status: { id: 'instagram', name: 'Instagram' }, events: [], posts: [p] };
  // Web search for posts is off by default; turned on here.
  const on = { ...config, sources: { ...config.sources, tavily: { ...config.sources.tavily, postSearchesPerDay: 8 } } };
  const ctx = { config: on, env: { TAVILY_API_KEY: 'test' }, from: '2026-11-29', ua: 'test' };
  let searches = 0;
  const fakeSearch = async () => { searches++; return [{ url: pantoUrl }, { url: 'https://ra.co/events/1' }]; };
  const fakeRead = async (urls) => ({ pages: Object.fromEntries(urls.filter((u) => u === pantoUrl).map((u) => [u, tav.pages[u]])) });
  const cacheFile = `${tmpdir()}/ve-post-search-${process.pid}.json`;

  const report = await findPostDetails(ig, [], ctx, { cacheFile, search: fakeSearch, readPages: fakeRead });
  assert.equal(searches, 1);
  assert.equal(ig.posts.length, 0, 'no longer "check post"');
  assert.ok(ig.events.length > 20, 'every performance date from the page');
  const first = ig.events.find((e) => e.date >= '2026-11-25');
  assert.deepEqual(first.sources.map((s) => s.name), ['Instagram @example.collective', 'thecultch.com']);
  assert.match(first.description, /^Date and time from thecultch\.com, matched to @example\.collective's Instagram post\./);
  assert.equal(first.venue, 'York Theatre');
  assert.match(report, /1 found by web search \(1 search today\)/);

  // The next day: same post, no new search (cached).
  const ig2 = { status: { id: 'instagram' }, events: [], posts: [{ ...p }] };
  await findPostDetails(ig2, [], ctx, { cacheFile, search: fakeSearch, readPages: fakeRead });
  assert.equal(searches, 1);
  assert.ok(ig2.events.length > 20);
});

test('no web search without the key, or with the daily limit at 0', async () => {
  const p = post('P6', '[TEST] Something Distinctive Happening Soon');
  let searched = false;
  const s = async () => { searched = true; return []; };
  await findPostDetails({ events: [], posts: [p] }, [], { config, env: {}, from: '2026-11-29' }, { search: s });
  const off = { ...config, sources: { ...config.sources, tavily: { ...config.sources.tavily, postSearchesPerDay: 0 } } };
  await findPostDetails({ events: [], posts: [{ ...p }] }, [], { config: off, env: { TAVILY_API_KEY: 'x' }, from: '2026-11-29' }, { search: s });
  assert.equal(searched, false);
  assert.ok((config.sources.tavily.searchesPerDay || 15) + (config.sources.tavily.postSearchesPerDay || 0) <= 25, 'still within ~25 credits a day');
});
