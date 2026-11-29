// The one event shape every source is converted into.
//
// {
//   id, title, type, date, start, end, endDate,
//   overnight, multiDay, longRunning,
//   venue, address, price, status, description, image,
//   sources: [{ name, url }],
//   lat, lon, test
// }
//
// date/endDate are "YYYY-MM-DD" and start/end are "HH:MM" in Vancouver time.
// start/end are null when the source doesn't publish a time; they are never
// invented.

import { createHash } from 'node:crypto';
import { isDate, isTime, daysBetween, minutes } from './time.mjs';

// An end time before this hour on the next day is treated as part of the same
// night (a 10 PM - 3 AM club night is one evening, not a two-day event).
const OVERNIGHT_CUTOFF = '08:00';
// Events spanning this many days or more are "long-running" (light festivals,
// exhibitions, month-long markets) and shown in an "ongoing" strip.
export const LONG_RUNNING_DAYS = 4;

export function hashId(...parts) {
  return createHash('sha1').update(parts.join('|')).digest('hex').slice(0, 16);
}

function cleanText(s, max) {
  if (s == null) return null;
  let t = String(s)
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
  if (!t) return null;
  if (max && t.length > max) t = t.slice(0, max - 1).trimEnd() + '…';
  return t;
}

function validUrl(u) {
  try {
    const url = new URL(u);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Build a normalized event. Returns null (and the caller skips it) when the
 * event has no title, no valid date or no link back to its source.
 */
export function makeEvent(raw) {
  const title = cleanText(raw.title, 200);
  if (!title || !isDate(raw.date)) return null;

  const sources = (raw.sources || []).filter((s) => s && s.name && validUrl(s.url));
  if (!sources.length) return null;

  const start = isTime(raw.start) ? raw.start : null;
  let end = isTime(raw.end) ? raw.end : null;
  let endDate = isDate(raw.endDate) ? raw.endDate : null;
  if (endDate && endDate < raw.date) endDate = null;
  if (endDate === raw.date) endDate = null;
  if (!start) end = null; // an end time without a start time isn't useful on a calendar

  let overnight = false;
  let multiDay = false;
  if (endDate) {
    const span = daysBetween(raw.date, endDate);
    if (span === 1 && start && end && minutes(end) <= minutes(OVERNIGHT_CUTOFF)) {
      overnight = true;
    } else {
      multiDay = true;
    }
  }
  const longRunning = multiDay && daysBetween(raw.date, endDate) + 1 >= LONG_RUNNING_DAYS;

  const ev = {
    id: raw.id || hashId(sources[0].name, raw.sourceId || sources[0].url, raw.date, start || ''),
    title,
    type: raw.type || null,
    date: raw.date,
    start,
    end,
    endDate,
    overnight,
    multiDay,
    longRunning,
    venue: cleanText(raw.venue, 120),
    address: cleanText(raw.address, 200),
    price: normalizePrice(raw.price),
    status: raw.status || null,
    description: cleanText(raw.description, 300),
    image: raw.image && validUrl(raw.image) ? raw.image : null,
    sources: sources.map((s) => ({ name: s.name, url: s.url })),
    lat: typeof raw.lat === 'number' ? raw.lat : null,
    lon: typeof raw.lon === 'number' ? raw.lon : null,
    // Hints used for sorting into types; removed before publishing.
    _hints: raw.hints || [],
  };
  if (raw.test) ev.test = true;
  return ev;
}

/** price: { min, max, currency, text } or null. */
export function normalizePrice(p) {
  if (!p) return null;
  if (typeof p === 'string') return { min: null, max: null, currency: null, text: cleanText(p, 60) };
  const min = Number.isFinite(p.min) ? p.min : null;
  const max = Number.isFinite(p.max) ? p.max : null;
  const text = cleanText(p.text, 60);
  if (min == null && max == null && !text) return null;
  return { min, max: max ?? min, currency: p.currency || 'CAD', text: text || null };
}

export function priceLabel(price) {
  if (!price) return null;
  if (price.text) return price.text;
  if (price.min === 0 && (price.max === 0 || price.max == null)) return 'Free';
  const f = (n) => (n === 0 ? 'Free' : `$${n % 1 === 0 ? n : n.toFixed(2)}`);
  if (price.min != null && price.max != null && price.max !== price.min) return `${f(price.min)}–${f(price.max)}`;
  if (price.min != null) return f(price.min);
  return null;
}
