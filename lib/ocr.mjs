// Reads text from images with Tesseract OCR (free, installed in the GitHub
// Actions job). Results are cached by Instagram media id in cache/ocr.json so
// no image is read twice.

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const run = promisify(execFile);
// Page mode 6 ("a single uniform block of text") reads listing slides best.
const PSM = '6';
// Cache entries older than this are dropped.
const KEEP_DAYS = 45;

/** Is the `tesseract` program installed? */
export async function ocrAvailable() {
  try {
    await run('tesseract', ['--version'], { timeout: 10000 });
    return true;
  } catch {
    return false;
  }
}

/** Download an image and return Tesseract's text for it. */
export async function ocrImage(url, { ua } = {}) {
  const res = await fetch(url, { headers: { 'User-Agent': ua || 'VancouverEventsCalendar' }, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`image download failed (HTTP ${res.status})`);
  const file = path.join(tmpdir(), `ve-ocr-${process.pid}-${Date.now()}.img`);
  await writeFile(file, Buffer.from(await res.arrayBuffer()));
  try {
    const { stdout } = await run('tesseract', [file, 'stdout', '--psm', PSM, '-l', 'eng'], { timeout: 60000, maxBuffer: 4 * 1024 * 1024 });
    return stdout;
  } finally {
    await rm(file, { force: true });
  }
}

/** { mediaId: { text, at } } from cache/ocr.json (or empty). */
export async function readOcrCache(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return {};
  }
}

export async function writeOcrCache(file, cache, now = Date.now()) {
  const keep = {};
  for (const [k, v] of Object.entries(cache)) {
    if (v && v.at && now - Date.parse(v.at) <= KEEP_DAYS * 86400000) keep[k] = v;
  }
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(keep, null, 1));
}
