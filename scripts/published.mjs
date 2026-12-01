// Reading and changing the published events from the fix scripts (encrypted
// or not), shared by add-correction.mjs and add-removal.mjs.

import { readFile, readdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { keyFromPassword, encryptJson, decryptJson, isEnvelope } from '../docs/js/crypto.js';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PLAIN = path.join(ROOT, 'docs', 'data', 'events.json');
const ENC = path.join(ROOT, 'docs', 'data', 'events.enc.json');

export function parseIssueBody(body) {
  const m = String(body || '').match(/```(?:json)?\s*([\s\S]*?)```/);
  if (!m) return null;
  try {
    return JSON.parse(m[1]);
  } catch {
    return null;
  }
}

/** "@name" -> the same text without notifying a GitHub user. */
export const quiet = (text) => String(text).replace(/@(?=[A-Za-z0-9])/g, '@\u200b');

export async function readJson(file, fallback) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}

const getKey = () => (process.env.DATA_PASSWORD ? keyFromPassword(process.env.DATA_PASSWORD) : null);

/** { data, save } of the published events, or null if there are none yet. */
export async function openPublished() {
  try {
    if (process.env.DATA_PASSWORD && existsSync(ENC)) {
      const key = await getKey();
      const data = await decryptJson(JSON.parse(await readFile(ENC, 'utf8')), key);
      return { data, save: async () => writeFile(ENC, JSON.stringify(await encryptJson(data, key))) };
    }
    const data = JSON.parse(await readFile(PLAIN, 'utf8'));
    return { data, save: () => writeFile(PLAIN, JSON.stringify(data, null, 1)) };
  } catch {
    return null;
  }
}

/** Every event from the latest collection, with its source categories. */
export async function collectedEvents() {
  const dir = path.join(ROOT, 'docs', 'data', 'sources');
  const key = await getKey();
  const out = [];
  for (const file of await readdir(dir).catch(() => [])) {
    try {
      let data = JSON.parse(await readFile(path.join(dir, file), 'utf8'));
      if (isEnvelope(data)) data = key ? await decryptJson(data, key) : null;
      for (const e of data?.events || []) out.push({ ...e, _src: e._src || data.id });
    } catch {
      // unreadable source file: skip it
    }
  }
  return out;
}
