// Password protection of the published data (docs/js/crypto.js and the
// collector). Uses an invented test password, never the real one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { keyFromPassword, encryptJson, decryptJson, exportKey, importKey, isEnvelope } from '../docs/js/crypto.js';
import { main } from '../collect.mjs';

const FAST = 1000; // fewer rounds just to keep the tests quick

test('encrypted data opens only with the right password', async () => {
  const key = await keyFromPassword('[TEST] correct horse', FAST);
  const env = await encryptJson({ events: [{ title: 'Secret show' }] }, key);
  assert.ok(isEnvelope(env));
  assert.ok(!JSON.stringify(env).includes('Secret show'), 'the title is not readable');
  assert.deepEqual(await decryptJson(env, key), { events: [{ title: 'Secret show' }] });
  const wrong = await keyFromPassword('[TEST] wrong', FAST);
  await assert.rejects(decryptJson(env, wrong));
  // A remembered key (what the device stores) still opens tomorrow's file.
  const again = await importKey(await exportKey(key));
  assert.deepEqual(await decryptJson(await encryptJson({ n: 2 }, key), again), { n: 2 });
});

test('the same password always makes the same key (so a device stays unlocked)', async () => {
  const a = await exportKey(await keyFromPassword('[TEST] pw', FAST));
  const b = await exportKey(await keyFromPassword('[TEST] pw', FAST));
  assert.equal(a, b);
});

test('with DATA_PASSWORD set and encrypt on, the collector publishes only encrypted files', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 've-enc-'));
  try {
    // A live-style run limited to a source that needs no network (not set up).
    await main(['--only', 'ical', '--out', dir, '--today', '2026-11-29'], { DATA_PASSWORD: '[TEST] pw' }, { encrypt: true });
    const files = await readdir(dir);
    assert.ok(files.includes('events.enc.json'));
    assert.ok(!files.includes('events.json'), 'no plain copy');
    const enc = JSON.parse(await readFile(path.join(dir, 'events.enc.json'), 'utf8'));
    assert.ok(isEnvelope(enc));
    const src = JSON.parse(await readFile(path.join(dir, 'sources', 'ical.json'), 'utf8'));
    assert.ok(isEnvelope(src), 'per-source files are encrypted too');
    const data = await decryptJson(enc, await keyFromPassword('[TEST] pw'));
    assert.ok(Array.isArray(data.events));

    // Encryption turned off (password still set): plain files, the encrypted one removed.
    await main(['--only', 'ical', '--out', dir, '--today', '2026-11-29'], { DATA_PASSWORD: '[TEST] pw' }, { encrypt: false });
    const after = await readdir(dir);
    assert.ok(after.includes('events.json') && !after.includes('events.enc.json'));
    assert.ok(!isEnvelope(JSON.parse(await readFile(path.join(dir, 'sources', 'ical.json'), 'utf8'))));

    // Without the password: plain files too.
    await main(['--only', 'ical', '--out', dir, '--today', '2026-11-29'], {}, { encrypt: true });
    assert.ok((await readdir(dir)).includes('events.json'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
