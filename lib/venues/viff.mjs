// VIFF (Vancouver International Film Festival and the year-round VIFF
// Centre). The "What's On" pages list each film with every showing: time,
// "Mon Nov 30" and the screen. Dates have no year, but the weekday settles
// it. The list runs over several pages (?/page/2/ …).

import { fetchText, allowedByRobots, sleep } from '../http.mjs';
import { todayLocal, weekday, addDays } from '../time.mjs';
import { readTime, htmlText, MONTHS } from './pages.mjs';

const MAX_PAGES = 12;
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const VIFF_CENTRE = '1181 Seymour St, Vancouver';

/** "Mon Nov 30" near `today` -> "2026-11-30" (the year whose date falls on that weekday). */
export function viffDate(text, today) {
  const m = String(text || '').match(/\b([A-Za-z]{3})\w*\s+([A-Za-z]{3})\w*\s+(\d{1,2})\b/);
  if (!m) return null;
  const dow = DAYS.indexOf(m[1].toLowerCase());
  const month = MONTHS.indexOf(m[2].toLowerCase()) + 1;
  if (dow < 0 || !month) return null;
  const y = Number(today.slice(0, 4));
  for (const year of [y, y + 1, y - 1]) {
    const d = `${year}-${String(month).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}`;
    if (weekday(d) === dow && d >= addDays(today, -31)) return d;
  }
  return null;
}

/** One "What's On" page -> raw events (one per showing). */
export function parsePage(html, site, today) {
  const out = [];
  for (const card of String(html).split(/<h3 class="c-event-card__title">/).slice(1)) {
    const link = card.match(/<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    if (!link) continue;
    const title = htmlText(link[2]);
    const sub = htmlText(card.match(/class="c-event-card__subtitle">([\s\S]*?)<\/div>/)?.[1]);
    const mins = htmlText(card.match(/class="c-event-card__duration">([\s\S]*?)<\/div>/)?.[1]).match(/(\d+)\s*min/)?.[1];
    const series = [...card.matchAll(/c-event-card__seasons">([\s\S]*?)<\/div>/g)].map((m) => htmlText(m[1])).join(', ');
    const excerpt = htmlText(card.match(/class="c-event-card__excerpt">([\s\S]*?)<\/p>/)?.[1]);
    const description = [[sub, mins ? `${mins} min` : null].filter(Boolean).join(' · '), series ? `Series: ${series}` : null, excerpt]
      .filter(Boolean).join('\n\n') || null;
    for (const inst of card.split(/class="c-event-instance"/).slice(1)) {
      const date = viffDate(htmlText(inst.match(/class="c-event-instance__date">([\s\S]*?)<\/div>/)?.[1]), today);
      if (!date) continue;
      const start = readTime(htmlText(inst.match(/class="c-event-instance__time">([\s\S]*?)<\/div>/)?.[1]));
      const screen = htmlText(inst.match(/class="c-event-instance__venue">([\s\S]*?)<\/span>/)?.[1]) || null;
      const book = inst.match(/href="([^"]+\/book\/[^"]+)"/)?.[1];
      out.push({
        sourceId: book || `${link[1]}|${date}|${start || ''}`,
        title,
        date,
        start,
        end: start && mins ? addMinutes(start, Number(mins)) : null,
        venue: screen,
        address: /VIFF Centre/i.test(screen || '') ? VIFF_CENTRE : null,
        description,
        sources: [{ name: site.name, url: link[1] }],
        hints: site.hints || ['film'],
        test: site.test,
      });
    }
  }
  return out;
}

function addMinutes(time, mins) {
  const [h, m] = time.split(':').map(Number);
  const t = h * 60 + m + mins;
  if (t >= 24 * 60) return null; // past midnight: leave the end out
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

const pageUrl = (site, n) => (n === 1 ? site.url : `${site.url.replace(/\/$/, '')}/page/${n}/`);

export async function collect(site, ctx) {
  const today = ctx.from || todayLocal();
  const out = [];
  for (let n = 1; n <= MAX_PAGES; n++) {
    const url = pageUrl(site, n);
    if (!(await allowedByRobots(url, ctx.ua))) break;
    let html;
    try {
      html = await fetchText(url, { ua: ctx.ua, timeoutMs: 30000, retries: 1 });
    } catch (err) {
      if (n > 1 && err.status === 404) break; // past the last page
      throw err;
    }
    const events = parsePage(html, site, today);
    if (!events.length && !/c-event-card__title/.test(html)) break;
    out.push(...events);
    if (!html.includes(`/page/${n + 1}/`)) break;
    await sleep(700);
  }
  if (!out.length) throw new Error('no showings found (has the site changed?)');
  return out;
}

/** Fixture: { pages: [html, ...] }. */
export function parse(data, site, today) {
  return (data.pages || []).flatMap((h) => parsePage(h, site, today));
}
