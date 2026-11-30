// The Cinematheque (1131 Howe St). Its calendar page lists every screening
// by day (with the year): time, title and film page. Each film's page gives
// a short description (its "og:description"), read once and cached.

import { fetchText, allowedByRobots } from '../http.mjs';
import { readDetails, readTime, htmlText, MONTHS } from './pages.mjs';

const PAGE_VERSION = 2;

/** The calendar page -> [{ url, title, date, start, tickets }]. */
export function parseCalendar(html) {
  const out = [];
  for (const day of String(html).split(/<li data-dom="/).slice(1)) {
    const mon = MONTHS.indexOf(htmlText(day.match(/<span class="mon">([^<]+)<\/span>/)?.[1]).slice(0, 3).toLowerCase()) + 1;
    const dom = Number(htmlText(day.match(/<span class="dom">([^<]+)<\/span>/)?.[1]));
    const year = htmlText(day.match(/<span class="year">([^<]+)<\/span>/)?.[1]);
    if (!mon || !dom || !/^\d{4}$/.test(year)) continue;
    const date = `${year}-${String(mon).padStart(2, '0')}-${String(dom).padStart(2, '0')}`;
    for (const s of day.split(/<li class="programScreening">/).slice(1)) {
      const title = s.match(/<a href="([^"]+)" class="programTitle">([\s\S]*?)<\/a>/);
      const t = s.match(/<span class="time ([ap]m)">([^<]+)<\/span>/);
      if (!title) continue;
      out.push({
        url: title[1],
        title: htmlText(title[2]),
        date,
        start: t ? readTime(`${t[2].trim()} ${t[1]}`) : null,
        tickets: s.match(/href="([^"]+)" class="cta"/)?.[1]?.replace(/&amp;/g, '&') || null,
      });
    }
  }
  return out;
}

/** A film page -> { description }: "Dir. … · Country Year · 119 min" and its blurb. */
export function parseFilm(html) {
  const h = String(html);
  const field = (cls) => htmlText(h.match(new RegExp(`class="${cls}">([^<]*)`))?.[1]).replace(/\/$/, '').trim();
  const meta = h.match(/<meta (?:property="og:description"|name="description") content="([^"]*)"/i);
  const facts = [
    field('filmDirector') ? `Dir. ${field('filmDirector')}` : null,
    [field('filmCountry'), field('filmYear')].filter(Boolean).join(' ') || null,
    field('filmRuntime') ? `${field('filmRuntime')} min` : null,
  ].filter(Boolean).join(' · ');
  return { description: [facts, meta ? htmlText(meta[1]) : null].filter(Boolean).join('\n\n') || null };
}

export function toRaw(s, detail, site) {
  return {
    sourceId: `${s.url}|${s.date}|${s.start || ''}`,
    title: s.title,
    date: s.date,
    start: s.start,
    venue: site.name,
    address: site.address || null,
    description: detail?.description || null,
    sources: [{ name: site.name, url: s.url }],
    hints: site.hints || ['film'],
    type: 'film', // a cinematheque: every listing is a screening
    typeFixed: true,
    test: site.test,
  };
}

export async function collect(site, ctx, cache = {}) {
  if (!(await allowedByRobots(site.url, ctx.ua))) throw new Error('robots.txt does not allow it');
  const shows = parseCalendar(await fetchText(site.url, { ua: ctx.ua, timeoutMs: 30000 }));
  if (!shows.length) throw new Error('no screenings found (has the site changed?)');
  const films = [...new Map(shows.map((s) => [s.url, { url: s.url }])).values()];
  const details = await readDetails(films, ctx, cache, parseFilm, { version: PAGE_VERSION });
  const byUrl = new Map(films.map((f, k) => [f.url, details[k]]));
  return shows.map((s) => toRaw(s, byUrl.get(s.url), site));
}

/** Fixture: { calendar, pages: { url: html } }. */
export function parse(data, site) {
  return parseCalendar(data.calendar).map((s) => toRaw(s, data.pages?.[s.url] ? parseFilm(data.pages[s.url]) : null, site));
}
