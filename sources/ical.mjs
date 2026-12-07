// Venue and promoter calendars (public iCal feeds listed in config.json),
// plus your own calendar's private iCal link (PRIVATE_ICAL_URL secret) to
// pick up Bandsintown "Calendar Sync" events.
//
// events.json is public, so from the private calendar ONLY events that come
// from Bandsintown (they mention bandsintown.com) are kept; nothing else from
// your calendar is ever published.

import { fetchText, allowedByRobots, sleep } from '../lib/http.mjs';
import { parseIcs, expandAll } from '../lib/ics.mjs';

export const id = 'ical';
export const name = 'Venue calendars';
export const keyName = null; // feeds come from config.json; the private link is optional
export const fixture = 'ical.json';

const PRIVATE_ENV = 'PRIVATE_ICAL_URL';
const BANDSINTOWN = /bandsintown\.com|\bbandsintown\b/i;

/** The feeds to read: [{ name, url, private?, onlyMatching? }]. */
export function feedsFor(ctx) {
  const opts = ctx.config.sources?.[id] || {};
  const feeds = (opts.feeds || []).filter((f) => f && f.url && f.name);
  const priv = ctx.env?.[PRIVATE_ENV];
  if (priv) feeds.push({ name: 'Bandsintown (my calendar)', url: priv, private: true });
  return feeds;
}

export function notConfigured(ctx) {
  return feedsFor(ctx).length ? null : 'No calendars yet: add feed links to config.json, or the PRIVATE_ICAL_URL secret';
}

export async function collect(ctx) {
  const feeds = feedsFor(ctx);
  if (!feeds.length) return [];
  const out = [];
  const problems = [];
  for (const f of feeds) {
    try {
      // Public feeds: be polite. The private link is your own calendar.
      if (!f.private && !(await allowedByRobots(f.url, ctx.ua))) throw new Error('robots.txt does not allow it');
      const text = await fetchText(f.url.replace(/^webcal:/i, 'https:'), { ua: ctx.ua, timeoutMs: 30000 });
      if (!/BEGIN:VCALENDAR/.test(text)) throw new Error('not an iCal calendar');
      out.push(...parseFeed(text, f, ctx));
    } catch (err) {
      // Never show the private link in a message.
      problems.push(`${f.private ? 'your private calendar' : f.name}: ${err.message.replace(f.url, '(link)')}`);
    }
    await sleep(500);
  }
  if (problems.length && !out.length) throw new Error(problems.join('; '));
  if (problems.length) out.warnings = problems;
  return out;
}

const URL_RE = /https?:\/\/[^\s<>"')]+/g;

function firstUrl(...texts) {
  for (const t of texts) {
    const m = String(t || '').match(URL_RE);
    if (m) return m[0].replace(/[.,;]+$/, '');
  }
  return null;
}

/** One feed's text -> raw events. `feed` = { name, url, private?, homepage? }. */
export function parseFeed(text, feed, ctx = {}) {
  const items = expandAll(parseIcs(text), ctx.from || '0000-01-01', ctx.to || '9999-12-31');
  const out = [];
  for (const it of items) {
    if (it.status === 'CANCELLED') continue;
    if (feed.private) {
      const haystack = `${it.url || ''} ${it.description || ''} ${it.title} ${it.location || ''}`;
      if (!BANDSINTOWN.test(haystack)) continue; // not from Bandsintown: private, never published
    }
    // Only events at these places (a team's home games): a pattern for LOCATION.
    if (feed.onlyAt && !new RegExp(feed.onlyAt, 'i').test(it.location || '')) continue;
    const link = (it.url || firstUrl(it.description) || (feed.private ? null : feed.homepage || null))?.replace(/&amp;/g, '&');
    if (!link) continue; // every event needs a link back to where it's listed
    let [venueLine, ...rest] = (it.location || '').split(/\n|,\s(?=\d)/);
    // "Vancouver, B.C., War Memorial Gymnasium" (university sports feeds): the city first.
    if (feed.location === 'city-first') {
      const parts = (it.location || '').split(',').map((p) => p.trim()).filter(Boolean);
      [venueLine, rest] = [parts.slice(2).join(', ') || null, [parts.slice(0, 2).join(', ')]];
    }
    out.push({
      sourceId: `${it.uid || it.title}|${it.start.date}`,
      // rename: ["Simon Fraser University", "SFU"] shortens a long name in titles.
      title: feed.rename ? it.title.split(feed.rename[0]).join(feed.rename[1]) : it.title,
      date: it.start.date,
      start: it.start.time,
      endDate: it.end?.date || null,
      end: it.start.time ? it.end?.time || null : null,
      venue: venueLine?.trim() || feed.venue || null,
      address: rest.join(', ').trim() || null,
      description: feed.private ? null : it.description,
      hints: [...it.categories, ...(feed.hints || [])],
      sources: [{ name: feed.private ? 'Bandsintown' : feed.name, url: link }],
      test: ctx.test || undefined,
    });
  }
  return out;
}

/** Fixture: { feeds: [{ feed: {...}, ics: "..." }] }. */
export function parse(data, ctx = {}) {
  return (data.feeds || []).flatMap((f) => parseFeed(f.ics, f.feed, ctx));
}
