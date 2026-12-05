// The password screen. When the site's data is encrypted (data/events.enc.json),
// nothing is shown until the password unlocks it; the key is then remembered
// on this device. Sites without encrypted data open straight away.

import { keyFromPassword, importKey, exportKey, decryptJson, isEnvelope } from './crypto.js';

const KEY = 've.key.v1'; // the unlock key (not the password) for this device
const PROTECTED = 've.protected.v1'; // this site has asked for a password before

const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
  del: (k) => { try { localStorage.removeItem(k); } catch { /* private mode */ } },
};

export class LockedError extends Error {}

/** True once this device has unlocked the site (or the site has no password). */
export const isProtected = () => store.get(PROTECTED) === '1';
export const hasSavedKey = () => !!store.get(KEY);

export function forgetPassword() {
  store.del(KEY);
}

async function savedKey() {
  const b64 = store.get(KEY);
  if (!b64) return null;
  try {
    return await importKey(b64);
  } catch {
    return null;
  }
}

/**
 * Load the events: the encrypted file if there is one (decrypted with this
 * device's key), otherwise the plain one. Throws LockedError when a password
 * is needed.
 */
export async function fetchEvents(base, { fresh = false } = {}) {
  const cache = fresh ? 'reload' : 'no-cache';
  const res = await fetch(`${base}events.enc.json`, { cache });
  if (res.ok) {
    const envelope = await res.json();
    if (isEnvelope(envelope)) {
      store.set(PROTECTED, '1');
      const key = await savedKey();
      if (!key) throw new LockedError('Password needed', { cause: envelope });
      try {
        return await decryptJson(envelope, key);
      } catch {
        forgetPassword(); // the password was changed: ask again
        throw new LockedError('Password needed', { cause: envelope });
      }
    }
  }
  const plain = await fetch(`${base}events.json`, { cache });
  if (!plain.ok) throw new Error(`HTTP ${plain.status}`);
  store.set(PROTECTED, '0'); // not (or no longer) password-protected
  return plain.json();
}

/**
 * Unlock with a password this app was given (by Supabase, when signed in)
 * instead of one typed in. Remembers the key; throws if it doesn't fit.
 * `envelope` is the encrypted events file (fetched when not given).
 */
export async function unlockWith(password, envelope, base = 'data/') {
  if (!envelope) {
    const res = await fetch(`${base}events.enc.json`, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    envelope = await res.json();
  }
  const key = await keyFromPassword(password);
  const data = await decryptJson(envelope, key);
  store.set(KEY, await exportKey(key));
  store.set(PROTECTED, '1');
  return data;
}

/**
 * Show the password screen until the right password is typed. Resolves with
 * the decrypted data. `envelope` is the encrypted events file.
 */
export function askPassword(envelope, base = 'data/') {
  const root = document.getElementById('lock');
  const form = root.querySelector('form');
  const input = form.elements.password;
  const err = root.querySelector('.err');
  const btn = form.querySelector('button[type=submit]');
  document.documentElement.classList.add('locked');
  document.documentElement.classList.remove('gate');
  root.hidden = false;
  input.focus();
  return new Promise((resolve) => {
    form.onsubmit = async (ev) => {
      ev.preventDefault();
      err.textContent = '';
      btn.disabled = true;
      btn.textContent = 'Unlocking…';
      try {
        if (!envelope) {
          // Not loaded yet (e.g. offline when the app opened): try now.
          try {
            const res = await fetch(`${base}events.enc.json`, { cache: 'no-cache' });
            envelope = await res.json();
          } catch {
            err.textContent = 'Can’t reach the internet to check the password. Connect and try again.';
            return;
          }
        }
        const key = await keyFromPassword(input.value);
        const data = await decryptJson(envelope, key);
        store.set(KEY, await exportKey(key));
        input.value = '';
        root.hidden = true;
        document.documentElement.classList.remove('locked');
        resolve(data);
      } catch {
        err.textContent = 'That password isn’t right. Try again.';
        input.select();
      } finally {
        btn.disabled = false;
        btn.textContent = 'Unlock';
      }
    };
  });
}
