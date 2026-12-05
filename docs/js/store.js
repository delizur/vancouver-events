// Things saved on this device (and, when signed in, in your account through
// js/sync.js): your chosen types and the events you
// add yourself. Uses localStorage; falls back to memory where that's missing
// (tests, private browsing).

import { addDays } from './format.js';

const KEYS = { places: 've.places.v1', prices: 've.prices.v1', types: 've.types.v1', known: 've.typesKnown.v1', mine: 've.myEvents.v1', cache: 've.lastData.v1' };

const memory = new Map();
// What's yours (saved in your account when signed in: js/sync.js). A write
// to any of these tells the listeners, unless it's the sync writing.
const PERSONAL = ['ve.prefs.v1', 've.myEvents.v1', 've.types.v1', 've.typesKnown.v1', 've.prices.v1', 've.places.v1', 've.theme.v1'];
const listeners = new Set();
let muted = 0;

/** Call fn(key) after each change to your own data on this device. */
export function onChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Write without telling the listeners (the sync applying your account's data). */
export function quietly(fn) {
  muted++;
  try {
    return fn();
  } finally {
    muted--;
  }
}

/** Forget your own data on this device (signing out; it's in your account). */
export function clearPersonal() {
  for (const k of PERSONAL) {
    try {
      if (globalThis.localStorage) localStorage.removeItem(k);
    } catch { /* private mode */ }
    memory.delete(k);
  }
}

const storage = {
  get(k) {
    try {
      return globalThis.localStorage ? localStorage.getItem(k) : memory.get(k) ?? null;
    } catch {
      return memory.get(k) ?? null;
    }
  },
  set(k, v) {
    try {
      if (globalThis.localStorage) localStorage.setItem(k, v);
      else memory.set(k, v);
    } catch {
      memory.set(k, v);
    }
    if (!muted && PERSONAL.includes(k)) for (const fn of listeners) fn(k);
  },
};

const readJson = (k, fallback) => {
  try {
    const v = storage.get(k);
    return v == null ? fallback : JSON.parse(v);
  } catch {
    return fallback;
  }
};

/** Chosen type ids, or null if you haven't chosen yet (first launch). */
export function getTypes() {
  const t = readJson(KEYS.types, null);
  return Array.isArray(t) ? t : null;
}

/** known: every type that existed when you chose (so later new ones can be switched on). */
export function setTypes(ids, known = null) {
  storage.set(KEYS.types, JSON.stringify([...new Set(ids)]));
  if (known) storage.set(KEYS.known, JSON.stringify(known));
}

export function getKnownTypes() {
  const t = readJson(KEYS.known, null);
  return Array.isArray(t) ? t : null;
}

// --- your own events ---------------------------------------------------------

const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const isTime = (s) => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const isUrl = (s) => {
  try {
    return ['http:', 'https:'].includes(new URL(s).protocol);
  } catch {
    return false;
  }
};

/**
 * Check a form's values. Returns { event } or { errors: { field: message } }.
 * Dates/times are taken as Vancouver time, exactly as typed.
 */
export function validateMine(f) {
  const errors = {};
  const title = String(f.title || '').trim();
  if (!title) errors.title = 'Add a name for the event.';
  if (!isDate(f.date)) errors.date = 'Pick a date.';
  const start = f.start ? String(f.start).slice(0, 5) : null;
  const end = f.end ? String(f.end).slice(0, 5) : null;
  if (start && !isTime(start)) errors.start = 'Use a time like 7:30 PM.';
  if (end && !isTime(end)) errors.end = 'Use a time like 11:00 PM.';
  if (end && !start) errors.end = 'Add a start time too, or leave both empty.';
  let endDate = isDate(f.endDate) && f.endDate !== f.date ? f.endDate : null;
  if (endDate && isDate(f.date) && endDate < f.date) errors.endDate = 'The last day is before the first day.';
  const url = String(f.url || '').trim();
  if (url && !isUrl(url)) errors.url = 'Links start with https://';
  if (Object.keys(errors).length) return { errors };

  // A late show ending after midnight (before 8 am) is one night.
  let overnight = false;
  if (start && end && end <= start && !endDate) {
    overnight = true;
    endDate = addDays(f.date, 1);
  }
  if (endDate === addDays(f.date, 1) && start && end && end <= '08:00') overnight = true;
  const multiDay = !!endDate && !overnight;
  const days = endDate ? Math.round((Date.parse(endDate) - Date.parse(f.date)) / 86400000) + 1 : 1;

  return {
    event: {
      id: f.id || `mine-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      mine: true,
      title,
      type: f.type || 'other',
      date: f.date,
      start,
      end: start ? end : null,
      endDate,
      overnight,
      multiDay,
      longRunning: multiDay && days >= 4,
      multipleDates: false,
      venue: String(f.venue || '').trim() || null,
      address: String(f.address || '').trim() || null,
      priceLabel: String(f.price || '').trim() || null,
      status: null,
      description: String(f.notes || '').trim() || null,
      sources: url ? [{ name: linkName(url), url }] : [],
    },
  };
}

/** "ra.co" -> "Resident Advisor"; otherwise the site's name. */
export function linkName(url) {
  let host = '';
  try {
    host = new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'Link';
  }
  const known = {
    'ra.co': 'Resident Advisor', 'residentadvisor.net': 'Resident Advisor', 'instagram.com': 'Instagram',
    'facebook.com': 'Facebook', 'eventbrite.ca': 'Eventbrite', 'eventbrite.com': 'Eventbrite',
    'bandsintown.com': 'Bandsintown', 'showpass.com': 'Showpass', 'ticketmaster.ca': 'Ticketmaster',
    'dice.fm': 'DICE', 'tixr.com': 'Tixr', 'universe.com': 'Universe',
  };
  return known[host] || host;
}

/** Replace your own events (the sync, from your account). */
export function setMineList(list) {
  storage.set(KEYS.mine, JSON.stringify(Array.isArray(list) ? list : []));
  return getMine();
}

export function getMine() {
  const list = readJson(KEYS.mine, []);
  return Array.isArray(list) ? list : [];
}

export function saveMine(event) {
  const list = getMine().filter((e) => e.id !== event.id);
  list.push(event);
  storage.set(KEYS.mine, JSON.stringify(list));
  return list;
}

/** Add or update several of your events at once (e.g. from a calendar file). */
export function saveManyMine(events) {
  const ids = new Set(events.map((e) => e.id));
  const list = [...getMine().filter((e) => !ids.has(e.id)), ...events];
  storage.set(KEYS.mine, JSON.stringify(list));
  return list;
}

export function deleteMine(id) {
  const list = getMine().filter((e) => e.id !== id);
  storage.set(KEYS.mine, JSON.stringify(list));
  return list;
}

// --- curating: likes, hidden events, type fixes ----------------------------
//
// prefs = {
//   liked:   [eventKey],            // ♥
//   hidden:  { events: [eventKey], titles: [normTitle], venues: [normVenue] },
//   typeFix: { eventKey: typeId },  // "wrong type?" corrections on this device
//   areaFix: { 'v:venuekey' | 'e:id': area }, // "wrong area?" on this device
//   likedInfo: { eventKey: { title, venue, type, date, start } } // to spot similar events, and the same one under a new id
// }

const PREFS = 've.prefs.v1';
const emptyPrefs = () => ({ liked: [], hidden: { events: [], titles: [], venues: [] }, typeFix: {}, areaFix: {}, likedInfo: {} });

/** Lower-case, no punctuation or years: "Candlelight: Coldplay 2026" -> "candlelight coldplay". */
export const norm = (s) => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/\b(19|20)\d\d\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();

export function getPrefs() {
  const p = readJson(PREFS, null);
  const e = emptyPrefs();
  if (!p || typeof p !== 'object') return e;
  return {
    liked: Array.isArray(p.liked) ? p.liked : [],
    hidden: {
      events: Array.isArray(p.hidden?.events) ? p.hidden.events : [],
      titles: Array.isArray(p.hidden?.titles) ? p.hidden.titles : [],
      venues: Array.isArray(p.hidden?.venues) ? p.hidden.venues : [],
    },
    typeFix: p.typeFix && typeof p.typeFix === 'object' ? p.typeFix : {},
    areaFix: p.areaFix && typeof p.areaFix === 'object' ? p.areaFix : {},
    likedInfo: p.likedInfo && typeof p.likedInfo === 'object' ? p.likedInfo : {},
  };
}

export function setPrefs(p) {
  storage.set(PREFS, JSON.stringify(p));
  return p;
}

export function toggleLike(key, e) {
  const p = getPrefs();
  if (p.liked.includes(key)) {
    p.liked = p.liked.filter((k) => k !== key);
    delete p.likedInfo[key];
  } else {
    p.liked.push(key);
    p.likedInfo[key] = { title: e?.title || '', venue: e?.venue || '', type: e?.type || '', date: e?.date || '', start: e?.start || '' };
  }
  return setPrefs(p);
}

/**
 * Likes whose event has a new id (a source changed how it numbers listings):
 * move them to the same event, when exactly one fits. Returns how many moved.
 */
export function relinkLikes(events) {
  const p = getPrefs();
  const byKey = new Map(events.map((e) => [`e:${e.id}`, e]));
  const same = (e, i) => norm(e.title) === norm(i.title) && norm(e.venue) === norm(i.venue)
    && (!i.date || (e.date === i.date && (e.start || '') === (i.start || '')));
  let moved = 0;
  let changed = false;
  for (const key of [...p.liked]) {
    const info = p.likedInfo[key];
    const now = byKey.get(key);
    if (now && info && !info.date) {
      Object.assign(info, { date: now.date, start: now.start || '' }); // liked before dates were kept
      changed = true;
    }
    if (now || !info?.title || !key.startsWith('e:')) continue;
    const fits = events.filter((e) => same(e, info));
    const to = fits.length === 1 && `e:${fits[0].id}`;
    if (!to || p.liked.includes(to)) continue;
    p.liked[p.liked.indexOf(key)] = to;
    delete p.likedInfo[key];
    p.likedInfo[to] = { ...info, date: fits[0].date, start: fits[0].start || '' };
    moved++;
  }
  if (moved || changed) setPrefs(p);
  return moved;
}

/** An event's name at its place ("karaoke@the cobalt"): "every date of it". */
export const titleKey = (e) => norm(e.title) + (norm(e.venue) ? `@${norm(e.venue)}` : '');

/** how: 'event' | 'title' | 'venue'. */
export function hide(how, key, e) {
  const p = getPrefs();
  const add = (list, v) => { if (v && !list.includes(v)) list.push(v); };
  if (how === 'event') add(p.hidden.events, key);
  if (how === 'title') add(p.hidden.titles, titleKey(e));
  if (how === 'venue') add(p.hidden.venues, norm(e.venue));
  return setPrefs(p);
}

export function unhide(kind, value) {
  const p = getPrefs();
  p.hidden[kind] = p.hidden[kind].filter((v) => v !== value);
  return setPrefs(p);
}

export function isHidden(p, key, e) {
  return p.hidden.events.includes(key)
    || (e.title && p.hidden.titles.some((t) => t === titleKey(e) || t === norm(e.title))) // a bare name: hidden before places counted
    || (e.venue && p.hidden.venues.includes(norm(e.venue)));
}

/** place: 'v:<venue key>' (every event there) or 'e:<event id>'. */
export function setAreaFix(place, area) {
  const p = getPrefs();
  if (area) p.areaFix[place] = area;
  else delete p.areaFix[place];
  return setPrefs(p);
}

/** Chosen price bands, or null for all of them. */
export function getPrices() {
  const v = readJson(KEYS.prices, null);
  return Array.isArray(v) ? v : null;
}

export function setPrices(ids) {
  storage.set(KEYS.prices, JSON.stringify(ids));
}

/** 'auto' (as the phone is set), 'light' or 'dark'. (index.html reads it too, before the page draws.) */
export function getTheme() {
  const v = readJson('ve.theme.v1', 'auto');
  return ['light', 'dark'].includes(v) ? v : 'auto';
}

export function setTheme(theme) {
  storage.set('ve.theme.v1', JSON.stringify(['light', 'dark'].includes(theme) ? theme : 'auto'));
}

/** Areas and venues the calendar is limited to: [{ kind: 'area' | 'venue', key, label }] ([] = everywhere). */
export function getPlaces() {
  const v = readJson(KEYS.places, []);
  return Array.isArray(v) ? v.filter((p) => p && (p.kind === 'area' || p.kind === 'venue') && typeof p.key === 'string' && p.key) : [];
}

export function setPlaces(list) {
  storage.set(KEYS.places, JSON.stringify(list || []));
}

export function setTypeFix(key, type) {
  const p = getPrefs();
  if (type) p.typeFix[key] = type;
  else delete p.typeFix[key];
  return setPrefs(p);
}

/**
 * "You might like": not liked yet, but the same series (name) or venue as
 * something you liked. Returns a short reason or null.
 */
export function similarReason(p, key, e) {
  if (p.liked.includes(key)) return null;
  const t = norm(e.title);
  const v = norm(e.venue);
  for (const info of Object.values(p.likedInfo)) {
    if (t && norm(info.title) === t) return 'Another date of something you liked';
    if (v && norm(info.venue) === v) return `At ${e.venue}, where you liked an event`;
  }
  return null;
}

/** Everything saved on this device, as a backup file's contents. */
export function exportBackup() {
  return JSON.stringify({ app: 'vancouver-events', version: 1, savedAt: new Date().toISOString(), types: getTypes(), myEvents: getMine(), prefs: getPrefs() }, null, 1);
}

/** Restore a backup (replaces what's on this device). Returns a summary or throws. */
export function importBackup(text) {
  const b = JSON.parse(text);
  if (b?.app !== 'vancouver-events') throw new Error('This is not a Vancouver Events backup file.');
  if (Array.isArray(b.types)) setTypes(b.types);
  if (Array.isArray(b.myEvents)) storage.set(KEYS.mine, JSON.stringify(b.myEvents.filter((e) => e && e.id && e.title && e.date)));
  if (b.prefs) setPrefs({ ...emptyPrefs(), ...b.prefs });
  return { myEvents: getMine().length, liked: getPrefs().liked.length };
}

// --- last downloaded data (shown instantly next time and offline) ------------

export function getCachedData() {
  return readJson(KEYS.cache, null);
}

/** Forget the last events copy (signing out). */
export function clearCachedData() {
  try {
    if (globalThis.localStorage) localStorage.removeItem(KEYS.cache);
  } catch { /* private mode */ }
  memory.delete(KEYS.cache);
}

export function setCachedData(data) {
  try {
    storage.set(KEYS.cache, JSON.stringify(data));
  } catch {
    // too big for this device's storage: fine, the service worker also caches it
  }
}

// --- sharing a link to the app ----------------------------------------------

/**
 * Turn what the phone's share menu sends ({ title, text, url }) into starting
 * values for the "Add to my calendar" form. Only the name and link are taken;
 * the date is never guessed.
 */
export function fromShare({ title = '', text = '', url = '' } = {}) {
  let link = isUrl(url) ? url : '';
  let rest = String(text || '');
  if (!link) {
    const m = rest.match(/https?:\/\/[^\s<>"']+/);
    if (m) link = m[0].replace(/[).,!?]+$/, '');
  }
  if (link) rest = rest.replace(link, '').trim();
  let name = String(title || '').trim();
  if (!name && rest) name = rest.split('\n')[0].trim();
  if (name.length > 140) name = name.slice(0, 139) + '…';
  const notes = rest && rest !== name ? rest : '';
  return { title: name, url: link, notes };
}
