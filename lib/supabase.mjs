// The collector's one job in Supabase: keep the events file's password there
// (table app_secrets, readable only by signed-in friends), so the app can
// unlock the file after sign-in without anyone typing it. Changing the
// DATA_PASSWORD secret changes it here too at the next collection. The daily
// call also keeps the free Supabase project from being paused.
//
// Needs SUPABASE_URL and SUPABASE_SECRET_KEY (GitHub secrets). The secret key
// is only ever sent to Supabase, and never printed.

/**
 * The project's address from what was pasted into SUPABASE_URL: the API
 * address ("https://abcdefgh.supabase.co", maybe with "/rest/v1/" after it)
 * or the dashboard's ("https://supabase.com/dashboard/project/abcdefgh").
 * { url } or { error } (the error says what's off without repeating it).
 */
export function projectUrl(raw) {
  const s = String(raw || '').trim().replace(/^["'<]+|["'>]+$/g, '');
  if (!s) return { error: 'SUPABASE_URL is empty' };
  const dash = s.match(/supabase\.com\/dashboard\/project\/([a-z0-9]{8,40})\b/i);
  if (dash) return { url: `https://${dash[1].toLowerCase()}.supabase.co` };
  const api = s.match(/^(?:https?:\/\/)?([a-z0-9-]{8,40})\.supabase\.(?:co|in)\b/i);
  if (api) return { url: `https://${api[1].toLowerCase()}.supabase.co` };
  const hint = /^sb_|^eyJ/.test(s) ? 'it holds a key, not the project address'
    : !/supabase/i.test(s) ? 'it doesn’t mention supabase at all'
      : 'it isn’t the Project URL';
  return { error: `SUPABASE_URL should be the Project URL, like https://abcdefgh.supabase.co (${hint}; it's under Project Settings → Data API)` };
}

/** { ok, message }; does nothing (ok: null) when Supabase isn't set up. */
export async function publishDataPassword(env, doFetch = fetch) {
  const key = String(env.SUPABASE_SECRET_KEY || '').trim();
  const password = env.DATA_PASSWORD;
  const missing = [!String(env.SUPABASE_URL || '').trim() && 'SUPABASE_URL', !key && 'SUPABASE_SECRET_KEY'].filter(Boolean);
  if (missing.length) return { ok: null, message: `not set up: the ${missing.join(' and ')} secret${missing.length > 1 ? 's are' : ' is'} missing or empty` };
  if (!password) return { ok: null, message: 'No DATA_PASSWORD: nothing to put in Supabase' };
  const { url, error } = projectUrl(env.SUPABASE_URL);
  if (error) return { ok: false, message: error };
  if (key.startsWith('sb_publishable_')) return { ok: false, message: 'SUPABASE_SECRET_KEY holds the publishable key: it needs the secret one (sb_secret_…)' };
  try {
    const res = await doFetch(`${url}/rest/v1/app_secrets?on_conflict=name`, {
      method: 'POST',
      headers: { apikey: key, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({ name: 'data_password', value: password, updated_at: new Date().toISOString() }),
    });
    if (!res.ok) return { ok: false, message: `Supabase answered HTTP ${res.status}` };
    return { ok: true, message: 'Password for the app is up to date in Supabase' };
  } catch (err) {
    return { ok: false, message: `Couldn’t reach Supabase (${err.name || 'error'})` };
  }
}
