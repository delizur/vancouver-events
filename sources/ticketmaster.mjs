// Ticketmaster Discovery API (official, free key: 5,000 calls/day).
// Also includes events sold through TicketWeb and Universe.
// Docs: https://developer.ticketmaster.com/products-and-docs/apis/discovery-api/v2/

import { fetchJson, sleep } from '../lib/http.mjs';
import { toLocal, zonedToDate, addDays } from '../lib/time.mjs';

export const id = 'ticketmaster';
export const name = 'Ticketmaster';
export const keyName = 'TICKETMASTER_API_KEY';
export const fixture = 'ticketmaster-events.TEST.json';

const BASE = 'https://app.ticketmaster.com/discovery/v2/events.json';
const PAGE_SIZE = 200; // the API stops paging after 1,000 results per search,
const CHUNK_DAYS = 10; // so the date range is searched in 10-day slices.

const iso = (d) => d.toISOString().replace(/\.\d{3}Z$/, 'Z');

export async function collect(ctx) {
  const key = ctx.env[keyName];
  const pages = [];
  for (let from = ctx.from; from <= ctx.to; from = addDays(from, CHUNK_DAYS)) {
    const to = addDays(from, CHUNK_DAYS) > ctx.to ? addDays(ctx.to, 1) : addDays(from, CHUNK_DAYS);
    for (let page = 0; page * PAGE_SIZE < 1000; page++) {
      const params = new URLSearchParams({
        apikey: key,
        latlong: `${ctx.config.center.lat},${ctx.config.center.lon}`,
        radius: String(ctx.config.radiusKm),
        unit: 'km',
        startDateTime: iso(zonedToDate(from, '00:00')),
        endDateTime: iso(zonedToDate(to, '00:00')),
        size: String(PAGE_SIZE),
        page: String(page),
        sort: 'date,asc',
        locale: '*',
      });
      const data = await fetchJson(`${BASE}?${params}`, { ua: ctx.ua });
      pages.push(data);
      const total = data.page?.totalPages ?? 0;
      await sleep(300); // stay well under 5 requests/second
      if (page + 1 >= total) break;
    }
  }
  return parse(pages, ctx);
}

/** pages: one Discovery API response, or an array of them. */
export function parse(pages, ctx = {}) {
  const list = (Array.isArray(pages) ? pages : [pages]).flatMap((p) => p?._embedded?.events || []);
  const out = [];
  for (const e of list) {
    const d = e.dates || {};
    const s = d.start || {};
    const statusCode = d.status?.code || '';
    if (statusCode === 'cancelled') continue;
    if (s.dateTBD || s.dateTBA || !s.localDate) continue; // no date published yet

    let date = s.localDate;
    let start = null;
    const hasTime = !s.timeTBA && !s.noSpecificTime && (s.dateTime || s.localTime);
    if (hasTime) {
      if (s.dateTime) ({ date, time: start } = toLocal(s.dateTime));
      else start = s.localTime.slice(0, 5);
    }

    let endDate = null;
    let end = null;
    const en = d.end;
    if (en && !en.noSpecificTime) {
      if (en.dateTime) ({ date: endDate, time: end } = toLocal(en.dateTime));
      else if (en.localDate) {
        endDate = en.localDate;
        end = en.localTime ? en.localTime.slice(0, 5) : null;
      }
      if (en.approximate) end = null; // an approximate end isn't a published time
    }

    const v = e._embedded?.venues?.[0] || {};
    const address = [v.address?.line1, v.city?.name].filter(Boolean).join(', ') || null;

    let price = null;
    if (Array.isArray(e.priceRanges) && e.priceRanges.length) {
      const mins = e.priceRanges.map((p) => p.min).filter(Number.isFinite);
      const maxs = e.priceRanges.map((p) => p.max).filter(Number.isFinite);
      price = {
        min: mins.length ? Math.min(...mins) : null,
        max: maxs.length ? Math.max(...maxs) : null,
        currency: e.priceRanges[0].currency || 'CAD',
      };
    }

    const hints = [];
    for (const c of e.classifications || []) {
      for (const k of ['segment', 'genre', 'subGenre', 'type', 'subType']) {
        const n = c[k]?.name;
        if (n && n !== 'Undefined' && n !== 'Other') hints.push(`${k}:${n}`.toLowerCase());
      }
    }

    const image = (e.images || [])
      .filter((i) => i.ratio === '16_9' && i.width >= 500 && i.width <= 1200)
      .sort((a, b) => a.width - b.width)[0]?.url || null;

    out.push({
      sourceId: e.id,
      title: e.name,
      date,
      start,
      endDate,
      end,
      venue: v.name || null,
      address,
      lat: v.location ? Number(v.location.latitude) : undefined,
      lon: v.location ? Number(v.location.longitude) : undefined,
      price,
      status: ['postponed', 'rescheduled'].includes(statusCode) ? statusCode : null,
      description: e.description || null,
      image,
      hints,
      sources: [{ name, url: e.url }],
      test: ctx.test || undefined,
    });
  }
  return out;
}
