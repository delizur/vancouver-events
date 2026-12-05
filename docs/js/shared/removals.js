// COPY of lib/removals.mjs for the web app. Edit lib/removals.mjs, then run
// node scripts/sync-shared.mjs.

// Events removed from the app ("Remove…" → send to GitHub). They're stored in
// removals.json and left out of the published events on every device.
//
// { "removals": [ { title, date, start, venue, urls, scope, reason, note, added, … } ] }
//
// scope 'date': that one event; 'all': every date of it at that place.
// A removal is deliberately narrow, so it never takes a good event with it:
// - duplicate: only a listing made up of the removed links alone. If the copy
//   is later merged with the good one, the merged event stays.
// - wrong info: only while the listing still says the same time and place. If
//   the site corrects it, the event comes back.

import { norm } from './corrections.js';
import { addDays, daysBetween, isDate, isTime, minutes } from './time.js';
import { eventWords, sameEvent, venuesMatch } from './dedupe.js';

export const REASONS = {
  'not-interested': 'Not interested',
  duplicate: 'Duplicate of another event',
  'wrong-info': 'Wrong date, time, place or details',
  'not-real': "Doesn't exist, or was cancelled",
  'not-event': 'Not an event',
  other: 'Something else',
};
/** Reasons that mean something went wrong when collecting. */
export const isError = (r) => r.reason !== 'not-interested';

const KEEP_DAYS = 60; // a single past date is forgotten after this
const name = (s) => norm(s) || String(s || '').trim().toLowerCase(); // names in other scripts too
const str = (s, max) => String(s ?? '').replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, max);

/** Check a removal (e.g. from an issue). Returns { removal } or { error }. */
export function validateRemoval(r, today) {
  if (!r || typeof r !== 'object') return { error: 'No removal found' };
  const title = str(r.title, 200);
  if (!title) return { error: 'A removal needs the event name' };
  if (!isDate(r.date)) return { error: 'A removal needs the event date' };
  if (!Object.hasOwn(REASONS, r.reason)) return { error: `Unknown reason "${str(r.reason, 40)}"` };
  const urls = (Array.isArray(r.urls) ? r.urls : []).slice(0, 20).map((u) => {
    try {
      const x = new URL(String(u));
      return ['https:', 'http:'].includes(x.protocol) ? x.href : null;
    } catch {
      return null;
    }
  }).filter(Boolean);
  return {
    removal: {
      id: /^[0-9a-f]{8,40}$/.test(r.id || '') ? r.id : null,
      title,
      date: r.date,
      endDate: isDate(r.endDate) ? r.endDate : null,
      start: isTime(r.start) ? r.start : null,
      venue: str(r.venue, 120) || null,
      urls,
      scope: r.scope === 'all' ? 'all' : 'date',
      reason: r.reason,
      note: str(r.note, 300) || null,
      added: today,
    },
  };
}

const same = (a, b) => name(a.title) === name(b.title) && a.scope === b.scope
  && (a.scope === 'all' ? name(a.venue) === name(b.venue) : a.date === b.date && (a.start || null) === (b.start || null) && name(a.venue) === name(b.venue));

/** Add or replace a removal; single dates long past are dropped. */
export function addRemoval(file, r, today) {
  const oldest = addDays(today, -KEEP_DAYS);
  const list = (file?.removals || []).filter((x) => !same(x, r) && (x.scope === 'all' || (x.endDate || x.date) >= oldest));
  return { removals: [...list, r] };
}

/** Take a removal back. Returns { file, found }. */
export function restoreRemoval(file, r) {
  const list = file?.removals || [];
  const left = list.filter((x) => !same(x, r));
  return { file: { removals: left }, found: list.length - left.length };
}

/** Is this published event the removed one? */
export function matches(e, r) {
  if (name(e.title) !== name(r.title)) return false;
  const urls = new Set(r.urls || []);
  const links = (e.sources || []).map((s) => s.url);
  const sharesLink = links.some((u) => urls.has(u));
  const sameVenue = name(e.venue) === name(r.venue);
  // Two known, different places are two events, even from one link (a weekly
  // guide's slide lists "KARAOKE" at several bars).
  if (e.venue && r.venue && !sameVenue) return false;
  if (r.scope === 'all') return r.reason === 'duplicate' ? links.length > 0 && links.every((u) => urls.has(u)) : sameVenue || sharesLink;
  if (e.date !== r.date) return false;
  if (r.reason === 'duplicate') return (e.start || null) === (r.start || null) && links.length > 0 && links.every((u) => urls.has(u));
  if (r.reason === 'wrong-info') return (e.start || null) === (r.start || null) && sameVenue;
  // The same name twice in a day (two showings): only the removed one.
  if (e.start && r.start && e.start !== r.start) return false;
  return sharesLink || sameVenue;
}

/** Published events without the removed ones: { events, removed }. */
export function applyRemovals(events, file) {
  const list = file?.removals || [];
  if (!list.length) return { events, removed: [] };
  const removed = [];
  const kept = events.filter((e) => {
    const r = list.find((x) => matches(e, x));
    if (r) removed.push(e);
    return !r;
  });
  return { events: kept, removed };
}

/** What the app needs to list removed events (and offer to bring them back). */
export const publicList = (file) => (file?.removals || []).map(({ id, title, date, endDate, start, venue, scope, reason, added }) => ({ id, title, date, endDate, start, venue, scope, reason, added }));

// --- why it happened ---------------------------------------------------------

const when = (e) => `${e.date}${e.start ? ` ${e.start}` : ', no time'}`;

/** Listed as a run of several days (not one night ending after midnight). */
const isRun = (e) => !!e.endDate && daysBetween(e.date, e.endDate) > 1;

/** Why two listings weren't merged, in plain words. */
export function whyNotMerged(a, b) {
  if (isRun(a) !== isRun(b)) return ['one is listed as a run of several days and the other as single days'];
  if (a.date !== b.date) return [`the dates differ (${a.date} and ${b.date})`];
  if (sameEvent(a, b)) return ['the rules would merge them now'];
  const out = [];
  if (!venuesMatch(a, b)) out.push(`the places look different ("${a.venue}" and "${b.venue}")`);
  if (a.start && b.start && Math.abs(minutes(a.start) - minutes(b.start)) > 90) out.push(`the start times are more than 90 minutes apart (${a.start} and ${b.start})`);
  const A = eventWords(a, b);
  const B = eventWords(b, a);
  const shared = [...A].filter((w) => B.has(w));
  const only = [...A, ...B].filter((w) => !shared.includes(w));
  if (shared.length < Math.min(A.size, B.size)) out.push(`the names differ (shared: ${shared.join(', ') || 'no words'}; different: ${only.join(', ')})`);
  if (!a.venue || !b.venue) out.push('one listing has no place');
  if (a.start && b.start && a.start !== b.start && a.sources?.[0]?.name === b.sources?.[0]?.name) out.push(`one website (${a.sources[0].name}) lists two times, which counts as two shows`);
  return out.length ? out : ['no single reason; worth a closer look'];
}

/** The events most like this one on the same day, best first. */
export function likelyTwins(e, events) {
  const sameDayFirst = (t) => (t.x.date === e.date ? 0 : 1);
  return events.filter((x) => x.id !== e.id && x.date <= (e.endDate || e.date) && (x.endDate || x.date) >= e.date).map((x) => {
    const A = eventWords(e, x);
    const B = eventWords(x, e);
    const shared = [...A].filter((w) => B.has(w) && w.length > 2).length;
    const score = shared / Math.max(1, Math.min(A.size, B.size)) + (x.venue && name(x.venue) === name(e.venue) ? 0.3 : 0) + (e.start && x.start === e.start ? 0.2 : 0);
    return { x, shared, score };
  }).filter((t) => t.shared && t.score >= 0.5).sort((a, b) => sameDayFirst(a) - sameDayFirst(b) || b.score - a.score).slice(0, 2).map((t) => t.x);
}

/**
 * The reply for a removal: where the event came from and, for a duplicate,
 * what it's probably a copy of and why the two weren't merged.
 * collected: every source's events, before merging.
 */
export function explainRemoval(r, e, published, collected) {
  if (!e) return { text: "This event isn't in the published events (it may already be gone), so there's nothing to look into. The removal is saved.", twin: null };
  const urls = new Set((e.sources || []).map((s) => s.url));
  const lines = ['**Where it came from**', ''];
  const seen = new Set();
  for (const x of collected.filter((c) => c.date === e.date && (c.sources || []).some((s) => urls.has(s.url)) && [...eventWords(c, e)].some((word) => eventWords(e, c).has(word)))) {
    const line = `- ${x.sources[0].name}: "${x.title}", ${when(x)}${x.venue ? `, ${x.venue}` : ''} (${x.sources[0].url})`;
    if (!seen.has(line) && seen.size < 6) lines.push(line);
    seen.add(line);
  }
  if (!seen.size) for (const s of e.sources || []) lines.push(`- ${s.name} (${s.url})`);
  let twin = null;
  if (r.reason === 'duplicate') {
    const twins = likelyTwins(e, published);
    lines.push('', '**What it duplicates**', '');
    if (!twins.length) lines.push('Nothing similar was found on that day. If you know which event it copies, add a comment.');
    for (const t of twins) lines.push(`- "${t.title}", ${when(t)}${t.venue ? `, ${t.venue}` : ''} (${t.sources?.[0]?.name}). Not merged because ${whyNotMerged(e, t).join('; ')}.`);
    twin = twins[0] || null;
  }
  if (r.reason === 'wrong-info') lines.push('', 'It stays removed while the listing says the same time and place. If the site corrects it, the event comes back.');
  return { text: lines.join('\n'), twin };
}

const snap = (e) => e && ({ title: e.title, date: e.date, endDate: e.endDate || null, start: e.start || null, venue: e.venue || null, address: e.address || null, lat: e.lat ?? null, lon: e.lon ?? null, src: e._src || null, sources: (e.sources || []).slice(0, 4) });

/** Kept with an error removal so the cause can be checked again later. */
export function evidence(e, twin, collected = []) {
  if (!e) return null;
  const src = (x) => collected.find((c) => c.sources?.[0]?.url === x.sources?.[0]?.url)?._src || null;
  return { event: snap({ ...e, _src: src(e) }), twin: twin ? snap({ ...twin, _src: src(twin) }) : null };
}

/** Removed as duplicates: which pairs the merging rules now get right. */
export function checkDuplicates(file) {
  const pairs = (file?.removals || []).filter((r) => r.reason === 'duplicate' && r.evidence?.event && r.evidence?.twin);
  const live = (s) => ({ ...s, _src: s.src });
  const merged = pairs.filter(({ evidence: { event, twin } }) => isRun(event) === isRun(twin) && sameEvent(live(event), live(twin)));
  return { pairs, merged, apart: pairs.filter((r) => !merged.includes(r)) };
}
