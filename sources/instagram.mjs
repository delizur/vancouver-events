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

const accountsOf = (ctx) => (ctx.config.sources?.[id]?.accounts || [])
  .map((a) => String(a).replace(/^@/, '').trim().toLowerCase())
  .filter((a) => /^[a-z0-9._]{1,30}$/.test(a));

export async function collect(ctx) {
  const token = ctx.env[keyName];
  const igId = ctx.env.INSTAGRAM_USER_ID;
  const accounts = {};
  const warnings = [];
  for (const username of accountsOf(ctx)) {
    const fields = `business_discovery.username(${username}){username,name,media.limit(${POSTS_PER_ACCOUNT}){id,caption,timestamp,permalink,media_type}}`;
    const url = `${GRAPH}/${encodeURIComponent(igId)}?${new URLSearchParams({ fields, access_token: token })}`;
    try {
      const data = await fetchJson(url, { ua: ctx.ua, retries: 1 });
      accounts[username] = data.business_discovery;
    } catch (err) {
      warnings.push(`@${username}: ${explain(err)}`);
    }
    await sleep(800);
  }
  if (!Object.keys(accounts).length && warnings.length) throw new Error(warnings.join('; '));

  const expiry = await tokenExpiry(token, ctx).catch(() => null);
  const out = parse({ accounts }, ctx);
  out.warnings = [...warnings, ...(out.warnings || [])];
  if (expiry) {
    const days = Math.floor((expiry - Date.now()) / 86400000);
    if (days <= WARN_DAYS) out.warnings.push(`The Instagram token expires in ${days} day(s); renew it (see README)`);
  }
  return out;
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
      const info = readCaption(caption, posted.date);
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
          hints: [`instagram:${handle}`],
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
