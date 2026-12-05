// COPY of lib/corrections.mjs for the web app. Edit lib/corrections.mjs, then run
// node scripts/sync-shared.mjs.

// Type corrections sent from the app ("Wrong type?" → Send fix). They're
// stored in corrections.json and applied after events are sorted into types.
//
// { "corrections": [ { "title": "...", "url": "https://...", "type": "other", "added": "2026-11-29" } ] }
//
// A correction matches an event that has the same link, or the same name
// (ignoring case, punctuation and years), so one fix covers every date of a
// series.

export const norm = (s) => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/\b(19|20)\d\d\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();

/** Check one correction (e.g. from an issue). Returns { correction } or { error }. */
export function validateCorrection(c, typeIds) {
  if (!c || typeof c !== 'object') return { error: 'No correction found' };
  const type = String(c.type || '');
  if (!typeIds.includes(type)) return { error: `Unknown type "${type}"` };
  const title = String(c.title || '').trim().slice(0, 200);
  let url = null;
  if (c.url) {
    try {
      const u = new URL(String(c.url));
      if (u.protocol === 'https:' || u.protocol === 'http:') url = u.href;
    } catch {
      // ignored: a bad link just isn't used for matching
    }
  }
  if (!norm(title) && !url) return { error: 'A correction needs the event name or link' };
  return { correction: { title, url, type, added: String(c.added || new Date().toISOString().slice(0, 10)) } };
}

/** Add or replace a correction (same name or link → the newest wins). */
export function addCorrection(file, c) {
  const list = (file?.corrections || []).filter((x) => !((x.url && x.url === c.url) || (norm(x.title) && norm(x.title) === norm(c.title))));
  return { corrections: [...list, c] };
}

/** Apply corrections to events in place; returns how many changed. */
export function applyCorrections(events, file) {
  const list = file?.corrections || [];
  if (!list.length) return 0;
  const byUrl = new Map();
  const byTitle = new Map();
  for (const c of list) {
    if (c.url) byUrl.set(c.url, c.type);
    if (norm(c.title)) byTitle.set(norm(c.title), c.type);
  }
  let n = 0;
  for (const e of events) {
    let type = null;
    for (const s of e.sources || []) if (byUrl.has(s.url)) type = byUrl.get(s.url);
    if (!type) type = byTitle.get(norm(e.title)) || null;
    if (type && type !== e.type) {
      e.type = type;
      e.typeCorrected = true;
      n++;
    } else if (type) {
      e.typeCorrected = true;
    }
  }
  return n;
}
