// Accounts (step 2): the app's sign-in with Supabase, the collector putting
// the events file's password in Supabase, and the publishing workflow adding
// the sign-in settings (the publishable key only, never the secret one).
// All addresses and keys here are made up for the tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createAuth, claims, explain } from '../docs/js/auth.js';
import { publishDataPassword, projectUrl } from '../lib/supabase.mjs';
import { supabaseConfig } from '../scripts/write-supabase-config.mjs';

const URL_ = 'https://testproject.supabase.co';
const KEY = 'sb_publishable_TESTKEY';
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (c) => `${b64({ alg: 'HS256' })}.${b64(c)}.sig`;
const NOW = Date.UTC(2026, 11, 5, 20, 0, 0);

function setup(replies = []) {
  const calls = [];
  const data = new Map();
  const storage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: (k) => data.delete(k) };
  const fetch = async (url, opts = {}) => {
    calls.push({ url, ...opts, body: opts.body ? JSON.parse(opts.body) : undefined });
    const r = replies.shift() || { status: 200, body: {} };
    if (r.throw) throw new TypeError('Failed to fetch');
    return { ok: r.status < 400, status: r.status, text: async () => JSON.stringify(r.body ?? {}) };
  };
  let now = NOW;
  const auth = createAuth({ url: URL_, key: KEY }, { fetch, storage, now: () => now });
  return { auth, calls, data, advance: (s) => { now += s * 1000; } };
}

const sessionHash = (exp = NOW / 1000 + 3600) => `#access_token=${jwt({ sub: 'u1', email: 'friend@example.com', exp })}&expires_at=${exp}&expires_in=3600&refresh_token=r1&token_type=bearer&type=magiclink`;

test('coming back from Google or an email link: the session is kept and the address tidied', () => {
  const { auth } = setup();
  const replaced = [];
  const history = { replaceState: (_s, _t, u) => replaced.push(u) };
  assert.deepEqual(auth.handleRedirect({ hash: sessionHash(), search: '', pathname: '/vancouver-events/' }, history), { signedIn: true, type: 'magiclink' });
  assert.deepEqual(replaced, ['/vancouver-events/'], 'no token left in the address');
  assert.deepEqual(auth.current().user, { id: 'u1', email: 'friend@example.com', name: null });
  // The app's own addresses aren't sign-ins.
  assert.equal(auth.handleRedirect({ hash: '#week/2026-12-05', search: '', pathname: '/' }, history), null);
  assert.equal(replaced.length, 1);
  // Not invited (open sign-up is off): said plainly.
  const err = auth.handleRedirect({ hash: '#error=access_denied&error_code=signup_disabled&error_description=Signups+not+allowed+for+this+instance', search: '', pathname: '/' }, history);
  assert.match(err.error, /hasn’t been invited/);
});

test('an email link goes only to invited addresses, back to this site', async () => {
  const { auth, calls } = setup([{ status: 200, body: {} }]);
  await auth.sendLink(' friend@example.com ', 'https://delizur.github.io/vancouver-events/');
  assert.equal(calls[0].url, `${URL_}/auth/v1/otp?redirect_to=${encodeURIComponent('https://delizur.github.io/vancouver-events/')}`);
  assert.deepEqual(calls[0].body, { email: 'friend@example.com', create_user: false });
  assert.equal(calls[0].headers.apikey, KEY);
  assert.equal(calls[0].headers.Authorization, undefined, 'the publishable key only goes in apikey');
  await assert.rejects(auth.sendLink('not an email', 'x'), /Enter your email/);
  assert.match(auth.googleUrl('https://delizur.github.io/vancouver-events/'), /^https:\/\/testproject\.supabase\.co\/auth\/v1\/authorize\?provider=google&redirect_to=https%3A%2F%2Fdelizur/);
});

test('the code from the email signs in too (a home-screen app on an iPhone)', async () => {
  const { auth, calls } = setup([{ status: 200, body: { access_token: jwt({ sub: 'u1', email: 'friend@example.com', exp: NOW / 1000 + 3600 }), refresh_token: 'r1', expires_in: 3600, user: { id: 'u1', email: 'friend@example.com' } } }]);
  await auth.verifyCode('friend@example.com', '123 456');
  assert.deepEqual(calls[0].body, { type: 'email', email: 'friend@example.com', token: '123456' });
  assert.ok(auth.signedIn());
  await assert.rejects(auth.verifyCode('friend@example.com', 'abc'), /only digits/);
});

test('the session is renewed before it runs out; a refused renewal signs out, being offline does not', async () => {
  const fresh = jwt({ sub: 'u1', email: 'friend@example.com', exp: NOW / 1000 + 7200 });
  const s = setup([{ status: 200, body: { access_token: fresh, refresh_token: 'r2', expires_in: 3600 } }, { throw: true }, { status: 400, body: { error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' } }]);
  s.auth.handleRedirect({ hash: sessionHash(), search: '', pathname: '/' }, { replaceState() {} });
  const first = s.auth.current().access_token;
  assert.equal(await s.auth.token(), first, 'still good: no call');
  assert.equal(s.calls.length, 0);
  s.advance(3570); // 30 s left: renewed
  assert.equal(await s.auth.token(), fresh);
  assert.deepEqual([s.calls[0].url, s.calls[0].body], [`${URL_}/auth/v1/token?grant_type=refresh_token`, { refresh_token: 'r1' }]);
  s.advance(7200);
  assert.equal(await s.auth.token(), fresh, 'offline: the saved token, still signed in');
  assert.ok(s.auth.signedIn());
  assert.equal(await s.auth.token(), null, 'refused (account removed): signed out');
  assert.equal(s.auth.signedIn(), false);
});

test('the events password is read when signed in; signing out forgets the session', async () => {
  const s = setup([{ status: 200, body: [{ value: 'test-password' }] }, { status: 200, body: [] }, { status: 204 }]);
  await assert.rejects(s.auth.dataPassword(), /Signed out/);
  s.auth.handleRedirect({ hash: sessionHash(), search: '', pathname: '/' }, { replaceState() {} });
  assert.equal(await s.auth.dataPassword(), 'test-password');
  assert.equal(s.calls[0].url, `${URL_}/rest/v1/app_secrets?select=value&name=eq.data_password`);
  assert.equal(s.calls[0].headers.Authorization, `Bearer ${s.auth.current().access_token}`);
  await assert.rejects(s.auth.dataPassword(), /Collect events/);
  await s.auth.signOut();
  assert.equal(s.auth.signedIn(), false);
  assert.match(s.calls.at(-1).url, /\/auth\/v1\/logout/);
});

test('claims and plain-words errors', () => {
  assert.equal(claims(jwt({ email: 'zoë@example.com' })).email, 'zoë@example.com');
  assert.deepEqual(claims('nonsense'), {});
  assert.match(explain({ message: 'Email link is invalid or has expired' }), /expired/);
  assert.match(explain({ message: 'Failed to fetch' }), /internet/);
  assert.match(explain({ code: 'over_email_send_rate_limit' }), /Too many/);
});

test('the collector keeps the password in Supabase (secret key only to Supabase)', async () => {
  const calls = [];
  const fetch = async (url, opts) => { calls.push({ url, ...opts }); return { ok: true, status: 201 }; };
  const env = { SUPABASE_URL: URL_, SUPABASE_SECRET_KEY: 'sb_secret_TEST', DATA_PASSWORD: 'test-password' };
  assert.equal((await publishDataPassword(env, fetch)).ok, true);
  assert.equal(calls[0].url, `${URL_}/rest/v1/app_secrets?on_conflict=name`);
  assert.equal(calls[0].headers.apikey, 'sb_secret_TEST');
  assert.match(calls[0].headers.Prefer, /merge-duplicates/);
  assert.deepEqual(Object.keys(JSON.parse(calls[0].body)).sort(), ['name', 'updated_at', 'value']);
  assert.equal((await publishDataPassword({ DATA_PASSWORD: 'x' }, fetch)).ok, null, 'not set up: skipped');
  assert.equal((await publishDataPassword({ ...env, SUPABASE_SECRET_KEY: 'sb_publishable_X' }, fetch)).ok, false);
  const msg = (await publishDataPassword(env, async () => { throw new Error('boom'); })).message;
  assert.ok(!msg.includes('sb_secret') && !msg.includes('test-password'), 'nothing secret in the log');
});

test('the Project URL is read however it was pasted, and a wrong one is explained without repeating it', () => {
  for (const raw of ['https://testproject.supabase.co', ' https://TestProject.supabase.co/ ', 'https://testproject.supabase.co/rest/v1/', 'testproject.supabase.co', '"https://testproject.supabase.co"', 'https://supabase.com/dashboard/project/testproject/settings/api']) {
    assert.equal(projectUrl(raw).url, URL_, raw);
  }
  assert.match(projectUrl('sb_publishable_ABC').error, /holds a key/);
  assert.match(projectUrl('https://example.com').error, /doesn’t mention supabase/);
  assert.ok(!projectUrl('https://example.com/private').error.includes('example.com'), 'the value is not repeated in the log');
  assert.equal(supabaseConfig({ SUPABASE_URL: 'https://testproject.supabase.co/rest/v1/', SUPABASE_PUBLISHABLE_KEY: KEY }).error, undefined);
});

test('publishing adds the publishable key, refuses a secret one, and never commits it', () => {
  assert.match(supabaseConfig({ SUPABASE_URL: `${URL_}/`, SUPABASE_PUBLISHABLE_KEY: KEY }).text, /export const SUPABASE = \{"url":"https:\/\/testproject\.supabase\.co","key":"sb_publishable_TESTKEY"\}/);
  assert.match(supabaseConfig({ SUPABASE_URL: URL_, SUPABASE_PUBLISHABLE_KEY: 'sb_secret_OOPS' }).error, /SECRET/);
  assert.match(supabaseConfig({}).error, /password screen/);
  const root = new URL('../', import.meta.url);
  const pages = readFileSync(new URL('.github/workflows/pages.yml', root), 'utf8');
  for (const wf of ['collect.yml', 'corrections.yml']) {
    const name = readFileSync(new URL(`.github/workflows/${wf}`, root), 'utf8').match(/^name: (.+)$/m)[1].trim();
    assert.ok(pages.includes(`'${name}'`), `published again after "${name}"`);
  }
  assert.ok(!/SUPABASE_SECRET_KEY/.test(pages), 'the secret key is not given to publishing');
  assert.match(readFileSync(new URL('.gitignore', root), 'utf8'), /^docs\/js\/supabase-config\.js$/m);
  const sw = readFileSync(new URL('docs/sw.js', root), 'utf8');
  assert.ok(sw.includes("'js/auth.js'") && !sw.includes('supabase-config'), 'the settings file is optional, so not pre-cached');
  assert.equal(JSON.parse(readFileSync(new URL('config.json', root), 'utf8')).encrypt, true);
});
