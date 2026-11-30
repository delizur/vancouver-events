// Vancouver Civic Theatres: the Orpheum, Queen Elizabeth Theatre, Vancouver
// Playhouse, the ANNEX and the plaza (šxʷƛ̓exən Xwtl’a7shn). Their events
// page loads one public list of every event (past ones too) with dates but
// no times; each event's own page has "Start time" / "Doors Open", or for a
// run, every performance ("Nov 28, Sat 2:00pm"). Pages are cached.

import { fetchJson, allowedByRobots } from '../http.mjs';
import { todayLocal, addDays } from '../time.mjs';
import { readDetails, readTime, htmlText, MONTHS } from './pages.mjs';

const PAGE_VERSION = 1;

const ADDRESSES = {
  orpheum: '601 Smithe St, Vancouver',
  'queen elizabeth theatre': '630 Hamilton St, Vancouver',
  'vancouver playhouse': '600 Hamilton St, Vancouver',
  annex: '823 Seymour St, Vancouver',
};
const PLAZA = 'šxʷƛ̓exən Xwtl’a7shn';

const listUrl = (site) => `${site.url.replace(/\/$/, '')}/umbraco/api/eventsListing/GetAllEvents/`;

/** "7:30<small>pm</small>" -> "19:30". */
const calloutTime = (html) => readTime(htmlText(html).replace(/\s+/g, ''));

/** An event page -> { start, doors, performances: [{ month, day, time }] }. */
export function parseDetail(html) {
  const h = String(html);
  const callout = (label) => {
    const m = h.match(new RegExp(`>${label}</span>\\s*<span class="callout__time">([\\s\\S]*?)</span>`, 'i'));
    return m ? calloutTime(m[1]) : null;
  };
  const performances = [];
  const block = h.match(/Performance Dates<\/h4>([\s\S]*?)<\/div>/i);
  if (block) {
    for (const m of block[1].matchAll(/<small>\s*([A-Za-z]{3})\w*\s+(\d{1,2}),\s*\w+\s+(\d{1,2}(?::\d{2})?\s*[ap]\.?m)\s*<\/small>/gi)) {
      const month = MONTHS.indexOf(m[1].toLowerCase()) + 1;
      if (month) performances.push({ month, day: Number(m[2]), time: readTime(m[3]) });
    }
  }
  return { start: callout('Start time'), doors: callout('Doors Open'), performances };
}

/** A month/day inside the event's date range -> "YYYY-MM-DD". */
function inRange(month, day, from, to) {
  const mmdd = `${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++) {
    const d = `${y}-${mmdd}`;
    if (d >= from && d <= to) return d;
  }
  return null;
}

export function toRaw(item, detail, site) {
  const venue = item.venue === PLAZA ? `${PLAZA} (Queen Elizabeth Plaza)` : item.venue;
  const address = item.venue === PLAZA ? '650 Hamilton St, Vancouver' : ADDRESSES[String(item.venue || '').toLowerCase()] || null;
  const url = new URL(item.details_url, site.url).href;
  const base = {
    title: htmlText(item.title),
    venue,
    address,
    description: htmlText(item.description) || null,
    sources: [{ name: site.name, url }],
    hints: [...(item.type || []), ...(site.hints || [])],
    test: site.test,
  };
  const end = item.endDate || item.startDate;
  // A run with its performances listed: one event per performance.
  if (detail?.performances?.length) {
    return detail.performances
      .map((p) => ({ ...base, sourceId: `${url}|${p.month}-${p.day}|${p.time || ''}`, date: inRange(p.month, p.day, item.startDate, end), start: p.time }))
      .filter((r) => r.date);
  }
  if (end !== item.startDate) {
    // Several dates, not listed one by one: "Multiple dates – see link".
    return [{ ...base, sourceId: url, date: item.startDate, endDate: end, series: true }];
  }
  return [{ ...base, sourceId: url, date: item.startDate, start: detail?.start || null, doors: detail?.doors || null }];
}

export async function collect(site, ctx, cache = {}) {
  const url = listUrl(site);
  if (!(await allowedByRobots(url, ctx.ua))) throw new Error('robots.txt does not allow it');
  const all = await fetchJson(url, { ua: ctx.ua, timeoutMs: 60000 });
  if (!Array.isArray(all)) throw new Error('unexpected event list (has the site changed?)');
  const from = ctx.from || todayLocal();
  const to = ctx.to || addDays(from, 90);
  const items = all
    .filter((e) => e?.title && e.details_url && /^\d{4}-\d{2}-\d{2}$/.test(e.startDate || ''))
    .filter((e) => (e.endDate || e.startDate) >= from && e.startDate <= to)
    .map((e) => ({ ...e, url: new URL(e.details_url, site.url).href }));
  const details = await readDetails(items, ctx, cache, parseDetail, { version: PAGE_VERSION });
  return items.flatMap((item, k) => toRaw(item, details[k], site));
}

/** Fixture: { events, pages: { url: html } }. */
export function parse(data, site) {
  return (data.events || []).flatMap((item) => {
    const page = data.pages?.[new URL(item.details_url, site.url).href];
    return toRaw(item, page ? parseDetail(page) : null, site);
  });
}
