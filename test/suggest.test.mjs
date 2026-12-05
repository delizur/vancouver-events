// Accounts step 4: fixes for everyone as suggestions (the owner's approved at
// once), approved ones shown straight away, and the nightly collection saving
// them in the correction files. Events here are made up ([TEST]).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { typePayload, areaPayload, removePayload, describe, applyApproved, createSuggestions } from '../docs/js/suggest.js';
import { issueFor, saveOne, suggestionsApi } from '../scripts/save-suggestions.mjs';
import { parseIssueBody } from '../scripts/published.mjs';
import { validateCorrection } from '../lib/corrections.mjs';
import { validateRemoval } from '../lib/removals.mjs';
import { validateAreaFix } from '../scripts/add-area-fix.mjs';

const TYPES = ['rave', 'concert', 'stage', 'film', 'other'];
const ev = (over = {}) => ({ id: 'a1b2c3d4e5f60718', title: '[TEST] Night Show', date: '2026-12-06', start: '20:00', venue: 'Rio Theatre', type: 'concert', sources: [{ name: 'Rio Theatre', url: 'https://riotheatre.ca/event/test' }], ...over });

test('what a fix says is what the collector\'s checks accept', () => {
  const e = { ...ev(), _origType: 'concert' };
  assert.ok(validateCorrection(typePayload(e, 'stage'), TYPES).correction);
  assert.ok(validateRemoval(removePayload(e, { scope: 'event', reason: 'duplicate', note: 'same as `x`' }), '2026-12-05').removal);
  assert.equal(removePayload(e, { scope: 'title', reason: 'not-interested' }).scope, 'all');
  assert.equal(removePayload(e, { scope: 'event', reason: 'other', note: 'a `b`' }).note, "a 'b'");
  assert.ok(validateAreaFix(areaPayload(e, 'Mount Pleasant', 'Commercial Drive (Grandview-Woodland)'), '2026-12-05').fix);
});

test('approved fixes show at once: type, removal and area', () => {
  const data = { events: [ev(), ev({ id: 'ffffffffffffffff', title: '[TEST] Other Show', sources: [{ name: 'X', url: 'https://x.test/2' }] })], removals: [], areaFixes: [] };
  const e = { ...data.events[0], _origType: 'concert' };
  const n = applyApproved(data, [
    { kind: 'type', payload: typePayload(e, 'stage') },
    { kind: 'remove', payload: removePayload(data.events[1], { scope: 'event', reason: 'not-real' }) },
    { kind: 'area', payload: areaPayload(e, 'Mount Pleasant') },
    { kind: 'type', payload: { title: '[TEST] x', type: 'no-such-type' } }, // refused, as the collector would
    { kind: 'idea', payload: { text: 'more trivia' } },
  ], { typeIds: TYPES, today: '2026-12-05' });
  assert.equal(n, 3);
  assert.deepEqual(data.events.map((x) => [x.title, x.type, !!x.typeCorrected]), [['[TEST] Night Show', 'stage', true]]);
  assert.deepEqual(data.removals.map((r) => [r.title, r.scope, r.reason]), [['[TEST] Other Show', 'date', 'not-real']]);
  assert.deepEqual(data.areaFixes, [{ venue: 'Rio Theatre', title: null, area: 'Mount Pleasant' }]);
});

test('each suggestion in one plain line', () => {
  const typeLabel = (t) => ({ stage: 'Comedy / Theatre', concert: 'Concert / Live Music' })[t] || t;
  const e = { ...ev(), _origType: 'concert' };
  assert.equal(describe({ kind: 'type', payload: typePayload(e, 'stage') }, { typeLabel }), '“[TEST] Night Show” (2026-12-06) is Comedy / Theatre, not Concert / Live Music');
  assert.equal(describe({ kind: 'area', payload: areaPayload(e, 'Mount Pleasant', 'Not known') }), 'Everything at Rio Theatre is in Mount Pleasant');
  assert.equal(describe({ kind: 'remove', payload: removePayload(e, { scope: 'title', reason: 'duplicate' }) }, { reasons: { duplicate: 'Duplicate of another event' } }), 'Remove “[TEST] Night Show” (every date): Duplicate of another event');
  assert.equal(describe({ kind: 'idea', payload: { text: 'Sunrise times' } }), 'Sunrise times');
});

test("the owner's own are approved at once; others' wait; others only see their own", async () => {
  const calls = [];
  const auth = (id) => ({
    current: () => ({ user: { id } }),
    rest: async (path, opts = {}) => {
      calls.push({ path, ...opts });
      return path.startsWith('suggestions?select') ? [{ id: 1, user_id: 'me' }, { id: 2, user_id: 'friend' }] : null;
    },
  });
  await createSuggestions(auth('me')).send('type', { title: 'x' }, { owner: true });
  assert.deepEqual([calls[0].path, calls[0].body.status, calls[0].body.decided_by], ['suggestions', 'approved', 'me']);
  await createSuggestions(auth('friend')).send('area', { title: 'x' });
  assert.equal(calls[1].body.status, 'pending');
  assert.equal(calls[1].body.decided_by, undefined);
  assert.deepEqual((await createSuggestions(auth('friend')).list()).map((s) => s.id), [2]);
  assert.deepEqual((await createSuggestions(auth('me')).list({ owner: true })).map((s) => s.id), [1, 2]);
  await createSuggestions(auth('me')).decide(7, 'approved');
  assert.deepEqual([calls.at(-1).path, calls.at(-1).method, calls.at(-1).body.status], ['suggestions?id=eq.7', 'PATCH', 'approved']);
});

test('the nightly step runs each approved fix through the same script an issue used', async () => {
  const s = { id: 5, kind: 'remove', payload: removePayload(ev(), { scope: 'event', reason: 'not-real' }) };
  const input = issueFor(s);
  assert.match(input.ISSUE_TITLE, /^Remove event:/);
  assert.deepEqual(parseIssueBody(input.ISSUE_BODY), s.payload);
  assert.match(issueFor({ ...s, kind: 'restore' }).ISSUE_TITLE, /^Restore event:/);
  const ran = [];
  const fakeRun = (cmd, args, opts, cb) => { ran.push([args[0].split(/[\\/]/).pop(), opts.env.ISSUE_TITLE]); cb(null, 'Removed "[TEST] Night Show" (2026-12-06) on every device.', ''); };
  assert.deepEqual(await saveOne(s, {}, fakeRun), { ok: true, text: 'Removed "[TEST] Night Show" (2026-12-06) on every device.' });
  const failRun = (cmd, args, opts, cb) => cb(Object.assign(new Error('exit 1'), { code: 1 }), 'Not saved: A removal needs the event date.', '');
  assert.equal((await saveOne({ ...s, kind: 'type' }, {}, failRun)).ok, false);
  assert.equal(ran[0][0], 'add-removal.mjs');
  // Supabase: only the secret key, only approved and unsaved fixes.
  const calls = [];
  const fetch = async (url, opts = {}) => { calls.push({ url, ...opts }); return { ok: true, json: async () => [] }; };
  const api = suggestionsApi({ SUPABASE_URL: 'https://testproject.supabase.co', SUPABASE_SECRET_KEY: 'sb_secret_TEST' }, fetch);
  await api.approved();
  await api.markSaved(5, 'Removed.');
  assert.match(calls[0].url, /status=eq\.approved&saved_at=is\.null&kind=in\.\(type,area,remove,restore\)/);
  assert.equal(calls[0].headers.apikey, 'sb_secret_TEST');
  assert.deepEqual([calls[1].url, calls[1].method, Object.keys(JSON.parse(calls[1].body)).sort()], ['https://testproject.supabase.co/rest/v1/suggestions?id=eq.5', 'PATCH', ['result', 'saved_at']]);
  assert.equal(suggestionsApi({}), null, 'not set up: skipped');
});

test('the collection saves approved fixes before collecting, and commits the files', () => {
  const yml = readFileSync(new URL('../.github/workflows/collect.yml', import.meta.url), 'utf8');
  assert.ok(yml.indexOf('node scripts/save-suggestions.mjs') < yml.indexOf('node collect.mjs'));
  assert.match(yml, /git add docs\/data cache corrections\.json removals\.json areas\.json fixtures\/type-fixes\.json/);
  const sql = readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8');
  assert.match(sql, /add column if not exists saved_at timestamptz/);
  assert.match(sql, /if auth\.uid\(\) is not null then[\s\S]*new\.saved_at := null;[\s\S]*new\.payload := old\.payload;/, 'people in the app can\'t mark a fix saved or rewrite it');
});
