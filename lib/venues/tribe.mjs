// Sites on WordPress with "The Events Calendar", which publishes its events
// as a data feed (Roundhouse, Evergreen Cultural Centre, Granville Island,
// Rogers Arena, the PNE).

import { fetchJson, allowedByRobots, sleep } from '../http.mjs';
import { todayLocal, addDays } from '../time.mjs';
import { htmlText, readTime, MONTHS } from './pages.mjs';

const MAX_PAGES = 8;

// categories: only events in this calendar category (Cycling BC's region "vancouver-coast-mountains").
const feedUrl = (site, from, to) => `${site.url.replace(/\/$/, '')}/wp-json/tribe/events/v1/events?per_page=50&start_date=${from}&end_date=${to}`
  + (site.categories ? `&categories=${encodeURIComponent(site.categories)}` : '');

/** "$29", "$10 – $20", "Free" -> a price; anything else as written. */
export function readCost(cost) {
  const s = htmlText(cost);
  if (!s) return null;
  if (/^free\b/i.test(s) && !/\d/.test(s)) return { min: 0, max: 0 };
  const nums = [...s.matchAll(/\$\s?(\d+(?:\.\d{1,2})?)/g)].map((m) => Number(m[1]));
  return nums.length ? { min: Math.min(...nums), max: Math.max(...nums) } : { text: s.slice(0, 60) };
}

const clock = (s) => (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(s || '') ? { date: s.slice(0, 10), time: s.slice(11, 16) } : null);

// "Washington Capitals at Vancouver Canucks – Mon.Dec.07": the date again.
const DATE_TAIL = /\s+[–-]\s+(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\.\s?[A-Z][a-z]{2}\.\s?\d{1,2}$/;

/**
 * A home schedule table in a listing's description (PNE's one listing for a
 * whole Goldeneyes season): rows of Date | Time | Visiting team ->
 * [{ md: "12-12", time: "19:00" or null (TBD), team }].
 */
export function scheduleRows(html) {
  const rows = [];
  for (const tr of String(html || '').match(/<tr[\s\S]*?<\/tr>/gi) || []) {
    const cells = [...tr.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => htmlText(m[1]));
    const md = cells.length >= 3 && cells[0].match(/\b([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2})$/);
    const mon = md ? MONTHS.indexOf(md[1].toLowerCase()) + 1 : 0;
    if (!mon) continue;
    rows.push({
      md: `${String(mon).padStart(2, '0')}-${md[2].padStart(2, '0')}`,
      time: readTime(cells[1].replace(/\s*P[SDC]?T$/i, '')),
      team: cells[cells.length - 1],
    });
  }
  return rows;
}

export function toRaw(e, site) {
  const start = clock(e.start_date);
  const end = clock(e.end_date);
  // Venue-local times are used as written; a feed in another zone isn't guessed at.
  if (!e.title || !e.url || !start || (e.timezone && !/Vancouver|^UTC-7$/.test(e.timezone))) return null;
  // Some sites enter "no time" as midnight to 23:59 (or midnight).
  const untimed = e.all_day || (start.time === '00:00' && (!end || ['00:00', '23:59'].includes(end.time)));
  // "Ends" when it starts, or at the same time the next day: a placeholder, not an end.
  const noEnd = !untimed && end && end.time === start.time && [start.date, addDays(start.date, 1)].includes(end.date);
  const v = e.venue && !Array.isArray(e.venue) ? e.venue : {};
  let title = htmlText(e.title).replace(DATE_TAIL, '');
  let startTime = untimed ? null : start.time;
  let endTime = untimed || noEnd || !end ? null : end.time;
  // A season listed once with its schedule in a table (site.schedules: [{ match, home }]):
  // each date gets its opponent, and the table's time (what people read) over the feed's.
  const season = (site.schedules || []).find((s) => new RegExp(s.match, 'i').test(title));
  const row = season && scheduleRows(e.description).find((r) => r.md === start.date.slice(5));
  if (row) {
    title = `${season.home} vs ${row.team}`;
    if (row.time !== startTime) [startTime, endTime] = [row.time, null];
  }
  return {
    sourceId: `${e.url}|${e.start_date}`,
    title,
    date: start.date,
    start: startTime,
    endDate: end && !noEnd && end.date !== start.date ? end.date : null,
    end: endTime,
    venue: htmlText(v.venue) || site.venue || site.name,
    address: [v.address, v.city].map(htmlText).filter(Boolean).join(', ') || site.address || null,
    price: readCost(e.cost),
    description: htmlText(e.description) || null,
    image: e.image?.url || null,
    sources: [{ name: site.name, url: e.url }],
    hints: [...(e.categories || []).map((c) => htmlText(c.name)), ...(site.hints || [])],
    test: site.test,
  };
}

export function parse(data, site) {
  return (data.events || []).map((e) => toRaw(e, site)).filter(Boolean);
}

export async function collect(site, ctx) {
  const from = ctx.from || todayLocal();
  const out = [];
  let url = feedUrl(site, from, ctx.to || addDays(from, 90));
  for (let n = 0; url && n < MAX_PAGES; n++) {
    if (!(await allowedByRobots(url, ctx.ua))) throw new Error('robots.txt does not allow it');
    const j = await fetchJson(url, { ua: ctx.ua, timeoutMs: 30000 });
    if (!Array.isArray(j?.events)) throw new Error('unexpected feed (has the site changed?)');
    out.push(...parse(j, site));
    url = j.next_rest_url || null;
    if (url) await sleep(700);
  }
  return out;
}
