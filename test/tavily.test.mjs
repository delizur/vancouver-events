// Web search source (sources/tavily.mjs) and schema.org Event reading
// (lib/jsonld.mjs), using fixtures/tavily.json (test data, one real page).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import * as tavily from '../sources/tavily.mjs';
import { readDate } from '../lib/jsonld.mjs';
import { fetchText, fetchJson } from '../lib/http.mjs';

const fixture = JSON.parse(readFileSync(new URL('../fixtures/tavily.json', import.meta.url), 'utf8'));
const config = JSON.parse(readFileSync(new URL('../config.json', import.meta.url), 'utf8'));
const ctx = { config, from: '2026-11-29', to: '2027-02-27', env: {}, ua: 'test' };

test('events are read from schema.org data, each with its date and venue', () => {
  const evs = tavily.parse(fixture, ctx);
  const panto = evs.filter((e) => e.title.includes('East Van Panto'));
  assert.ok(panto.length > 20, 'every performance on the real page');
  assert.equal(panto[0].venue, 'York Theatre');
  assert.equal(panto[0].sources[0].name, 'thecultch.com');
  const market = evs.find((e) => e.title === '[TEST] Night Market');
  assert.deepEqual([market.date, market.start, market.endDate, market.price.min], ['2026-12-12', null, '2026-12-13', 5]);
});

test('no date, Vancouver WA and blocked sites are left out', () => {
  const titles = tavily.parse(fixture, ctx).map((e) => e.title);
  assert.ok(!titles.includes('[TEST] No date yet'));
  assert.ok(!titles.includes('[TEST] Concert in Vancouver, Washington'));
  assert.equal(titles.filter((t) => t === '[TEST] Night Market').length, 1, 'the ra.co copy is never read');
  assert.ok(tavily.isBlocked('https://www.eventbrite.ca/e/1'));
  assert.ok(tavily.isBlocked('https://m.facebook.com/events/1'));
  assert.ok(!tavily.isBlocked('https://thecultch.com/event/x/'));
});

test('dates: with a zone, without one, date only', () => {
  assert.deepEqual(readDate('2026-12-12T22:00:00-08:00'), { date: '2026-12-12', time: '23:00' }, 'UTC-8 written, shown in B.C. time (UTC-7)');
  assert.deepEqual(readDate('2026-12-12T22:00'), { date: '2026-12-12', time: '22:00' });
  assert.deepEqual(readDate('2026-12-12'), { date: '2026-12-12', time: null });
  assert.equal(readDate('next Friday'), null);
});

test('daily searches rotate and stay within the budget', () => {
  const qs = Array.from({ length: 40 }, (_, i) => `q${i}`);
  const a = tavily.todaysQueries(qs, 15, 100);
  const b = tavily.todaysQueries(qs, 15, 101);
  assert.equal(a.length, 15);
  assert.notDeepEqual(a, b);
  assert.ok((config.sources.tavily.searchesPerDay || 15) <= 25, 'at most ~25 credits a day');
});

test('HTTP helper: real GET and POST requests work', async () => {
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ method: req.method, body, auth: req.headers.authorization || null }));
    });
  }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}/`;
  try {
    assert.equal(JSON.parse(await fetchText(base)).method, 'GET');
    const r = await fetchJson(base, { method: 'POST', body: '{"q":1}', headers: { Authorization: 'Bearer x' } });
    assert.deepEqual(r, { method: 'POST', body: '{"q":1}', auth: 'Bearer x' });
  } finally {
    server.close();
  }
});
