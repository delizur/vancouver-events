#!/usr/bin/env node
// Collects events from every source, merges duplicates, sorts them into types
// and writes docs/data/events.json for the app.
//
//   node collect.mjs                 live run (what the daily GitHub job does)
//   node collect.mjs --offline       use the saved files in fixtures/ instead
//   node collect.mjs --only showpass run one source
//
// A source that fails keeps the events it collected last time, and its status
// (with the time it last worked) is written next to the events.

import { readFile, writeFile, mkdir, appendFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { makeEvent, priceLabel, isContinuous } from './lib/event.mjs';
import { resolveDateOptions } from './lib/twiv.mjs';
import { borrowLocations } from './lib/location.mjs';
import { nonEventReason } from './lib/nonevent.mjs';
import { applyCorrections } from './lib/corrections.mjs';
import { applyRemovals, publicList } from './lib/removals.mjs';
import { findPostDetails } from './lib/postsearch.mjs';
import { timeText, sourceLinks, moreText } from './docs/js/format.js';
import { keyFromPassword, encryptJson, decryptJson, isEnvelope } from './docs/js/crypto.js';
import { classify, TYPES } from './lib/classify.mjs';
import { dedupe } from './lib/dedupe.mjs';
import { todayLocal, addDays, TZ } from './lib/time.mjs';
import { userAgent, redact } from './lib/http.mjs';
import { publishDataPassword } from './lib/supabase.mjs';

import * as ticketmaster from './sources/ticketmaster.mjs';
import * as showpass from './sources/showpass.mjs';
import * as cityofvancouver from './sources/cityofvancouver.mjs';
import * as ical from './sources/ical.mjs';
import * as venues from './sources/venues.mjs';
import * as guides from './sources/guides.mjs';
import * as instagram from './sources/instagram.mjs';
import * as tavily from './sources/tavily.mjs';

export const SOURCES = [ticketmaster, showpass, cityofvancouver, venues, guides, ical, instagram, tavily];

const ROOT = path.dirname(fileURLToPath(import.meta.url));

function args(argv) {
  const a = { offline: false, only: null, out: null, today: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--offline') a.offline = true;
    else if (argv[i] === '--only') a.only = argv[++i];
    else if (argv[i] === '--out') a.out = argv[++i];
    else if (argv[i] === '--today') a.today = argv[++i]; // for tests: pretend it's this date
  }
  return a;
}

async function readJson(file, fallback = null) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}

async function loadFixture(src) {
  const meta = (await readJson(path.join(ROOT, 'fixtures', 'index.json'), {}))[src.id] || {};
  const file = path.join(ROOT, 'fixtures', src.fixture);
  const text = await readFile(file, 'utf8');
  return { data: src.fixture.endsWith('.json') ? JSON.parse(text) : text, test: meta.test !== false, note: meta.note };
}

/**
 * A source that looks at a different part of the web each day (web search):
 * upcoming events it found earlier are kept for `days` days, unless their
 * page was read again today (then today's reading counts).
 */
export function carryOver(previous, current, readUrls, from, days) {
  const ids = new Set(current.map((e) => e.id));
  const urls = new Set([...(readUrls || []), ...current.flatMap((e) => (e.sources || []).map((s) => s.url))]);
  const oldest = addDays(from, -days);
  return (previous || []).map((e) => ({ ...e, _found: e._found || addDays(from, -1) }))
    .filter((e) => (e.endDate || e.date) >= from && e._found >= oldest && !ids.has(e.id) && !(e.sources || []).some((s) => urls.has(s.url)));
}

/** Run one source. Never throws: problems become a status. */
export async function runSource(src, ctx, previous) {
  const now = new Date().toISOString();
  const opts = ctx.config.sources?.[src.id] || {};
  const base = { id: src.id, name: src.name, lastAttempt: now, lastSuccess: previous?.lastSuccess || null };

  if (opts.enabled === false) {
    return { status: { ...base, status: 'disabled', count: 0, message: 'Turned off in config.json' }, events: [] };
  }
  if (!ctx.offline && src.keyName && !ctx.env[src.keyName]) {
    return {
      status: { ...base, status: 'not_configured', count: 0, message: `Add the ${src.keyName} secret to turn this on` },
      events: [],
    };
  }
  // A source with nothing to read yet (no feeds listed, no account set up).
  const missing = !ctx.offline && src.notConfigured ? src.notConfigured(ctx) : null;
  if (missing) {
    return { status: { ...base, status: 'not_configured', count: 0, message: missing }, events: [] };
  }

  try {
    let raw;
    if (ctx.offline) {
      const fx = await loadFixture(src);
      raw = src.parse(fx.data, { ...ctx, test: fx.test });
    } else {
      raw = await src.collect({ ...ctx, previousEvents: previous?.events || [] });
    }
    // Not events at all: memberships, fees, passes... (counted by reason).
    const skipped = { ...(raw.skipped || {}) };
    const kept = raw.filter((r) => {
      const why = nonEventReason(r.title);
      if (why) skipped[why] = (skipped[why] || 0) + 1;
      return !why;
    });
    // Sorted into a type here, while the full description is still at hand
    // (the stored one is shortened).
    const events = kept.map((r) => {
      const ev = makeEvent(r);
      if (ev && !ev.type) ev.type = classify({ ...ev, description: typeof r.description === 'string' ? r.description : ev.description });
      if (ev) ev._src = src.id; // which source, for precedence when duplicates merge
      return ev;
    }).filter(Boolean);
    const dropped = kept.length - events.length;
    const notes = [];
    const carried = ctx.offline || !src.carryDays ? [] : carryOver(previous?.events, events, raw.readUrls, ctx.from, src.carryDays);
    if (src.carryDays) for (const e of events) e._found = ctx.from;
    if (carried.length) notes.push(`${events.length} found today, ${carried.length} still coming up from earlier searches`);
    events.push(...carried);
    if (dropped) notes.push(`${dropped} listing(s) skipped (no date or no link)`);
    for (const w of raw.warnings || []) notes.push(w);
    if (raw.posts?.length) notes.push(`${raw.posts.length} recent post(s) without a clear date: listed under "Check post for details"`);
    const nSkipped = Object.values(skipped).reduce((a, b) => a + b, 0);
    if (nSkipped) {
      notes.push(`${nSkipped} listing(s) left out (not events or no date): `
        + Object.entries(skipped).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', '));
    }

    // A source that suddenly returns nothing is more likely broken than empty.
    const prevCount = previous?.events?.length || 0;
    if (!ctx.offline && events.length === 0 && prevCount >= 10) {
      return {
        status: { ...base, status: 'error', count: prevCount, message: 'Returned no events this time; kept the previous ones' },
        events: previous.events,
        posts: previous.posts || [],
      };
    }

    return {
      status: {
        ...base,
        status: 'ok',
        lastSuccess: now,
        count: events.length,
        message: notes.length ? notes.join('; ') : null,
        skipped: nSkipped ? skipped : undefined,
      },
      events,
      posts: raw.posts || [],
    };
  } catch (err) {
    const kept = (previous?.events || []).filter((e) => (e.endDate || e.date) >= ctx.from);
    return {
      status: {
        ...base,
        status: 'error',
        count: kept.length,
        message: `${redact(err.message || String(err))}${kept.length ? ' (showing events from the last successful update)' : ''}`,
      },
      events: kept,
      posts: previous?.posts || [],
    };
  }
}

/**
 * Events that already happened, kept from the previous output so the
 * calendar still shows the last `daysBehind` days (sources only list
 * upcoming events). Not added again if a source still lists them.
 */
export function pastEvents(previous, current, ctx) {
  if (!ctx.keepFrom || !previous?.length) return [];
  const ids = new Set(current.map((e) => e.id));
  return previous.filter((e) => {
    const end = e.endDate || e.date;
    return end < ctx.from && end >= ctx.keepFrom && !ids.has(e.id);
  });
}

export function buildOutput(perSource, ctx, previousEvents = []) {
  const all = [];
  for (const { events } of perSource) {
    for (const e of events) {
      const copy = structuredClone(e);
      copy.type = copy._typeFixed || (copy.type && copy.type !== 'other') ? copy.type : classify(copy);
      all.push(copy);
    }
  }
  const merged = dedupe(resolveDateOptions(all))
    .filter((e) => (e.endDate || e.date) >= ctx.from && e.date <= ctx.to)
    .map((e) => {
      const { _hints, _typeFixed, _src, _found, _dateOptions, _slide, _ocr, ...rest } = e;
      rest.priceLabel = priceLabel(rest.price);
      if (rest.listings) rest.listings = rest.listings.map(({ price, ...l }) => ({ ...l, priceLabel: priceLabel(price) }));
      return rest;
    });
  const events = [...merged, ...pastEvents(previousEvents, merged, ctx)]
    .sort((a, b) => a.date.localeCompare(b.date)
      || (a.start || '').localeCompare(b.start || '')
      || a.title.localeCompare(b.title));
  // Your "wrong type" fixes from the app (corrections.json) have the last word.
  applyCorrections(events, ctx.corrections);
  // Long runs that aren't drop-in-any-day (a theatre run): "Multiple dates".
  for (const e of events) {
    if (e.longRunning && !isContinuous(e)) Object.assign(e, { longRunning: false, multipleDates: true, start: null, end: null });
  }
  // A venue's address from its other listings.
  borrowLocations(events);
  // Events you removed for every device (removals.json).
  const left = applyRemovals(events, ctx.removals).events;

  return {
    generatedAt: new Date().toISOString(),
    timezone: TZ,
    window: { from: ctx.from, to: ctx.to, pastFrom: ctx.keepFrom },
    testData: ctx.offline || undefined,
    types: TYPES,
    sources: perSource.map((p) => p.status),
    events: left,
    removals: publicList(ctx.removals),
    // Neighbourhoods you corrected (areas.json), for the app's Areas tab.
    areaFixes: (ctx.areaFixes?.fixes || []).map(({ venue, title, area }) => ({ venue, title, area })),
    // Recent posts with no clear date ("Check post for details").
    posts: perSource.flatMap((p) => (p.posts || []).map((post) => ({ ...post, source: p.status.name }))),
  };
}

function summaryMarkdown(out, { listEvents = true } = {}) {
  const lines = [];
  lines.push(`## Vancouver events update`);
  if (out.testData) lines.push(`> **TEST DATA** — built from saved sample files, not a live collection.`);
  lines.push('', '| Source | Status | Events | Last worked | Note |', '|---|---|---|---|---|');
  for (const s of out.sources) {
    lines.push(`| ${s.name} | ${s.status} | ${s.count} | ${s.lastSuccess ? s.lastSuccess.slice(0, 16).replace('T', ' ') + ' UTC' : '—'} | ${s.message || ''} |`);
  }
  const byType = {};
  for (const e of out.events) byType[e.type] = (byType[e.type] || 0) + 1;
  lines.push('', `**${out.events.length} events** from ${out.window.from} to ${out.window.to}: `
    + TYPES.filter((t) => byType[t.id]).map((t) => `${t.label} ${byType[t.id]}`).join(' · '));
  if (!listEvents) {
    lines.push('', '_Event list not shown: the data is password-protected._');
    return lines.join('\n') + '\n';
  }
  lines.push('', '| Date | Time | Type | Event | Venue | Sources |', '|---|---|---|---|---|---|');
  for (const e of out.events.slice(0, 25)) {
    const date = e.endDate && (e.multiDay || e.multipleDates) ? `${e.date} → ${e.endDate}` : e.date;
    const links = sourceLinks(e.sources).map((s) => `[${s.name}](${s.url})${s.more ? ' ' + moreText(s.more) : ''}`).join(', ');
    lines.push(`| ${date} | ${timeText(e)} | ${e.type} | ${e.title.replace(/\|/g, '/')} | ${(e.venue || '').replace(/\|/g, '/')} | ${links} |`);
  }
  return lines.join('\n') + '\n';
}

export async function main(argv = process.argv.slice(2), env = process.env, overrides = {}) {
  const a = args(argv);
  const fromFile = await readJson(path.join(ROOT, 'config.json'));
  if (!fromFile) throw new Error('config.json is missing or not valid JSON');
  const config = { ...fromFile, ...overrides }; // overrides: tests only

  const outDir = path.resolve(ROOT, a.out || (a.offline ? 'sample-output' : 'docs/data'));
  const today = a.today || todayLocal();
  const ctx = {
    config,
    env,
    offline: a.offline,
    from: today,
    to: addDays(today, config.daysAhead || 90),
    keepFrom: addDays(today, -(config.daysBehind ?? 30)),
    ua: userAgent(config),
    corrections: await readJson(path.join(ROOT, 'corrections.json'), { corrections: [] }),
    removals: a.offline ? { removals: [] } : await readJson(path.join(ROOT, 'removals.json'), { removals: [] }),
    areaFixes: await readJson(path.join(ROOT, 'areas.json'), { fixes: [] }),
  };

  await mkdir(path.join(outDir, 'sources'), { recursive: true });

  // With the DATA_PASSWORD secret set, everything published is encrypted
  // (the website asks for the password to read it), unless config.json has
  // "encrypt": false. The password is still used to read older encrypted files.
  const key = env.DATA_PASSWORD && !a.offline ? await keyFromPassword(env.DATA_PASSWORD) : null;
  const encrypt = key && config.encrypt !== false;
  const load = async (file) => {
    const v = existsSync(file) ? await readJson(file) : null;
    if (!isEnvelope(v)) return v;
    if (!key) return null; // encrypted earlier, no password now: start fresh
    try {
      return await decryptJson(v, key);
    } catch {
      return null; // password changed: start fresh
    }
  };
  const save = async (file, value) => writeFile(file, JSON.stringify(encrypt ? await encryptJson(value, key) : value, null, encrypt ? 0 : 1));

  // Signed-in friends' app gets the password from Supabase (lib/supabase.mjs).
  if (!a.offline) {
    const sb = await publishDataPassword(env);
    console.log(`${sb.ok ? '✓' : sb.ok === false ? '✗' : '·'} Supabase: ${sb.message}`);
  }

  const selected = SOURCES.filter((s) => !a.only || s.id === a.only);
  const perSource = [];
  for (const src of SOURCES) {
    const file = path.join(outDir, 'sources', `${src.id}.json`);
    const previous = await load(file);
    let result;
    if (selected.includes(src)) {
      result = await runSource(src, ctx, previous);
      await save(file, { ...result.status, events: result.events, posts: result.posts?.length ? result.posts : undefined });
    } else {
      // --only: other sources keep what they had.
      const { events = [], posts = [], ...status } = previous || { id: src.id, name: src.name, status: 'not_run', count: 0 };
      result = { status, events, posts };
    }
    perSource.push(result);
    const s = result.status;
    console.log(`${s.status === 'ok' ? '✓' : s.status === 'error' ? '✗' : '·'} ${src.name}: ${s.status}, ${s.count} events${s.message ? ' — ' + s.message : ''}`);
  }

  // Unclear Instagram posts: find the event they're about (listed events,
  // then a few web searches a day).
  const ig = perSource.find((p) => p.status.id === 'instagram');
  if (ig?.posts?.length) {
    try {
      const report = await findPostDetails(ig, perSource.flatMap((p) => p.events), ctx, { cacheFile: path.join(ROOT, 'cache', 'post-search.json') });
      if (report) {
        ig.status = { ...ig.status, message: [ig.status.message, report].filter(Boolean).join('; ') };
        console.log(`  Instagram: ${report}`);
      }
    } catch (err) {
      console.log(`  Instagram post matching skipped: ${redact(err.message || String(err))}`);
    }
  }

  // The last output, for the events that have already happened.
  const previousOut = (await load(path.join(outDir, 'events.enc.json'))) || (await load(path.join(outDir, 'events.json')));
  const out = buildOutput(perSource, ctx, previousOut?.events || []);
  // events.enc.json when protected, events.json otherwise (never both).
  const [name, other] = encrypt ? ['events.enc.json', 'events.json'] : ['events.json', 'events.enc.json'];
  await save(path.join(outDir, name), out);
  await rm(path.join(outDir, other), { force: true });
  console.log(`\nWrote ${out.events.length} events to ${path.relative(ROOT, path.join(outDir, name))}${encrypt ? ' (encrypted)' : ''}`);

  // The Actions log of a public repository is public: no event list when protected.
  const md = summaryMarkdown(out, { listEvents: !encrypt });
  if (env.GITHUB_STEP_SUMMARY) await appendFile(env.GITHUB_STEP_SUMMARY, md);
  else if (a.offline) await writeFile(path.join(outDir, 'summary.md'), md);

  const active = out.sources.filter((s) => !['disabled', 'not_configured', 'not_run'].includes(s.status));
  const allFailed = active.length > 0 && active.every((s) => s.status === 'error');
  return allFailed ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().then((code) => process.exit(code), (err) => {
    console.error(err);
    process.exit(1);
  });
}
