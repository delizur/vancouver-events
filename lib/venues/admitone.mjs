// Venues whose websites list shows from AdmitONE, their ticket seller
// (Vogue Theatre, Biltmore Cabaret). The venue sites load their list from
// AdmitONE's public embed feed, one venue at a time; we read the same list.
// The start time (`sort_date`) matches the event's own page; the feed's
// "doors" and "price_range" fields are placeholders, so they're not used.

import { fetchJson, allowedByRobots } from '../http.mjs';
import { toLocal } from '../time.mjs';

const FEED = 'https://gateway.admitone.com/embed/live-events?venueId=';

export function feedUrl(site) {
  return FEED + encodeURIComponent(site.venueId);
}

export async function collect(site, ctx) {
  const url = feedUrl(site);
  if (!(await allowedByRobots(url, ctx.ua))) throw new Error('robots.txt does not allow it');
  return parse(await fetchJson(url, { ua: ctx.ua, timeoutMs: 30000 }), site);
}

/** AdmitONE feed JSON -> raw events for one venue. */
export function parse(json, site) {
  const out = [];
  for (const e of json?.events || []) {
    if (!e?.title || !e.url || e.cancelled) continue;
    const when = toLocal(e.sort_date);
    if (!when) continue;
    const lines = [];
    const by = String(e.promoter_presents || '').trim();
    if (by) lines.push(/\bpresents?$/i.test(by) ? by : `${by} present${/,|&| and /.test(by) ? '' : 's'}`);
    if (e.age_limit) lines.push(e.age_limit);
    if (e.sold_out) lines.push('Sold out');
    out.push({
      sourceId: e.url,
      title: e.title,
      date: when.date,
      start: when.time,
      venue: site.name,
      address: site.address || null,
      description: lines.join('\n') || null,
      image: e.event_image || null,
      sources: [{ name: site.name, url: e.url }],
      hints: [...(site.hints || []), e.artist ? 'concert' : null].filter(Boolean),
      test: site.test,
    });
  }
  return out;
}
