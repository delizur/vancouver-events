// Showpass Discovery API (public, no key). Searched by distance from the
// centre point in config.json.
// Docs: https://dev.showpass.com/api/public-api-introduction

import { fetchJson, sleep } from '../lib/http.mjs';
import { toLocal } from '../lib/time.mjs';

export const id = 'showpass';
export const name = 'Showpass';
export const keyName = null;
export const fixture = 'showpass-discovery.json';

const BASE = 'https://www.showpass.com/api/public/discovery/';
const MAX_PAGES = 40;

export async function collect(ctx) {
  const loc = `${ctx.config.center.lat},${ctx.config.center.lon},${ctx.config.radiusKm}`;
  const searches = [
    // Everything starting in the window...
    { point_location: loc, starts_on__gte: ctx.from, starts_on__lte: ctx.to },
    // ...plus things that started earlier and are still running.
    { point_location: loc, starts_on__lt: ctx.from, ends_on__gte: ctx.from },
  ];
  const pages = [];
  for (const q of searches) {
    let url = `${BASE}?${new URLSearchParams({ ...q, page_size: '50' })}`;
    for (let i = 0; url && i < MAX_PAGES; i++) {
      const data = await fetchJson(url, { ua: ctx.ua });
      pages.push(data);
      url = data.next || null;
      await sleep(700);
    }
  }
  return parse(pages, ctx);
}

function position(loc) {
  const p = loc?.position;
  if (!p) return {};
  if (typeof p === 'string') {
    const [lat, lon] = p.split(',').map(Number);
    return Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : {};
  }
  const lat = Number(p.lat ?? p.latitude);
  const lon = Number(p.lng ?? p.lon ?? p.longitude);
  return Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : {};
}

/** pages: one Discovery response, or an array of them. */
export function parse(pages, ctx = {}) {
  const seen = new Set();
  const out = [];
  for (const page of Array.isArray(pages) ? pages : [pages]) {
    for (const e of page?.results || []) {
      const key = e.uuid || e.slug || e.item_id;
      if (seen.has(key)) continue;
      seen.add(key);
      if (e.status && !/active/i.test(e.status)) continue; // cancelled, draft, etc.
      if (!e.starts_on) continue;

      const s = toLocal(e.starts_on);
      const en = e.ends_on ? toLocal(e.ends_on) : null;
      if (!s) continue;

      const prices = (e.sub_items || [])
        .filter((x) => x && x.price != null && x.price !== '')
        .map((x) => Number(x.price))
        .filter((n) => Number.isFinite(n));
      const loc = e.location || {};
      const url = e.frontend_details_url || e.external_link || (e.slug ? `https://www.showpass.com/${e.slug}/` : null);
      const image = [e.image_banner, e.image, e.thumbnail].find((x) => typeof x === 'string' && x.startsWith('http')) || null;

      out.push({
        sourceId: e.uuid || String(e.item_id),
        title: e.name,
        date: s.date,
        start: s.time,
        endDate: en?.date || null,
        end: en?.time || null,
        venue: loc.name || e.venue?.name || null,
        address: [loc.street_name, loc.city].filter(Boolean).join(', ') || null,
        ...position(loc),
        price: prices.length ? { min: Math.min(...prices), max: Math.max(...prices), currency: e.venue?.currency || 'CAD' } : null,
        description: e.description || null,
        image,
        hints: [...(e.categories || []), ...(e.tags || []).map((t) => `tag:${t}`)],
        sources: url ? [{ name, url }] : [],
        test: ctx.test || undefined,
      });
    }
  }
  return out;
}
