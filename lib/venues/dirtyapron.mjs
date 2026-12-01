// The Dirty Apron Cooking School: every class on its calendar, from the same
// feed its calendar page loads. Private bookings are left out.

import { fetchJson, allowedByRobots } from '../http.mjs';
import { todayLocal, addDays } from '../time.mjs';
import { htmlText } from './pages.mjs';

export function parse(list, site, from, to) {
  const out = [];
  for (const e of list || []) {
    const m = String(e.start || '').match(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})/);
    if (!m || e.isprivate || /private|corporate|rental|closed|team building/i.test(`${e.title} ${e.classtype}`)) continue;
    if ((from && m[1] < from) || (to && m[1] > to)) continue;
    const end = String(e.end || '').match(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})/);
    out.push({
      sourceId: `dirtyapron|${e.Id}`,
      title: `${htmlText(e.title)} (cooking class)`,
      date: m[1],
      start: m[2],
      end: end && end[1] === m[1] ? end[2] : null,
      venue: site.name,
      address: site.address || null,
      description: htmlText(e.Description) || null,
      price: Number.isFinite(Number(e.price)) && Number(e.price) > 0 ? { min: Number(e.price), max: Number(e.price) } : null,
      sources: [{ name: site.name, url: new URL(e.url || e.slug, site.url).href }],
      hints: site.hints || [],
      type: 'tours', // tours / food & drink
      typeFixed: true,
      test: site.test,
    });
  }
  return out;
}

export async function collect(site, ctx) {
  const from = ctx.from || todayLocal();
  const to = ctx.to || addDays(from, 90);
  const url = `${site.url.replace(/\/$/, '')}/elementAjax/Calendar/EventFeed?Format=json&start=${from}&end=${to}`;
  if (!(await allowedByRobots(url, ctx.ua))) throw new Error('robots.txt does not allow it');
  const list = await fetchJson(url, { ua: ctx.ua, timeoutMs: 40000 });
  if (!Array.isArray(list)) throw new Error('unexpected feed (has the site changed?)');
  return parse(list, site, from, to);
}
