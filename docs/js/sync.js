// Keeps what's yours (likes, removals, your type and area fixes, your own
// events, and your type / price / place choices) in your account, so it's the
// same on every device where you're signed in. Supabase table: user_data
// (supabase/schema.sql), one row per thing.
//
// Each sync: fetch what changed in the account since last time, compare with
// what changed on this device since last time (against the last synced copy,
// "base"), and send this device's changes. When both changed the same thing,
// this device wins. The first sync on a device adds what's on it to the
// account (your likes from before accounts move in), except settings, where the
// account's win (a new phone doesn't reset your choices).
//
// Works offline: changes wait on the device and go at the next sync.

const STATE = 've.sync.v1'; // { user, since, base: { id: stable value } }
const PAGE = 1000;
const MAX_KEY = 500; // the table's limit

/** JSON with sorted keys (the database reorders an object's keys). */
export function stable(v) {
  const sort = (x) => (Array.isArray(x) ? x.map(sort)
    : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sort(x[k])])) : x);
  return JSON.stringify(sort(v === undefined ? null : v));
}

const idOf = (kind, key) => `${kind}|${key}`;
const splitId = (id) => {
  const i = id.indexOf('|');
  return { kind: id.slice(0, i), key: id.slice(i + 1) };
};

/** This device's data as account rows: Map id -> { kind, key, value }. s: the store. */
export function localRows(s) {
  const rows = new Map();
  const add = (kind, key, value) => {
    if (key != null && String(key) && String(key).length <= MAX_KEY) rows.set(idOf(kind, key), { kind, key: String(key), value });
  };
  const p = s.getPrefs();
  for (const k of p.liked) add('like', k, p.likedInfo[k] || {});
  for (const k of p.hidden.events) add('remove', `event:${k}`, true);
  for (const k of p.hidden.titles) add('remove', `title:${k}`, true);
  for (const k of p.hidden.venues) add('remove', `venue:${k}`, true);
  for (const [k, v] of Object.entries(p.typeFix)) add('typefix', k, v);
  for (const [k, v] of Object.entries(p.areaFix)) add('areafix', k, v);
  for (const e of s.getMine()) add('mine', e.id, e);
  const types = s.getTypes();
  if (types) add('setting', 'types', { ids: types, known: s.getKnownTypes() || null });
  add('setting', 'prices', { ids: s.getPrices() });
  add('setting', 'places', { list: s.getPlaces() });
  if (s.getTheme) add('setting', 'theme', { theme: s.getTheme() });
  return rows;
}

/** Put rows (all of them: Map id -> { kind, key, value }) into this device's store. */
export function applyRows(s, rows) {
  const p = { liked: [], hidden: { events: [], titles: [], venues: [] }, typeFix: {}, areaFix: {}, likedInfo: {} };
  const mine = [];
  let types = null;
  let prices = null;
  let places = [];
  let theme = null;
  for (const { kind, key, value } of rows.values()) {
    if (kind === 'like') {
      p.liked.push(key);
      if (value && typeof value === 'object' && Object.keys(value).length) p.likedInfo[key] = value;
    } else if (kind === 'remove') {
      const [how, ...rest] = key.split(':');
      const v = rest.join(':');
      if (how === 'event') p.hidden.events.push(v);
      else if (how === 'title') p.hidden.titles.push(v);
      else if (how === 'venue') p.hidden.venues.push(v);
    } else if (kind === 'typefix' && typeof value === 'string') p.typeFix[key] = value;
    else if (kind === 'areafix' && typeof value === 'string') p.areaFix[key] = value;
    else if (kind === 'mine' && value && typeof value === 'object' && value.id && value.title && value.date) mine.push(value);
    else if (kind === 'setting' && key === 'types' && Array.isArray(value?.ids)) types = value;
    else if (kind === 'setting' && key === 'prices') prices = Array.isArray(value?.ids) ? value.ids : null;
    else if (kind === 'setting' && key === 'places') places = Array.isArray(value?.list) ? value.list : [];
    else if (kind === 'setting' && key === 'theme') theme = value?.theme || 'auto';
  }
  s.setPrefs(p);
  s.setMineList(mine.sort((a, b) => a.date.localeCompare(b.date) || (a.start || '').localeCompare(b.start || '')));
  if (types) s.setTypes(types.ids, Array.isArray(types.known) ? types.known : null);
  s.setPrices(prices);
  s.setPlaces(places);
  if (theme && s.setTheme) s.setTheme(theme);
}

/**
 * The three-way merge. local: this device now; base: { id: stable value } as
 * last synced; remote: Map id -> account row ({ kind, key, value, deleted })
 * changed since then. Returns { merged: Map, push: [rows to send] }.
 */
export function merge(local, base, remote, { first = false } = {}) {
  const merged = new Map();
  const push = [];
  for (const id of new Set([...local.keys(), ...Object.keys(base), ...remote.keys()])) {
    const L = local.get(id);
    const R = remote.get(id);
    const changedHere = (L ? stable(L.value) : undefined) !== base[id];
    const remoteWins = R && (!changedHere || (first && R.kind === 'setting'));
    if (remoteWins) {
      if (!R.deleted) merged.set(id, { kind: R.kind, key: R.key, value: R.value });
      continue;
    }
    if (L) merged.set(id, L);
    if (!changedHere) continue;
    if (R && !R.deleted && L && stable(R.value) === stable(L.value)) continue; // already the same
    if (L) push.push({ kind: L.kind, key: L.key, value: L.value, deleted: false });
    else if (base[id] !== undefined) push.push({ ...splitId(id), value: null, deleted: true });
  }
  return { merged, push };
}

/**
 * auth: js/auth.js; s: the store (with onChange, quietly); onApplied(): the
 * account changed something here (re-read the store); onStatus(status):
 * 'saving' | 'saved' | 'waiting' (offline: changes wait) | 'off'.
 */
export function createSync(auth, s, { onApplied = () => {}, onStatus = () => {}, storage = globalThis.localStorage } = {}) {
  const read = () => {
    try { return JSON.parse(storage.getItem(STATE) || 'null'); } catch { return null; }
  };
  const write = (v) => {
    try { if (v) storage.setItem(STATE, JSON.stringify(v)); else storage.removeItem(STATE); } catch { /* private mode */ }
  };
  let timer = null;
  let running = null;
  let again = false;
  let status = 'off';
  const setStatus = (x) => { status = x; onStatus(x); };

  async function pull(since) {
    const rows = new Map();
    let max = since;
    // A little before the last time seen, in case two saves landed together.
    const from = since ? new Date(Date.parse(since) - 10000).toISOString() : null;
    for (let offset = 0; ; offset += PAGE) {
      const got = await auth.rest(`user_data?select=kind,key,value,deleted,updated_at&order=updated_at.asc,kind.asc,key.asc${from ? `&updated_at=gte.${encodeURIComponent(from)}` : ''}&limit=${PAGE}&offset=${offset}`);
      for (const r of got || []) {
        rows.set(idOf(r.kind, r.key), r);
        if (!max || r.updated_at > max) max = r.updated_at;
      }
      if (!got || got.length < PAGE) break;
    }
    return { rows, max };
  }

  async function once() {
    const user = auth.current()?.user?.id;
    if (!user) return setStatus('off');
    setStatus('saving');
    const st = read();
    const first = !st || st.user !== user;
    // Someone else was signed in here last: what's on the device is theirs (in
    // their account), not to be added to this one.
    if (st && st.user !== user) s.quietly(() => s.clearPersonal());
    const base = first ? {} : st.base || {};
    const { rows: remote, max } = await pull(first ? null : st.since);
    const local = localRows(s);
    const { merged, push } = merge(local, base, remote, { first });
    const differs = merged.size !== local.size || [...merged].some(([id, r]) => !local.has(id) || stable(local.get(id).value) !== stable(r.value));
    if (differs) {
      s.quietly(() => applyRows(s, merged));
      onApplied();
    }
    const nextBase = Object.fromEntries([...merged].map(([id, r]) => [id, stable(r.value)]));
    let sent = true;
    try {
      for (let i = 0; i < push.length; i += 200) {
        await auth.rest('user_data?on_conflict=user_id,kind,key', {
          method: 'POST',
          body: push.slice(i, i + 200).map((r) => ({ user_id: user, ...r })),
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        });
      }
    } catch (err) {
      sent = false;
      // Not sent: keep them as changes made here, to send next time.
      for (const r of push) {
        const id = idOf(r.kind, r.key);
        if (id in base) nextBase[id] = base[id];
        else delete nextBase[id];
      }
      if (err.status === 401) throw err;
    }
    // Only the server's times (this device's clock may be off): with none yet,
    // the next sync reads everything.
    write({ user, since: max || (first ? null : st.since), base: nextBase });
    setStatus(sent ? 'saved' : 'waiting');
  }

  const sync = {
    /** Sync now (one at a time; a change during a sync syncs again after). */
    run() {
      clearTimeout(timer);
      if (running) {
        again = true;
        return running;
      }
      running = once()
        .catch((err) => setStatus(err?.status === 401 ? 'off' : 'waiting'))
        .finally(() => {
          running = null;
          if (again) {
            again = false;
            sync.schedule(0);
          }
        });
      return running;
    },
    /** Sync soon (changes made in quick succession go together). */
    schedule(ms = 1500) {
      clearTimeout(timer);
      timer = setTimeout(() => sync.run(), ms);
    },
    /** Are there changes here that the account doesn't have yet? */
    pending() {
      const st = read();
      if (!st) return localRows(s).size > 0;
      const local = localRows(s);
      return merge(local, st.base || {}, new Map()).push.length > 0;
    },
    status: () => status,
    /** Forget the sync's own state (signing out). */
    reset() {
      clearTimeout(timer);
      write(null);
      setStatus('off');
    },
  };
  return sync;
}
