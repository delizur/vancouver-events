// Reads an event's date, time and venue from an Instagram caption, but only
// when they're clearly written out. Anything unclear returns null for that
// part; a post without a clear date goes on the "Check post for details" list
// instead of the calendar. Nothing is guessed.
//
// Clear:   "SAT DEC 12", "December 12th", "12 December 2026", "Dec 12-13",
//          "10PM", "10:30 pm", "22:00", "10pm-3am", "📍 Fortune Sound Club"
// Unclear: "12/12" (which is the month?), "this Friday", "tomorrow", two
//          different dates, a weekday that doesn't match the date.

import { addDays, weekday, daysBetween } from './time.mjs';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const WEEKDAY = '(sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?)';
const ORD = '(?:st|nd|rd|th)?';

// "Sat, Dec 12[-13][, 2026]" and "Saturday 12 December[ 2026]"
const MONTH_DAY = new RegExp(`(?:\\b${WEEKDAY}\\.?,?\\s+)?\\b${MONTH}\\.?\\s+(\\d{1,2})${ORD}(?:\\s*(?:-|–|to|&|and)\\s*(\\d{1,2})${ORD})?(?:,?\\s+(20\\d\\d))?\\b`, 'gi');
const DAY_MONTH = new RegExp(`(?:\\b${WEEKDAY}\\.?,?\\s+)?\\b(\\d{1,2})${ORD}(?:\\s*(?:-|–|to|&|and)\\s*(\\d{1,2})${ORD})?\\s+(?:of\\s+)?${MONTH}\\b(?:,?\\s+(20\\d\\d))?`, 'gi');

// A date this far after the post is too far to trust without a year.
const MAX_DAYS_AHEAD = 120;

const monthIndex = (m) => MONTHS.indexOf(m.slice(0, 3).toLowerCase());
const dayIndex = (d) => DAYS.indexOf(d.slice(0, 3).toLowerCase());
const pad = (n) => String(n).padStart(2, '0');

function validDay(y, m, d) {
  const dt = new Date(Date.UTC(y, m, d));
  return dt.getUTCMonth() === m && dt.getUTCDate() === d;
}

/** The year for a month/day written without one: the first one on or after the post date. */
export function resolveYear(m, d, postDate) {
  const py = Number(postDate.slice(0, 4));
  for (const y of [py, py + 1]) {
    if (!validDay(y, m, d)) continue;
    const date = `${y}-${pad(m + 1)}-${pad(d)}`;
    const ahead = daysBetween(postDate, date);
    if (ahead >= -1 && ahead <= MAX_DAYS_AHEAD) return date;
  }
  return null;
}

/** All clearly written dates: [{ date, endDate, weekdayOk }]. */
export function findDates(text, postDate) {
  const found = [];
  const add = (wd, mName, d1, d2, year) => {
    const m = monthIndex(mName);
    const a = Number(d1);
    if (m < 0 || a < 1 || a > 31) return;
    let date;
    if (year) {
      if (!validDay(Number(year), m, a)) return;
      date = `${year}-${pad(m + 1)}-${pad(a)}`;
    } else {
      date = resolveYear(m, a, postDate);
    }
    if (!date) {
      found.push({ date: null });
      return;
    }
    let endDate = null;
    if (d2) {
      const b = Number(d2);
      if (b > a && b - a <= 14 && validDay(Number(date.slice(0, 4)), m, b)) endDate = `${date.slice(0, 8)}${pad(b)}`;
    }
    const weekdayOk = !wd || dayIndex(wd) === weekday(date);
    found.push({ date, endDate, weekdayOk });
  };
  for (const m of text.matchAll(MONTH_DAY)) add(m[1], m[2], m[3], m[4], m[5]);
  for (const m of text.matchAll(DAY_MONTH)) add(m[1], m[4], m[2], m[3], m[5]);
  return found;
}

const TIME_12 = /\b(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(a\.?m\.?|p\.?m\.?)(?![a-z])/gi;
const TIME_24 = /\b([01]\d|2[0-3]):([0-5]\d)\b(?!\s*[ap]\.?m)/g;
const RANGE = /(\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)?)\s*(?:-|–|to|till|til|until)\s*(\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?))/i;

function to24(h, min, ap) {
  let hh = Number(h) % 12;
  if (/^p/i.test(ap)) hh += 12;
  return `${pad(hh)}:${pad(Number(min || 0))}`;
}

/** First clearly written time, and an end time if written as a range ("10pm-3am"). */
export function findTimes(text) {
  const r = text.match(RANGE);
  if (r) {
    const parse = (s, fallbackAp) => {
      const m = s.trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?$/i);
      if (!m) return null;
      const ap = m[3] || fallbackAp;
      if (!ap || Number(m[1]) > 12) return null;
      return to24(m[1], m[2], ap);
    };
    // "10 - 2am": is that 10 am or 10 pm? Not clear, so no time at all.
    if (!/[ap]\.?m/i.test(r[1])) return { start: null, end: null };
    const end = parse(r[2]);
    const start = parse(r[1]);
    if (start && end) return { start, end };
  }
  const t12 = [...text.matchAll(TIME_12)][0];
  if (t12) {
    // "doors 9pm, music till 2am": an end time written after the start.
    const after = text.slice(t12.index + t12[0].length);
    const e = after.match(/\b(?:till|til|until|to|ends?(?: at)?)\s+(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(a\.?m\.?|p\.?m\.?)(?![a-z])/i);
    return { start: to24(t12[1], t12[2], t12[3]), end: e ? to24(e[1], e[2], e[3]) : null };
  }
  const t24 = [...text.matchAll(TIME_24)][0];
  if (t24) return { start: `${t24[1]}:${t24[2]}`, end: null };
  return { start: null, end: null };
}

/** "📍 Fortune Sound Club" / "Venue: The Pearl" / "Location - Red Room". */
export function findVenue(text) {
  const m = text.match(/(?:📍|📌|\b(?:venue|location|where)\s*[:\-–])\s*([^\n|•]+)/i);
  if (!m) return null;
  const v = m[1].replace(/[#].*$/, '').replace(/\s+/g, ' ').trim().replace(/[.,;:!]+$/, '');
  return v.length >= 2 && v.length <= 80 ? v : null;
}

/** First line of the caption, tidied, as the event's name. */
export function captionTitle(caption, fallback) {
  const line = String(caption || '').split('\n').map((l) => l.trim()).find((l) => /[a-z0-9]{3}/i.test(l));
  if (!line) return fallback;
  // Drop leading emoji and decoration, keep brackets and quotes.
  const t = line.replace(/\s+/g, ' ').replace(/^[\p{Extended_Pictographic}️‍\s•|·*_~\-–—]+/u, '').trim();
  return (t.length > 100 ? `${t.slice(0, 99)}…` : t) || fallback;
}

/**
 * caption + the date it was posted (YYYY-MM-DD, Vancouver) ->
 * { date, endDate, start, end, venue } when exactly one clear date is
 * written, otherwise { date: null, reason }.
 */
export function readCaption(caption, postDate) {
  const text = String(caption || '');
  const dates = findDates(text, postDate);
  if (!dates.length) return { date: null, reason: 'no date written' };
  if (dates.some((d) => !d.date)) return { date: null, reason: 'a date without a year that is too far from the post' };
  const distinct = [...new Map(dates.map((d) => [`${d.date}|${d.endDate}`, d])).values()];
  if (distinct.length > 1) return { date: null, reason: 'more than one date' };
  const [d] = distinct;
  if (!d.weekdayOk) return { date: null, reason: 'the weekday does not match the date' };
  const { start, end } = findTimes(text);
  return { date: d.date, endDate: d.endDate, start, end, venue: findVenue(text) };
}

export { addDays };
