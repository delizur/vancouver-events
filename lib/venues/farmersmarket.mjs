// Vancouver Farmers Markets: each market's page states its day, hours, season
// and closures ("Saturdays 10am -2pm", "Nov 7, 2026 - Mar 27, 2027",
// "Closures on Dec 26 & Jan 2"). One event per market day.

import { fetchText, allowedByRobots } from '../http.mjs';
import { addDays, todayLocal, weekday } from '../time.mjs';
import { readDetails, readDate, readTime, htmlText, MONTHS } from './pages.mjs';

const PAGE_VERSION = 2;
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

/** Market pages linked from the site ("/markets/riley-park-winter/"). */
export function marketLinks(html, site) {
  return [...new Set([...String(html).matchAll(/href="([^"#?]*\/markets\/[a-z0-9-]+\/?)"/g)].map((m) => new URL(m[1], site.url).href))];
}

/** A market's page -> { name, day, start, end, from, to, closed: ["12-26"], address } (null if unclear). */
export function parseMarket(html) {
  const lines = htmlText(String(html).replace(/<(nav|header)[\s\S]*?<\/\1>/g, '')).split('\n').map((s) => s.trim()).filter(Boolean);
  const i = lines.findIndex((s) => /^(sun|mon|tues|wednes|thurs|fri|satur)days?\b.*\d\s*[ap]m\b/i.test(s));
  if (i < 0) return { market: null };
  const when = lines[i].match(/^(\w+?)s?\s+(\d{1,2}(?::\d{2})?)\s*([ap]m)?\s*[-–—to]+\s*(\d{1,2}(?::\d{2})?)\s*([ap]m)/i);
  const season = lines.slice(i + 1, i + 4).map((s) => s.split(/\s+[-–—]\s+/)).find((p) => p.length === 2 && readDate(p[0]) && readDate(p[1]));
  const day = when ? DAYS.indexOf(when[1].toLowerCase()) : -1;
  if (!when || day < 0 || !season) return { market: null };
  const closures = lines.join(' ').match(/\bclosures? on\b(.{0,120})/i)?.[1] || '';
  const closed = [...closures.replace(/from\s+\d.*$/i, '').matchAll(/([A-Z][a-z]{2})[a-z]*\.?\s+(\d{1,2})/g)]
    .map((m) => `${String(MONTHS.indexOf(m[1].toLowerCase()) + 1).padStart(2, '0')}-${m[2].padStart(2, '0')}`);
  const seasonAt = lines.findIndex((s) => readDate(s.split(/\s+[-–—]\s+/)[0]) && /[-–—]/.test(s));
  const place = lines[seasonAt + 1] || '';
  return {
    market: {
      name: (lines[i - 1] || '').replace(/\s*\(?winter\)?\s*$/i, '').trim(),
      day,
      start: readTime(`${when[2]}${when[3] || when[5]}`),
      end: readTime(`${when[4]}${when[5]}`),
      from: readDate(season[0]),
      to: readDate(season[1]),
      closed,
      address: /^directions$/i.test(place) ? null : place,
    },
  };
}

export function toRaw(m, url, site, from, to) {
  const out = [];
  if (!m) return out;
  let d = m.from > from ? m.from : from;
  const last = m.to < to ? m.to : to;
  while (d <= last && weekday(d) !== m.day) d = addDays(d, 1);
  for (; d <= last; d = addDays(d, 7)) {
    if (m.closed.includes(d.slice(5))) continue;
    out.push({
      sourceId: `${url}|${d}`,
      title: `${m.name} Farmers Market`,
      date: d,
      start: m.start,
      end: m.end,
      venue: `${m.name} Farmers Market`,
      address: m.address ? `${m.address}, Vancouver` : null,
      price: { min: 0, max: 0 },
      description: 'Farms, producers, food and coffee trucks (Vancouver Farmers Markets). Free entry.',
      sources: [{ name: site.name, url }],
      type: 'market',
      typeFixed: true,
      test: site.test,
    });
  }
  return out;
}

export async function collect(site, ctx, cache = {}) {
  if (!(await allowedByRobots(site.url, ctx.ua))) throw new Error('robots.txt does not allow it');
  const items = marketLinks(await fetchText(site.url, { ua: ctx.ua, timeoutMs: 30000 }), site).map((url) => ({ url }));
  if (!items.length) throw new Error('no market pages found (has the site changed?)');
  const details = await readDetails(items, ctx, cache, parseMarket, { version: PAGE_VERSION });
  const from = ctx.from || todayLocal();
  return items.flatMap((it, k) => toRaw(details[k]?.market, it.url, site, from, ctx.to || addDays(from, 90)));
}

/** Fixture: { pages: { url: html } }. */
export function parse(data, site, from, to) {
  return Object.entries(data.pages || {}).flatMap(([url, h]) => toRaw(parseMarket(h).market, url, site, from, to || addDays(from, 90)));
}
