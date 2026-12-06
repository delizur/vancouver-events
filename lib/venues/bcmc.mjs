// BC Mountaineering Club's trip list (bcmc.ca/events) and each trip's page,
// which has the dates and times ("Dec 19, 2026 - 9:00 AM"), the meeting point
// and the description. Only trips near Vancouver, or meeting in it, are kept
// (lib/venues/trips.mjs). Pages are read through the shared page cache; a
// trip whose day in the list no longer matches its saved page is read again.

import { fetchText, allowedByRobots, sleep } from '../http.mjs';
import { readDetails, readTime, readDate, htmlText } from './pages.mjs';
import { isNearby, skipTitle, cleanTitle, tripTimes, seriesFlag, isTrip } from './trips.mjs';

const MAX_LIST_PAGES = 5;
const VERSION = 1;
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const base = (site) => (site.url || 'https://bcmc.ca/events').replace(/\/$/, '');

/** The trips in a list page: [{ url, day: "Sat 19" }], and whether there's a next page. */
export function parseList(html, site) {
  const root = base(site).replace(/\/events$/, '');
  const items = [];
  for (const chunk of String(html).split('list-group-item').slice(1)) {
    const link = chunk.match(/href="((?:https?:\/\/[^"/]+)?\/events\/(?!past\b)[a-z0-9-]+)"/i);
    if (!link) continue;
    const url = link[1].startsWith('/') ? root + link[1] : link[1];
    if (items.some((i) => i.url === url)) continue;
    const day = chunk.match(/<p class="[^"]*fw-bold[^"]*">\s*([A-Z][a-z]{2} \d{1,2})\s*<\/p>/);
    items.push({ url, day: day ? day[1] : null });
  }
  const page = Number((html.match(/[?&]page=(\d+)"\s+rel="next"/i) || [])[1]) || null;
  return { items, next: page };
}

/** "Dec 19, 2026 - 9:00 AM" -> { date, time }. */
function when(s) {
  const m = String(s || '').match(/^(.+?\d{4})\s*-\s*(\d{1,2}:\d{2}\s*[AP]M)$/i);
  return m ? { date: readDate(m[1]), time: readTime(m[2]) } : null;
}

/** A trip's page -> its details (null fields when the page doesn't say). */
export function parseDetail(html) {
  const s = String(html);
  const title = htmlText((s.match(/<h2 class="text-primary">([\s\S]*?)<\/h2>/) || [])[1]);
  // The two dates under the title: "Dec 19, 2026 - 9:00 AM" -> "Dec 19, 2026 - 6:00 PM".
  const at = s.indexOf('<div class="lead');
  const lead = at < 0 ? '' : s.slice(at, at + 800);
  const [start, end] = [...lead.matchAll(/<div>\s*([A-Z][a-z]{2} \d{1,2}, \d{4} - \d{1,2}:\d{2} [AP]M)\s*<\/div>/g)].map((m) => when(m[1]));
  const meeting = htmlText((s.match(/<h4>Meeting Point<\/h4>[\s\S]*?geo-alt-fill">([\s\S]*?)<\/i>/) || [])[1]);
  const category = htmlText((s.match(/Category:<\/span>\s*<div[^>]*>([\s\S]*?)<\/div>/) || [])[1]);
  const description = htmlText((s.match(/<h4>Trip Description<\/h4>\s*<div class="mb-4">([\s\S]*?)<\/div>\s*<div class="mb-2">/) || [])[1]);
  const membersOnly = /<li>[^<]*<i class="bi bi-person-circle"><\/i>\s*Members Only/.test(s);
  return { title: title || null, start: start || null, end: end || null, meeting: meeting || null, category: category || null, description: description || null, membersOnly };
}

const dayLabel = (date) => {
  const [y, m, d] = date.split('-').map(Number);
  return `${DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d}`;
};

/** "TBD", "TBA, probably Mt Seymour parking lot" -> no fixed meeting point. */
const UNSURE = /^\s*(?:tb[ad]|to be (?:announced|determined))\b/i;

export function toRaw(d, url, site) {
  if (!d?.title || !d.start?.date) return null;
  const title = cleanTitle(d.title);
  if (skipTitle(title)) return null;
  const meeting = d.meeting && d.meeting.replace(/\s+/g, ' ').trim();
  if (!isNearby(site, { pos: null, text: `${title} ${meeting || ''}` })) return null;
  const fixed = meeting && !UNSURE.test(meeting) ? meeting : null;
  // "Anza Club, 3 W 8th Ave, Vancouver" -> venue and address; "8168 Granville St., Unit 209" -> an address.
  const [first, ...rest] = fixed ? fixed.split(',').map((x) => x.trim()) : [];
  const isStreet = (x) => /^\d+\s+\S/.test(x || '');
  const notes = [d.membersOnly ? 'BCMC members only.' : null, meeting ? `Meeting point: ${meeting}` : null, d.description].filter(Boolean);
  return {
    sourceId: url,
    title,
    ...tripTimes(d.start, d.end),
    venue: isStreet(first) ? null : first || null,
    address: isStreet(first) ? fixed : rest.length && isStreet(rest[0]) ? rest.join(', ') : null,
    description: notes.join('\n\n') || null,
    series: seriesFlag(title),
    trip: isTrip([d.category], title),
    sources: [{ name: site.name, url }],
    hints: [d.category, ...(site.hints || [])].filter(Boolean),
    test: site.test,
  };
}

/** Fixture: { pages: { url: html } } (trip pages as saved). */
export function parse(data, site, from = '0000-01-01', to = '9999-12-31') {
  return Object.entries(data.pages || {})
    .map(([url, html]) => toRaw(parseDetail(html), url, site))
    .filter((e) => e && (e.endDate || e.date) >= from && e.date <= to);
}

export async function collect(site, ctx, cache = {}) {
  const items = [];
  let page = 1;
  for (let n = 0; page && n < MAX_LIST_PAGES; n++) {
    const url = page === 1 ? base(site) : `${base(site)}?page=${page}`;
    if (!(await allowedByRobots(url, ctx.ua))) throw new Error('robots.txt does not allow it');
    const list = parseList(await fetchText(url, { ua: ctx.ua }), site);
    for (const i of list.items) if (!items.some((x) => x.url === i.url)) items.push(i);
    page = list.next && list.next > page ? list.next : null;
    if (page) await sleep(700);
  }
  if (!items.length) throw new Error('No trips found in the list (has the page changed?)');
  // A trip moved to another day is read again, not shown on the old one.
  const changed = (item, hit) => !!(item.day && hit.start?.date && dayLabel(hit.start.date) !== item.day);
  const details = await readDetails(items, ctx, cache, parseDetail, { version: VERSION, changed });
  const from = ctx.from || '0000-01-01';
  return items
    .map((item, i) => toRaw(details[i], item.url, site))
    .filter((e) => e && (e.endDate || e.date) >= from && (!ctx.to || e.date <= ctx.to));
}

