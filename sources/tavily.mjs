// Web search through Tavily (TAVILY_API_KEY; free tier 1,000 credits a
// month). A few searches a day, rotating through the queries in config.json,
// find event pages; each page is checked against robots.txt and read for
// schema.org Event data. Only events with a published date, placed in Metro
// Vancouver, are kept. Sites whose terms forbid bots are never visited.

import { fetchJson, fetchText, allowedByRobots, sleep } from '../lib/http.mjs';
import { eventsFromHtml } from '../lib/jsonld.mjs';

export const id = 'tavily';
export const name = 'Web search';
export const keyName = 'TAVILY_API_KEY';
export const fixture = 'tavily.json';
// Each run searches only part of the list, so finds are kept for two weeks.
export const carryDays = 14;

const ENDPOINT = 'https://api.tavily.com/search';
const DEFAULT_SEARCHES = 15; // basic search = 1 credit; keep well under ~25/day
const MAX_PAGES = 60;
const MAX_HTML = 2_000_000;

// Never visited, whatever the search returns: their terms forbid bots, or
// they are already collected through their official API.
export const BLOCKED = [
  'ra.co', 'residentadvisor.net', 'bandsintown.com', 'eventbrite.ca', 'eventbrite.com', 'eventbrite.co.uk',
  'instagram.com', 'facebook.com', 'fb.me', 'seatgeek.com', 'ticketmaster.ca', 'ticketmaster.com',
  'livenation.com', 'showpass.com', 'x.com', 'twitter.com', 'tiktok.com', 'reddit.com', 'youtube.com',
];

export function isBlocked(url, extra = []) {
  let host;
  try {
    host = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return true;
  }
  return [...BLOCKED, ...extra].some((d) => host === d || host.endsWith(`.${d}`) || /^eventbrite\./.test(host));
}

/** Today's searches: `n` queries, rotating through the list day by day. */
export function todaysQueries(all, n, dayNumber) {
  if (!all.length) return [];
  const start = (dayNumber * n) % all.length;
  return Array.from({ length: Math.min(n, all.length) }, (_, i) => all[(start + i) % all.length]);
}

const dayNumber = (date) => Math.floor(Date.parse(`${date}T00:00:00Z`) / 86400000);

/** One basic Tavily search (1 credit) -> its results. */
export async function search(query, ctx, { maxResults = 10 } = {}) {
  const opts = ctx.config.sources?.[id] || {};
  const body = {
    query,
    search_depth: 'basic', // 1 credit
    max_results: maxResults,
    topic: 'general',
    country: 'canada',
    exclude_domains: [...BLOCKED, ...(opts.blockedDomains || [])].slice(0, 150),
  };
  const data = await fetchJson(ENDPOINT, {
    ua: ctx.ua,
    retries: 1,
    method: 'POST',
    headers: { Authorization: `Bearer ${ctx.env[keyName]}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  await sleep(400);
  return data.results || [];
}

/** Visit pages once, politely: { pages: { url: html }, skipped }. */
export async function readPages(urls, ctx) {
  const opts = ctx.config.sources?.[id] || {};
  const pages = {};
  const skipped = { blocked: 0, robots: 0, failed: 0 };
  for (const url of [...new Set(urls)].slice(0, MAX_PAGES)) {
    if (isBlocked(url, opts.blockedDomains)) { skipped.blocked++; continue; }
    try {
      if (!(await allowedByRobots(url, ctx.ua))) { skipped.robots++; continue; }
      const html = await fetchText(url, { ua: ctx.ua, retries: 0, timeoutMs: 15000 });
      pages[url] = html.slice(0, MAX_HTML);
    } catch {
      skipped.failed++;
    }
    await sleep(400);
  }
  return { pages, skipped };
}

export async function collect(ctx) {
  const opts = ctx.config.sources?.[id] || {};
  const queries = todaysQueries(opts.queries || [], opts.searchesPerDay || DEFAULT_SEARCHES, dayNumber(ctx.from));
  const results = [];
  let credits = 0;
  for (const q of queries) {
    for (const r of await search(q, ctx)) results.push({ ...r, query: q });
    credits += 1;
  }
  const { pages, skipped } = await readPages(results.map((r) => r.url), ctx);
  const out = parse({ results, pages }, ctx);
  out.readUrls = Object.keys(pages);
  out.warnings = [`${queries.length} searches (${credits} credits); ${Object.keys(pages).length} pages read, `
    + `${skipped.robots} not allowed by robots.txt, ${skipped.blocked} on blocked sites, ${skipped.failed} failed`];
  return out;
}

const METRO = /\b(vancouver|burnaby|richmond|surrey|north vancouver|west vancouver|new westminster|coquitlam|port coquitlam|port moody|delta|ladner|tsawwassen|white rock|langley|maple ridge|pitt meadows|squamish|bowen island|ubc)\b/i;

function distanceKm(a, b) {
  const rad = (d) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/** Is this event in Metro Vancouver, BC (not Vancouver, Washington)? */
export function inArea(e, config) {
  if (e.online) return false;
  const c = config?.center;
  if (e.geo && c) return distanceKm(e.geo, { lat: c.lat, lon: c.lon }) <= (config.radiusKm || 35);
  const where = [e.venue, e.address, e.city].filter(Boolean).join(' ');
  if (/\b(WA|Washington|USA|United States)\b/.test(`${where} ${e.region || ''}`)) return false;
  const bc = !e.region || /^(BC|B\.C\.|British Columbia)$/i.test(e.region.trim());
  return bc && METRO.test(where);
}

const siteName = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'Web';
  }
};

/** data: { results: [Tavily results], pages: { url: html } } -> raw events. */
export function parse(data, ctx = {}) {
  const out = [];
  const seen = new Set();
  let outside = 0;
  for (const [pageUrl, html] of Object.entries(data.pages || {})) {
    if (isBlocked(pageUrl)) continue;
    for (const e of eventsFromHtml(html, pageUrl)) {
      if (!inArea(e, ctx.config)) { outside++; continue; }
      if (e.status === 'cancelled') continue;
      const link = isBlocked(e.url) ? pageUrl : e.url;
      const key = `${link}|${e.date}|${e.start}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        sourceId: key,
        title: e.title,
        date: e.date,
        start: e.start,
        endDate: e.endDate,
        end: e.end,
        venue: e.venue,
        address: e.address,
        lat: e.geo?.lat,
        lon: e.geo?.lon,
        price: e.price,
        status: e.status,
        description: e.description,
        hints: [],
        sources: [{ name: siteName(link), url: link }],
        test: ctx.test || undefined,
      });
    }
  }
  if (outside) out.warnings = [`${outside} event(s) outside Metro Vancouver left out`];
  return out;
}
