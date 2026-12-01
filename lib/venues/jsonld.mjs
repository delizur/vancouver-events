// Sites whose event pages carry standard event data (schema.org JSON-LD):
// regional guides such as Discover Surrey, Visit Richmond, Tourism Burnaby.
// The list page gives the event pages (site.links, a pattern for their
// paths); each is read once and remembered for a few days. Without
// site.links, the list page's own event data is used.

import { fetchText, allowedByRobots } from '../http.mjs';
import { eventsFromHtml } from '../jsonld.mjs';
import { addDays } from '../time.mjs';
import { readDetails, htmlText } from './pages.mjs';

const PAGE_VERSION = 1;

/** Event page links on a list page whose path matches site.links. */
export function eventLinks(html, site) {
  const re = new RegExp(site.links);
  const out = new Set();
  for (const m of String(html).matchAll(/href="([^"#?]+)/g)) {
    let u;
    try {
      u = new URL(m[1].replace(/&amp;/g, '&'), site.url);
    } catch {
      continue;
    }
    if (u.host.replace(/^www\./, '') === new URL(site.url).host.replace(/^www\./, '') && re.test(u.pathname)) out.add(u.href);
  }
  return [...out];
}

/**
 * A run given as many back-to-back pieces ("Nov 23–27", "Nov 28–29", …, with
 * different hours, perhaps closed on a holiday) becomes one run from the
 * first day to the last.
 */
export function joinRuns(events) {
  if (events.length < 8 || !events.some((e) => e.endDate)) return events;
  const list = [...events].sort((a, b) => a.date.localeCompare(b.date));
  let last = list[0].endDate || list[0].date;
  for (const e of list.slice(1)) {
    if (e.date > addDays(last, 2)) return events; // a real gap: separate dates
    if ((e.endDate || e.date) > last) last = e.endDate || e.date;
  }
  return [{ ...list[0], start: null, end: null, endDate: last }];
}

/** Midnight as a start means "no time given". */
const untimed = (e) => (e.start === '00:00' && (!e.end || ['00:00', '23:59'].includes(e.end)) ? { ...e, start: null, end: null } : e);

const readPage = (html, url) => ({ events: joinRuns(eventsFromHtml(html, url).filter((e) => !e.online && e.status !== 'cancelled').map(untimed)) });

export function toRaw(e, site) {
  return {
    sourceId: `${e.url}|${e.date}|${e.start || ''}`,
    // "Jack and the Beanstalk | Surrey Arts Centre | Discover Surrey BC"
    title: htmlText(e.title).split(' | ')[0],
    date: e.date,
    start: e.start,
    endDate: e.endDate,
    end: e.end,
    venue: htmlText(e.venue) || null,
    address: htmlText(e.address) || site.city || null,
    lat: e.geo?.lat,
    lon: e.geo?.lon,
    // Guides fill in 0 when there is no price: not the same as free.
    price: e.price?.max > 0 ? e.price : null,
    status: e.status,
    description: e.description,
    sources: [{ name: site.name, url: e.url }],
    hints: site.hints || [],
    test: site.test,
  };
}

/** Cancelled, online and finished events are left out. */
const usable = (events, from) => events.filter((e) => e.title && (!from || (e.endDate || e.date) >= from));

export async function collect(site, ctx, cache = {}) {
  if (!(await allowedByRobots(site.url, ctx.ua))) throw new Error('robots.txt does not allow it');
  const html = await fetchText(site.url, { ua: ctx.ua, timeoutMs: 30000 });
  if (!site.links) return usable(readPage(html, site.url).events, ctx.from).map((e) => toRaw(e, site));
  const items = eventLinks(html, site).map((url) => ({ url }));
  if (!items.length) throw new Error('no event pages found (has the site changed?)');
  const details = await readDetails(items, ctx, cache, readPage, { version: PAGE_VERSION });
  return usable(details.flatMap((d) => d?.events || []), ctx.from).map((e) => toRaw(e, site));
}

/** Fixture: { pages: { url: html } } (event pages) or { list: html }. */
export function parse(data, site, from) {
  const events = data.list ? readPage(data.list, site.url).events : Object.entries(data.pages || {}).flatMap(([url, h]) => readPage(h, url).events);
  return usable(events, from).map((e) => toRaw(e, site));
}
