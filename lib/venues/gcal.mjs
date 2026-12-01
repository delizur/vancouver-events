// Venues whose classes are in a public Google Calendar (MakerLabs, Baaad
// Anna's), read through Google's official Calendar API. Needs a free API key
// in the GOOGLE_CALENDAR_KEY secret (see README); the key is sent in a header,
// never in a link.

import { fetchJson, sleep } from '../http.mjs';
import { toLocal, todayLocal, addDays, isDate } from '../time.mjs';
import { htmlText } from './pages.mjs';

const API = 'https://www.googleapis.com/calendar/v3/calendars';
export const KEY = 'GOOGLE_CALENDAR_KEY';
const MAX_PAGES = 5;

/** The "Register Here" link in an entry's description (null if there isn't one). */
export function registerLink(description) {
  const m = String(description || '').match(/<a\b[^>]*href="([^"]+)"[^>]*>(?:\s|<[^>]+>|&nbsp;)*(?:register|sign up|book|tickets?|learn more)\b/i);
  if (!m) return null;
  try {
    const u = new URL(m[1].replace(/&amp;/g, '&'));
    // Google sometimes wraps links: https://www.google.com/url?q=<the real one>
    const real = u.hostname === 'www.google.com' && u.pathname === '/url' ? new URL(u.searchParams.get('q')) : u;
    return real.protocol === 'https:' ? real.href : null;
  } catch {
    return null;
  }
}

export function toRaw(e, site) {
  // Private entries on a public calendar have no name: nothing to show.
  if (e.status === 'cancelled' || !e.summary || !e.start) return null;
  const s = e.start.dateTime ? toLocal(e.start.dateTime) : isDate(e.start.date) ? { date: e.start.date, time: null } : null;
  if (!s) return null;
  const x = e.end?.dateTime ? toLocal(e.end.dateTime) : isDate(e.end?.date) ? { date: addDays(e.end.date, -1), time: null } : null; // all day: Google's end is the day after
  return {
    sourceId: `gcal|${e.id}`,
    title: htmlText(e.summary),
    date: s.date,
    start: s.time,
    endDate: x && x.date > s.date ? x.date : null,
    end: s.time && x ? x.time : null,
    venue: site.name,
    address: site.address || htmlText(e.location) || null,
    description: htmlText(e.description).replace(/^(?:register here|learn more)\s*/i, '') || null,
    sources: [{ name: site.name, url: registerLink(e.description) || site.homepage }],
    hints: site.hints || [],
    test: site.test,
  };
}

/** Closures and bookings on the calendar aren't events (config: exclude). */
export function parse(data, site) {
  const exclude = (site.exclude || []).map((w) => new RegExp(`\\b${w}\\b`, 'i'));
  return (data.items || []).map((e) => toRaw(e, site)).filter((r) => r && !exclude.some((re) => re.test(r.title)));
}

export async function collect(site, ctx) {
  const key = ctx.env?.[KEY];
  if (!key) throw new Error(`add the ${KEY} secret to turn this on`);
  const from = ctx.from || todayLocal();
  const params = { timeMin: `${from}T00:00:00-07:00`, timeMax: `${ctx.to || addDays(from, 90)}T00:00:00-07:00`, singleEvents: 'true', orderBy: 'startTime', maxResults: '250', timeZone: 'America/Vancouver' };
  const out = [];
  let pageToken = '';
  for (let n = 0; n < MAX_PAGES; n++) {
    const q = new URLSearchParams({ ...params, ...(pageToken ? { pageToken } : {}) });
    const j = await fetchJson(`${API}/${encodeURIComponent(site.calendarId)}/events?${q}`, { ua: ctx.ua, headers: { 'x-goog-api-key': key } });
    out.push(...parse(j, site));
    pageToken = j.nextPageToken || '';
    if (!pageToken) break;
    await sleep(300);
  }
  return out;
}
