// Reads schema.org Event data (JSON-LD) from a web page. Many venue and
// ticket sites include it so search engines can show their events. Only
// events with a real startDate are returned; nothing is guessed.

import { toLocal } from './time.mjs';

const EVENT_TYPE = /(?:^|\/)(?:[A-Za-z]*Event|Festival|TheaterEvent|MusicEvent)$/;

/** All JSON-LD blocks on a page, parsed (bad ones skipped). */
export function jsonLdBlocks(html) {
  const out = [];
  const re = /<script[^>]+type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi;
  for (const m of String(html).matchAll(re)) {
    const text = m[1].trim().replace(/^<!\[CDATA\[|\]\]>$/g, '');
    try {
      out.push(JSON.parse(text));
    } catch {
      // Some sites put several objects or stray commas in one block: skip it.
    }
  }
  return out;
}

const isEvent = (o) => {
  const t = o?.['@type'];
  return (Array.isArray(t) ? t : [t]).some((x) => typeof x === 'string' && EVENT_TYPE.test(x));
};

/** Every Event object in the blocks, including inside @graph and ItemList. */
export function findEvents(blocks) {
  const found = [];
  const seen = new Set();
  const walk = (o, depth = 0) => {
    if (!o || typeof o !== 'object' || depth > 6 || seen.has(o)) return;
    seen.add(o);
    if (Array.isArray(o)) {
      for (const x of o) walk(x, depth + 1);
      return;
    }
    if (isEvent(o)) found.push(o);
    for (const k of ['@graph', 'itemListElement', 'item', 'subEvent', 'event', 'events']) if (o[k]) walk(o[k], depth + 1);
  };
  walk(blocks);
  return found;
}

const text = (v) => {
  if (v == null) return null;
  if (typeof v === 'string') return v.trim() || null;
  if (Array.isArray(v)) return text(v[0]);
  if (typeof v === 'object') return text(v.name ?? v['@value']);
  return String(v);
};

/** "2026-12-12T22:00:00-08:00" | "2026-12-12T22:00" | "2026-12-12" -> { date, time|null } in Vancouver. */
export function readDate(v) {
  const s = text(v);
  if (!s) return null;
  const m = s.match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?)?/);
  if (!m) return null;
  if (!m[2]) return { date: m[1], time: null };
  if (m[4]) {
    const iso = `${m[1]}T${m[2]}:${m[3]}:00${m[4] === 'Z' ? 'Z' : m[4].replace(/^([+-]\d{2})(\d{2})$/, '$1:$2')}`;
    return toLocal(iso);
  }
  return { date: m[1], time: `${m[2]}:${m[3]}` }; // no zone given: the time as written on the page
}

function place(loc) {
  const l = Array.isArray(loc) ? loc.find((x) => x && x['@type'] !== 'VirtualLocation') || loc[0] : loc;
  if (!l || typeof l !== 'object') return { venue: text(l), address: null, region: null, city: null, geo: null };
  const a = l.address;
  let address = null;
  let region = null;
  let city = null;
  if (typeof a === 'string') address = a;
  else if (a && typeof a === 'object') {
    address = [a.streetAddress, a.addressLocality].map(text).filter(Boolean).join(', ') || null;
    region = text(a.addressRegion);
    city = text(a.addressLocality);
  }
  const g = l.geo;
  const geo = g && Number.isFinite(Number(g.latitude)) && Number.isFinite(Number(g.longitude))
    ? { lat: Number(g.latitude), lon: Number(g.longitude) } : null;
  return { venue: text(l.name), address, region, city, geo, online: l['@type'] === 'VirtualLocation' };
}

function price(offers) {
  const list = (Array.isArray(offers) ? offers : offers ? [offers] : []).filter((o) => o && typeof o === 'object');
  const nums = [];
  let currency = null;
  for (const o of list) {
    for (const k of ['price', 'lowPrice', 'highPrice']) {
      const n = Number(String(o[k] ?? '').replace(/[^0-9.]/g, ''));
      if (o[k] != null && o[k] !== '' && Number.isFinite(n)) nums.push(n);
    }
    currency ||= text(o.priceCurrency);
  }
  return nums.length ? { min: Math.min(...nums), max: Math.max(...nums), currency: currency || 'CAD' } : null;
}

/** One schema.org Event -> a plain object (or null without a usable start date). */
export function readEvent(o, pageUrl) {
  const s = readDate(o.startDate);
  if (!s) return null;
  const e = readDate(o.endDate);
  const loc = place(o.location);
  const status = text(o.eventStatus) || '';
  let url = text(o.url) || pageUrl;
  try {
    url = new URL(url, pageUrl).href;
  } catch {
    url = pageUrl;
  }
  return {
    title: text(o.name),
    date: s.date,
    start: s.time,
    endDate: e?.date && e.date !== s.date ? e.date : null,
    end: s.time && e?.time ? e.time : null,
    ...loc,
    price: price(o.offers),
    status: /Cancelled/i.test(status) ? 'cancelled' : /Postponed/i.test(status) ? 'postponed' : /Rescheduled/i.test(status) ? 'rescheduled' : null,
    description: text(o.description),
    url,
  };
}

export function eventsFromHtml(html, pageUrl) {
  return findEvents(jsonLdBlocks(html)).map((o) => readEvent(o, pageUrl)).filter((e) => e && e.title);
}
