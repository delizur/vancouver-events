#!/usr/bin/env node
// Saves the fixes approved in the app (Supabase table "suggestions": wrong
// type, wrong area, remove or restore an event) in the repository's
// correction files, so they last and have a history. Run by the nightly
// collection before it collects (.github/workflows/collect.yml).
//
// Each fix goes through the same script a GitHub issue from the app used to
// (add-correction, add-area-fix, add-removal), with the same checks; what it
// says is kept with the suggestion (shown to the owner), and the suggestion is
// marked saved. Ideas aren't fixes: they're left alone.
//
// Needs SUPABASE_URL and SUPABASE_SECRET_KEY (and DATA_PASSWORD, which the
// scripts use for today's published events).

import { execFile } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { projectUrl } from '../lib/supabase.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const RUN = {
  type: ['add-correction.mjs', 'Type fix: (from the app)'],
  area: ['add-area-fix.mjs', 'Area fix: (from the app)'],
  remove: ['add-removal.mjs', 'Remove event: (from the app)'],
  restore: ['add-removal.mjs', 'Restore event: (from the app)'],
};

/** The script's input, as a GitHub issue from the app would have given it. */
export const issueFor = (s) => ({ ISSUE_TITLE: RUN[s.kind][1], ISSUE_BODY: `\`\`\`json\n${JSON.stringify(s.payload)}\n\`\`\`\n` });

/** Run one approved fix through its script: { ok, text }. */
export function saveOne(s, env = process.env, run = execFile) {
  const [script] = RUN[s.kind];
  return new Promise((resolve) => {
    run(process.execPath, [path.join(HERE, script)], { env: { ...env, ...issueFor(s) }, timeout: 120000, maxBuffer: 4 << 20 }, (err, stdout = '', stderr = '') => {
      const text = String(stdout).trim() || (err ? `Not saved: the script stopped (${String(stderr).trim().split('\n').pop() || err.message}).` : 'Saved.');
      resolve({ ok: !err, text });
    });
  });
}

/** Approved, unsaved fixes (oldest first), and a way to mark each saved. */
export function suggestionsApi(env, doFetch = fetch) {
  const { url, error } = projectUrl(env.SUPABASE_URL);
  const key = String(env.SUPABASE_SECRET_KEY || '').trim();
  if (error || !key) return null;
  const headers = { apikey: key, 'Content-Type': 'application/json' };
  return {
    async approved() {
      const res = await doFetch(`${url}/rest/v1/suggestions?select=id,kind,payload&status=eq.approved&saved_at=is.null&kind=in.(type,area,remove,restore)&order=decided_at.asc.nullsfirst,id.asc&limit=200`, { headers });
      if (!res.ok) throw new Error(`Supabase answered HTTP ${res.status}`);
      return res.json();
    },
    async markSaved(id, result) {
      const res = await doFetch(`${url}/rest/v1/suggestions?id=eq.${Number(id)}`, {
        method: 'PATCH',
        headers: { ...headers, Prefer: 'return=minimal' },
        body: JSON.stringify({ saved_at: new Date().toISOString(), result: String(result).slice(0, 2000) }),
      });
      if (!res.ok) throw new Error(`Supabase answered HTTP ${res.status}`);
    },
  };
}

async function main() {
  const api = suggestionsApi(process.env);
  if (!api) {
    console.log('· Approved fixes: Supabase not set up, nothing to save.');
    return;
  }
  let list;
  try {
    list = await api.approved();
  } catch (err) {
    console.log(`✗ Approved fixes: couldn't read them (${err.message}). They'll be saved next time.`);
    return;
  }
  if (!list.length) {
    console.log('· Approved fixes: none waiting.');
    return;
  }
  let saved = 0;
  for (const s of list) {
    if (!RUN[s.kind]) continue;
    const { ok, text } = await saveOne(s);
    if (ok) saved++;
    try {
      await api.markSaved(s.id, text);
    } catch (err) {
      console.log(`  #${s.id}: saved in the files, but not marked in Supabase (${err.message}).`);
    }
    console.log(`  #${s.id} (${s.kind}): ${ok ? 'saved' : 'not saved'}`);
  }
  console.log(`✓ Approved fixes: ${saved} of ${list.length} saved in the correction files.`);
}

if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))) main();
