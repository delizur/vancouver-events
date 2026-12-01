// Showpass Discovery API (public, no key). Searched by distance from the
// centre point in config.json.
// Docs: https://dev.showpass.com/api/public-api-introduction
//
// Repeating series ("A Christmas Story", 13 shows) come back from Discovery
// as one listing spanning the first to the last show, marked
// is_recurring_parent. Their individual dates come from the public event
// details endpoint (/api/public/events/<slug>/, field child_events). If those
// can't be read, the series is shown as "Multiple dates - see link".

import { fetchJson, sleep } from '../lib/http.mjs';
import { toLocal, minutes, daysBetween } from '../lib/time.mjs';

export const id = 'showpass';
export const name = 'Showpass';
export const keyName = null;
export const fixture = 'showpass.json';

const BASE = 'https://www.showpass.com/api/public/discovery/';
const DETAILS = 'https://www.showpass.com/api/public/events/';
const MAX_PAGES = 40;
const MAX_DETAILS = 80; // series looked up per run (about 30 in practice)

// Showpass also lists tickets sold by Fever ("Candlelight" concerts and
// similar). Those link out to Fever and give no individual show dates.
const FEVER = /(?:^|\.)(?:fever\.pxf\.io|feverup\.com)$/i;
// Back-to-back timeslots of the same thing on one day ("The Groovy Love
// Raid": ten 20-minute entry slots) are one event, not ten.
const SLOT_GAP_MINUTES = 10;
// "Bloedel Conservatory - December 2026": a month of daily admission tickets.
const MONTH_PRODUCT = /\s[-–]\s(?:january|february|march|april|may|june|july|august|september|october|november|december)\s20\d\d\s*$/i;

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

  // Look up the individual dates of each repeating series.
  const details = {};
  const parents = new Map();
  for (const e of pages.flatMap((p) => p?.results || [])) {
    if (e.is_recurring_parent && e.child_count > 0 && e.slug && (!e.type || e.type === 'event')) parents.set(e.item_id, e);
  }
  for (const e of [...parents.values()].slice(0, MAX_DETAILS)) {
    try {
      const d = await fetchJson(`${DETAILS}${encodeURIComponent(e.slug)}/`, { ua: ctx.ua, retries: 1 });
      details[e.item_id] = { child_events: d.child_events || [] };
    } catch {
      // Left out: this series is shown as "Multiple dates - see link".
    }
    await sleep(700);
  }
  return parse({ pages, details }, ctx);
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

// Ticket sites Showpass listings sometimes send you to.
const SITE_NAMES = [
  [/(?:^|\.)eventbrite\./, 'Eventbrite'], [/(?:^|\.)feverup\.com$/, 'Fever'], [/(?:^|\.)ticketmaster\./, 'Ticketmaster'],
  [/(?:^|\.)universe\.com$/, 'Universe'], [/(?:^|\.)tixr\.com$/, 'Tixr'], [/(?:^|\.)dice\.fm$/, 'DICE'],
  [/(?:^|\.)admitone\.com$/, 'AdmitONE'], [/(?:^|\.)ticketweb\./, 'TicketWeb'],
];

/** The name to show for a link: "Showpass", or the outside site it goes to. */
export function linkName(url) {
  const h = host(url);
  if (!h || /(?:^|\.)showpass\.com$/i.test(h)) return name;
  return SITE_NAMES.find(([re]) => re.test(h))?.[1] || h.replace(/^www\./, '');
}

function host(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

/** 'postponed', null (on sale), or undefined (skip: cancelled, draft, membership group...). */
function statusOf(s) {
  if (!s) return null;
  if (/cancel/i.test(s)) return undefined;
  if (/postpone/i.test(s)) return 'postponed';
  if (/active/i.test(s)) return null;
  return undefined;
}

/**
 * The individual dates of a series, from its child events. Returns null when
 * there are none that are real single shows (a child that is itself a
 * months-long booking window doesn't count).
 */
export function occurrences(children) {
  const shows = [];
  for (const c of children || []) {
    if (!c?.starts_on || c.date_time_to_be_determined) continue;
    const s = toLocal(c.starts_on);
    const en = c.ends_on ? toLocal(c.ends_on) : null;
    if (!s) continue;
    const hours = en ? (new Date(c.ends_on) - new Date(c.starts_on)) / 3.6e6 : 0;
    if (hours > 24) continue;
    const timeKnown = !c.time_to_be_determined;
    shows.push({
      id: c.id,
      slug: c.slug,
      soldOut: !!(c.sold_out || c.inventory_sold_out),
      date: s.date,
      start: timeKnown ? s.time : null,
      endDate: en && en.date !== s.date ? en.date : null,
      end: timeKnown && en ? en.time : null,
    });
  }
  if (!shows.length) return null;
  shows.sort((a, b) => a.date.localeCompare(b.date) || (a.start || '').localeCompare(b.start || ''));

  // Join back-to-back timeslots on the same day.
  const out = [];
  for (const sh of shows) {
    const prev = out[out.length - 1];
    const joinable = prev && prev.date === sh.date && !prev.endDate && !sh.endDate && prev.end && sh.start
      && minutes(sh.start) >= minutes(prev.start) && minutes(sh.start) - minutes(prev.end) <= SLOT_GAP_MINUTES;
    if (joinable) {
      if (sh.end && minutes(sh.end) > minutes(prev.end)) prev.end = sh.end;
      prev.slots = (prev.slots || 1) + 1;
      prev.soldOut = prev.soldOut && sh.soldOut;
    } else {
      out.push({ ...sh });
    }
  }
  return out;
}

/**
 * data: { pages, details } where pages is one Discovery response or an array
 * of them, and details maps a series' item_id to { child_events }. A bare
 * page or array of pages also works (then series have no individual dates).
 */
export function parse(data, ctx = {}) {
  const pages = data?.pages ?? data;
  const details = data?.pages ? data.details || {} : {};
  const seen = new Set();
  const out = [];
  const skipped = {};
  const skip = (why) => { skipped[why] = (skipped[why] || 0) + 1; };

  for (const page of Array.isArray(pages) ? pages : [pages]) {
    for (const e of page?.results || []) {
      const key = e.uuid || e.slug || e.item_id;
      if (seen.has(key)) continue;
      seen.add(key);
      if (e.type && e.type !== 'event') { skip(e.type); continue; } // "membership"
      const status = statusOf(e.status);
      if (status === undefined) { skip('not on sale'); continue; }
      if (!e.starts_on || e.date_time_to_be_determined) { skip('no date'); continue; }
      // "VanDusen Botanical Garden - December 2026": a month of daily garden
      // admission tickets, not an event.
      if (/(?:^|-)admission(?:-|$)/i.test(e.slug || '') || MONTH_PRODUCT.test(e.name || '')) { skip('admission'); continue; }

      const s = toLocal(e.starts_on);
      const en = e.ends_on ? toLocal(e.ends_on) : null;
      if (!s) continue;
      const timeKnown = !e.time_to_be_determined;

      const prices = (e.sub_items || [])
        .filter((x) => x && x.price != null && x.price !== '')
        .map((x) => Number(x.price))
        .filter((n) => Number.isFinite(n));
      const loc = e.location || {};
      const url = e.frontend_details_url || e.external_link || (e.slug ? `https://www.showpass.com/${e.slug}/` : null);
      const linksOut = !!e.external_link || !/(?:^|\.)showpass\.com$/i.test(host(url));
      const fever = FEVER.test(host(url));
      const image = [e.image_banner, e.image, e.thumbnail].find((x) => typeof x === 'string' && x.startsWith('http')) || null;

      // A Vancouver event set up in another time zone (e.g. Toronto) may show
      // the wrong time: say so instead of guessing which one is right.
      let timeNote = null;
      if (timeKnown && e.timezone && !/^(?:America\/Vancouver|Canada\/Pacific|US\/Pacific|America\/Los_Angeles)$/i.test(e.timezone)) {
        try {
          const there = toLocal(e.starts_on, e.timezone);
          if (there && there.time !== s.time) {
            timeNote = `Showpass lists this in ${e.timezone.replace(/^.*\//, '').replace(/_/g, ' ')} time, so the time may be off. Check the link.`;
          }
        } catch {
          // unknown zone name: no note
        }
      }

      const common = {
        timeNote,
        title: e.name,
        venue: loc.name || e.venue?.name || null,
        address: [loc.street_name, loc.city].filter(Boolean).join(', ') || null,
        ...position(loc),
        price: prices.length ? { min: Math.min(...prices), max: Math.max(...prices), currency: e.venue?.currency || 'CAD' } : null,
        description: e.description_without_html || e.description || null,
        image,
        hints: [...(e.categories || []), ...(e.tags || []).map((t) => `tag:${t}`)],
        test: ctx.test || undefined,
      };
      const whole = {
        ...common,
        // Not uuid: Showpass gives a listing a new one on every request, and
        // the event's id (your likes) would change with it.
        sourceId: e.item_id ? String(e.item_id) : url || e.uuid,
        date: s.date,
        start: timeKnown ? s.time : null,
        endDate: en?.date || null,
        end: timeKnown ? en?.time || null : null,
        status,
        sources: url ? [{ name: linkName(url), url }] : [],
      };
      const spansDays = en && daysBetween(s.date, en.date) >= 1;

      if (e.is_recurring_parent && e.child_count > 0) {
        const shows = occurrences(details[e.item_id]?.child_events);
        if (shows) {
          for (const sh of shows) {
            // A show's own page, unless the series is sold elsewhere (then
            // every date links to the same outside page).
            const showUrl = linksOut || !sh.slug ? url : `https://www.showpass.com/${sh.slug}/`;
            out.push({
              ...common,
              sourceId: String(sh.id),
              date: sh.date,
              start: sh.start,
              endDate: sh.endDate,
              end: sh.end,
              status: sh.soldOut ? 'sold out' : status,
              sources: showUrl ? [{ name: linkName(showUrl), url: showUrl }] : [],
            });
          }
          continue;
        }
        // No individual dates: one listing, flagged as a series when it
        // spans several days.
        out.push({ ...whole, series: spansDays ? true : undefined });
        continue;
      }

      out.push({ ...whole, series: fever && spansDays ? true : undefined });
    }
  }
  Object.defineProperty(out, 'skipped', { value: skipped, enumerable: false });
  return out;
}
