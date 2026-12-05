// The Supabase database file: every table is private (row-level security on,
// nothing for signed-out visitors), and only the owner decides suggestions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const sql = readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8');
const tables = [...sql.matchAll(/create table if not exists public\.(\w+)/g)].map((m) => m[1]);

test('every table has row-level security and nothing for signed-out visitors', () => {
  assert.deepEqual(tables, ['profiles', 'user_data', 'suggestions', 'app_secrets']);
  for (const t of tables) {
    assert.ok(sql.includes(`alter table public.${t} enable row level security;`), `${t}: RLS`);
    assert.match(sql, new RegExp(`revoke all on [^;]*public\\.${t}\\b[^;]* from anon;`), `${t}: anon revoked`);
  }
  assert.doesNotMatch(sql, /\bto anon\b|\bto public\b/, 'no rule for signed-out visitors');
});

test('only the owner approves; members add pending suggestions and see their own and approved ones', () => {
  assert.match(sql, /"suggestions: decide" on public\.suggestions for update to authenticated\s+using \(public\.is_owner\(\)\) with check \(public\.is_owner\(\)\)/);
  assert.match(sql, /"suggestions: add"[^;]*with check \(user_id = auth\.uid\(\) and \(status = 'pending' or public\.is_owner\(\)\)\)/);
  assert.match(sql, /"suggestions: read"[^;]*using \(user_id = auth\.uid\(\) or status = 'approved' or public\.is_owner\(\)\)/);
  assert.match(sql, /"user_data: own"[^;]*using \(user_id = auth\.uid\(\)\) with check \(user_id = auth\.uid\(\)\)/);
  // A signed-in member can't change a role; the SQL Editor (nobody signed in) can, to set the owner.
  assert.match(sql, /new\.role is distinct from old\.role and auth\.uid\(\) is not null and not public\.is_owner\(\)/);
  // The password is only read in the app; nothing lets a person write it.
  assert.doesNotMatch(sql, /on public\.app_secrets for (insert|update|delete|all)/);
});
