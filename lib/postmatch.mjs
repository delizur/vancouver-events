// Instagram posts that don't clearly say when ("Check post for details"):
// find the event they're about, either among events already collected, or on
// an event page found by web search. Dates always come from a real listing;
// the only judgement here is whether the post and the listing are the same
// event, so matching is strict, and close-but-unsure matches are only shown
// as "possible".

import { tokens } from './dedupe.mjs';
import { addDays } from './time.mjs';

// Words too common in event posts to identify one.
const WEAK = new Set([
  'party', 'music', 'dj', 'djs', 'club', 'tonight', 'today', 'tomorrow', 'weekend', 'week', 'this', 'next', 'come',
  'join', 'us', 'our', 'you', 'your', 'all', 'best', 'annual', 'vol', 'part', 'pm', 'am', 'doors', 'free', 'link',
  'bio', 'new', 'year', 'years', 'eve', 'nye', 'christmas', 'xmas', 'holiday', 'holidays', 'winter', 'summer',
  'spring', 'fall', 'special', 'guest', 'guests', 'more', 'info', 'tix', 'presale', 'sale', 'out', 'now', 'get',
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'mon', 'tue', 'wed', 'thu', 'fri',
  'sat', 'sun', 'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october',
  'november', 'december', 'jan', 'feb', 'mar', 'apr', 'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec',
  'concert', 'festival', 'fest', 'market', 'comedy', 'series', 'room', 'bar', 'theatre', 'theater', 'hall', 'lounge',
]);

/** The words of an event title that identify it. */
export function keyWords(title) {
  return [...tokens(title)].filter((w) => w.length >= 3 && !WEAK.has(w) && !/^\d+$/.test(w));
}

/**
 * How well an event title matches a post: the share of the title's
 * identifying words found in the post (0 when fewer than two match, or the
 * title has fewer than two identifying words).
 */
export function matchScore(eventTitle, postWords) {
  const k = keyWords(eventTitle);
  if (k.length < 2) return 0;
  const hit = k.filter((w) => postWords.has(w)).length;
  return hit >= 2 ? hit / k.length : 0;
}

export const MATCH = 0.75; // at least 3 of 4 identifying words
export const POSSIBLE = 0.5;
const WINDOW_DAYS = 120;

const postText = (post) => post.caption || post.text || '';

/**
 * The events a post is about. Returns
 *   { status: 'match', events }    one event (or every date of one event)
 *   { status: 'possible', event }  a weaker or tied match, to show only
 *   { status: 'none' }
 */
export function bestMatch(post, events) {
  const words = tokens(postText(post));
  const from = post.posted;
  const to = addDays(post.posted, WINDOW_DAYS);
  const groups = new Map();
  for (const e of events) {
    if ((e.endDate || e.date) < from || e.date > to) continue;
    const score = matchScore(e.title, words);
    if (score < POSSIBLE) continue;
    const key = keyWords(e.title).sort().join(' ');
    const g = groups.get(key) || { score, events: [] };
    g.events.push(e);
    groups.set(key, g);
  }
  const ranked = [...groups.values()].sort((a, b) => b.score - a.score);
  if (!ranked.length) return { status: 'none' };
  const [top, next] = ranked;
  const byDate = (a, b) => a.date.localeCompare(b.date);
  // A clear winner: strong, and no other event matches about as well.
  if (top.score >= MATCH && !(next && next.score >= top.score - 0.1)) {
    return { status: 'match', score: top.score, events: top.events.sort(byDate) };
  }
  return { status: 'possible', score: top.score, event: top.events.sort(byDate)[0] };
}

/** A web search for the post: its first line (tidied) plus "Vancouver"; null if too vague. */
export function searchQuery(post) {
  const first = postText(post).split('\n').map((l) => l.trim()).find((l) => /[a-z0-9]{3}/i.test(l)) || '';
  const clean = first
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[#@][\w.]+/g, ' ')
    .replace(/[^\p{L}\p{N}&'’:\- ]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 90);
  if (keyWords(clean).length < 2) return null; // too vague to search for
  return `${clean} Vancouver event`;
}

/**
 * Link posts to events already collected (no searching). Adds the post's
 * link to the matched events; returns the posts that are still unmatched.
 */
export function linkToCollected(posts, events) {
  const left = [];
  let linked = 0;
  for (const post of posts) {
    const m = bestMatch(post, events);
    if (m.status !== 'match') {
      if (m.status === 'possible') post.possible = { title: m.event.title, date: m.event.date, url: m.event.sources?.[0]?.url || null, site: m.event.sources?.[0]?.name || null };
      left.push(post);
      continue;
    }
    for (const e of m.events) {
      if (!e.sources.some((s) => s.url === post.url)) e.sources.push({ name: `Instagram @${post.account}`, url: post.url });
    }
    linked++;
  }
  return { left, linked };
}

/**
 * Events found on the web for a post (from a cached search): raw events with
 * both links, or a "possible" note on the post. Returns { events, matched }.
 */
export function fromWebResults(post, pageEvents) {
  const m = bestMatch(post, pageEvents);
  if (m.status === 'possible') {
    post.possible = { title: m.event.title, date: m.event.date, url: m.event.url, site: siteOf(m.event.url) };
    return { events: [], matched: false };
  }
  if (m.status !== 'match') return { events: [], matched: false };
  const events = m.events.map((e) => ({
    sourceId: `ig-web|${post.id}|${e.url}|${e.date}|${e.start || ''}`,
    title: e.title,
    date: e.date,
    start: e.start,
    endDate: e.endDate,
    end: e.end,
    venue: e.venue,
    address: e.address,
    lat: e.geo?.lat,
    lon: e.geo?.lon,
    price: e.price,
    status: e.status,
    description: `Date and time from ${siteOf(e.url)}, matched to @${post.account}'s Instagram post.\n\n${postText(post)}`,
    hints: [`instagram:${post.account}`],
    sources: [{ name: `Instagram @${post.account}`, url: post.url }, { name: siteOf(e.url), url: e.url }],
    test: post.test || undefined,
  }));
  return { events, matched: true };
}

export function siteOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'the web';
  }
}
