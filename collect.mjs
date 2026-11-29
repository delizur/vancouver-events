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

import { readFile, writeFile, mkdir, appendFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { makeEvent, priceLabel } from './lib/event.mjs';
import { classify, TYPES } from './lib/classify.mjs';
import { dedupe } from './lib/dedupe.mjs';
import { todayLocal, addDays, TZ } from './lib/time.mjs';
import { userAgent, redact } from './lib/http.mjs';

import * as ticketmaster from './sources/ticketmaster.mjs';
import * as showpass from './sources/showpass.mjs';
import * as cityofvancouver from './sources/cityofvancouver.mjs';

export const SOURCES = [ticketmaster, showpass, cityofvancouver];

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

  try {
    let raw;
    if (ctx.offline) {
      const fx = await loadFixture(src);
      raw = src.parse(fx.data, { ...ctx, test: fx.test });
    } else {
      raw = await src.collect(ctx);
    }
    const events = raw.map(makeEvent).filter(Boolean);
    const dropped = raw.length - events.length;

    // A source that suddenly returns nothing is more likely broken than empty.
    const prevCount = previous?.events?.length || 0;
    if (!ctx.offline && events.length === 0 && prevCount >= 10) {
      return {
        status: { ...base, status: 'error', count: prevCount, message: 'Returned no events this time; kept the previous ones' },
        events: previous.events,
      };
    }

    return {
      status: {
        ...base,
        status: 'ok',
        lastSuccess: now,
        count: events.length,
        message: dropped ? `${dropped} listing(s) skipped (no date or no link)` : null,
      },
      events,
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
    };
  }
}

export function buildOutput(perSource, ctx) {
  const all = [];
  for (const { events } of perSource) {
    for (const e of events) {
      const copy = structuredClone(e);
      copy.type = copy.type && copy.type !== 'other' ? copy.type : classify(copy);
      all.push(copy);
    }
  }
  const merged = dedupe(all)
    .filter((e) => (e.endDate || e.date) >= ctx.from && e.date <= ctx.to)
    .map((e) => {
      const { _hints, ...rest } = e;
      rest.priceLabel = priceLabel(rest.price);
      return rest;
    })
    .sort((a, b) => a.date.localeCompare(b.date)
      || (a.start || '').localeCompare(b.start || '')
      || a.title.localeCompare(b.title));

  return {
    generatedAt: new Date().toISOString(),
    timezone: TZ,
    window: { from: ctx.from, to: ctx.to },
    testData: ctx.offline || undefined,
    types: TYPES,
    sources: perSource.map((p) => p.status),
    events: merged,
  };
}

function summaryMarkdown(out) {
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
  lines.push('', '| Date | Time | Type | Event | Venue | Sources |', '|---|---|---|---|---|---|');
  for (const e of out.events.slice(0, 25)) {
    const time = e.start ? `${e.start}${e.end ? '–' + e.end : ''}` : 'Time not listed';
    const date = e.endDate && e.multiDay ? `${e.date} → ${e.endDate}` : e.date;
    lines.push(`| ${date} | ${time} | ${e.type} | ${e.title.replace(/\|/g, '/')} | ${(e.venue || '').replace(/\|/g, '/')} | ${e.sources.map((s) => `[${s.name}](${s.url})`).join(', ')} |`);
  }
  return lines.join('\n') + '\n';
}

export async function main(argv = process.argv.slice(2), env = process.env) {
  const a = args(argv);
  const config = await readJson(path.join(ROOT, 'config.json'));
  if (!config) throw new Error('config.json is missing or not valid JSON');

  const outDir = path.resolve(ROOT, a.out || (a.offline ? 'sample-output' : 'docs/data'));
  const today = a.today || todayLocal();
  const ctx = {
    config,
    env,
    offline: a.offline,
    from: today,
    to: addDays(today, config.daysAhead || 90),
    ua: userAgent(config),
  };

  await mkdir(path.join(outDir, 'sources'), { recursive: true });

  const selected = SOURCES.filter((s) => !a.only || s.id === a.only);
  const perSource = [];
  for (const src of SOURCES) {
    const file = path.join(outDir, 'sources', `${src.id}.json`);
    const previous = existsSync(file) ? await readJson(file) : null;
    let result;
    if (selected.includes(src)) {
      result = await runSource(src, ctx, previous);
      await writeFile(file, JSON.stringify({ ...result.status, events: result.events }, null, 1));
    } else {
      // --only: other sources keep what they had.
      const { events = [], ...status } = previous || { id: src.id, name: src.name, status: 'not_run', count: 0 };
      result = { status, events };
    }
    perSource.push(result);
    const s = result.status;
    console.log(`${s.status === 'ok' ? '✓' : s.status === 'error' ? '✗' : '·'} ${src.name}: ${s.status}, ${s.count} events${s.message ? ' — ' + s.message : ''}`);
  }

  const out = buildOutput(perSource, ctx);
  await writeFile(path.join(outDir, 'events.json'), JSON.stringify(out, null, 1));
  console.log(`\nWrote ${out.events.length} events to ${path.relative(ROOT, path.join(outDir, 'events.json'))}`);

  const md = summaryMarkdown(out);
  if (env.GITHUB_STEP_SUMMARY) await appendFile(env.GITHUB_STEP_SUMMARY, md);
  else if (a.offline) await writeFile(path.join(outDir, 'summary.md'), md);

  const active = out.sources.filter((s) => !['disabled', 'not_configured', 'not_run'].includes(s.status));
  const allFailed = active.length > 0 && active.every((s) => s.status === 'error');
  return allFailed ? 1 : 0;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().then((code) => process.exit(code), (err) => {
    console.error(err);
    process.exit(1);
  });
}
