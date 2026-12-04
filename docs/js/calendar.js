// Calendar logic for the app: which events show on which day, where they sit
// in the time grid, and when "ongoing" items are hidden. No DOM, so it's
// tested with `node --test`.
//
// All dates are Vancouver "YYYY-MM-DD" strings and times "HH:MM".

import { addDays, weekday } from './format.js';

export const minutes = (t) => {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};

export const minutes2time = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** Monday-first weeks (Canada uses both; Monday keeps weekends together). */
export const WEEK_STARTS_ON = 1;

export function startOfWeek(date) {
  const back = (weekday(date) - WEEK_STARTS_ON + 7) % 7;
  return addDays(date, -back);
}

export function daysOfWeek(date) {
  const s = startOfWeek(date);
  return Array.from({ length: 7 }, (_, i) => addDays(s, i));
}

/** The 5 or 6 weeks of dates shown in a month grid. */
export function monthGrid(date) {
  const first = `${date.slice(0, 7)}-01`;
  const start = startOfWeek(first);
  const month = date.slice(5, 7);
  const weeks = [];
  for (let d = start; ; ) {
    const week = Array.from({ length: 7 }, (_, i) => addDays(d, i));
    weeks.push(week);
    d = addDays(d, 7);
    if (d.slice(5, 7) !== month) break;
  }
  return weeks;
}

export function addMonths(date, n) {
  let [y, m] = date.split('-').map(Number);
  m += n;
  while (m > 12) { m -= 12; y++; }
  while (m < 1) { m += 12; y--; }
  return `${y}-${String(m).padStart(2, '0')}-01`;
}

/** What kind of item an event is for the calendar. */
export function kind(e) {
  if (e.multipleDates) return 'series';
  if (e.longRunning) return 'ongoing';
  if (e.multiDay) return 'allday'; // a 2-3 day event: in the all-day row of each day
  if (!e.start) return 'allday';
  return 'timed';
}

/** Last date an event covers. */
export const lastDay = (e) => e.endDate || e.date;

export function onDate(e, date) {
  return e.date <= date && date <= lastDay(e);
}

/** An ongoing event is hidden on dates another listing already covers. */
export function ongoingVisibleOn(e, date) {
  return onDate(e, date) && !(e.coveredDates || []).includes(date);
}

export function overlaps(e, from, to) {
  return e.date <= to && lastDay(e) >= from;
}

/**
 * Split events for one date into the parts of the calendar:
 * { timed, allday, ongoing } (series are listed separately by range).
 */
export function forDate(events, date) {
  const out = { timed: [], allday: [], ongoing: [] };
  for (const e of events) {
    const k = kind(e);
    if (k === 'series') continue;
    if (k === 'ongoing') {
      if (ongoingVisibleOn(e, date)) out.ongoing.push(e);
    } else if (k === 'timed') {
      if (e.date === date) out.timed.push(e);
    } else if (onDate(e, date)) {
      out.allday.push(e);
    }
  }
  const byStart = (a, b) => (a.start || '').localeCompare(b.start || '') || a.title.localeCompare(b.title);
  out.timed.sort(byStart);
  out.allday.sort(byStart);
  out.ongoing.sort((a, b) => a.title.localeCompare(b.title));
  return out;
}

/** Series ("multiple dates") whose range overlaps from..to. */
export function seriesIn(events, from, to) {
  return events.filter((e) => kind(e) === 'series' && overlaps(e, from, to))
    .sort((a, b) => a.title.localeCompare(b.title));
}

/** Ongoing events visible on at least one date in from..to. */
export function ongoingIn(events, from, to) {
  const out = [];
  for (const e of events) {
    if (kind(e) !== 'ongoing' || !overlaps(e, from, to)) continue;
    for (let d = e.date < from ? from : e.date; d <= to && d <= lastDay(e); d = addDays(d, 1)) {
      if (ongoingVisibleOn(e, d)) {
        out.push(e);
        break;
      }
    }
  }
  return out.sort((a, b) => a.title.localeCompare(b.title));
}

// Time grid: how long a timed event lasts on its own day, in minutes.
// No end time: shown as one hour. Past midnight: runs to the end of the day.
export const DEFAULT_MINUTES = 60;

export function span(e) {
  const s = minutes(e.start);
  let end;
  if (e.end && !e.overnight && !e.endDate) end = minutes(e.end);
  else if (e.overnight || e.endDate) end = 24 * 60;
  else end = s + DEFAULT_MINUTES;
  if (end <= s) end = Math.min(24 * 60, s + DEFAULT_MINUTES);
  return { start: s, end: Math.min(end, 24 * 60) };
}

/**
 * Lay out one day's timed events side by side where they overlap.
 * Returns [{ event, start, end, col, cols }] (minutes; col of cols).
 */
export function layoutDay(timed) {
  const items = timed.map((event) => ({ event, ...span(event) }))
    .sort((a, b) => a.start - b.start || b.end - a.end);
  const out = [];
  let cluster = [];
  let clusterEnd = -1;
  const flush = () => {
    const colEnds = [];
    for (const it of cluster) {
      let col = colEnds.findIndex((end) => end <= it.start);
      if (col < 0) col = colEnds.length;
      colEnds[col] = it.end;
      it.col = col;
    }
    for (const it of cluster) it.cols = colEnds.length;
    out.push(...cluster);
    cluster = [];
  };
  for (const it of items) {
    if (cluster.length && it.start >= clusterEnd) {
      flush();
      clusterEnd = -1;
    }
    cluster.push(it);
    clusterEnd = Math.max(clusterEnd, it.end);
  }
  if (cluster.length) flush();
  return out;
}

/**
 * layoutDay, but with at most `maxCols` side by side. Where more overlap, the
 * last column becomes a "+N" block covering the hidden events' times:
 * { event: null, more: [events], start, end, col, cols }.
 */
export function layoutCapped(timed, maxCols) {
  const laid = layoutDay(timed);
  if (!laid.some((l) => l.cols > maxCols)) return laid;
  // Rebuild cluster by cluster (items sharing the same cols value and
  // overlapping in time belong to one cluster).
  const out = [];
  let i = 0;
  while (i < laid.length) {
    const cluster = [laid[i]];
    let end = laid[i].end;
    for (i++; i < laid.length && laid[i].start < end; i++) {
      cluster.push(laid[i]);
      end = Math.max(end, laid[i].end);
    }
    if (cluster[0].cols <= maxCols) {
      out.push(...cluster);
      continue;
    }
    const keep = cluster.filter((l) => l.col < maxCols - 1);
    const hidden = cluster.filter((l) => l.col >= maxCols - 1);
    for (const l of keep) out.push({ ...l, cols: maxCols });
    // Group hidden events into "+N" blocks wherever they overlap each other.
    hidden.sort((a, b) => a.start - b.start);
    let block = null;
    for (const h of hidden) {
      if (block && h.start < block.end) {
        block.more.push(h.event);
        block.end = Math.max(block.end, h.end);
      } else {
        block = { event: null, more: [h.event], start: h.start, end: h.end, col: maxCols - 1, cols: maxCols };
        out.push(block);
      }
    }
  }
  // A "+1" block is just that one event.
  return out.map((l) => (l.more && l.more.length === 1 ? { event: l.more[0], ...span(l.more[0]), col: l.col, cols: l.cols } : l));
}

/** First hour to draw in a time grid: 8 am, or earlier if something starts earlier. */
export function gridStartHour(layouts) {
  let first = 8 * 60;
  for (const l of layouts) first = Math.min(first, l.start);
  return Math.floor(first / 60);
}

/** Events limited to the chosen types. Your own events always use their own type. */
export function filterTypes(events, selected) {
  if (!selected) return events;
  const set = new Set(selected);
  return events.filter((e) => set.has(e.type || 'other'));
}

// --- price bands (the menu's price filter) ---------------------------------------

export const PRICE_BANDS = [
  { id: 'free', label: 'Free' },
  { id: '10', label: '$10 or less' },
  { id: '25', label: '$10 – $25' },
  { id: '50', label: '$25 – $50' },
  { id: '100', label: '$50 – $100' },
  { id: 'more', label: 'Over $100' },
  { id: 'none', label: 'Price not listed' },
];
const FREE_WORD = /(?<![\w-])free(?![\w-])/i;
const FREE_TEXT = /\b(?:free admission|admission is free|free entry|entry is free|free to attend|free event|free of charge|no cover)\b/i;

/** The cheapest ticket's band: 'free', '10', '25', '50', '100', 'more' or 'none'. */
export function priceBand(e) {
  const p = e.price;
  let min = Number.isFinite(p?.min) ? p.min : null;
  if (min == null && p?.text) {
    if (FREE_WORD.test(p.text)) min = 0;
    else {
      const m = p.text.match(/\$\s*(\d+(?:\.\d+)?)/);
      if (m) min = Number(m[1]);
    }
  }
  if (min == null) return FREE_WORD.test(e.title || '') || FREE_TEXT.test(e.description || '') ? 'free' : 'none';
  if (min <= 0) return 'free';
  if (min <= 10) return '10';
  if (min <= 25) return '25';
  if (min <= 50) return '50';
  if (min <= 100) return '100';
  return 'more';
}
