// Accounts step 3: what's yours (likes, removals, fixes, own events, choices)
// kept in your account and the same on every device. Two devices are
// simulated against an in-memory stand-in for the user_data table.
// Events and ids here are made up ([TEST]).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as realStore from '../docs/js/store.js';
import { localRows, applyRows, merge, stable, createSync } from '../docs/js/sync.js';

/** A device's store, in memory, with the same functions the sync uses. */
function fakeStore(init = {}) {
  let d = { prefs: { liked: [], hidden: { events: [], titles: [], venues: [] }, typeFix: {}, areaFix: {}, likedInfo: {} }, mine: [], types: null, known: null, prices: null, places: [], ...structuredClone(init) };
  return {
    getPrefs: () => structuredClone(d.prefs), setPrefs: (p) => { d.prefs = structuredClone(p); return p; },
    getMine: () => structuredClone(d.mine), setMineList: (l) => { d.mine = structuredClone(l); return l; },
    getTypes: () => d.types, getKnownTypes: () => d.known, setTypes: (ids, known = null) => { d.types = [...ids]; if (known) d.known = known; },
    getPrices: () => d.prices, setPrices: (p) => { d.prices = p; },
    getPlaces: () => d.places, setPlaces: (l) => { d.places = l; },
    quietly: (fn) => fn(),
    clearPersonal: () => { d = fakeStore().data(); },
    data: () => d,
  };
}

/** The user_data table for one or more users, with Supabase's upsert. */
function fakeServer() {
  const rows = new Map();
  let tick = 0;
  const time = () => new Date(Date.UTC(2026, 11, 5, 21, 0, 0) + (++tick) * 60000).toISOString();
  const authFor = (user) => ({
    current: () => ({ user: { id: user } }),
    async rest(path, opts = {}) {
      if (server.offline) throw Object.assign(new Error('Failed to fetch'), { status: 0 });
      if (!opts.method) {
        const from = decodeURIComponent((path.match(/updated_at=gte\.([^&]+)/) || [])[1] || '');
        const offset = Number((path.match(/offset=(\d+)/) || [])[1] || 0);
        return [...rows.values()].filter((r) => r.user_id === user && (!from || r.updated_at >= from))
          .sort((a, b) => a.updated_at.localeCompare(b.updated_at)).slice(offset, offset + 1000)
          .map(({ kind, key, value, deleted, updated_at }) => structuredClone({ kind, key, value, deleted, updated_at }));
      }
      for (const r of opts.body) {
        assert.equal(r.user_id, user, 'only your own rows');
        rows.set(`${user}|${r.kind}|${r.key}`, { ...structuredClone(r), updated_at: time() });
      }
      return null;
    },
  });
  const server = { rows, authFor, offline: false };
  return server;
}

const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };
const liked = (s) => s.getPrefs().liked.sort();

test("the store's data as rows and back, unchanged (the real store)", () => {
  realStore.setTypes(['rave', 'film'], ['rave', 'film', 'other']);
  realStore.setPrices(['free', '10']);
  realStore.setPlaces([{ kind: 'area', key: 'Kitsilano', label: 'Kitsilano' }]);
  realStore.toggleLike('e:abc', { title: '[TEST] Show', venue: 'Rio Theatre', type: 'film', date: '2026-12-06', start: '19:00' });
  realStore.hide('title', 'e:x', { title: '[TEST] Karaoke', venue: 'The Cobalt' });
  realStore.hide('venue', 'e:y', { venue: '[TEST] Loud Bar' });
  realStore.setTypeFix('e:def', 'stage');
  realStore.setAreaFix('v:rio', 'Mount Pleasant');
  realStore.saveMine({ id: 'm-1', title: '[TEST] Dinner', date: '2026-12-10', start: '18:00', type: 'other' });
  const before = { prefs: realStore.getPrefs(), mine: realStore.getMine(), types: realStore.getTypes(), prices: realStore.getPrices(), places: realStore.getPlaces() };
  const rows = localRows(realStore);
  assert.deepEqual([...rows.keys()].sort(), ['areafix|v:rio', 'like|e:abc', 'mine|m-1', 'remove|title:test karaoke@the cobalt', 'remove|venue:test loud bar', 'setting|places', 'setting|prices', 'setting|theme', 'setting|types', 'typefix|e:def']);
  realStore.clearPersonal();
  assert.equal(realStore.getPrefs().liked.length, 0);
  // The database reorders keys inside values: still the same.
  const shuffled = new Map([...rows].map(([id, r]) => [id, { ...r, value: JSON.parse(stable(r.value)) }]));
  applyRows(realStore, shuffled);
  assert.deepEqual({ prefs: realStore.getPrefs(), mine: realStore.getMine(), types: realStore.getTypes(), prices: realStore.getPrices(), places: realStore.getPlaces() }, before);
});

test('changes made here are told to the sync, but not the sync\'s own writes', () => {
  const seen = [];
  const off = realStore.onChange((k) => seen.push(k));
  realStore.toggleLike('e:zzz', { title: '[TEST] A' });
  realStore.quietly(() => realStore.toggleLike('e:yyy', { title: '[TEST] B' }));
  realStore.setCachedData({ events: [] }); // not yours: the events copy
  off();
  assert.deepEqual(seen, ['ve.prefs.v1']);
});

test('merge: changes here are sent, the account\'s are taken, and here wins when both changed', () => {
  const row = (kind, key, value) => [`${kind}|${key}`, { kind, key, value }];
  const base = { 'like|e:1': stable({}), 'like|e:2': stable({}), 'typefix|e:3': stable('film') };
  const local = new Map([row('like', 'e:1', {}), row('typefix', 'e:3', 'stage'), row('like', 'e:9', {})]); // e:2 unliked here, e:3 changed, e:9 new
  const remote = new Map([[`typefix|e:3`, { kind: 'typefix', key: 'e:3', value: 'concert' }], ['like|e:5', { kind: 'like', key: 'e:5', value: {} }], ['like|e:1', { kind: 'like', key: 'e:1', value: null, deleted: true }]]);
  const { merged, push } = merge(local, base, remote);
  assert.deepEqual([...merged.keys()].sort(), ['like|e:5', 'like|e:9', 'typefix|e:3'], 'e:1 unliked elsewhere, e:5 liked elsewhere');
  assert.equal(merged.get('typefix|e:3').value, 'stage', 'changed in both places: this device wins');
  assert.deepEqual(push.map((p) => `${p.kind}|${p.key}|${p.deleted}`).sort(), ['like|e:2|true', 'like|e:9|false', 'typefix|e:3|false']);
});

test('two devices: the first sign-in moves the phone\'s likes in; then each sees the other\'s changes', async () => {
  const server = fakeServer();
  const auth = server.authFor('u1');
  const phone = fakeStore({ prefs: { liked: ['e:old'], hidden: { events: [], titles: [], venues: ['loud bar'] }, typeFix: {}, areaFix: {}, likedInfo: { 'e:old': { title: '[TEST] Old like' } } }, types: ['rave', 'film'], prices: ['free'] });
  const laptop = fakeStore(); // a new device: nothing chosen yet
  const a = createSync(auth, phone, { storage: mem() });
  const b = createSync(auth, laptop, { storage: mem() });
  await a.run();
  assert.equal(a.status(), 'saved');
  assert.equal(server.rows.size, 5, 'like, removal, types, prices, places (the fake store has no theme)');
  await b.run();
  assert.deepEqual([liked(laptop), laptop.getTypes(), laptop.getPrices()], [['e:old'], ['rave', 'film'], ['free']], "a new device gets the account's choices, not its defaults pushed over them");
  // The laptop likes one and unlikes the old one; the phone changes its price choice.
  laptop.setPrefs({ ...laptop.getPrefs(), liked: ['e:new'], likedInfo: { 'e:new': { title: '[TEST] New' } } });
  await b.run();
  phone.setPrices(['free', '10']);
  await a.run();
  assert.deepEqual([liked(phone), phone.getPrices()], [['e:new'], ['free', '10']]);
  await b.run();
  assert.deepEqual(laptop.getPrices(), ['free', '10']);
  assert.equal(server.rows.get('u1|like|e:old').deleted, true, 'an unlike is kept as deleted, so offline devices learn of it');
});

test('offline: changes wait and go later; someone else signing in here does not get them', async () => {
  const server = fakeServer();
  const phone = fakeStore({ types: ['rave'] });
  const st = mem();
  const a = createSync(server.authFor('u1'), phone, { storage: st });
  await a.run();
  server.offline = true;
  phone.setPrefs({ ...phone.getPrefs(), liked: ['e:wait'] });
  await a.run();
  assert.equal(a.status(), 'waiting');
  assert.ok(a.pending());
  server.offline = false;
  await a.run();
  assert.equal(a.status(), 'saved');
  assert.equal(server.rows.get('u1|like|e:wait')?.deleted, false);
  assert.equal(a.pending(), false);
  // Another account on the same device (u1 was signed out without the app clearing it).
  const other = createSync(server.authFor('u2'), phone, { storage: st });
  await other.run();
  assert.deepEqual(liked(phone), [], "u1's likes are not moved into u2's account");
  assert.equal([...server.rows.keys()].filter((k) => k.startsWith('u2|like')).length, 0);
});
