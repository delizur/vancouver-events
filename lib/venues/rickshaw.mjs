// The Rickshaw Theatre (WordPress). The home page lists upcoming shows with
// the date (with year), headliner and support acts; each show's page has the
// door time at the top of its description ("DOORS: 7:00PM"). The page's own
// "Doors: 11:59pm" box is a placeholder and is ignored. Its WordPress data
// feed only holds past shows, so it isn't used.

import { fetchText, allowedByRobots } from '../http.mjs';
import { doorsFromText } from '../event.mjs';
import { readDetails, readDate, showFromText, htmlText } from './pages.mjs';

const PAGE_VERSION = 1;

/** Home page -> [{ url, title, date, support, tickets }]. */
export function parseList(html) {
  const out = [];
  for (const part of String(html).split(/<article class="listing_block/).slice(1)) {
    const link = part.match(/<h2 class="listing_title">\s*<a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    const date = readDate(htmlText(part.match(/<p class="listing_date">([\s\S]*?)<\/p>/)?.[1]).replace(/\s+/g, ' '));
    if (!link || !date) continue;
    out.push({
      url: link[1],
      title: htmlText(link[2]),
      date,
      support: htmlText(part.match(/<p class="listing_presented">([\s\S]*?)<\/p>/)?.[1]) || null,
      tickets: part.match(/class="listing_link" href="([^"]+)"/)?.[1] || null,
    });
  }
  return out;
}

/** A show page -> { date, start, doors, description, price, ages, presenter }. */
export function parseDetail(html) {
  const h = String(html);
  const desc = htmlText(h.match(/<div class="show_description">([\s\S]*?)<\/div>/)?.[1]);
  const doors = doorsFromText(desc);
  const show = showFromText(desc);
  const price = htmlText(h.match(/<div id="ticket_prices">([\s\S]*?)<\/div>\s*<\/div>/)?.[1]).replace(/\s+/g, ' ');
  return {
    date: readDate(htmlText(h.match(/<p class="single_listing_date">([\s\S]*?)<\/p>/)?.[1]).replace(/\s+/g, ' ')),
    start: show || doors,
    doors,
    // The door time is shown with the event's time, so it's not repeated.
    description: desc.replace(/^DOORS:?\s*\d{1,2}(?::\d{2})?\s*[AP]\.?M\.?\s*\n*/i, '').trim() || null,
    price: price || null,
    ages: htmlText(h.match(/<p id="ages">([\s\S]*?)<\/p>/)?.[1]) || null,
    presenter: htmlText(h.match(/<p id="presented_by">([\s\S]*?)<\/p>/)?.[1]) || null,
  };
}

export function toRaw(item, d, site) {
  const lines = [
    d?.presenter,
    item.support ? `With ${item.support}` : null,
    [d?.price, d?.ages].filter(Boolean).join(' · ') || null,
    d?.description,
  ].filter(Boolean);
  return {
    sourceId: item.url,
    title: item.title,
    date: d?.date || item.date,
    start: d?.start || null,
    doors: d?.doors || null,
    venue: site.name,
    address: site.address || null,
    description: lines.join('\n\n') || null,
    sources: [{ name: site.name, url: item.url }],
    hints: site.hints || [],
    test: site.test,
  };
}

export async function collect(site, ctx, cache = {}) {
  if (!(await allowedByRobots(site.url, ctx.ua))) throw new Error('robots.txt does not allow it');
  const items = parseList(await fetchText(site.url, { ua: ctx.ua, timeoutMs: 30000 }));
  if (!items.length) throw new Error('no shows found on the page (has the site changed?)');
  const details = await readDetails(items, ctx, cache, parseDetail, {
    version: PAGE_VERSION,
    changed: (item, hit) => !!hit.date && hit.date !== item.date, // rescheduled
  });
  return items.map((item, k) => toRaw(item, details[k], site));
}

/** Fixture: { list, pages: { url: html } }. */
export function parse(data, site) {
  return parseList(data.list).map((item) => toRaw(item, data.pages?.[item.url] ? parseDetail(data.pages[item.url]) : null, site));
}
