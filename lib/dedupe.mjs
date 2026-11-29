// Merges the same event listed by several sources (or listed twice by one
// source) into a single event that keeps every source link.

import { minutes } from './time.mjs';

const STOP = new Set([
  'the', 'a', 'an', 'and', 'at', 'with', 'w', 'in', 'of', 'on', 'for', 'to', 'by', 'from', 'feat', 'ft',
  'featuring', 'presents', 'present', 'pres', 'live', 'tickets', 'ticket', 'event', 'events', 'tour',
  'vancouver', 'yvr', 'bc', 'night', 'edition', 'show', 'official', 'tix',
]);
const VENUE_STOP = new Set([
  ...STOP, 'theatre', 'theater', 'centre', 'center', 'hall', 'room', 'club', 'bar', 'lounge', 'park',
  'gardens', 'garden', 'stage', 'venue', 'arena', 'ballroom', 'cabaret', 'studio', 'studios', 'gallery',
]);

export function tokens(s, stop = STOP) {
  return new Set(
    String(s || '')
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/&/g, ' and ')
      .replace(/[^a-z0-9]+/g, ' ')
      .split(' ')
      .filter((w) => w && !stop.has(w) && !/^(19|20)\d\d$/.test(w)),
  );
}

export function titlesMatch(a, b) {
  const A = tokens(a);
  const B = tokens(b);
  if (!A.size || !B.size) return false;
  let shared = 0;
  for (const w of A) if (B.has(w)) shared++;
  const jaccard = shared / (A.size + B.size - shared);
  const [small, big] = A.size <= B.size ? [A, B] : [B, A];
  const contained = shared === small.size && small.size >= 2 && big.size > 0;
  if (contained) return true;
  // Each title has a word the other lacks ("... Yoga Class Fall" vs "...
  // Pilates Class Fall"): probably two different things, so be stricter.
  const bothDiffer = shared < A.size && shared < B.size;
  return jaccard >= (bothDiffer ? 0.8 : 0.6);
}

function distanceKm(a, b) {
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

export function venuesMatch(a, b) {
  if (a.lat != null && b.lat != null && a.lon != null && b.lon != null) {
    if (distanceKm(a, b) <= 0.5) return true;
  }
  if (!a.venue || !b.venue) return true; // unknown venue: rely on title + date
  const A = tokens(a.venue, VENUE_STOP);
  const B = tokens(b.venue, VENUE_STOP);
  if (!A.size || !B.size) return true;
  for (const w of A) if (B.has(w)) return true;
  // "VanDusen Festival of Lights" (venue) vs "VanDusen Botanical Garden"
  return titlesMatch(a.venue, b.venue);
}

function timesMatch(a, b) {
  if (!a.start || !b.start) return true;
  return Math.abs(minutes(a.start) - minutes(b.start)) <= 90;
}

function sameEvent(a, b) {
  return titlesMatch(a.title, b.title) && venuesMatch(a, b) && timesMatch(a, b);
}

function completeness(e) {
  return (e.start ? 4 : 0) + (e.end ? 1 : 0) + (e.price ? 1 : 0) + (e.venue ? 1 : 0)
    + (e.address ? 1 : 0) + (e.description ? 1 : 0) + (e.image ? 1 : 0);
}

function addSources(target, from) {
  const seen = new Set(target.sources.map((s) => s.url));
  for (const s of from.sources) {
    if (!seen.has(s.url)) {
      target.sources.push(s);
      seen.add(s.url);
    }
  }
}

function mergeGroup(group) {
  const sorted = [...group].sort((x, y) => completeness(y) - completeness(x));
  const base = structuredClone(sorted[0]);
  for (const other of sorted.slice(1)) {
    for (const k of ['end', 'endDate', 'venue', 'address', 'price', 'description', 'image', 'lat', 'lon', 'status']) {
      if (k === 'end' && (!base.start || base.start !== other.start)) continue; // only an end for the same start
      if (base[k] == null && other[k] != null) base[k] = other[k];
    }
    if (!base._typeFixed && (!base.type || base.type === 'other') && other.type && other.type !== 'other') base.type = other.type;
    base._hints = [...new Set([...(base._hints || []), ...(other._hints || [])])];
    addSources(base, other);
    if (!other.test) delete base.test;
  }
  return base;
}

/**
 * events: normalized events (already typed or not).
 * Returns a new, merged list. Long-running events (e.g. a festival listed as
 * one 5-week event by one source and as nightly events by another) stay, but
 * record the dates another listing already covers in `coveredDates` so the app
 * can avoid showing both.
 */
export function dedupe(events) {
  // "Multiple dates" series are handled like long-running listings: they
  // merge with each other and lend their links to single dates they cover.
  const isLong = (e) => e.longRunning || (e.multipleDates && e.endDate);
  const long = events.filter(isLong);
  const short = events.filter((e) => !isLong(e));

  // 1. Merge short events that share a date.
  const byDate = new Map();
  for (const e of short) {
    if (!byDate.has(e.date)) byDate.set(e.date, []);
    byDate.get(e.date).push(e);
  }
  const mergedShort = [];
  for (const list of byDate.values()) {
    const used = new Array(list.length).fill(false);
    for (let i = 0; i < list.length; i++) {
      if (used[i]) continue;
      const group = [list[i]];
      used[i] = true;
      for (let j = i + 1; j < list.length; j++) {
        if (!used[j] && group.some((g) => sameEvent(g, list[j]))) {
          group.push(list[j]);
          used[j] = true;
        }
      }
      mergedShort.push(group.length > 1 ? mergeGroup(group) : structuredClone(list[i]));
    }
  }

  // 2. Merge long-running events with each other when their spans overlap.
  const mergedLong = [];
  const usedL = new Array(long.length).fill(false);
  for (let i = 0; i < long.length; i++) {
    if (usedL[i]) continue;
    const group = [long[i]];
    usedL[i] = true;
    for (let j = i + 1; j < long.length; j++) {
      const b = long[j];
      if (usedL[j]) continue;
      const overlaps = group.some((g) => g.date <= b.endDate && b.date <= g.endDate && titlesMatch(g.title, b.title) && venuesMatch(g, b));
      if (overlaps) {
        group.push(b);
        usedL[j] = true;
      }
    }
    const m = group.length > 1 ? mergeGroup(group) : structuredClone(long[i]);
    m.date = group.reduce((d, g) => (g.date < d ? g.date : d), m.date);
    m.endDate = group.reduce((d, g) => (g.endDate > d ? g.endDate : d), m.endDate);
    mergedLong.push(m);
  }

  // 3. A long-running event and a single-day listing of the same thing: the
  //    single-day one keeps its times and gains the long one's links.
  for (const L of mergedLong) {
    const covered = new Set();
    for (const S of mergedShort) {
      if (S.date >= L.date && S.date <= L.endDate && titlesMatch(S.title, L.title) && venuesMatch(S, L)) {
        addSources(S, L);
        if ((!S.type || S.type === 'other') && L.type) S.type = L.type;
        if (!S.price && L.price) S.price = L.price;
        covered.add(S.date);
      }
    }
    if (covered.size) L.coveredDates = [...covered].sort();
  }

  return [...mergedShort, ...mergedLong];
}
