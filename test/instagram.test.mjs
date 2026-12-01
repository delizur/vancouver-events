// Instagram source (sources/instagram.mjs) with invented posts in the real
// API layout (fixtures/instagram.TEST.json).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as instagram from '../sources/instagram.mjs';
import { runSource, buildOutput } from '../collect.mjs';
import { makeEvent } from '../lib/event.mjs';
import { redact } from '../lib/http.mjs';

const fixture = JSON.parse(readFileSync(new URL('../fixtures/instagram.TEST.json', import.meta.url), 'utf8'));
const config = JSON.parse(readFileSync(new URL('../config.json', import.meta.url), 'utf8'));
const ctx = { config, from: '2026-11-28', to: '2027-02-26', env: {}, ua: 'test', test: true };

test('posts with one clear date become events; the rest are "check post"', () => {
  const evs = instagram.parse(fixture, ctx);
  assert.equal(evs.length, 1);
  const e = evs[0];
  assert.deepEqual([e.title, e.date, e.start, e.end, e.venue], ['[TEST] WAREHOUSE NIGHT', '2026-12-12', '22:00', '04:00', 'Example Warehouse, East Van']);
  assert.deepEqual(e.sources, [{ name: 'Instagram @example.collective', url: 'https://www.instagram.com/p/TEST1/' }]);
  assert.deepEqual(evs.posts.map((p) => p.id), ['TEST3', 'TEST2', 'TEST5'], 'newest first; the month-old post is left out');
  assert.equal(evs.posts.find((p) => p.id === 'TEST5').reason, 'more than one date');
});

test('check-post items reach events.json, with no date', async () => {
  const src = { ...instagram, notConfigured: null, collect: async () => instagram.parse(fixture, ctx) };
  const r = await runSource(src, { ...ctx, env: { INSTAGRAM_ACCESS_TOKEN: 'x', INSTAGRAM_USER_ID: '1' } }, null);
  assert.equal(r.status.status, 'ok');
  assert.match(r.status.message, /3 recent post\(s\) without a clear date/);
  const out = buildOutput([r], ctx);
  assert.equal(out.posts.length, 3);
  assert.ok(out.posts.every((p) => !p.date && p.url.startsWith('https://www.instagram.com/')));
  assert.equal(out.events[0].overnight, true, '10 PM to 4 AM is one night');
});

test('set-up checks and token safety', () => {
  assert.match(instagram.notConfigured({ ...ctx, env: {} }), /INSTAGRAM_USER_ID/);
  assert.equal(instagram.notConfigured({ ...ctx, env: { INSTAGRAM_USER_ID: '1' } }), null);
  assert.ok(!redact('https://graph.facebook.com/debug_token?input_token=EAAsecret&access_token=EAAsecret').includes('EAAsecret'));
});

test('This Week in Van: carousel slides read by OCR become events of the slide\'s type', async () => {
  const twiv = JSON.parse(readFileSync(new URL('../fixtures/thisweekinvan-ocr.json', import.meta.url), 'utf8'));
  const cfg = { ...config, sources: { ...config.sources, instagram: { ...config.sources.instagram, ocrAccounts: ['thisweekinvan'] } } };
  const post = {
    id: 'TEST-post', caption: '[TEST] This week in Van! Swipe for every day', timestamp: '2026-11-22T18:00:00+0000',
    permalink: 'https://www.instagram.com/p/TESTTWIV/', media_type: 'CAROUSEL_ALBUM',
    children: { data: [
      { id: twiv.slides[1].id, media_type: 'IMAGE', media_url: 'https://cdn.test/1.jpg' },
      { id: twiv.slides[0].id, media_type: 'IMAGE', media_url: 'https://cdn.test/2.jpg' },
    ] },
  };
  const data = { accounts: { thisweekinvan: { username: 'thisweekinvan', media: { data: [post] } } }, ocr: Object.fromEntries(twiv.slides.map((s) => [s.id, s.text])) };
  const c = { ...ctx, config: cfg, from: '2026-11-22' };
  const evs = instagram.parse(data, c);
  assert.equal(evs.length, 28);
  assert.equal(evs.posts.length, 0, 'not also listed as "check post"');
  const e = evs.find((x) => x.title.startsWith('RHYS'));
  assert.deepEqual([e.date, e.start, e.venue, e.type, e.typeFixed], ['2026-11-23', null, 'Guilt & Co.', 'concert', true]);
  assert.equal(e.sources[0].url, 'https://www.instagram.com/p/TESTTWIV/?img_index=2', 'links to the slide');
  assert.match(e.description, /^Early show\. Listed by @thisweekinvan under LIVE MUSIC/);

  // The slide's category wins over the type rules ("TRIVIA/GAMES" is trivia, a film stays film).
  const out = buildOutput([{ status: { name: 'Instagram' }, events: evs.map(makeEvent).filter(Boolean) }], { ...c, to: '2027-02-27' });
  assert.equal(out.events.find((x) => x.title === 'MAGIC MONDAYS').type, 'trivia');
  assert.equal(out.events.find((x) => x.title === 'FORWARD').type, 'film');
  assert.ok(!('_typeFixed' in out.events[0]), 'internal flag not published');

  // Slides with no clear date heading: the post is listed to check instead.
  const noDate = { ...data, ocr: { [twiv.slides[1].id]: twiv.slides[1].text } };
  const r = instagram.parse(noDate, c);
  assert.equal(r.length, 0);
  assert.equal(r.posts[0].reason, 'no clear date heading on the slides');
});
