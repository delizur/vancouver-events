// Runs after the daily collection: tries to find the event behind each
// Instagram post on the "Check post for details" list. First against events
// already collected (free), then with a few web searches a day (Tavily, see
// config sources.tavily.postSearchesPerDay). Each post is searched once; the
// pages' event data is cached in cache/post-search.json.

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { makeEvent } from './event.mjs';
import { eventsFromHtml } from './jsonld.mjs';
import { linkToCollected, fromWebResults, searchQuery } from './postmatch.mjs';
import * as tavily from '../sources/tavily.mjs';

const KEEP_DAYS = 30;
const DEFAULT_PER_DAY = 8;

async function readCache(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return {};
  }
}

async function writeCache(file, cache, now = Date.now()) {
  const keep = {};
  for (const [k, v] of Object.entries(cache)) if (v?.at && now - Date.parse(v.at) <= KEEP_DAYS * 86400000) keep[k] = v;
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(keep, null, 1));
}

/** Just the event fields needed for matching (keeps the cache small). */
const slim = (e) => ({ title: e.title, date: e.date, start: e.start, endDate: e.endDate, end: e.end, venue: e.venue, address: e.address, geo: e.geo, price: e.price, status: e.status, url: e.url });

/**
 * ig: the Instagram source's result ({ status, events, posts }); allEvents:
 * every source's events. Changes ig in place and returns a short report.
 * search/readPages can be replaced in tests.
 */
export async function findPostDetails(ig, allEvents, ctx, { cacheFile, search = tavily.search, readPages = tavily.readPages } = {}) {
  if (!ig?.posts?.length) return null;
  const { left, linked } = linkToCollected(ig.posts, allEvents);

  const perDay = ctx.config.sources?.tavily?.postSearchesPerDay ?? DEFAULT_PER_DAY;
  const canSearch = !ctx.offline && ctx.env?.TAVILY_API_KEY && ctx.config.sources?.tavily?.enabled !== false && perDay > 0;
  const cache = cacheFile ? await readCache(cacheFile) : {};
  let searches = 0;
  if (canSearch) {
    const todo = left.filter((p) => !cache[p.id]).sort((a, b) => b.posted.localeCompare(a.posted)).slice(0, perDay);
    for (const post of todo) {
      const query = searchQuery(post);
      if (!query) {
        cache[post.id] = { at: new Date().toISOString(), query: null, events: [] };
        continue;
      }
      try {
        const results = await search(query, ctx, { maxResults: 5 });
        searches++;
        const { pages } = await readPages(results.map((r) => r.url), ctx);
        const found = [];
        for (const [url, html] of Object.entries(pages)) {
          for (const e of eventsFromHtml(html, url)) if (tavily.inArea(e, ctx.config) && e.status !== 'cancelled') found.push(slim(e));
        }
        cache[post.id] = { at: new Date().toISOString(), query, events: found };
      } catch {
        // try again tomorrow
      }
    }
    if (cacheFile) await writeCache(cacheFile, cache);
  }

  let viaWeb = 0;
  const still = [];
  for (const post of left) {
    const hit = cache[post.id];
    const r = hit ? fromWebResults(post, hit.events) : { matched: false, events: [] };
    if (r.matched) {
      ig.events.push(...r.events.map(makeEvent).filter(Boolean));
      viaWeb++;
    } else {
      still.push(post);
    }
  }
  ig.posts = still;
  const parts = [];
  if (linked) parts.push(`${linked} unclear post(s) matched to events already listed`);
  if (viaWeb || searches) parts.push(`${viaWeb} found by web search (${searches} search${searches === 1 ? '' : 'es'} today)`);
  const possible = still.filter((p) => p.possible).length;
  if (possible) parts.push(`${possible} with a possible match to check`);
  return parts.join('; ') || null;
}
