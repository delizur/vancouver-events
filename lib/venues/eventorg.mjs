// WordPress sites with the "Event Organiser" plugin (ACC Vancouver's trips),
// through its iCal feed (?feed=eo-events). The feed has every event the site
// ever had, so only the dates in the window are kept, and only trips near
// Vancouver (lib/venues/trips.mjs).
//
// Old events whose dates were lost (moved over from an earlier website) come
// out dated the day the feed is made, 5-6 PM: an event "today" that wasn't
// changed in over a year is one of those and is left out.

import { fetchText, allowedByRobots } from '../http.mjs';
import { parseIcs, expandAll, unfold } from '../ics.mjs';
import { htmlText } from './pages.mjs';
import { todayLocal, addDays, daysBetween } from '../time.mjs';
import { isNearby, position, skipTitle, cleanTitle, tripTimes, seriesFlag, isTrip } from './trips.mjs';

const feedUrl = (site) => site.feed || `${site.url.replace(/\/$/, '')}/?feed=eo-events`;

const prop = (block, name) => (block.match(new RegExp(`^${name}(?:;[^:\\n]*)?:(.*)$`, 'm')) || [])[1]?.trim() || null;
const ymd = (v) => (v && /^\d{8}/.test(v) ? `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}` : null);
const unescapeIcs = (s) => String(s || '').replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');

/** What the iCal reader leaves out, by UID: map position, full description, lost date. */
export function extras(text) {
  const out = new Map();
  for (const block of unfold(text).split('BEGIN:VEVENT').slice(1)) {
    const uid = prop(block, 'UID');
    if (!uid) continue;
    const [lat, lon] = (prop(block, 'GEO') || '').split(';').map(Number);
    const made = ymd(prop(block, 'DTSTAMP'));
    const changed = ymd(prop(block, 'LAST-MODIFIED'));
    const start = ymd(prop(block, 'DTSTART'));
    out.set(uid, {
      pos: position(lat, lon),
      html: prop(block, 'X-ALT-DESC'),
      lostDate: !!(made && start === made && changed && daysBetween(changed, made) > 365),
    });
  }
  return out;
}

/** "Ground Up Climbing Centre, Squamish" -> venue and the rest (the town). */
function place(location) {
  const parts = String(location || '').split(',').map((s) => s.trim()).filter(Boolean);
  return { venue: parts[0] || null, address: parts.length > 1 ? parts.slice(1).join(', ') : null };
}

export function parse(text, site, from = '0000-01-01', to = '9999-12-31') {
  const more = extras(text);
  const out = [];
  for (const it of expandAll(parseIcs(text), from, to)) {
    const x = more.get(it.uid) || {};
    const title = cleanTitle(it.title);
    if (x.lostDate || it.status === 'CANCELLED' || !it.url || skipTitle(title)) continue;
    if (!isNearby(site, { pos: x.pos, text: `${title} ${it.location || ''}` })) continue;
    const { venue, address } = place(it.location);
    out.push({
      sourceId: `${it.uid}|${it.start.date}`,
      title,
      ...tripTimes(it.start, it.end),
      venue,
      address,
      lat: x.pos?.lat,
      lon: x.pos?.lon,
      description: (x.html ? htmlText(unescapeIcs(x.html)) : it.description) || null,
      series: seriesFlag(title),
      trip: isTrip(it.categories, title),
      sources: [{ name: site.name, url: it.url }],
      hints: [...it.categories, ...(site.hints || [])],
      test: site.test,
    });
  }
  return out;
}

export async function collect(site, ctx) {
  const url = feedUrl(site);
  if (!(await allowedByRobots(url, ctx.ua))) throw new Error('robots.txt does not allow it');
  const text = await fetchText(url, { ua: ctx.ua, timeoutMs: 90000 });
  if (!/BEGIN:VCALENDAR/.test(text)) throw new Error('The feed did not return a calendar');
  const from = ctx.from || todayLocal();
  return parse(text, site, from, ctx.to || addDays(from, 90));
}
