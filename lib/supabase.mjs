// The collector's one job in Supabase: keep the events file's password there
// (table app_secrets, readable only by signed-in friends), so the app can
// unlock the file after sign-in without anyone typing it. Changing the
// DATA_PASSWORD secret changes it here too at the next collection. The daily
// call also keeps the free Supabase project from being paused.
//
// Needs SUPABASE_URL and SUPABASE_SECRET_KEY (GitHub secrets). The secret key
// is only ever sent to Supabase, and never printed.

/** { ok, message }; does nothing (ok: null) when Supabase isn't set up. */
export async function publishDataPassword(env, doFetch = fetch) {
  const url = String(env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const key = String(env.SUPABASE_SECRET_KEY || '').trim();
  const password = env.DATA_PASSWORD;
  if (!url || !key) return { ok: null, message: 'Supabase not set up (SUPABASE_URL, SUPABASE_SECRET_KEY)' };
  if (!password) return { ok: null, message: 'No DATA_PASSWORD: nothing to put in Supabase' };
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url)) return { ok: false, message: 'SUPABASE_URL should look like https://abcdefgh.supabase.co' };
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
