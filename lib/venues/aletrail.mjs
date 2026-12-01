// BC Ale Trail: events at craft breweries (paint nights, workshops, tastings,
// holiday markets, music). Its events page carries every event's exact times,
// place and coordinates. Only breweries near Vancouver are kept.

import { fetchText, allowedByRobots } from '../http.mjs';
import { toLocal, addDays } from '../time.mjs';
import { htmlText } from './pages.mjs';
import { readCost } from './tribe.mjs';

const MAX_DATES = 30; // weekly events list up to two years ahead

const decode = (s) => String(s || '').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

// Not events: gift-card promotions and the like.
const PROMO = /\bgift ?cards?\b|\bpromo(?:tion)?\b|\bmix (?:&|and) match\b|\b\d+% off\b|\bspecials?\b/i;

function km(a, b) {
  const rad = (d) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

export function parse(html, site) {
  const out = [];
  const exclude = (site.exclude || []).map((x) => new RegExp(`\\b${x}\\b`, 'i'));
  const center = site.center || { lat: 49.2827, lon: -123.1207 };
  for (const item of String(html).split('event-item mb-5').slice(1)) {
    const title = htmlText(item.match(/<h2[^>]*>([\s\S]*?)<\/h2>/)?.[1]);
    const path = item.match(/href="(\/event\/[^"#?]+)"/)?.[1];
    if (!title || !path || PROMO.test(title) || exclude.some((re) => re.test(title))) continue;
    let groups;
    try {
      groups = JSON.parse(decode(item.match(/data-event-times="([^"]+)"/)?.[1]));
    } catch {
      continue;
    }
    const cost = htmlText(item.match(/event-cost[^>]*>([\s\S]*?)<\/div>/)?.[1]);
    const url = new URL(path, site.url).href;
    for (const g of groups) {
      const loc = (g.locations || g.location || [])[0];
      if (!loc || !Number.isFinite(loc.lat) || !Number.isFinite(loc.lng)) continue;
      if (km(loc, { lat: center.lat, lng: center.lon }) > (site.radiusKm || 45)) continue;
      const base = {
        title: title.replace(new RegExp(`\\s+(?:at|@)\\s+${loc.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i'), ''),
        venue: htmlText(loc.name),
        address: htmlText(loc.address)?.replace(/,\s*BC$/, '') || null,
        lat: loc.lat,
        lon: loc.lng,
        price: readCost(cost),
        status: g.sold_out ? 'sold out' : null,
        description: [htmlText(item.match(/event-description[^>]*>([\s\S]*?)<\/div>/)?.[1]), 'At a craft brewery (BC Ale Trail).'].filter(Boolean).join('\n\n'),
        sources: [{ name: site.name, url }],
        hints: site.hints || [],
        test: site.test,
      };
      const times = (g.upcoming_times || []).map((t) => ({ s: toLocal(t.start), e: t.end ? toLocal(t.end) : null })).filter((t) => t.s);
      // All day, every day in a row: one run (its first and last day listed).
      const daily = g.all_day && times.length >= 4 && times.every((t, i) => !i || t.s.date === addDays(times[i - 1].s.date, 1));
      if (daily) {
        out.push({ ...base, sourceId: `${url}|run`, date: times[0].s.date, endDate: times.at(-1).s.date });
        continue;
      }
      for (const t of times.slice(0, MAX_DATES)) {
        const timed = !g.all_day;
        out.push({
          ...base,
          sourceId: `${url}|${t.s.date}|${t.s.time}`,
          date: t.s.date,
          start: timed ? t.s.time : null,
          end: timed && t.e ? t.e.time : null,
          endDate: timed && t.e && t.e.date !== t.s.date ? t.e.date : null,
        });
      }
    }
  }
  return out;
}

export async function collect(site, ctx) {
  if (!(await allowedByRobots(site.url, ctx.ua))) throw new Error('robots.txt does not allow it');
  const html = await fetchText(site.url, { ua: ctx.ua, timeoutMs: 40000 });
  if (!html.includes('data-event-times')) throw new Error('no event times on the page (has the site changed?)');
  return parse(html, { ...site, center: ctx.config?.center });
}
