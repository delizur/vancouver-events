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
// posted). No heading, or a weekday that doesn't match the date: no events,
// and the post is listed under "Check post for details". No times are given,
// so events say "Time not listed".

import { resolveYear } from './captions.mjs';
import { weekday } from './time.mjs';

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
  const m = String(text).match(HEADING);
  if (!m) return null;
  const month = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase());
  const date = resolveYear(month, Number(m[3]), postDate);
  if (!date) return null;
  if (DAYS.indexOf(m[1].slice(0, 3).toLowerCase()) !== weekday(date)) return null;
  return date;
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
 * date is null when the slide has no clear date heading (then events is []).
 */
export function parseSlide(text, postDate) {
  const date = slideDate(text, postDate);
  if (!date) return { date: null, events: [] };
  const events = [];
  let category = null;
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || /this week in van/i.test(line) || HEADING.test(line)) continue;
    // "NAME - Venue": the last " - " (with spaces) separates them.
    const sep = line.search(/\s[-–—]\s(?!.*\s[-–—]\s)/);
    if (sep < 0) {
      // A short line with no " - " is a category heading.
      const cat = stripTail(stripLead(line));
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
    venue = stripTail(venue).replace(/[*“”"]+$/, '').trim();
    title = title.replace(/\s+/g, ' ');
    if (title.length < 2 || venue.length < 2) continue;
    events.push({ title, venue, type: category ? categoryType(category) : null, category, note });
  }
  return { date, events };
}
