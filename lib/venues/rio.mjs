// The Rio Theatre (WordPress with the "Barker" events plugin). Its calendar
// page loads every showing from the plugin's public listings feed: title,
// start time (with time zone), door time and ticket link. Descriptions come
// from each event's or film's own WordPress record, read once and cached.

import { fetchText, fetchJson, allowedByRobots } from '../http.mjs';
import { toLocal, todayLocal, addDays } from '../time.mjs';
import { readDetails, htmlText } from './pages.mjs';

const PAGE_VERSION = 1;

const listingsUrl = (site, from, to) => `${site.url.replace(/\/$/, '')}/wp-json/barker/v1/listings?start_date=${from}&end_date=${to}`;

/** The WordPress record behind a listing (an event or a film). */
function recordUrl(site, l) {
  const kind = /\/movie\//.test(l.event?.link || '') ? 'barker_movie' : 'barker_event';
  return `${site.url.replace(/\/$/, '')}/wp-json/wp/v2/${kind}/${l.event.id}`;
}

export function parseRecord(text) {
  const j = JSON.parse(text);
  return { description: htmlText(j?.content?.rendered) || null };
}

export function toRaw(l, detail, site) {
  const when = toLocal(l.start_time);
  if (!when || !l.event?.title) return null;
  const doors = /^\d{2}:\d{2}/.test(l.doors_time || '') ? l.doors_time.slice(0, 5) : null;
  // Unpublished pages have links like "?post_type=barker_event&p=…": use the ticket page.
  const page = /^https:\/\/[^/]+\/(event|movie)\//.test(l.event.link || '') ? l.event.link : l.tickets_link || site.url;
  const film = /\/movie\//.test(l.event.link || '');
  return {
    sourceId: `rio|${l.id}`,
    title: htmlText(l.event.title),
    date: when.date,
    start: when.time,
    doors,
    venue: site.name,
    address: site.address || null,
    description: [l.sold_out ? 'Sold out' : null, l.extra || null, detail?.description].filter(Boolean).join('\n\n') || null,
    sources: [{ name: site.name, url: page }],
    hints: film ? ['film'] : site.hints || [],
    // The Rio files it as a movie: a screening, whatever the title says.
    ...(film ? { type: 'film', typeFixed: true } : {}),
    test: site.test,
  };
}

export async function collect(site, ctx, cache = {}) {
  const from = ctx.from || todayLocal();
  const to = ctx.to || addDays(from, 90);
  const url = listingsUrl(site, from, to);
  if (!(await allowedByRobots(url, ctx.ua))) throw new Error('robots.txt does not allow it');
  const listings = await fetchJson(url, { ua: ctx.ua, timeoutMs: 30000 });
  if (!Array.isArray(listings)) throw new Error('unexpected listings (has the site changed?)');
  // One record per event or film, however many showings it has.
  const records = [...new Map(listings.filter((l) => l.event?.id).map((l) => [recordUrl(site, l), { url: recordUrl(site, l) }])).values()];
  const details = await readDetails(records, ctx, cache, parseRecord, { version: PAGE_VERSION });
  const byUrl = new Map(records.map((r, k) => [r.url, details[k]]));
  return listings.map((l) => toRaw(l, l.event?.id ? byUrl.get(recordUrl(site, l)) : null, site)).filter(Boolean);
}

/** Fixture: { listings, records: { url: json } }. */
export function parse(data, site) {
  return (data.listings || []).map((l) => {
    const rec = data.records?.[recordUrl(site, l)];
    return toRaw(l, rec ? parseRecord(rec) : null, site);
  }).filter(Boolean);
}
