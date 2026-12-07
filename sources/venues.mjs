// Venue websites (config.json sources.venues.sites). Each site names a
// "reader" for the way its website lists events:
//   admitone - the venue's list comes from AdmitONE, its ticket seller
//   webflow  - a Webflow event list plus one page per event
//   squarespace - a Squarespace events page
//   rickshaw - the Rickshaw's own show list and show pages
//   rio      - the Rio Theatre's calendar feed (Barker plugin)
//   civic    - Vancouver Civic Theatres' event list and event pages
//   viff     - VIFF's What's On pages (every showing)
//   cinematheque - The Cinematheque's calendar page
//   tribe    - the data feed of WordPress's "The Events Calendar"
//   jsonld   - event pages carrying standard (schema.org) event data
//   aletrail - BC Ale Trail's events page (breweries near Vancouver)
//   dirtyapron - the Dirty Apron's cooking classes
//   farmersmarket - Vancouver Farmers Markets (one event per market day)
//   gcal     - a public Google Calendar, through the official API
//   eventorg - WordPress "Event Organiser" iCal feed (ACC Vancouver's trips)
//   bcmc     - BC Mountaineering Club's trip list and trip pages
//   bcplace  - BC Place's event records, plus each event's page for the date
//   nhl      - an NHL team's home games (the NHL's schedule data)
//   warriors - the Vancouver Warriors' schedule page (the games' data in it)
//   activenet - recreation catalogues on ACTIVENet (Metro Vancouver parks, city programs)
//   weekly   - a club's weekly run, while its own page still states it
// The event guides (sources/guides.mjs) use the same readers.
// One venue failing doesn't stop the others; the message lists each venue's
// count, so a venue whose website changed shows up as a problem.

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { redact, sleep } from '../lib/http.mjs';
import * as admitone from '../lib/venues/admitone.mjs';
import * as webflow from '../lib/venues/webflow.mjs';
import * as squarespace from '../lib/venues/squarespace.mjs';
import * as rickshaw from '../lib/venues/rickshaw.mjs';
import * as rio from '../lib/venues/rio.mjs';
import * as civic from '../lib/venues/civic.mjs';
import * as viff from '../lib/venues/viff.mjs';
import * as tribe from '../lib/venues/tribe.mjs';
import * as jsonld from '../lib/venues/jsonld.mjs';
import * as aletrail from '../lib/venues/aletrail.mjs';
import * as dirtyapron from '../lib/venues/dirtyapron.mjs';
import * as farmersmarket from '../lib/venues/farmersmarket.mjs';
import * as gcal from '../lib/venues/gcal.mjs';
import * as cinematheque from '../lib/venues/cinematheque.mjs';
import * as eventorg from '../lib/venues/eventorg.mjs';
import * as bcmc from '../lib/venues/bcmc.mjs';
import * as bcplace from '../lib/venues/bcplace.mjs';
import * as nhl from '../lib/venues/nhl.mjs';
import * as warriors from '../lib/venues/warriors.mjs';
import * as activenet from '../lib/venues/activenet.mjs';
import * as weekly from '../lib/venues/weekly.mjs';

export const id = 'venues';
export const name = 'Venue websites';
export const keyName = null;
export const fixture = 'venues.json';

export const READERS = {
  admitone, webflow, squarespace, rickshaw, rio, civic, viff, cinematheque, tribe, jsonld, aletrail, dirtyapron, farmersmarket, gcal, eventorg, bcmc, bcplace, nhl, warriors, activenet, weekly,
};
const CACHE_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'cache', 'venue-pages.json');
const CACHE_DAYS = 30;
const NEEDS_DATE = ['webflow', 'viff', 'jsonld', 'dirtyapron', 'farmersmarket', 'eventorg', 'bcmc', 'bcplace', 'activenet'];

export function sitesFor(ctx, key = id) {
  return (ctx.config.sources?.[key]?.sites || []).filter((s) => s && s.name && READERS[s.reader] && s.enabled !== false);
}

export function notConfigured(ctx) {
  return sitesFor(ctx).length ? null : 'No venue websites listed in config.json';
}

async function readCache(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return {};
  }
}

/** A site that failed this time keeps the upcoming events it had. */
export function earlier(previous, site, from) {
  return (previous || [])
    .filter((e) => e.sources?.[0]?.name === site.name && (!from || (e.endDate || e.date) >= from))
    .map((e) => ({ ...e, hints: e._hints, typeFixed: e._typeFixed, series: e.multipleDates, doors: e.doors || false }));
}

export async function collect(ctx, { cacheFile = CACHE_FILE, key = id } = {}) {
  const cache = await readCache(cacheFile);
  const out = [];
  const counts = [];
  const problems = [];
  for (const site of sitesFor(ctx, key)) {
    try {
      const events = await READERS[site.reader].collect(site, ctx, cache);
      out.push(...events);
      counts.push(`${site.name} ${events.length}`);
    } catch (err) {
      const kept = earlier(ctx.previousEvents, site, ctx.from);
      out.push(...kept);
      problems.push(`${site.name}: ${redact(err.message)}${kept.length ? ` (kept ${kept.length} from before)` : ''}`);
    }
    await sleep(500);
  }
  // Forget event pages not seen for a month.
  const keep = {};
  for (const [k, v] of Object.entries(cache)) if (v?.at && Date.now() - Date.parse(v.at) <= CACHE_DAYS * 86400000) keep[k] = v;
  await mkdir(path.dirname(cacheFile), { recursive: true });
  await writeFile(cacheFile, JSON.stringify(keep, null, 1));

  if (problems.length && !out.length) throw new Error(problems.join('; '));
  out.warnings = [counts.join(', '), ...problems].filter(Boolean);
  return out;
}

/** Fixture: { sites: [{ site, data }] } with each reader's saved page/feed. */
export function parse(data, ctx) {
  const out = [];
  for (const { site, data: d } of data.sites || []) {
    const s = { ...site, test: ctx.test };
    // The date (and end of the window) matters to some readers; the rest ignore it.
    out.push(...READERS[s.reader].parse(d, s, ...(NEEDS_DATE.includes(s.reader) ? [ctx.from, ctx.to] : [])));
  }
  return out;
}
