// Venues on Squarespace with a standard events page (Fox Cabaret, The Cobalt,
// Malkin Bowl). Each listed event carries an "add to Google Calendar" link
// with its exact start and end in UTC, which is used for the times; the
// page's own ?format=json / ?format=ical views are off-limits (robots.txt),
// so only the plain page is read.

import { fetchText, allowedByRobots } from '../http.mjs';
import { toLocal } from '../time.mjs';

const decode = (s) => String(s || '')
  .replace(/&amp;/g, '&').replace(/&#x27;|&#39;|&rsquo;|&lsquo;/g, "'").replace(/&quot;|&ldquo;|&rdquo;/g, '"')
  .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)));

const textOf = (html) => decode(String(html || '')
  .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|h\d)>/gi, '\n').replace(/<[^>]+>/g, ''))
  .replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();

/** "20270513T010000Z" -> { date, time } in Vancouver; "20270512" -> { date } (all day). */
function gcalTime(s) {
  if (!s) return null;
  const m = s.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})Z)?$/);
  if (!m) return null;
  if (!m[4]) return { date: `${m[1]}-${m[2]}-${m[3]}`, time: null };
  return toLocal(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`);
}

// Link-only lines ("BUY NOW", "RSVP") say nothing once the link is gone.
const LINK_ONLY = /^(buy now|buy tickets|get tickets|tickets?|rsvp|more info|info|facebook( event)?|link)$/i;
const cleanExcerpt = (html) => textOf(html).split('\n').filter((l) => !LINK_ONLY.test(l.trim())).join('\n').replace(/\n{3,}/g, '\n\n').trim() || null;

/** An events page -> raw events (upcoming only). */
export function parse(html, site) {
  const out = [];
  const pageUrl = site.url;
  for (const part of String(html).split(/<article class="eventlist-event/).slice(1)) {
    if (/^[^>]*eventlist-event--past/.test(part)) continue;
    const link = part.match(/<a href="([^"]+)" class="eventlist-title-link">([\s\S]*?)<\/a>/);
    if (!link) continue;
    const url = new URL(decode(link[1]), pageUrl).href;
    const title = textOf(link[2]);
    const g = part.match(/[?&;]dates=(\w+)\/(\w+)/);
    let start = g ? gcalTime(g[1]) : null;
    let end = g ? gcalTime(g[2]) : null;
    if (!start) {
      // No calendar link: the listed date, no time.
      const d = part.match(/<time class="event-date" datetime="(\d{4}-\d{2}-\d{2})"/);
      if (!d) continue;
      start = { date: d[1], time: null };
      end = null;
    }
    // All-day events: Google's end date is the day after.
    if (end && !end.time) {
      const last = new Date(`${end.date}T12:00:00Z`);
      last.setUTCDate(last.getUTCDate() - 1);
      end = { date: last.toISOString().slice(0, 10), time: null };
    }
    const excerpt = part.match(/<div class="eventlist-excerpt">([\s\S]*?)<\/div>/);
    out.push({
      sourceId: url,
      title,
      date: start.date,
      start: start.time,
      endDate: end && end.date !== start.date ? end.date : null,
      end: end?.time || null,
      venue: site.name,
      address: site.address || null,
      description: excerpt ? cleanExcerpt(excerpt[1]) : null,
      sources: [{ name: site.name, url }],
      hints: site.hints || [],
      test: site.test,
    });
  }
  return out;
}

export async function collect(site, ctx) {
  if (!(await allowedByRobots(site.url, ctx.ua))) throw new Error('robots.txt does not allow it');
  const html = await fetchText(site.url, { ua: ctx.ua, timeoutMs: 30000 });
  if (!/eventlist-event/.test(html)) throw new Error('no event list on the page (has the site changed?)');
  return parse(html, site);
}
