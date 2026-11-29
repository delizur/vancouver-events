// Password protection for the published data. The daily job encrypts
// events.json with a key made from the DATA_PASSWORD secret; the app makes the
// same key from the password you type and decrypts it in the browser.
//
// AES-GCM (256-bit) with a key from PBKDF2-SHA-256 (600,000 rounds, so each
// password guess is slow). Works the same in Node 22+ and browsers (WebCrypto).
//
// Envelope: { encrypted: "vancouver-events", v: 1, iv, data }  (base64)

const subtle = globalThis.crypto.subtle;
// Not secret: it only makes the key specific to this app. Kept fixed so a key
// remembered on a device keeps working after each day's update.
const SALT = 'vancouver-events/data/v1';
export const ITERATIONS = 600000;

const enc = new TextEncoder();
const dec = new TextDecoder();

const toB64 = (bytes) => {
  let s = '';
  const b = new Uint8Array(bytes);
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
};
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** Password -> AES key (extractable, so a device can remember it). */
export async function keyFromPassword(password, iterations = ITERATIONS) {
  const base = await subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(SALT), iterations },
    base, { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt'],
  );
}

export async function exportKey(key) {
  return toB64(await subtle.exportKey('raw', key));
}

export async function importKey(b64) {
  return subtle.importKey('raw', fromB64(b64), { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']);
}

export const isEnvelope = (o) => !!o && o.encrypted === 'vancouver-events' && typeof o.data === 'string';

// Encrypted data can't be compressed by the web server, so it is gzipped
// before encrypting (about 4x smaller to download).
async function gzip(bytes, mode) {
  const stream = new Blob([bytes]).stream().pipeThrough(mode === 'in' ? new CompressionStream('gzip') : new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function encryptJson(value, key) {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const packed = await gzip(enc.encode(JSON.stringify(value)), 'in');
  const data = await subtle.encrypt({ name: 'AES-GCM', iv }, key, packed);
  return { encrypted: 'vancouver-events', v: 1, z: 'gzip', iv: toB64(iv), data: toB64(data) };
}

/** Throws if the key (password) is wrong or the data was changed. */
export async function decryptJson(envelope, key) {
  if (!isEnvelope(envelope)) throw new Error('Not an encrypted file');
  let plain = new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv: fromB64(envelope.iv) }, key, fromB64(envelope.data)));
  if (envelope.z === 'gzip') plain = await gzip(plain, 'out');
  return JSON.parse(dec.decode(plain));
}
