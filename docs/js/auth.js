// Sign-in with Supabase (accounts for invited friends), without a library:
// a few calls to Supabase's sign-in service and its database.
//
// - Google: the browser goes to Supabase, then Google, and comes back with the
//   session in the address (#access_token=...); handleRedirect() keeps it and
//   tidies the address.
// - Email link: Supabase emails a link that comes back the same way. Only
//   invited addresses get one (create_user: false; open sign-up is off too).
// - The session (an access token for an hour, and a refresh token) is kept on
//   this device and renewed when it's about to run out.
//
// The settings come from js/supabase-config.js, which the publishing workflow
// writes from GitHub secrets (it isn't in the repository). Without it the app
// works as before (the password screen).

const SESSION = 've.session.v1';
const EARLY = 60; // seconds: renew a token this long before it runs out

export class AuthError extends Error {
  constructor(message, { status = 0, code = '' } = {}) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** The JWT's claims (who, until when), without checking it: Supabase checks it. */
export function claims(token) {
  try {
    const part = String(token).split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = decodeURIComponent([...atob(part + '='.repeat((4 - (part.length % 4)) % 4))].map((c) => `%${c.charCodeAt(0).toString(16).padStart(2, '0')}`).join(''));
    return JSON.parse(json);
  } catch {
    return {};
  }
}

/** Supabase's messages, in plain words. */
export function explain(err) {
  const text = `${err?.code || ''} ${err?.message || err || ''}`.toLowerCase();
  if (/signup|not allowed|otp_disabled|user not found|not invited/.test(text)) return 'That email address hasn’t been invited. Use the address your invite was sent to, or ask to be invited.';
  if (/expired|invalid.*link|otp_expired|flow state/.test(text)) return 'That sign-in link has expired or was already used. Ask for a new one.';
  if (/rate limit|too many|over_email_send_rate_limit|429/.test(text)) return 'Too many sign-in emails for now. Wait a few minutes and try again.';
  if (/failed to fetch|network|load failed/.test(text)) return 'Can’t reach the internet. Connect and try again.';
  return 'Signing in didn’t work. Try again in a moment.';
}

/**
 * config: { url, key } (the project address and its publishable key).
 * deps (for tests): fetch, storage (getItem/setItem/removeItem), now() in ms.
 */
export function createAuth(config, deps = {}) {
  const doFetch = deps.fetch || ((...a) => fetch(...a));
  const storage = deps.storage || globalThis.localStorage;
  const now = deps.now || (() => Date.now());
  const url = String(config.url).replace(/\/+$/, '');
  const key = config.key;

  const read = () => {
    try {
      const s = JSON.parse(storage.getItem(SESSION) || 'null');
      return s && s.access_token && s.refresh_token ? s : null;
    } catch {
      return null;
    }
  };
  const write = (s) => {
    try {
      if (s) storage.setItem(SESSION, JSON.stringify(s));
      else storage.removeItem(SESSION);
    } catch { /* private mode: signed in until the page closes */ }
  };

  /** A session from Supabase's answer (or the redirect's address). */
  const sessionFrom = (t) => {
    const c = claims(t.access_token);
    const expiresAt = Number(t.expires_at) || (Number(t.expires_in) ? Math.floor(now() / 1000) + Number(t.expires_in) : Number(c.exp) || 0);
    return {
      access_token: t.access_token,
      refresh_token: t.refresh_token,
      expires_at: expiresAt,
      user: { id: t.user?.id || c.sub || null, email: t.user?.email || c.email || null, name: t.user?.user_metadata?.full_name || c.user_metadata?.full_name || null },
    };
  };

  async function call(path, { method = 'GET', body, token, headers = {} } = {}) {
    const res = await doFetch(`${url}${path}`, {
      method,
      headers: { apikey: key, ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (!res.ok) {
      const msg = data?.msg || data?.message || data?.error_description || data?.error || `HTTP ${res.status}`;
      throw new AuthError(msg, { status: res.status, code: data?.error_code || data?.code || '' });
    }
    return data;
  }

  let refreshing = null;

  const auth = {
    /** Configured (the publishing workflow wrote the settings). */
    enabled: !!(url && key),

    /** The saved session, or null. (Doesn't go online.) */
    current: read,

    /** Signed in on this device (possibly with a token to renew). */
    signedIn: () => !!read(),

    /**
     * Coming back from Google or an email link: keep the session and tidy the
     * address. Returns { signedIn: true }, { error: 'plain words' }, or null
     * when the address isn't a sign-in.
     */
    handleRedirect(loc = globalThis.location, history = globalThis.history) {
      const raw = `${loc.hash || ''}`.replace(/^#/, '');
      const query = `${loc.search || ''}`.replace(/^\?/, '');
      const p = new URLSearchParams(raw.includes('access_token=') || raw.includes('error') ? raw : '');
      const q = new URLSearchParams(query);
      const err = p.get('error_description') || p.get('error') || q.get('error_description') || q.get('error');
      const token = p.get('access_token');
      if (!token && !err) return null;
      // Leave nothing of the token in the address (or the history).
      if (q.has('error') || q.has('error_description') || q.has('code')) for (const k of ['error', 'error_code', 'error_description', 'code']) q.delete(k);
      const search = q.toString();
      history?.replaceState?.(null, '', `${loc.pathname}${search ? `?${search}` : ''}`);
      if (err) return { error: explain(new AuthError(err, { code: p.get('error_code') || q.get('error_code') || '' })) };
      write(sessionFrom({ access_token: token, refresh_token: p.get('refresh_token'), expires_at: p.get('expires_at'), expires_in: p.get('expires_in') }));
      return { signedIn: true, type: p.get('type') || null };
    },

    /** Go to Google (through Supabase), and come back to `redirect`. */
    googleUrl(redirect) {
      return `${url}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(redirect)}`;
    },

    /** Email a sign-in link (only to invited addresses). */
    async sendLink(email, redirect) {
      const address = String(email || '').trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) throw new AuthError('Enter your email address.');
      await call(`/auth/v1/otp?redirect_to=${encodeURIComponent(redirect)}`, { method: 'POST', body: { email: address, create_user: false } });
    },

    /**
     * Sign in with the code from the same email (for a home-screen app on an
     * iPhone, which doesn't share the browser's sign-in when the link opens).
     */
    async verifyCode(email, code) {
      const token = String(code || '').replace(/\s+/g, '');
      if (!/^\d{6,10}$/.test(token)) throw new AuthError('Enter the code from the email (only digits).');
      const t = await call('/auth/v1/verify', { method: 'POST', body: { type: 'email', email: String(email || '').trim(), token } });
      write(sessionFrom(t));
    },

    /**
     * A current access token: renewed if it's about to run out. Offline, the
     * saved one is returned as it is. A refresh token Supabase refuses (signed
     * out elsewhere, or the account was removed) signs this device out.
     */
    async token() {
      const s = read();
      if (!s) return null;
      if (s.expires_at - EARLY > now() / 1000) return s.access_token;
      refreshing ||= (async () => {
        try {
          const t = await call('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: s.refresh_token } });
          const next = sessionFrom(t);
          write(next);
          return next.access_token;
        } catch (err) {
          if (err.status >= 400 && err.status < 500) {
            write(null);
            return null;
          }
          return s.access_token; // offline or a hiccup: try again next time
        } finally {
          refreshing = null;
        }
      })();
      return refreshing;
    },

    /** Ask the database (signed in). path: "app_secrets?select=value&name=eq.x". */
    async rest(path, opts = {}) {
      const token = await auth.token();
      if (!token) throw new AuthError('Signed out', { status: 401 });
      return call(`/rest/v1/${path}`, { ...opts, token });
    },

    /** The events file's password (only readable when signed in). */
    async dataPassword() {
      const rows = await auth.rest('app_secrets?select=value&name=eq.data_password');
      const value = Array.isArray(rows) ? rows[0]?.value : null;
      if (!value) throw new AuthError('The password isn’t in Supabase yet: run “Collect events” once.', { status: 404 });
      return value;
    },

    /** Sign out on this device (and end the session at Supabase when online). */
    async signOut() {
      const s = read();
      write(null);
      if (s) await call('/auth/v1/logout?scope=local', { method: 'POST', token: s.access_token }).catch(() => {});
    },
  };
  return auth;
}

/** The settings, when the publishing workflow wrote them (null otherwise). */
export async function loadAuthConfig() {
  try {
    const { SUPABASE } = await import('./supabase-config.js');
    return SUPABASE?.url && SUPABASE?.key ? SUPABASE : null;
  } catch {
    return null;
  }
}
