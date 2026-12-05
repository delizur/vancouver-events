// Reads a "THIS WEEK IN VAN" listing slide (Instagram @thisweekinvan) from its
// OCR text. A slide looks like:
//
//   THIS WEEK IN VAN
//   MONDAY, NOV 23
//   LIVE MUSIC
//   • AMANDA MARSHALL w/ Kellie Loder - Orpheum
//   • RHYS FIELDING - Guilt & Co. *Early
//   TRIVIA/GAMES
//   • DREW'S CLUES TRIVIA - Good Co. Granville
//
// The date comes only from the slide's own heading (the year from when it was
// posted). No heading: no events, and the post is listed under "Check post
// for details". A weekday that doesn't match the date ("FRIDAY, DEC 5", a
// Saturday) gives both dates as options; the collector keeps the one other
// sources confirm (resolveDateOptions), or neither. No times are given, so
// events say "Time not listed".
//
// The "events that'll brighten your week" slides feature one event each:
//
//   DEC 2 @ Main St. Brewing
//   Buds and Suds Comedy
//   ... MAIN ST. BREWING * DECEMBER 2 © 8:00PM ...
//
// (parseFeature). Their time is used only from a line that also gives the date.

import { resolveYear } from './captions.mjs';
import { weekday, addDays, isDate } from './time.mjs';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const HEADING = /\b(sun|mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?)(?:day)?\s*[,.]?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})\b/i;

// Category headings on the slides -> event types (first match wins).
export const CATEGORIES = [
  [/live music|concert|music/i, 'concert'],
  [/\bdj|club|nightlife|dance party|rave|electronic/i, 'rave'],
  [/film|movie|cinema|screening/i, 'film'],
  [/comedy|improv|stand.?up|theat(?:re|er)|drag|cabaret/i, 'stage'],
  [/market|craft fair|flea|vintage|pop.?up/i, 'market'],
  [/\bart|gallery|exhibit|workshop|class/i, 'arts'],
  [/sport|fitness|run club|yoga/i, 'sports'],
  [/food|drink|tasting|brew|wine|tour/i, 'tours'],
  [/festival|community|holiday|family|kids/i, 'festival'],
  [/trivia|games|bingo/i, 'trivia'],
  [/karaoke|talk|lecture|other|misc/i, 'other'],
];

/** The slide's date heading -> 'YYYY-MM-DD', or null when unclear. */
export function slideDate(text, postDate) {
  return slideDates(text, postDate).date || null;
}

/**
 * { date } when the heading is clear; { options: [date by the number, date by
 * the weekday] } when its weekday and number disagree; {} otherwise.
 */
export function slideDates(text, postDate) {
  const m = String(text).match(HEADING);
  if (!m) return {};
  const month = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase());
  const date = resolveYear(month, Number(m[3]), postDate);
  if (!date) return {};
  const want = DAYS.indexOf(m[1].slice(0, 3).toLowerCase());
  if (want === weekday(date)) return { date };
  // The same weekday within three days either side.
  const shift = ((want - weekday(date) + 10) % 7) - 3;
  return { options: [date, addDays(date, shift)] };
}

// OCR reads bullets and emoji as assorted symbols ("+", "«", "-", "¢", "I,").
const stripLead = (s) => s.replace(/^[^A-Za-z0-9(]*(?:\b[Il1|],?\s+)?[^A-Za-z0-9(]*/, '');
// ...and adds stray marks at line ends ("hi", "rs", "©").
const stripTail = (s) => s.replace(/(?:\s+(?:[a-z]{1,2}|[^\sA-Za-z0-9)!?.&'’]+))+$/u, '').replace(/[\s·•|]+$/, '');

function categoryType(line) {
  for (const [re, type] of CATEGORIES) if (re.test(line)) return type;
  return null;
}

/**
 * OCR text of one slide -> { date, events: [{ title, venue, type, category, note }] }.
 * date is null when the slide has no clear date heading (then events is []),
 * or when it's unclear which of two dates it means (then `options` has both).
 */
export function parseSlide(text, postDate) {
  const { date = null, options } = slideDates(text, postDate);
  if (!date && !options) return { date: null, events: [] };
  const events = [];
  let category = null;
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || /this week in van/i.test(line) || HEADING.test(line)) continue;
    // "NAME - Venue": the last " - " (with spaces) separates them.
    const sep = line.search(/\s[-–—]\s(?!.*\s[-–—]\s)/);
    if (sep < 0) {
      // A short line with no " - " is a category heading.
      const cat = stripTail(stripLead(line)).replace(/^[A-Za-z0-9],\s*/, '').replace(/^\d(?=[A-Z]{3})/, '');
      if (/[A-Za-z]{3}/.test(cat) && cat.length <= 40) category = cat.toUpperCase();
      continue;
    }
    let title = stripLead(line.slice(0, sep)).trim();
    let venue = line.slice(sep).replace(/^\s[-–—]\s/, '').trim();
    let note = null;
    const tag = venue.match(/\s*[*“”"'‘’]\s*(early|late)\b.*$/i);
    if (tag) {
      note = `${tag[1][0].toUpperCase()}${tag[1].slice(1).toLowerCase()} show`;
      venue = venue.slice(0, tag.index);
    }
    venue = stripTail(venue).replace(/[*“”"]+$/, '').replace(/[\s,;:+*~^=_|·•]+$/, '').trim();
    title = title.replace(/\s+/g, ' ');
    if (title.length < 2 || venue.length < 2) continue;
    events.push({ title, venue, type: category ? categoryType(category) : null, category, note });
  }
  return options ? { date, options, events } : { date, events };
}

const FEATURE = /^[^A-Za-z0-9]*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:\s*&\s*(\d{1,2}))?\s*[@©]\s*(.+)$/i;
const MONTH_WORD = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+0?(\d{1,2})\b/i;
const DAY_WORD = /\b(sun|mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?)day\b/i;
const TIME = /\b(\d{1,2})(?::(\d{2}))?\s*([ap])\.?\s?m\b\.?/i;

const to24 = (h, m, ap) => {
  const hour = (Number(h) % 12) + (/p/i.test(ap) ? 12 : 0);
  return Number(h) >= 1 && Number(h) <= 12 && Number(m || 0) < 60 ? `${String(hour).padStart(2, '0')}:${m || '00'}` : null;
};

/**
 * A featured-event slide -> [{ date, title, venue, start, description }], or []
 * when it isn't one. "DEC 4 & 5" gives one event a day.
 */
export function parseFeature(text, postDate) {
  const lines = String(text).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const at = lines.findIndex((l) => FEATURE.test(l));
  if (at < 0) return [];
  const [, mon, d1, d2, rawVenue] = lines[at].match(FEATURE);
  const month = MONTHS.indexOf(mon.slice(0, 3).toLowerCase());
  const dates = [d1, d2].filter(Boolean).map((d) => resolveYear(month, Number(d), postDate)).filter(Boolean);
  // OCR adds marks after the name ("Main St. Brewing+", "Wise Hallj+").
  const venue = stripTail(rawVenue.replace(/(?<=[a-z]{3})[jl|]?\s*\+.*$/, '')).replace(/[^\p{L}\p{N}.)'’]+$/u, '').trim();
  const title = stripTail(stripLead(lines[at + 1] || '')).trim();
  if (!dates.length || venue.length < 2 || !/[A-Za-z]{3}/.test(title)) return [];
  // A time, only from a line that also names this date or its weekday.
  let start = null;
  if (dates.length === 1) {
    for (const l of lines.slice(at + 2)) {
      const t = l.match(TIME);
      if (!t || /\bdoors?\b|poors/i.test(l)) continue;
      const md = l.match(MONTH_WORD);
      const dayNamed = DAY_WORD.test(l) && DAYS.indexOf(l.match(DAY_WORD)[1].slice(0, 3).toLowerCase()) === weekday(dates[0]);
      const dateNamed = md && MONTHS.indexOf(md[1].slice(0, 3).toLowerCase()) === month && Number(md[2]) === Number(d1);
      if (dateNamed || dayNamed) {
        start = to24(t[1], t[2], t[3]);
        break;
      }
    }
  }
  // The paragraph about it: the sentences just before "SWIPE FOR MORE".
  const end = lines.findIndex((l, i) => i > at && /swipe for more/i.test(l));
  const para = [];
  const last = (end < 0 ? lines.length : end) - 1;
  for (let i = last; i > at + 1; i--) {
    const l = lines[i];
    const letters = (l.match(/[\p{L}\s,.'’!?“”"&-]/gu) || []).length;
    const words = (l.match(/[a-z]{2,}/g) || []).length;
    // The paragraph's last line may be short ("Pleasant.").
    const enough = words >= 4 || (i === last && words >= 1 && /[.!?]["”]?$/.test(l));
    if (!enough || letters < l.length * 0.9) break; // OCR noise, not a sentence
    para.unshift(l);
  }
  const description = para.join(' ').replace(/\s+/g, ' ').trim() || null;
  return dates.map((date) => ({ date, title, venue, start, description }));
}

/**
 * Events with `_dateOptions` (a slide whose weekday and date disagree): keep
 * the slide's events on the date other sources confirm, or drop them. Groups
 * are slides (the part of sourceId before "|"). Returns the events to keep.
 */
export function resolveDateOptions(events) {
  const unsure = events.filter((e) => Array.isArray(e._dateOptions));
  if (!unsure.length) return events;
  const words = (s) => new Set(String(s || '').toLowerCase().match(/[a-z0-9]{4,}/g) || []);
  const others = events.filter((e) => !e._dateOptions && !(e.sources || []).every((s) => /^Instagram/.test(s.name)));
  const confirmed = (e, date) => others.some((o) => o.date <= date && (o.endDate || o.date) >= date
    && [...words(e.title)].some((x) => words(o.title).has(x)) && [...words(e.venue)].some((x) => words(o.venue).has(x)));
  const groups = new Map();
  for (const e of unsure) {
    const k = String(e._slide || e.id);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(e);
  }
  const drop = new Set();
  for (const list of groups.values()) {
    const options = list[0]._dateOptions.filter(isDate);
    const score = options.map((d) => list.filter((e) => confirmed(e, d)).length);
    const best = score.indexOf(Math.max(...score));
    const clear = score[best] >= 3 && score.every((s, i) => i === best || score[best] >= 2 * s);
    for (const e of list) {
      if (clear) {
        e.date = options[best];
        if (e.endDate && e.endDate < e.date) e.endDate = null;
      } else {
        drop.add(e);
      }
      delete e._dateOptions;
      delete e._slide;
    }
  }
  return events.filter((e) => !drop.has(e));
}
