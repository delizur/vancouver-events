// City of Vancouver calendar of events (public iCal feed hosted by Trumba).
// Calendar page: https://vancouver.ca/news-calendar/calendar-of-events.aspx

import { fetchText } from '../lib/http.mjs';
import { parseIcs, expandAll } from '../lib/ics.mjs';

export const id = 'cityofvancouver';
export const name = 'City of Vancouver';
export const keyName = null;
export const fixture = 'city-of-vancouver.ics';

const CALENDAR_PAGE = 'https://vancouver.ca/news-calendar/calendar-of-events.aspx';

export async function collect(ctx) {
  const opts = ctx.config.sources?.[id] || {};
  const text = await fetchText(opts.feed, { ua: ctx.ua, timeoutMs: 45000 });
  if (!/BEGIN:VCALENDAR/.test(text)) throw new Error('Feed did not return an iCal calendar');
  return parse(text, ctx);
}

function eventUrl(item) {
  const candidates = [item.url, item.custom['Event website'], item.custom['Registration website'], item.custom['Website']];
  const good = candidates.find((u) => typeof u === 'string' && /^https?:\/\//.test(u.trim()));
  if (good) return good.trim();
  // Trumba UIDs end in the event's number, which the city's page can open.
  const num = item.uid && item.uid.match(/(\d{6,})\s*$/);
  if (num) return `${CALENDAR_PAGE}?trumbaEmbed=view%3Devent%26eventid%3D${num[1]}`;
  return CALENDAR_PAGE;
}

export function parse(text, ctx = {}) {
  const opts = ctx.config?.sources?.[id] || {};
  const exclude = (opts.exclude || []).map((w) => w.toLowerCase());
  const items = expandAll(parseIcs(text), ctx.from || '0000-01-01', ctx.to || '9999-12-31');
  const out = [];
  for (const it of items) {
    if (it.status === 'CANCELLED') continue;
    const eventType = it.custom['Event type'] || '';
    const haystack = `${it.title} ${eventType}`.toLowerCase();
    if (exclude.some((w) => haystack.includes(w))) continue; // council meetings, public hearings, etc.

    const [venueLine, ...rest] = (it.location || '').split(/\n|,\s(?=\d)/);
    const priceText = it.custom['Ticket price'] || it.custom['Cost'] || null;

    out.push({
      sourceId: `${it.uid || it.title}|${it.start.date}`,
      title: it.title,
      date: it.start.date,
      start: it.start.time,
      endDate: it.end?.date || null,
      end: it.start.time ? it.end?.time || null : null,
      venue: venueLine?.trim() || null,
      address: rest.join(', ').trim() || null,
      price: priceText ? { text: /^free$/i.test(priceText.trim()) ? 'Free' : priceText } : null,
      description: it.description,
      hints: [eventType, ...it.categories].filter(Boolean).flatMap((h) => h.split(/[,;/]/)).map((h) => h.trim()).filter(Boolean),
      sources: [{ name, url: eventUrl(it) }],
      test: ctx.test || undefined,
    });
  }
  return out;
}
