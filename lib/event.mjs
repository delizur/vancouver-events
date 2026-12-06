// The one event shape every source is converted into.
//
// {
//   id, title, type, date, start, end, endDate,
//   overnight, multiDay, longRunning, multipleDates,
//   venue, address, price, status, description, image,
//   sources: [{ name, url }],
//   lat, lon, test
// }
//
// date/endDate are "YYYY-MM-DD" and start/end are "HH:MM" in Vancouver time.
// timeNote: a warning shown with the time when the source may have it wrong.
// doors: when doors open ("HH:MM"), if the source says. Equal to start when
// the door time is the only time given ("Doors 7 pm").
// start/end are null when the source doesn't publish a time; they are never
// invented. For a multi-day event, start is the time on the first day and end
// the time on the last day (not a daily opening time).
//
// overnight:     ends before 08:00 the next day (one club night).
// multiDay:      runs over several days.
// longRunning:   multi-day and 4+ days long ("Ongoing").
// trip:          one outing over several days (a club's ski week at a hut):
//                shown on each of its days, never "ongoing".
// multipleDates: a series of separate dates sold as one listing, from date to
//                endDate, whose individual dates aren't known ("Multiple
//                dates - see link"). Its start/end are always null.

import { createHash } from 'node:crypto';
import { isDate, isTime, daysBetween, minutes, addDays } from './time.mjs';

// An end time before this hour on the next day is treated as part of the same
// night (a 10 PM - 3 AM club night is one evening, not a two-day event).
const OVERNIGHT_CUTOFF = '08:00';
// Events spanning this many days or more are "long-running" (light festivals,
// exhibitions, month-long markets) and shown in an "ongoing" strip.
export const LONG_RUNNING_DAYS = 4;

export function hashId(...parts) {
  return createHash('sha1').update(parts.join('|')).digest('hex').slice(0, 16);
}

// Descriptions keep their whole text (up to this safety cap) and paragraphs.
export const DESCRIPTION_MAX = 5000;

function cleanText(s, max, { keepLines = false } = {}) {
  if (s == null) return null;
  let t = String(s);
  if (keepLines) {
    // Line breaks from HTML (<br>, </p>, list items) and plain text survive.
    t = t.replace(/<\s*br\s*\/?>/gi, '\n').replace(/<\/\s*(p|div|li|h[1-6])\s*>/gi, '\n').replace(/<\s*li[^>]*>/gi, '\n• ');
  }
  t = t
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
  t = keepLines
    ? t.replace(/[^\S\n]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim()
    : t.replace(/\s+/g, ' ').trim();
  if (!t) return null;
  if (max && t.length > max) t = t.slice(0, max - 1).trimEnd() + '…';
  return t;
}

/** "Doors 7pm", "doors open at 7:30 p.m.", "DOORS: 8 PM" -> "19:00" etc.; null if none. */
export function doorsFromText(text) {
  const m = String(text || '').match(/\bdoors?(?:\s+open(?:s|ing)?)?(?:\s+(?:at|@))?\s*[:@\-–]?\s*(\d{1,2})(?:[:.](\d{2}))?\s*([ap])\.?\s*m\b/i);
  if (!m) return null;
  const h = (Number(m[1]) % 12) + (m[3].toLowerCase() === 'p' ? 12 : 0);
  const min = Number(m[2] || 0);
  if (Number(m[1]) > 12 || min > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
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

  // Only a door time given: that's the time to show (marked as doors).
  const start = isTime(raw.start) ? raw.start : isTime(raw.doors) ? raw.doors : null;
  let end = isTime(raw.end) ? raw.end : null;
  let endDate = isDate(raw.endDate) ? raw.endDate : null;
  if (endDate && endDate < raw.date) endDate = null;
  if (endDate === raw.date) endDate = null;
  if (!start) end = null; // an end time without a start time isn't useful on a calendar
  // "10 PM - 4 AM" with no end date: it ends the next morning.
  if (start && end && !endDate && minutes(end) <= minutes(start)) endDate = addDays(raw.date, 1);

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
  // A trip (a week at a ski hut) is one outing from its start to its end:
  // shown on each of its days like a weekend event, not as "ongoing".
  const trip = raw.trip === true && multiDay;
  let longRunning = !trip && multiDay && daysBetween(raw.date, endDate) + 1 >= LONG_RUNNING_DAYS;

  // A run of separate shows sold as one listing ("Candlelight", a season
  // subscription, a weekly class) isn't on every day in between, and its
  // individual dates and times aren't known, so it's shown as "Multiple
  // dates - see link" instead of as an ongoing event.
  const multipleDates = raw.series === true
    || (raw.series !== false && longRunning && looksLikeSeries(title, daysBetween(raw.date, endDate)));
  const description = cleanText(raw.description, DESCRIPTION_MAX, { keepLines: true });
  // Doors: from the source, or from the description ("Doors 7pm / Show 8pm")
  // when it fits the start time (at or up to 3 hours before it).
  let doors = isTime(raw.doors) ? raw.doors : raw.doors === false ? null : doorsFromText(description);
  if (doors && (!start || minutes(doors) > minutes(start) || minutes(start) - minutes(doors) > 180)) doors = null;
  const ev = {
    id: raw.id || hashId(sources[0].name, raw.sourceId || sources[0].url, raw.date, start || ''),
    title,
    type: raw.type || null,
    date: raw.date,
    start: multipleDates ? null : start,
    end: multipleDates ? null : end,
    endDate,
    overnight: multipleDates ? false : overnight,
    multiDay: multipleDates ? false : multiDay,
    longRunning: multipleDates ? false : longRunning,
    multipleDates,
    venue: cleanText(raw.venue, 120),
    address: cleanText(raw.address, 200),
    price: normalizePrice(raw.price),
    status: raw.status || null,
    timeNote: cleanText(raw.timeNote, 200),
    doors: multipleDates ? null : doors,
    description,
    image: raw.image && validUrl(raw.image) ? raw.image : null,
    sources: sources.map((s) => ({ name: s.name, url: s.url })),
    lat: typeof raw.lat === 'number' ? raw.lat : null,
    lon: typeof raw.lon === 'number' ? raw.lon : null,
    // Hints used for sorting into types; removed before publishing.
    _hints: raw.hints || [],
    // The source itself gave the type (e.g. a listing's category): keep it.
    _typeFixed: !!(raw.typeFixed && raw.type),
  };
  if (raw.test) ev.test = true;
  if (trip) ev.trip = true;
  // Read from a picture (OCR): merging allows for a letter read wrong.
  if (raw.fromImage) ev._ocr = true;
  // Two possible dates (lib/twiv.mjs resolveDateOptions settles it).
  if (Array.isArray(raw.dateOptions)) Object.assign(ev, { _dateOptions: raw.dateOptions.filter(isDate), _slide: raw.slide || null });
  return ev;
}

// Words that mark a long listing as a run of separate dates.
const SERIES_WORDS = new RegExp([
  'series', 'seasons?', 'sessions', 'classes', 'lessons', 'courses?', 'line-?up', 'programming', 'subscriptions?',
  'class', 'term \\d', 'drop-?in', 'weekly', 'tours?', 'walk-?through', 'candlelight', 'residency',
  '(?:mon|tues|wednes|thurs|fri|satur|sun)days', '(?:fall|winter|spring|summer) 20\\d\\d',
].map((w) => `\\b${w}\\b`).join('|'), 'i');
// ...and words for things that really are open every day for months.
const CONTINUOUS_WORDS = /\b(?:exhibit|exhibition|installation|on view|gallery|museum|garden|lights|market|festival)\b/i;
// Nothing but an exhibition runs continuously for this long.
const SERIES_SPAN_DAYS = 120;

// "Ongoing" is only for things you can drop in on any day of a long run:
// festivals, fairs, markets, exhibitions, light shows, a rink. A theatre run,
// a concert residency or a competition has its own dates ("Multiple dates").
const ONGOING_TYPES = new Set(['festival', 'market']);
const ONGOING_WORDS = /\b(?:exhibit|exhibition|installation|on view|gallery|museum|garden|gardens|lights?|market|festival|fest|fair|skating|rink|train|zoo|christmas village|winter wonderland)\b/i;

/** Is a long-running, sorted event really ongoing? */
export function isContinuous(e) {
  return ONGOING_TYPES.has(e.type) || ONGOING_WORDS.test(`${e.title} ${e.venue || ''}`);
}

export function looksLikeSeries(title, spanDays) {
  if (SERIES_WORDS.test(title)) return true;
  return spanDays > SERIES_SPAN_DAYS && !CONTINUOUS_WORDS.test(title);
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
