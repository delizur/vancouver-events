// BC Place (Whitecaps, BC Lions, stadium concerts). The site lists its events
// as WordPress records without dates, so each event's page is read for them
// ("Monday October 18, 2027" / "March 6-7, 2027", "7:00 PM PT"), through the
// shared page cache. Records not changed for over a year are past events and
// aren't read.

import { fetchJson, allowedByRobots } from '../http.mjs';
import { readDetails, readTime, readDate, htmlText, MONTHS } from './pages.mjs';
import { addDays, daysBetween, todayLocal } from '../time.mjs';

const VERSION = 1;
const KEEP_DAYS = 400;

const base = (site) => (site.url || 'https://www.bcplace.com').replace(/\/$/, '');
const pad = (n) => String(n).padStart(2, '0');
const month = (s) => MONTHS.indexOf(String(s || '').slice(0, 3).toLowerCase()) + 1;

/** "March 6-7, 2027" / "Mar 30 - Apr 2, 2027" / "Monday October 18, 2027" -> { date, endDate }. */
export function readDates(text) {
  const s = String(text || '');
  const r = s.match(/\b([A-Za-z]{3,9})\.?\s+(\d{1,2})\s*[-–]\s*(?:([A-Za-z]{3,9})\.?\s+)?(\d{1,2}),?\s+(\d{4})\b/);
  if (r && month(r[1])) {
    const m2 = r[3] ? month(r[3]) : month(r[1]);
    if (!m2) return null;
    const date = `${r[5]}-${pad(month(r[1]))}-${pad(r[2])}`;
    // A range over New Year ("Dec 30 - Jan 2, 2027") starts the year before.
    const startYear = m2 < month(r[1]) ? Number(r[5]) - 1 : Number(r[5]);
    return { date: `${startYear}${date.slice(4)}`, endDate: `${r[5]}-${pad(m2)}-${pad(r[4])}` };
  }
  const one = readDate(s);
  return one ? { date: one, endDate: null } : null;
}

/** An event page -> { title, date, endDate, time } (null fields when it doesn't say). */
export function parseDetail(html) {
  const s = String(html);
  const title = htmlText((s.match(/class="page-header-title[^"]*">([\s\S]*?)<\/h1>/) || [])[1]);
  const dateText = htmlText((s.match(/class="event-nav-date[^"]*">([\s\S]*?)<\/span>/) || [])[1]);
  const timeText = htmlText((s.match(/class="event-nav-time[^"]*">([\s\S]*?)<\/span>/) || [])[1]);
  const t = timeText.match(/\d{1,2}(?::\d{2})?\s*[ap]\.?m\.?/i);
  const when = readDates(dateText);
  return { title: title || null, date: when?.date || null, endDate: when?.endDate || null, time: t ? readTime(t[0]) : null };
}

export function toRaw(d, item, site) {
  if (!d?.date) return null;
  const title = d.title || htmlText(item.title?.rendered);
  if (!title) return null;
  return {
    sourceId: item.link,
    title,
    date: d.date,
    start: d.time, // the time on the first day
    endDate: d.endDate && d.endDate !== d.date ? d.endDate : null,
    end: null,
    venue: site.venue || 'BC Place',
    address: site.address || null,
    sources: [{ name: site.name, url: item.link }],
    hints: [...(site.hints || [])],
    test: site.test,
  };
}

/** Fixture: { records: [...], pages: { link: html } }. */
export function parse(data, site, from = '0000-01-01', to = '9999-12-31') {
  return (data.records || [])
    .map((item) => toRaw(data.pages?.[item.link] ? parseDetail(data.pages[item.link]) : null, item, site))
    .filter((e) => e && (e.endDate || e.date) >= from && e.date <= to);
}

export async function collect(site, ctx, cache = {}) {
  const url = `${base(site)}/wp-json/wp/v2/event?per_page=100&_fields=id,link,title,modified`;
  if (!(await allowedByRobots(url, ctx.ua))) throw new Error('robots.txt does not allow it');
  const records = await fetchJson(url, { ua: ctx.ua, timeoutMs: 30000 });
  if (!Array.isArray(records)) throw new Error('unexpected event list (has the site changed?)');
  const today = ctx.from || todayLocal();
  const recent = records.filter((r) => r.link && /^\d{4}-\d{2}-\d{2}/.test(r.modified || '') && daysBetween(r.modified.slice(0, 10), today) <= KEEP_DAYS);
  const details = await readDetails(recent.map((r) => ({ ...r, url: r.link })), ctx, cache, parseDetail, { version: VERSION });
  const to = ctx.to || addDays(today, 90);
  return recent
    .map((r, i) => toRaw(details[i], r, site))
    .filter((e) => e && (e.endDate || e.date) >= today && e.date <= to);
}
