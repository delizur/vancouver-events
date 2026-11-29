// COPY of lib/time.mjs for the web app. Edit lib/time.mjs, then run
// node scripts/sync-shared.mjs.

// Time helpers. Every date/time the app stores is local Vancouver wall-clock
// time ("YYYY-MM-DD" and "HH:MM"), whatever time zone the source or the
// device uses.

export const TZ = 'America/Vancouver';

// Zone names that mean the same thing as America/Vancouver. (Not
// America/Los_Angeles: since B.C. stopped changing clocks, the two differ
// every winter.)
const PACIFIC_ALIASES = new Set(['america/vancouver', 'canada/pacific', 'pacific time', 'pt', 'pct']);

export function isPacific(tz) {
  return !tz || PACIFIC_ALIASES.has(String(tz).trim().toLowerCase());
}

// B.C. moved to permanent UTC-7 ("Pacific time") when clocks went forward at
// 2 AM on March 8, 2026 (10:00 UTC). Older time zone databases don't know
// this and would put winter times an hour early, so after that moment the
// offset is applied directly instead of trusting the system's database.
const BC_PERMANENT_UTC7 = Date.UTC(2026, 2, 8, 10, 0, 0);
const UTC7 = 7 * 3600 * 1000;

function isVancouver(tz) {
  return isPacific(tz);
}

const fmtCache = new Map();
function formatter(tz) {
  if (!fmtCache.has(tz)) {
    fmtCache.set(tz, new Intl.DateTimeFormat('en-CA', {
      timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    }));
  }
  return fmtCache.get(tz);
}

function partsIn(date, tz) {
  const p = {};
  for (const { type, value } of formatter(tz).formatToParts(date)) p[type] = value;
  return p;
}

/** A Date (or ISO string with offset/Z) -> { date, time } in Vancouver. */
export function toLocal(input, tz = TZ) {
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return null;
  if (isVancouver(tz) && d.getTime() >= BC_PERMANENT_UTC7) {
    const s = new Date(d.getTime() - UTC7).toISOString();
    return { date: s.slice(0, 10), time: s.slice(11, 16) };
  }
  const p = partsIn(d, isVancouver(tz) ? TZ : tz);
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

/** Wall-clock time in zone `tz` -> real instant (Date). */
export function zonedToDate(date, time = '00:00', tz = TZ) {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm, ss = 0] = time.split(':').map(Number);
  const wanted = Date.UTC(y, m - 1, d, hh, mm, ss);
  if (isVancouver(tz) && wanted + UTC7 >= BC_PERMANENT_UTC7) {
    return new Date(wanted + UTC7);
  }
  if (isVancouver(tz)) tz = TZ;
  let guess = wanted;
  // Two passes settle the offset, including around daylight-saving changes.
  for (let i = 0; i < 3; i++) {
    const p = partsIn(new Date(guess), tz);
    const shown = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
    guess += wanted - shown;
  }
  return new Date(guess);
}

/** Wall-clock time in another zone -> { date, time } in Vancouver. */
export function zonedToLocal(date, time, tz) {
  if (isPacific(tz)) return { date, time };
  return toLocal(zonedToDate(date, time, tz));
}

export function todayLocal(now = new Date()) {
  return toLocal(now).date;
}

export function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}

export function daysBetween(a, b) {
  const [y1, m1, d1] = a.split('-').map(Number);
  const [y2, m2, d2] = b.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}

/** 0 = Sunday ... 6 = Saturday, for a YYYY-MM-DD date. */
export function weekday(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function isDate(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'));
}

export function isTime(s) {
  return typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
}

export function minutes(time) {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
}
