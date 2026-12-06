// COPY of lib/ics.mjs for the web app. Edit lib/ics.mjs, then run
// node scripts/sync-shared.mjs.

// Minimal iCalendar (.ics) reader: enough for public event calendars
// (City of Vancouver / Trumba, WordPress "The Events Calendar" venue sites,
// Google Calendar secret links). Handles all-day and timed events, UTC and
// TZID times, and repeating events (RRULE + EXDATE).

import { toLocal, zonedToLocal, addDays, weekday, daysBetween, TZ } from './time.js';

export function unfold(text) {
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n[ \t]/g, '');
}

function unescape(v) {
  return v.replace(/\\n/gi, '\n').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\');
}

function parseLine(line) {
  // NAME;PARAM=VAL;PARAM="V:AL":value
  let i = 0;
  let inQuote = false;
  for (; i < line.length; i++) {
    const c = line[i];
    if (c === '"') inQuote = !inQuote;
    else if (c === ':' && !inQuote) break;
  }
  const head = line.slice(0, i);
  const value = line.slice(i + 1);
  const [name, ...paramParts] = head.split(';');
  const params = {};
  for (const p of paramParts) {
    const eq = p.indexOf('=');
    if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, '');
  }
  return { name: name.toUpperCase(), params, value };
}

/** Parse a DTSTART/DTEND style value into Vancouver { date, time|null }. */
export function parseIcsDate(value, params = {}, calendarTz = null) {
  const v = value.trim();
  if (params.VALUE === 'DATE' || /^\d{8}$/.test(v)) {
    return { date: `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}`, time: null };
  }
  const m = v.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/);
  if (!m) return null;
  const date = `${m[1]}-${m[2]}-${m[3]}`;
  const time = `${m[4]}:${m[5]}`;
  if (m[7] === 'Z') {
    return toLocal(new Date(`${date}T${time}:${m[6] || '00'}Z`));
  }
  const tz = params.TZID || calendarTz || TZ;
  try {
    return zonedToLocal(date, time, tz);
  } catch {
    return { date, time }; // unknown zone name: assume it's already local
  }
}

export function parseIcs(text) {
  const lines = unfold(text).split('\n');
  const events = [];
  let calendarTz = null;
  let cur = null;
  let depth = 0; // nested blocks inside a VEVENT (VALARM)
  for (const raw of lines) {
    if (!raw.trim()) continue;
    const { name, params, value } = parseLine(raw);
    if (name === 'X-WR-TIMEZONE') calendarTz = value.trim();
    if (name === 'BEGIN' && value === 'VEVENT') {
      cur = { props: {}, multi: {} };
      depth = 0;
      continue;
    }
    if (!cur) continue;
    if (name === 'BEGIN') { depth++; continue; }
    if (name === 'END' && value !== 'VEVENT') { depth--; continue; }
    if (name === 'END' && value === 'VEVENT') {
      events.push(cur);
      cur = null;
      continue;
    }
    if (depth > 0) continue;
    if (['EXDATE', 'CATEGORIES', 'X-TRUMBA-CUSTOMFIELD', 'RDATE', 'ATTACH'].includes(name)) {
      (cur.multi[name] ||= []).push({ params, value });
    } else {
      cur.props[name] = { params, value };
    }
  }
  return events.map((e) => toItem(e, calendarTz)).filter(Boolean);
}

function toItem(e, calendarTz) {
  const p = e.props;
  if (!p.DTSTART || !p.SUMMARY) return null;
  const start = parseIcsDate(p.DTSTART.value, p.DTSTART.params, calendarTz);
  if (!start) return null;
  let end = p.DTEND ? parseIcsDate(p.DTEND.value, p.DTEND.params, calendarTz) : null;

  // All-day DTEND is exclusive: an event on the 5th has DTEND the 6th.
  if (end && start.time === null && end.time === null) {
    end = { date: addDays(end.date, -1), time: null };
  }
  if (!end && p.DURATION && start.time) end = applyDuration(start, p.DURATION.value);

  const custom = {};
  for (const f of e.multi['X-TRUMBA-CUSTOMFIELD'] || []) {
    if (f.params.NAME) custom[f.params.NAME] = unescape(f.value);
  }
  const categories = (e.multi.CATEGORIES || []).flatMap((c) => unescape(c.value).split(',')).map((s) => s.trim()).filter(Boolean);
  const exdates = new Set(
    (e.multi.EXDATE || []).flatMap((x) => x.value.split(',').map((v) => parseIcsDate(v, x.params, calendarTz)?.date)).filter(Boolean),
  );
  const status = p.STATUS ? p.STATUS.value.trim().toUpperCase() : null;

  return {
    uid: p.UID ? p.UID.value.trim() : null,
    title: unescape(p.SUMMARY.value).trim(),
    description: p.DESCRIPTION ? unescape(p.DESCRIPTION.value) : null,
    location: p.LOCATION ? unescape(p.LOCATION.value).trim() : null,
    url: p.URL ? p.URL.value.trim() : null,
    start,
    end,
    rrule: p.RRULE ? p.RRULE.value.trim() : null,
    exdates,
    categories,
    custom,
    status,
    recurrenceId: p['RECURRENCE-ID'] ? parseIcsDate(p['RECURRENCE-ID'].value, p['RECURRENCE-ID'].params, calendarTz) : null,
  };
}

function applyDuration(start, dur) {
  const m = dur.match(/P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?/);
  if (!m) return null;
  const total = (+m[1] || 0) * 1440 + (+m[2] || 0) * 60 + (+m[3] || 0);
  const [h, mi] = start.time.split(':').map(Number);
  const mins = h * 60 + mi + total;
  const days = Math.floor(mins / 1440);
  const rem = mins % 1440;
  return {
    date: addDays(start.date, days),
    time: `${String(Math.floor(rem / 60)).padStart(2, '0')}:${String(rem % 60).padStart(2, '0')}`,
  };
}

/**
 * Expand every item between `from` and `to`, letting edited single
 * occurrences (RECURRENCE-ID) replace the dates they override.
 */
export function expandAll(items, from, to) {
  const overrides = new Set(
    items.filter((i) => i.recurrenceId && i.uid).map((i) => `${i.uid}|${i.recurrenceId.date}`),
  );
  const out = [];
  for (const item of items) {
    if (item.recurrenceId) {
      if (item.start.date >= from && item.start.date <= to) out.push(item);
      continue;
    }
    for (const occ of expand(item, from, to)) {
      if (item.uid && occ.occurrence && overrides.has(`${item.uid}|${occ.occurrence}`)) continue;
      const lastDay = occ.end ? occ.end.date : occ.start.date;
      if (lastDay < from || occ.start.date > to) continue;
      out.push(occ);
    }
  }
  return out;
}

const DAY_CODES = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

/**
 * Expand a repeating item into one occurrence per date between `from` and
 * `to` (inclusive, YYYY-MM-DD). Supports FREQ=DAILY/WEEKLY/MONTHLY with
 * INTERVAL, COUNT, UNTIL, BYDAY (weekly) and BYMONTHDAY (monthly), which is
 * what public event calendars use in practice. Non-repeating items are
 * returned as-is.
 */
export function expand(item, from, to, maxOccurrences = 400) {
  if (!item.rrule) return [item];
  const rule = Object.fromEntries(item.rrule.split(';').map((kv) => kv.split('=')));
  const freq = rule.FREQ;
  const interval = Math.max(1, parseInt(rule.INTERVAL || '1', 10));
  const count = rule.COUNT ? parseInt(rule.COUNT, 10) : Infinity;
  const until = rule.UNTIL ? parseIcsDate(rule.UNTIL, {}, null)?.date : null;
  const byDay = rule.BYDAY ? rule.BYDAY.split(',').map((d) => DAY_CODES[d.slice(-2)]).filter((d) => d != null) : null;
  const byMonthDay = rule.BYMONTHDAY ? rule.BYMONTHDAY.split(',').map(Number) : null;
  const span = item.end ? daysBetween(item.start.date, item.end.date) : 0;

  const dates = [];
  const first = item.start.date;
  const limitDate = until && until < to ? until : to;
  let produced = 0;

  const consider = (d) => {
    if (produced >= count) return false;
    if (d < first) return true;
    if (d > limitDate) return false;
    produced++;
    if (d >= from && !item.exdates.has(d)) dates.push(d);
    return dates.length < maxOccurrences;
  };

  if (freq === 'DAILY') {
    for (let d = first; ; d = addDays(d, interval)) if (!consider(d)) break;
  } else if (freq === 'WEEKLY') {
    const days = byDay && byDay.length ? [...byDay].sort((a, b) => a - b) : [weekday(first)];
    // Start from the Sunday of the first week.
    let weekStart = addDays(first, -weekday(first));
    outer: for (;;) {
      for (const wd of days) {
        if (!consider(addDays(weekStart, wd))) break outer;
      }
      weekStart = addDays(weekStart, 7 * interval);
      if (weekStart > limitDate) break;
    }
  } else if (freq === 'MONTHLY' && (byMonthDay || !rule.BYDAY)) {
    const dom = byMonthDay || [Number(first.slice(8, 10))];
    let [y, m] = first.split('-').map(Number);
    outer: for (;;) {
      for (const d of dom) {
        const dt = new Date(Date.UTC(y, m - 1, d));
        if (dt.getUTCMonth() !== m - 1) continue; // e.g. the 31st in a short month
        if (!consider(dt.toISOString().slice(0, 10))) break outer;
      }
      m += interval;
      while (m > 12) { m -= 12; y++; }
      if (`${y}-${String(m).padStart(2, '0')}-01` > limitDate) break;
    }
  } else {
    // A rule we don't understand: keep just the first date rather than guess.
    return [item];
  }

  return dates.map((d) => ({
    ...item,
    occurrence: d,
    start: { date: d, time: item.start.time },
    end: item.end ? { date: addDays(d, span), time: item.end.time } : null,
  }));
}
