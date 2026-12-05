#!/usr/bin/env node
// Writes docs/js/supabase-config.js (the app's sign-in settings) from the
// SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY secrets, while the site is being
// published (.github/workflows/pages.yml). The file is never committed.
//
// The publishable key is made to be in a web page: it only lets the app ask,
// and the database's rules decide what a signed-in friend may see. The secret
// key must never be in the page, so it's refused here.

import { writeFile } from 'node:fs/promises';
import path from 'node:path';

/** { text } for the file, or { error }. */
export function supabaseConfig(env) {
  const url = String(env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const key = String(env.SUPABASE_PUBLISHABLE_KEY || '').trim();
  if (!url && !key) return { error: 'SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY are not set: the app keeps its password screen' };
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url)) return { error: 'SUPABASE_URL should look like https://abcdefgh.supabase.co' };
  if (/^sb_secret_/.test(key) || /service_role/.test(key)) return { error: 'SUPABASE_PUBLISHABLE_KEY holds a SECRET key. It must never be in the web page: put the publishable one (sb_publishable_…) there' };
  if (!/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) return { error: 'SUPABASE_PUBLISHABLE_KEY should start with sb_publishable_' };
  return { text: `// Written while publishing (scripts/write-supabase-config.mjs). Not in the repository.\nexport const SUPABASE = ${JSON.stringify({ url, key })};\n` };
}

async function main() {
  const out = process.argv[2] || path.join('docs', 'js', 'supabase-config.js');
  const { text, error } = supabaseConfig(process.env);
  if (error) {
    console.log(`Sign-in settings not written: ${error}.`);
    // A secret key in the wrong place stops the publishing, so it can't go out.
    process.exit(/SECRET/.test(error) ? 1 : 0);
  }
  await writeFile(out, text);
  console.log('Sign-in settings written for the app.');
}

if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))) main();
