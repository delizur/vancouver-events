#!/usr/bin/env node
// Swaps the Instagram (Meta) long-lived user token for a fresh 60-day one.
// Run weekly by .github/workflows/renew-instagram-token.yml.
//
//   node scripts/renew-instagram-token.mjs <output-file>
//
// Reads INSTAGRAM_ACCESS_TOKEN, META_APP_ID and META_APP_SECRET from the
// environment and writes the new token to <output-file> (never to the log).

import { writeFile } from 'node:fs/promises';
import { GRAPH } from '../sources/instagram.mjs';

const { INSTAGRAM_ACCESS_TOKEN: token, META_APP_ID: appId, META_APP_SECRET: secret } = process.env;
const outFile = process.argv[2];

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

if (!outFile) fail('Usage: renew-instagram-token.mjs <output-file>');
if (!token) fail('The INSTAGRAM_ACCESS_TOKEN secret is missing.');
if (!appId || !secret) fail('Add the META_APP_ID and META_APP_SECRET secrets (see README) so the token can be renewed.');

const url = `${GRAPH}/oauth/access_token?${new URLSearchParams({
  grant_type: 'fb_exchange_token', client_id: appId, client_secret: secret, fb_exchange_token: token,
})}`;
const res = await fetch(url);
const body = await res.json().catch(() => ({}));
if (!res.ok || !body.access_token) {
  // Meta's message only; it never contains the token or the secret.
  fail(`Meta refused to renew the token: ${body.error?.message || `HTTP ${res.status}`}. If it has already expired, make a new one (see README).`);
}
await writeFile(outFile, body.access_token, { mode: 0o600 });
const days = body.expires_in ? Math.round(body.expires_in / 86400) : null;
console.log(`Renewed. The new token lasts ${days ? `about ${days} days` : 'until Meta cancels it'}.`);
