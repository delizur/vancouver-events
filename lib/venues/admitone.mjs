// Venues whose websites list shows from AdmitONE, their ticket seller
// (Vogue Theatre, Biltmore Cabaret). The venue sites load their list from
// AdmitONE's public embed feed, one venue at a time; we read the same list.
//
// Times: `sort_date` is the show time (it matches the event's own page).
// The feed's `doors` text is written with the old Pacific rule (winter =
// UTC-8, from before B.C. stayed on UTC-7), so in winter it reads an hour
// early. Each run checks one event page per venue ("Doors: 7:00 p.m.") to see
// which rule the feed uses; if the page doesn't settle it, no door times.
// The feed's "price_range" is a placeholder ("Free") and isn't used.

import { fetchJson, fetchText, allowedByRobots } from '../http.mjs';
import { toLocal, zonedToDate } from '../time.mjs';

const FEED = 'https://gateway.admitone.com/embed/live-events?venueId=';
const OLD_PACIFIC = 'America/Los_Angeles'; // same clock changes B.C. used to have

export function feedUrl(site) {
  return FEED + encodeURIComponent(site.venueId);
}

/** "6:00 PM" / "7:00 p.m." -> "18:00"; null if unclear. */
export function time12(s) {
  const m = String(s || '').trim().match(/^(\d{1,2})(?::(\d{2}))?\s*([ap])\.?\s*m\.?$/i);
  if (!m || Number(m[1]) > 12 || Number(m[2] || 0) > 59) return null;
  const h = (Number(m[1]) % 12) + (m[3].toLowerCase() === 'p' ? 12 : 0);
  return `${String(h).padStart(2, '0')}:${m[2] || '00'}`;
}

/**
 * The door time of a feed event in Vancouver time. rule 'old': the feed's
 * text is in old Pacific time; 'bc': it's already B.C. time; null: unknown.
 */
export function feedDoors(e, rule) {
  const t = time12(e?.doors);
  if (!t || !rule) return null;
  if (rule === 'bc') return t;
  const day = toLocal(e.sort_date, OLD_PACIFIC)?.date;
  return day ? toLocal(zonedToDate(day, t, OLD_PACIFIC)).time : null;
}

/** Which rule the feed's door times follow, checked against one event page. */
export async function doorsRule(events, ctx, robots = allowedByRobots, readPage = (url) => fetchText(url, { ua: ctx.ua, retries: 1 })) {
  const withDoors = (events || []).filter((e) => e?.url && !e.cancelled && time12(e.doors));
  // Only an event where the two rules give different times can tell them apart.
  const probe = withDoors.find((e) => feedDoors(e, 'old') !== feedDoors(e, 'bc'));
  if (!probe) return withDoors.length ? 'bc' : null; // both rules agree on every event
  try {
    if (!(await robots(probe.url, ctx.ua))) return null;
    const text = (await readPage(probe.url)).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    const m = text.match(/Doors:?\s*(\d{1,2}(?::\d{2})?\s*[ap]\.?\s*m\.?)/i);
    const onPage = m ? time12(m[1]) : null;
    if (!onPage) return null;
    return ['old', 'bc'].find((rule) => feedDoors(probe, rule) === onPage) || null;
  } catch {
    return null;
  }
}

export async function collect(site, ctx) {
  const url = feedUrl(site);
  if (!(await allowedByRobots(url, ctx.ua))) throw new Error('robots.txt does not allow it');
  const json = await fetchJson(url, { ua: ctx.ua, timeoutMs: 30000 });
  return parse(json, site, await doorsRule(json?.events, ctx));
}

/** AdmitONE feed JSON -> raw events for one venue. */
export function parse(json, site, rule = null) {
  const out = [];
  for (const e of json?.events || []) {
    if (!e?.title || !e.url || e.cancelled) continue;
    const when = toLocal(e.sort_date);
    if (!when) continue;
    const lines = [];
    const by = String(e.promoter_presents || '').trim();
    if (by) lines.push(/\bpresents?$/i.test(by) ? by : `${by} present${/,|&| and /.test(by) ? '' : 's'}`);
    if (e.age_limit) lines.push(e.age_limit);
    if (e.sold_out) lines.push('Sold out');
    out.push({
      sourceId: e.url,
      title: e.title,
      date: when.date,
      start: when.time,
      doors: feedDoors(e, rule) || false, // false: don't look for doors in the text
      venue: site.name,
      address: site.address || null,
      description: lines.join('\n') || null,
      image: e.event_image || null,
      sources: [{ name: site.name, url: e.url }],
      hints: [...(site.hints || []), e.artist ? 'concert' : null].filter(Boolean),
      test: site.test,
    });
  }
  return out;
}
