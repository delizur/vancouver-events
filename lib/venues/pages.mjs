// Reading each event's own page, for venues whose list leaves out the time
// (or the year). Pages are remembered in the shared cache (cache/
// venue-pages.json) for a few days, so a venue's site isn't asked for every
// page every night.

import { fetchText, allowedByRobots, sleep } from '../http.mjs';

const REFRESH_DAYS = 3;
const MAX_PAGES = 80; // per venue per run; the rest wait for the next run

/**
 * items: [{ url, ... }]; parse(html) -> details. Returns the details for each
 * item (null when its page couldn't be read yet). `version` invalidates
 * cached details when the parser changes.
 */
export async function readDetails(items, ctx, cache, parse, { version = 1, changed = () => false } = {}) {
  const now = Date.now();
  let read = 0;
  const out = [];
  for (const item of items) {
    let hit = cache[item.url];
    const stale = !hit || hit.v !== version || now - Date.parse(hit.at) > REFRESH_DAYS * 86400000 || changed(item, hit);
    if (stale && read < MAX_PAGES && (await allowedByRobots(item.url, ctx.ua))) {
      try {
        hit = { v: version, at: new Date(now).toISOString(), ...parse(await fetchText(item.url, { ua: ctx.ua, retries: 1 }), item.url) };
        cache[item.url] = hit;
      } catch {
        // keep the older details, if any
      }
      read++;
      await sleep(700);
    }
    out.push(hit && hit.v === version ? hit : null);
  }
  return out;
}

/** "7PM", "7:30 pm", "8 p.m." -> "19:00"; anything unclear -> null. */
export function readTime(s) {
  const m = String(s || '').trim().match(/^(\d{1,2})(?::(\d{2}))?\s*([ap])\.?\s*m\.?$/i);
  if (!m || Number(m[1]) > 12 || Number(m[2] || 0) > 59) return null;
  const h = (Number(m[1]) % 12) + (m[3].toLowerCase() === 'p' ? 12 : 0);
  return `${String(h).padStart(2, '0')}:${m[2] || '00'}`;
}

/** "Show: 8pm", "Showtime 8:30 PM" -> "20:00"; null if none. */
export function showFromText(text) {
  const m = String(text || '').match(/\bshow(?:time|s start)?\s*[:@\-–]?\s*(?:at\s+)?(\d{1,2}(?::\d{2})?\s*[ap]\.?\s*m\.?)/i);
  return m ? readTime(m[1]) : null;
}

const decode = (s) => String(s || '')
  .replace(/&amp;/g, '&').replace(/&#x27;|&#39;|&#8217;|&rsquo;|&lsquo;/g, "'").replace(/&quot;|&#8220;|&#8221;|&ldquo;|&rdquo;/g, '"')
  .replace(/&#8211;|&ndash;/g, '–').replace(/&#8212;|&mdash;/g, '—')
  .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)));

/** HTML -> plain text, keeping paragraphs. */
export function htmlText(html) {
  return decode(String(html || '')
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|h\d)>/gi, '\n').replace(/<[^>]+>/g, ''))
    .replace(/‍/g, '').replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

export const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** "December 3rd, 2026" / "Dec 3 2026" -> "2026-12-03"; null if not a date. */
export function readDate(s) {
  const m = String(s || '').match(/\b([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/);
  if (!m) return null;
  const mon = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1;
  if (!mon || Number(m[2]) > 31) return null;
  return `${m[3]}-${String(mon).padStart(2, '0')}-${String(m[2]).padStart(2, '0')}`;
}
