// Instagram, through the official Instagram API with Facebook Login
// (Business Discovery). It reads recent posts of the public Business/Creator
// accounts listed in config.json. Personal and age-restricted accounts can't
// be read and are reported as such.
//
// A post becomes a calendar event only when its caption clearly states one
// date (see lib/captions.mjs). Other recent posts are listed under "Check
// post for details", with no date guessed.
//
// Secrets: INSTAGRAM_ACCESS_TOKEN (long-lived user token) and
// INSTAGRAM_USER_ID (your Instagram professional account's id).

import { fetchJson, sleep, redact } from '../lib/http.mjs';
import { toLocal, daysBetween } from '../lib/time.mjs';
import { readCaption, captionTitle } from '../lib/captions.mjs';
import { parseSlide, parseFeature } from '../lib/twiv.mjs';
import { ocrAvailable, ocrImage, readOcrCache, writeOcrCache } from '../lib/ocr.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const OCR_CACHE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'cache', 'ocr.json');
// Slides of posts from the last 10 days are read by OCR.
const OCR_DAYS = 10;
const OCR_MAX_IMAGES = 60; // per run

export const id = 'instagram';
export const name = 'Instagram';
export const keyName = 'INSTAGRAM_ACCESS_TOKEN';
export const fixture = 'instagram.TEST.json';

export const GRAPH = 'https://graph.facebook.com/v27.0';
const POSTS_PER_ACCOUNT = 25;
// "Check post for details" lists posts from the last two weeks only.
const RECENT_DAYS = 14;
// Warn this many days before the token expires.
const WARN_DAYS = 10;

export function notConfigured(ctx) {
  if (!ctx.env.INSTAGRAM_USER_ID) return 'Add the INSTAGRAM_USER_ID secret to turn this on';
  if (!(ctx.config.sources?.[id]?.accounts || []).length) return 'No accounts listed in config.json';
  return null;
}

/**
 * config accountTypes: { handle: { type, always } }. always: every event from
 * the account is that type; otherwise it counts strongly towards it.
 */
export function accountType(ctx, handle) {
  const all = ctx.config?.sources?.[id]?.accountTypes || {};
  const key = Object.keys(all).find((k) => k.replace(/^@/, '').toLowerCase() === String(handle).toLowerCase());
  return key ? all[key] : null;
}

const ocrAccountsOf = (ctx) => new Set((ctx.config.sources?.[id]?.ocrAccounts || []).map((a) => String(a).replace(/^@/, '').trim().toLowerCase()));

const accountsOf = (ctx) => (ctx.config.sources?.[id]?.accounts || [])
  .map((a) => String(a).replace(/^@/, '').trim().toLowerCase())
  .filter((a) => /^[a-z0-9._]{1,30}$/.test(a));

export async function collect(ctx) {
  const token = ctx.env[keyName];
  const igId = ctx.env.INSTAGRAM_USER_ID;
  const accounts = {};
  const warnings = [];
  const ocrAccounts = ocrAccountsOf(ctx);
  for (const username of accountsOf(ctx)) {
    // Accounts whose events are in the images: also ask for each slide's image.
    const slides = ocrAccounts.has(username) ? ',media_url,children{id,media_type,media_url}' : '';
    const fieldsFor = (extra) => `business_discovery.username(${username}){username,name,media.limit(${POSTS_PER_ACCOUNT}){id,caption,timestamp,permalink,media_type${extra}}}`;
    const urlFor = (extra) => `${GRAPH}/${encodeURIComponent(igId)}?${new URLSearchParams({ fields: fieldsFor(extra), access_token: token })}`;
    try {
      const data = await fetchJson(urlFor(slides), { ua: ctx.ua, retries: 1 });
      accounts[username] = data.business_discovery;
    } catch (err) {
      if (slides) {
        // Slide images refused: read captions only, and say so.
        try {
          const data = await fetchJson(urlFor(''), { ua: ctx.ua, retries: 1 });
          accounts[username] = data.business_discovery;
          warnings.push(`@${username}: slide images not available (${explain(err)}); read captions only`);
        } catch (err2) {
          warnings.push(`@${username}: ${explain(err2)}`);
        }
      } else {
        warnings.push(`@${username}: ${explain(err)}`);
      }
    }
    await sleep(800);
  }
  if (!Object.keys(accounts).length && warnings.length) throw new Error(warnings.join('; '));

  const expiry = await tokenExpiry(token, ctx).catch(() => null);
  const ocr = await readSlides(accounts, ctx, warnings);
  const out = parse({ accounts, ocr }, ctx);
  out.warnings = [...warnings, ...(out.warnings || [])];
  if (expiry) {
    const days = Math.floor((expiry - Date.now()) / 86400000);
    if (days <= WARN_DAYS) out.warnings.push(`The Instagram token expires in ${days} day(s); renew it (see README)`);
  }
  return out;
}

/** Recent slide images of the OCR accounts -> { slideId: text }, using the cache. */
async function readSlides(accounts, ctx, warnings) {
  const ocrAccounts = ocrAccountsOf(ctx);
  const todo = [];
  for (const [username, bd] of Object.entries(accounts)) {
    if (!ocrAccounts.has(username)) continue;
    for (const m of bd?.media?.data || []) {
      const posted = m.timestamp && toLocal(m.timestamp);
      if (!posted || daysBetween(posted.date, ctx.from) > OCR_DAYS) continue;
      for (const sl of slidesOf(m)) if (sl.media_url) todo.push(sl);
    }
  }
  if (!todo.length) return {};
  const cache = await readOcrCache(OCR_CACHE);
  const missing = todo.filter((sl) => !cache[sl.id]);
  let read = 0;
  let failed = 0;
  if (missing.length) {
    if (!(await ocrAvailable())) {
      warnings.push(`${missing.length} slide image(s) not read: Tesseract OCR is not installed here`);
    } else {
      for (const sl of missing.slice(0, OCR_MAX_IMAGES)) {
        try {
          cache[sl.id] = { text: await ocrImage(sl.media_url, { ua: ctx.ua }), at: new Date().toISOString() };
          read++;
        } catch {
          failed++;
        }
      }
      await writeOcrCache(OCR_CACHE, cache);
    }
  }
  warnings.push(`OCR: ${todo.length} recent slide(s); ${read} read now, ${todo.length - missing.length} from earlier runs${failed ? `, ${failed} failed` : ''}`);
  return Object.fromEntries(todo.filter((sl) => cache[sl.id]).map((sl) => [sl.id, cache[sl.id].text]));
}

/** A post's image slides: the carousel's children, or the post itself. */
export function slidesOf(m) {
  if (m.media_type === 'CAROUSEL_ALBUM') {
    return (m.children?.data || []).filter((c) => c.media_type === 'IMAGE').map((c, i) => ({ id: c.id, media_url: c.media_url, index: i + 1 }));
  }
  return m.media_type === 'IMAGE' ? [{ id: m.id, media_url: m.media_url, index: 1 }] : [];
}

/** Events read from a post's slides (This Week in Van layout), or null if none. */
function slideEvents(m, handle, posted, ocr, ctx) {
  const out = [];
  let read = 0;
  for (const sl of slidesOf(m)) {
    const text = ocr?.[sl.id];
    if (text == null) continue;
    read++;
    const { date, options, events } = parseSlide(text, posted.date);
    const url = sl.index > 1 ? `${m.permalink}${m.permalink.includes('?') ? '&' : '?'}img_index=${sl.index}` : m.permalink;
    if (!date && !options) {
      // A slide featuring one event, with its time when the slide gives it.
      parseFeature(text, posted.date).forEach((f, i) => out.push({
        sourceId: `${sl.id}|f${i}`,
        fromImage: true,
        title: f.title,
        date: f.date,
        start: f.start,
        venue: f.venue,
        description: [f.description, `Featured by @${handle} (read from the post's image).`].filter(Boolean).join('\n\n'),
        hints: [`instagram:${handle}`],
        sources: [{ name: `Instagram @${handle}`, url }],
        test: ctx.test || undefined,
      }));
      continue;
    }
    events.forEach((e, i) => out.push({
      sourceId: `${sl.id}|${i}`,
      fromImage: true,
      // The heading's weekday and date disagree: settled against other sources.
      ...(options ? { dateOptions: options, slide: sl.id } : {}),
      title: e.title,
      date: date || options[0],
      start: null,
      venue: e.venue,
      type: e.type,
      typeFixed: !!e.type,
      description: [e.note, `Listed by @${handle} under ${e.category || 'their weekly guide'} (read from the post's image).`].filter(Boolean).join('. '),
      hints: [`instagram:${handle}`],
      sources: [{ name: `Instagram @${handle}`, url }],
      test: ctx.test || undefined,
    }));
  }
  return { events: out, read };
}

/** A Graph API error in plain words. */
function explain(err) {
  let msg = '';
  try {
    msg = JSON.parse(err.body || '{}').error?.message || '';
  } catch {
    // not JSON
  }
  if (/expired|session has been invalidated|Error validating access token/i.test(msg)) return 'the token has expired or was cancelled; make a new one (see README)';
  if (/cannot be found|does not exist|Invalid user id|not a business/i.test(msg)) return 'not readable (personal, private, age-restricted or renamed account)';
  return redact(msg || err.message);
}

/** When the token expires (ms), from the token debugger. */
async function tokenExpiry(token, ctx) {
  const d = await fetchJson(`${GRAPH}/debug_token?${new URLSearchParams({ input_token: token, access_token: token })}`, { ua: ctx.ua, retries: 0 });
  const at = d?.data?.expires_at;
  return at ? at * 1000 : null; // 0 = never expires
}

/**
 * data: { accounts: { username: business_discovery } } ->
 * raw events, with `posts` (no clear date) attached.
 */
export function parse(data, ctx = {}) {
  const out = [];
  const posts = [];
  for (const [username, bd] of Object.entries(data.accounts || {})) {
    const handle = bd?.username || username;
    for (const m of bd?.media?.data || []) {
      if (!m?.permalink || !m.timestamp) continue;
      const posted = toLocal(m.timestamp);
      if (!posted) continue;
      const caption = String(m.caption || '');
      // Listing slides read by OCR take priority over the caption.
      const fromSlides = slideEvents(m, handle, posted, data.ocr, ctx);
      if (fromSlides.events.length) {
        out.push(...fromSlides.events);
        continue;
      }
      const info = readCaption(caption, posted.date);
      const acct = accountType(ctx, handle); // e.g. Vantek: always a rave
      if (fromSlides.read && !info.date) info.reason = 'no clear date heading on the slides';
      if (info.date) {
        out.push({
          sourceId: m.id,
          title: captionTitle(caption, `Event from @${handle}`),
          date: info.date,
          start: info.start,
          endDate: info.endDate,
          end: info.end,
          venue: info.venue,
          description: caption,
          hints: [`instagram:${handle}`, ...(acct && !acct.always ? [`usually:${acct.type}`] : [])],
          ...(acct?.always ? { type: acct.type, typeFixed: true } : {}),
          sources: [{ name: `Instagram @${handle}`, url: m.permalink }],
          test: ctx.test || undefined,
        });
      } else if (ctx.from && daysBetween(posted.date, ctx.from) <= RECENT_DAYS) {
        posts.push({
          id: m.id,
          account: handle,
          url: m.permalink,
          posted: posted.date,
          text: caption.replace(/\s+/g, ' ').trim().slice(0, 220),
          caption: caption.slice(0, 2000), // for matching it to a listed event
          reason: info.reason,
          test: ctx.test || undefined,
        });
      }
    }
  }
  posts.sort((a, b) => b.posted.localeCompare(a.posted));
  Object.defineProperty(out, 'posts', { value: posts, enumerable: false });
  return out;
}
