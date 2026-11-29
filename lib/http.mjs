// Polite HTTP helpers: identify ourselves, time out, retry briefly, and space
// out requests so no source is hammered.

const DEFAULT_UA = 'VancouverEventsCalendar/0.1 (personal, non-commercial event calendar)';

export function userAgent(config) {
  return config?.contact ? `${DEFAULT_UA}; contact: ${config.contact}` : DEFAULT_UA;
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class HttpError extends Error {
  constructor(status, url, body) {
    super(`HTTP ${status} for ${redact(url)}`);
    this.status = status;
    this.body = body;
  }
}

/** Hide API keys and tokens if a URL ends up in an error message or log. */
export function redact(url) {
  return String(url).replace(/([?&](?:apikey|api_key|key|token|access_token|input_token|fb_exchange_token|client_id|client_secret)=)[^&]+/gi, '$1***');
}

export async function fetchText(url, { headers = {}, timeoutMs = 20000, retries = 2, ua, method = 'GET', body: requestBody } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        method,
        body: requestBody,
        headers: { 'User-Agent': ua || DEFAULT_UA, Accept: '*/*', ...headers },
        signal: ctrl.signal,
        redirect: 'follow',
      });
      const body = await res.text();
      if (res.status === 429 || res.status >= 500) {
        lastErr = new HttpError(res.status, url, body.slice(0, 300));
        await sleep(1500 * (attempt + 1));
        continue;
      }
      if (!res.ok) throw new HttpError(res.status, url, body.slice(0, 300));
      return body;
    } catch (err) {
      if (err instanceof HttpError && err.status < 500 && err.status !== 429) throw err;
      lastErr = err.name === 'AbortError' ? new Error(`Timed out fetching ${redact(url)}`) : err;
      if (attempt < retries) await sleep(1500 * (attempt + 1));
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr;
}

export async function fetchJson(url, opts = {}) {
  const text = await fetchText(url, { ...opts, headers: { Accept: 'application/json', ...(opts.headers || {}) } });
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`Response from ${redact(url)} wasn't valid JSON`);
  }
}

// --- robots.txt -------------------------------------------------------------

const robotsCache = new Map();

/** Very small robots.txt check for the "*" group and our own agent name. */
export async function allowedByRobots(url, ua) {
  const u = new URL(url);
  const key = u.origin;
  if (!robotsCache.has(key)) {
    let rules = [];
    try {
      const txt = await fetchText(`${u.origin}/robots.txt`, { retries: 0, timeoutMs: 8000, ua });
      rules = parseRobots(txt);
    } catch (err) {
      // No robots.txt (404) means everything is allowed. Other failures: be
      // cautious and treat the site as off-limits for this run.
      rules = err instanceof HttpError && err.status === 404 ? [] : [{ allow: false, path: '/' }];
    }
    robotsCache.set(key, rules);
  }
  return isAllowed(robotsCache.get(key), u.pathname + u.search);
}

export function parseRobots(txt, agent = 'vancouvereventscalendar') {
  const groups = [];
  let current = null;
  let lastWasAgent = false;
  for (const rawLine of txt.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*/, '').trim();
    if (!line) continue;
    const idx = line.indexOf(':');
    if (idx < 0) continue;
    const field = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();
    if (field === 'user-agent') {
      if (!lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else {
      lastWasAgent = false;
      if (!current) continue;
      if (field === 'disallow' && value) current.rules.push({ allow: false, path: value });
      if (field === 'allow' && value) current.rules.push({ allow: true, path: value });
    }
  }
  const mine = groups.find((g) => g.agents.some((a) => a !== '*' && agent.includes(a)));
  const star = groups.find((g) => g.agents.includes('*'));
  return (mine || star || { rules: [] }).rules;
}

function matches(path, pattern) {
  const re = new RegExp('^' + pattern.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*').replace(/\\\$$/, '$'));
  return re.test(path);
}

export function isAllowed(rules, path) {
  let best = null;
  for (const r of rules) {
    if (matches(path, r.path) && (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow))) {
      best = r;
    }
  }
  return !best || best.allow;
}
