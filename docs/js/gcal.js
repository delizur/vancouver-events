// Google Calendar (and any calendar app): an "Add to Google Calendar" link
// for one event, a calendar file (.ics) for many, and reading a calendar file
// back in as your own events.
//
// Times are written in UTC ("…Z") using the app's own Vancouver rules
// (permanent UTC-7 since March 8, 2026), so a calendar with an older time
// zone database can't shift them.

import { zonedToDate, addDays } from './shared/time.js';
import { parseIcs, expandAll } from './shared/ics.js';

const ymd = (d) => d.replace(/-/g, '');
const utc = (date, time) => zonedToDate(date, time).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');

/** The event's span as calendar values: { allDay, start, end } (strings). */
export function span(e) {
  const last = e.endDate || e.date;
  // Timed one-day (or overnight) events keep their times.
  if (e.start && !e.multiDay && !e.longRunning) {
    const endDate = e.overnight ? (e.endDate || addDays(e.date, 1)) : e.date;
    return { allDay: false, start: utc(e.date, e.start), end: e.end ? utc(endDate, e.end) : null };
  }
  // No time, or several days: whole days (the end date is exclusive).
  return { allDay: true, start: ymd(e.date), end: ymd(addDays(last, 1)) };
}

/** Text added to the description: the time when it isn't a calendar time, and the links. */
function extraNotes(e) {
  const notes = [];
  if (!e.start && !e.multipleDates) notes.push('Time not listed.');
  if ((e.multiDay || e.longRunning) && e.start) {
    notes.push(`Starts ${e.start} on the first day${e.end ? `, ends ${e.end} on the last day` : ''} (Vancouver time).`);
  }
  if (e.doors) notes.push(e.doors === e.start ? `Show time not listed; doors ${e.doors}.` : `Show ${e.start}, doors ${e.doors}.`);
  if (e.timeNote) notes.push(e.timeNote);
  const links = (e.sources || []).map((s) => `${s.name}: ${s.url}`);
  if (links.length) notes.push(links.join('\n'));
  return notes.join('\n');
}

const place = (e) => [e.venue, e.address].filter(Boolean).join(', ');

/**
 * Google Calendar's "create event" page, filled in. It opens Google's own
 * form, so the event is only added once you press Save there.
 */
export function googleCalendarUrl(e) {
  const s = span(e);
  // Google needs an end; with no end time the event is shown as starting then.
  const dates = `${s.start}/${s.end || s.start}`;
  let details = [e.description, extraNotes(e)].filter(Boolean).join('\n\n');
  if (details.length > 1800) details = `${details.slice(0, 1800)}…\n\n${extraNotes(e)}`;
  const params = new URLSearchParams({ action: 'TEMPLATE', text: e.title, dates, details, location: place(e) });
  return `https://calendar.google.com/calendar/render?${params}`.replace(/\+/g, '%20');
}

// --- .ics files ----------------------------------------------------------------

const escText = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** Lines longer than 75 bytes are folded (continued on the next line after a space). */
function fold(line) {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out = [];
  let cur = '';
  let len = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (len + n > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = '';
      len = 0;
    }
    cur += ch;
    len += n;
  }
  out.push(cur);
  return out.join('\r\n ');
}

/**
 * A calendar file with these events. "Multiple dates" series are left out
 * (their dates aren't known). Returns { text, count, skipped }.
 */
export function buildIcs(events, { now = new Date(), name = 'Vancouver Events' } = {}) {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Vancouver Events//Calendar app//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${escText(name)}`];
  let count = 0;
  let skipped = 0;
  for (const e of events) {
    if (e.multipleDates) {
      skipped++;
      continue;
    }
    const s = span(e);
    lines.push('BEGIN:VEVENT', `UID:${escText(`${e.mine ? 'mine' : 'event'}-${e.id}`)}@vancouver-events`, `DTSTAMP:${stamp}`);
    if (s.allDay) lines.push(`DTSTART;VALUE=DATE:${s.start}`, `DTEND;VALUE=DATE:${s.end}`);
    else {
      lines.push(`DTSTART:${s.start}`);
      if (s.end) lines.push(`DTEND:${s.end}`);
    }
    lines.push(`SUMMARY:${escText(e.title)}`);
    if (place(e)) lines.push(`LOCATION:${escText(place(e))}`);
    const details = [e.description, extraNotes(e)].filter(Boolean).join('\n\n');
    if (details) lines.push(`DESCRIPTION:${escText(details)}`);
    if (e.sources?.[0]?.url) lines.push(`URL:${e.sources[0].url}`);
    if (e.status && /cancel/i.test(e.status)) lines.push('STATUS:CANCELLED');
    lines.push('END:VEVENT');
    count++;
  }
  lines.push('END:VCALENDAR');
  return { text: `${lines.map(fold).join('\r\n')}\r\n`, count, skipped };
}

// --- importing a calendar file ------------------------------------------------

const hash = (s) => {
  let h = 5381;
  for (const c of s) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0;
  return h.toString(36);
};

/**
 * A calendar file's events from `from` to `to` (repeats expanded) -> your own
 * events. Times become Vancouver time. Importing the same file again replaces
 * the same events instead of adding copies (ids come from the event's UID).
 */
export function importIcs(text, { from, to, type = 'other' } = {}) {
  if (!/BEGIN:VCALENDAR/.test(text)) throw new Error('That file isn’t a calendar (.ics) file.');
  const out = [];
  for (const it of expandAll(parseIcs(text), from, to)) {
    if (it.status === 'CANCELLED' || !it.title) continue;
    const start = it.start.time;
    let endDate = it.end && it.end.date !== it.start.date ? it.end.date : null;
    const end = start && it.end ? it.end.time : null;
    const overnight = !!(start && end && endDate && endDate === addDays(it.start.date, 1) && end <= '08:00');
    if (!start && endDate === it.start.date) endDate = null;
    const days = endDate ? Math.round((Date.parse(endDate) - Date.parse(it.start.date)) / 86400000) + 1 : 1;
    const multiDay = !!endDate && !overnight;
    const [venue, ...rest] = (it.location || '').split(/\n|,\s(?=\d)/);
    const url = /^https?:\/\//.test(it.url || '') ? it.url : null;
    out.push({
      id: `ics-${hash(`${it.uid || it.title}|${it.start.date}|${start || ''}`)}`,
      mine: true,
      imported: true,
      title: it.title,
      type,
      date: it.start.date,
      start,
      end,
      endDate,
      overnight,
      multiDay,
      longRunning: multiDay && days >= 4,
      multipleDates: false,
      venue: venue?.trim() || null,
      address: rest.join(', ').trim() || null,
      priceLabel: null,
      status: null,
      description: it.description ? String(it.description).slice(0, 5000) : null,
      sources: url ? [{ name: 'Calendar link', url }] : [],
    });
  }
  return out;
}
