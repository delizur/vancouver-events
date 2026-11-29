// Things saved on this device only: your chosen types and the events you
// add yourself. Uses localStorage; falls back to memory where that's missing
// (tests, private browsing).

import { addDays } from './format.js';

const KEYS = { types: 've.types.v1', mine: 've.myEvents.v1', cache: 've.lastData.v1' };

const memory = new Map();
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

export function setTypes(ids) {
  storage.set(KEYS.types, JSON.stringify([...new Set(ids)]));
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

export function deleteMine(id) {
  const list = getMine().filter((e) => e.id !== id);
  storage.set(KEYS.mine, JSON.stringify(list));
  return list;
}

// --- last downloaded data (shown instantly next time and offline) ------------

export function getCachedData() {
  return readJson(KEYS.cache, null);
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
