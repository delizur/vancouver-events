// Venues on Webflow with an event list page and one page per event
// (Hollywood Theatre). The list gives the title, month and day; each event's
// page gives the full date (with the year) and the door / show times, so the
// event pages are read too, and remembered for a few days in
// cache/venue-pages.json so the site isn't asked for every page every night.

import { fetchText, allowedByRobots, sleep } from '../http.mjs';
import { todayLocal, addDays } from '../time.mjs';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const REFRESH_DAYS = 3;
const MAX_PAGES = 80;
const PAGE_VERSION = 2; // bump when parseDetail changes, to read the pages again

const decode = (s) => String(s || '')
  .replace(/&amp;/g, '&').replace(/&#x27;|&#39;|&rsquo;|&lsquo;/g, "'").replace(/&quot;|&ldquo;|&rdquo;/g, '"')
  .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)));
const text = (html) => decode(String(html || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

/** The event list page -> [{ url, title, month, day, tickets }]. */
export function parseList(html, pageUrl) {
  const out = [];
  for (const part of String(html).split(/class="event_item[^"]*"/).slice(1)) {
    const href = part.match(/<a href="(\/events\/[^"]+)"/);
    const mon = part.match(/event7_date-wrapper"><div[^>]*>([A-Za-z]{3})/);
    const day = part.match(/event7_date-wrapper"><div[^>]*>[A-Za-z]{3}[^<]*<\/div><div[^>]*>(\d{1,2})</);
    const title = part.match(/fs-cmsfilter-field="name"[^>]*>([^<]+)</);
    if (!href || !mon || !day || !title) continue;
    const tickets = part.match(/href="(https?:\/\/[^"]+)"[^>]*>\s*Get Tickets/i);
    out.push({
      url: new URL(href[1], pageUrl).href,
      title: decode(title[1]).trim(),
      month: MONTHS.indexOf(mon[1].toLowerCase()) + 1,
      day: Number(day[1]),
      tickets: tickets ? tickets[1] : null,
    });
  }
  return out;
}

/** "5PM", "7:30 pm", "8 p.m." -> "17:00"; anything unclear -> null. */
export function readTime(s) {
  const m = String(s || '').trim().match(/^(\d{1,2})(?::(\d{2}))?\s*([ap])\.?\s*m\.?$/i);
  if (!m) return null;
  let h = Number(m[1]) % 12;
  if (m[3].toLowerCase() === 'p') h += 12;
  const min = Number(m[2] || 0);
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

/** One event page -> { date, start, doors, description } (any may be null). */
export function parseDetail(html) {
  const d = String(html).match(/class="heading-small">\s*[A-Za-z]+,\s+([A-Za-z]+)\s+(\d{1,2}),\s+(\d{4})\s*</);
  let date = null;
  if (d) {
    const m = MONTHS.indexOf(d[1].slice(0, 3).toLowerCase()) + 1;
    if (m) date = `${d[3]}-${String(m).padStart(2, '0')}-${String(d[2]).padStart(2, '0')}`;
  }
  const doors = readTime(text(String(html).match(/>Doors<\/div><div[^>]*>([^<]*)</)?.[1]));
  // The "Show" label is hidden (w-condition-invisible) when there's no show time.
  const show = readTime(text(String(html).match(/class="padding-right padding-tiny">Show<\/div><div[^>]*>([^<]*)</)?.[1]));
  const rt = String(html).match(/class="text-rich-text w-richtext">([\s\S]*?)<\/div>/);
  const description = rt
    ? decode(rt[1].replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|h\d|li)>/gi, '\n').replace(/<[^>]+>/g, '')).replace(/‍/g, '').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n\n').trim()
    : null;
  return {
    date,
    start: show || doors,
    doors,
    description: description || null,
  };
}

/** Month/day from the list -> a date: this year, or next year if that's over a month ago. */
export function guessDate(month, day, today) {
  const y = Number(today.slice(0, 4));
  const d = (yy) => `${yy}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return d(y) >= addDays(today, -31) ? d(y) : d(y + 1);
}

/** List item + event page details -> raw event. */
export function toRaw(item, detail, site, today) {
  const date = detail?.date || guessDate(item.month, item.day, today);
  return {
    sourceId: item.url,
    title: item.title,
    date,
    start: detail?.start || null,
    doors: detail?.doors || null,
    venue: site.name,
    address: site.address || null,
    description: detail?.description || null,
    sources: [{ name: site.name, url: item.url }],
    hints: site.hints || [],
    test: site.test,
  };
}

/**
 * Reads the list, then the event pages (cached for a few days in `cache`, an
 * object this function updates).
 */
export async function collect(site, ctx, cache = {}) {
  if (!(await allowedByRobots(site.url, ctx.ua))) throw new Error('robots.txt does not allow it');
  const items = parseList(await fetchText(site.url, { ua: ctx.ua, timeoutMs: 30000 }), site.url);
  if (!items.length) throw new Error('no events found on the page (has the site changed?)');
  const today = ctx.from || todayLocal();
  const now = Date.now();
  let read = 0;
  const out = [];
  for (const item of items) {
    let hit = cache[item.url];
    const stale = !hit || hit.v !== PAGE_VERSION || now - Date.parse(hit.at) > REFRESH_DAYS * 86400000
      || (hit.date && Number(hit.date.slice(5, 7)) !== item.month);
    if (stale && read < MAX_PAGES && (await allowedByRobots(item.url, ctx.ua))) {
      try {
        hit = { v: PAGE_VERSION, at: new Date(now).toISOString(), ...parseDetail(await fetchText(item.url, { ua: ctx.ua, retries: 1 })) };
        cache[item.url] = hit;
      } catch {
        // keep the older details, if any
      }
      read++;
      await sleep(700);
    }
    out.push(toRaw(item, hit, site, today));
  }
  return out;
}

/** Fixture: { list, pages: { url: html } }. */
export function parse(data, site, today) {
  return parseList(data.list, site.url).map((item) => toRaw(item, data.pages?.[item.url] ? parseDetail(data.pages[item.url]) : null, site, today));
}
