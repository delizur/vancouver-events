// Display helpers shared by the app and the data-check page. Plain functions
// with no DOM use, so they're tested with `node --test` too.
//
// Every date/time in events.json is already Vancouver wall-clock text, so
// formatting never converts time zones; only "now" needs working out.

const TZ = 'America/Vancouver';
// B.C. has been on permanent UTC-7 since 2 AM on March 8, 2026 (10:00 UTC).
// Older time zone databases don't know, so after that the offset is applied
// directly (same rule as lib/time.mjs).
const BC_PERMANENT_UTC7 = Date.UTC(2026, 2, 8, 10, 0, 0);

/** Current Vancouver { date: 'YYYY-MM-DD', time: 'HH:MM' }, whatever the device's zone. */
export function vancouverNow(now = new Date()) {
  if (now.getTime() >= BC_PERMANENT_UTC7) {
    const s = new Date(now.getTime() - 7 * 3600 * 1000).toISOString();
    return { date: s.slice(0, 10), time: s.slice(11, 16) };
  }
  const p = {};
  for (const { type, value } of new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now)) p[type] = value;
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

export function addDays(date, n) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export function weekday(date) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/**
 * "Fri, Feb 14" (or "Friday, February 14" with long: true). The year is added
 * whenever it isn't the current year: "Fri, Feb 14, 2025".
 */
export function fmtDate(date, today, { long = false, weekday: showDay = true, year } = {}) {
  const [y, m, d] = date.split('-').map(Number);
  const day = DAYS[weekday(date)];
  const month = MONTHS[m - 1];
  const showYear = year ?? (!today || today.slice(0, 4) !== String(y));
  const parts = `${long ? month : month.slice(0, 3)} ${d}${showYear ? `, ${y}` : ''}`;
  return showDay ? `${long ? day : day.slice(0, 3)}, ${parts}` : parts;
}

/** "19:30" -> "7:30 pm", "12:00" -> "12 pm", "00:00" -> "12 am". */
export function fmtTime(t) {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  const hh = h % 12 || 12;
  return `${hh}${m ? ':' + String(m).padStart(2, '0') : ''} ${h < 12 ? 'am' : 'pm'}`;
}

export const NO_TIME = 'Time not listed';
export const MULTIPLE_DATES = 'Multiple dates – see link';

/** The time part only: "7:30 pm – 10 pm", "10 pm – 3 am (next day)", "Time not listed". */
export function timeText(e) {
  if (e.multipleDates) return MULTIPLE_DATES;
  if (!e.start) return NO_TIME;
  if (e.multiDay) return `Starts ${fmtTime(e.start)}`;
  const end = e.end ? ` – ${fmtTime(e.end)}${e.overnight ? ' (next day)' : ''}` : '';
  if (e.doors && e.doors === e.start) return `Doors ${fmtTime(e.start)}${end}`;
  return `${fmtTime(e.start)}${end}${e.doors ? ` · doors ${fmtTime(e.doors)}` : ''}`;
}

/** The short time on a calendar block: "8 pm", or "Doors 7 pm" when that's the only time given. */
export function shortTime(e) {
  if (!e.start) return '';
  return e.doors && e.doors === e.start ? `Doors ${fmtTime(e.start)}` : fmtTime(e.start);
}

/**
 * Full "when" line. A multi-day event shows when it starts and when it ends,
 * never a made-up daily time:
 *   "Sat, Dec 5, 10 am to Mon, Dec 7, 5 pm"
 *   "Fri, Feb 14, 2025 to Sat, Feb 13, 2027 · Multiple dates – see link"
 */
export function whenText(e, today) {
  const d = (x) => fmtDate(x, today);
  if (e.multipleDates) {
    return e.endDate ? `${d(e.date)} to ${d(e.endDate)} · ${MULTIPLE_DATES}` : `From ${d(e.date)} · ${MULTIPLE_DATES}`;
  }
  if (e.multiDay && e.endDate) {
    const from = e.start ? `${d(e.date)}, ${fmtTime(e.start)}` : d(e.date);
    const to = e.start && e.end ? `${d(e.endDate)}, ${fmtTime(e.end)}` : d(e.endDate);
    return `${from} to ${to}${e.start ? '' : ` · ${NO_TIME}`}`;
  }
  return `${d(e.date)} · ${timeText(e)}`;
}

/**
 * One link per source. Further links from the same source (other dates or
 * ticket pages of a merged event) are counted: [{ name, url, more }].
 */
export function sourceLinks(sources) {
  const byName = new Map();
  for (const s of sources || []) {
    if (!s?.url) continue;
    const g = byName.get(s.name);
    if (!g) byName.set(s.name, { name: s.name, url: s.url, more: 0, urls: [s.url] });
    else if (!g.urls.includes(s.url)) {
      g.urls.push(s.url);
      g.more++;
    }
  }
  return [...byName.values()].map(({ name, url, more }) => ({ name, url, more }));
}

/**
 * A preview of a long description, cut at a word and ending in "…", or null
 * when the text is short enough to show whole ("See more" shows the rest).
 */
export function previewText(text, max = 280) {
  const t = String(text || '');
  if (t.length <= max + 60) return null;
  const cut = t.slice(0, max);
  const at = Math.max(cut.lastIndexOf(' '), cut.lastIndexOf('\n'));
  return `${cut.slice(0, at > max * 0.6 ? at : max).trimEnd()}…`;
}

/** "+3 more dates/tickets" or ''. */
export function moreText(n) {
  return n ? `+${n} more date${n === 1 ? '' : 's'}/tickets` : '';
}
