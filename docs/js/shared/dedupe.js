// COPY of lib/dedupe.mjs for the web app. Edit lib/dedupe.mjs, then run
// node scripts/sync-shared.mjs.

// Merges the same event listed by several sources (or listed twice by one
// source) into a single event that keeps every source link.

import { minutes } from './time.js';

const STOP = new Set([
  'the', 'a', 'an', 'and', 'at', 'with', 'w', 'in', 'of', 'on', 'for', 'to', 'by', 'from', 'feat', 'ft',
  'featuring', 'presents', 'present', 'pres', 'live', 'tickets', 'ticket', 'event', 'events', 'tour',
  'vancouver', 'yvr', 'bc', 'night', 'edition', 'show', 'official', 'tix',
]);
const VENUE_STOP = new Set([
  ...STOP, 'theatre', 'theater', 'centre', 'center', 'hall', 'room', 'club', 'bar', 'lounge', 'park', 'nightclub',
  'pub', 'restaurant', 'restaurants', 'brewery', 'brewing', 'cafe', 'bistro', 'tavern', 'grill', 'kitchen', 'cinema',
  'cinemas', 'sports', 'social', 'house', 'co',
  'gardens', 'garden', 'stage', 'venue', 'arena', 'ballroom', 'cabaret', 'studio', 'studios', 'gallery',
]);

export function tokens(s, stop = STOP) {
  return new Set(
    String(s || '')
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/&/g, ' and ')
      .replace(/['’]s\b/g, '') // "Donnellan's" -> "donnellan"
      .replace(/[^a-z0-9]+/g, ' ')
      .split(' ')
      .filter((w) => w && !stop.has(w) && !/^(19|20)\d\d$/.test(w) && (w.length > 1 || /\d/.test(w))),
  );
}

export function titlesMatch(a, b) {
  const A = tokens(a);
  const B = tokens(b);
  if (!A.size || !B.size) return false;
  let shared = 0;
  for (const w of A) if (B.has(w)) shared++;
  // Only generic words in common ("Term 1 Classes"): not enough to call them one event.
  if (![...A].some((w) => B.has(w) && !GENERIC.has(w) && !/^\d+$/.test(w))) return false;
  const jaccard = shared / (A.size + B.size - shared);
  const [small, big] = A.size <= B.size ? [A, B] : [B, A];
  // One title inside the other, and it has a real name in it: "Term 1
  // Classes" inside "UBC Taekwondo Term 1 Classes" is not the same thing.
  const contained = shared === small.size && small.size >= 2 && big.size > 0
    && [...small].some((w) => !GENERIC.has(w) && !/^\d+$/.test(w));
  if (contained) return true;
  // Each title has a word the other lacks ("... Yoga Class Fall" vs "...
  // Pilates Class Fall"): probably two different things, so be stricter.
  const bothDiffer = shared < A.size && shared < B.size;
  return jaccard >= (bothDiffer ? 0.8 : 0.6);
}

function distanceKm(a, b) {
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/** "3123 W Broadway" / "3123 West Broadway, Vancouver" -> "3123 broadway". */
function addressKeys(e) {
  const keys = new Set();
  for (const s of [e.venue, e.address]) {
    const m = String(s || '').toLowerCase().match(/\b(\d{2,5})\s+(?:(?:w|west|e|east|n|north|s|south)\.?\s+)?([a-z]{3,})/);
    if (m) keys.add(`${m[1]} ${m[2]}`);
  }
  return keys;
}

const sameAddress = (a, b) => {
  const A = addressKeys(a);
  for (const k of addressKeys(b)) if (A.has(k)) return true;
  return false;
};

export function venuesMatch(a, b) {
  if (a.lat != null && b.lat != null && a.lon != null && b.lon != null) {
    if (distanceKm(a, b) <= 0.5) return true;
  }
  if (sameAddress(a, b)) return true;
  if (!a.venue || !b.venue) return true; // unknown venue: rely on title + date
  const A = tokens(a.venue, VENUE_STOP);
  const B = tokens(b.venue, VENUE_STOP);
  if (!A.size || !B.size) return true;
  for (const w of A) if (B.has(w)) return true;
  // "VanDusen Festival of Lights" (venue) vs "VanDusen Botanical Garden"
  return titlesMatch(a.venue, b.venue);
}

function timesMatch(a, b) {
  if (!a.start || !b.start) return true;
  return Math.abs(minutes(a.start) - minutes(b.start)) <= 90;
}

// Dates in a title ("(Dec 4)", "Saturday 12th") say nothing about which event it is.
const DATE_WORDS = new Set([
  'jan', 'january', 'feb', 'february', 'mar', 'march', 'apr', 'april', 'may', 'jun', 'june', 'jul', 'july',
  'aug', 'august', 'sep', 'sept', 'september', 'oct', 'october', 'nov', 'november', 'dec', 'december',
  'mon', 'monday', 'tue', 'tues', 'tuesday', 'wed', 'wednesday', 'thu', 'thurs', 'thursday', 'fri', 'friday',
  'sat', 'saturday', 'sun', 'sunday', 'st', 'nd', 'rd', 'th', 'tonight', 'mondays', 'tuesdays', 'wednesdays',
  'thursdays', 'fridays', 'saturdays', 'sundays', 'weekly', 'nightly',
]);
const isDateWord = (w) => DATE_WORDS.has(w) || /^\d{1,2}(?:st|nd|rd|th)?$/.test(w) || /^\d{1,4}(?:am|pm)$/.test(w) || w === 'am' || w === 'pm';

/**
 * The words that name the event itself: without dates and without the venue's
 * name ("PYRAMIDO AT AURA NIGHTCLUB (Dec 4)" at Aura Nightclub -> "pyramido").
 */
export function eventWords(e, other = {}) {
  const all = [...tokens(e.title)].filter((w) => !isDateWord(w));
  // The whole venue name, "Arena" and "Theatre" included ("Olivia Rodrigo - Rogers Arena").
  const venue = new Set([...tokens(e.venue), ...tokens(other.venue)]);
  const own = all.filter((w) => !venue.has(w));
  return new Set(own.length ? own : all); // a title that is just the venue's name keeps it
}

/** Both venues known and clearly the same place (not "unknown, so maybe"). */
function sameKnownVenue(a, b) {
  if (a.lat != null && b.lat != null && a.lon != null && b.lon != null && distanceKm(a, b) <= 0.3) return true;
  if (sameAddress(a, b)) return true;
  if (!a.venue || !b.venue) return false;
  const A = tokens(a.venue, VENUE_STOP);
  const B = tokens(b.venue, VENUE_STOP);
  for (const w of A) if (B.has(w)) return true;
  return false;
}

/** Same venue and the same name (ignoring the venue and dates in titles). */
function sameShowAnyTime(a, b) {
  if (!sameKnownVenue(a, b)) return false;
  const A = eventWords(a, b);
  const B = eventWords(b, a);
  const [small, big] = A.size <= B.size ? [A, B] : [B, A];
  return small.size > 0 && [...small].join('').length >= 4 && [...small].every((w) => big.has(w));
}

const isSite = (e) => ['venues', 'guides', 'cityofvancouver'].includes(e._src);
const separateShows = (a, b) => !!a.start && !!b.start && a.start !== b.start && isSite(a) && a._src === b._src
  && a.sources?.[0]?.name === b.sources?.[0]?.name;
const sourceOf = (e) => e._src || e.sources?.[0]?.name || '';

/**
 * Two sources each listing a show once on a day, at the same venue, under
 * the same name: one show, even if their times disagree ("Sugar Sammy": 6 pm
 * on Showpass, 8 pm on the theatre's site). A source with several showings
 * that day (matinee and evening) is left alone.
 */
function onlyShowingEach(a, b, list) {
  if (sourceOf(a) === sourceOf(b) || !sameShowAnyTime(a, b)) return false;
  const showings = (x) => list.filter((y) => sourceOf(y) === sourceOf(x) && sameShowAnyTime(x, y)).length;
  return showings(a) === 1 && showings(b) === 1;
}

const clock = (t) => {
  const [h, m] = t.split(':').map(Number);
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'am' : 'pm'}`;
};

/**
 * Two ticket pages for one outing under different names: same venue, the
 * same start time, both selling tickets, and at least two shared words, one
 * of them not generic ("Xmas Boat Party 2026" / "Ugly Sweater Christmas
 * Party | Xmas Boat Cruise" on the Burrard Queen at 8 pm).
 */
function sameSale(a, b, A, B) {
  if (!isSeller(a) || !isSeller(b) || !a.start || a.start !== b.start || !sameKnownVenue(a, b)) return false;
  const shared = [...A].filter((w) => B.has(w) && w.length >= 3);
  return shared.length >= 2 && shared.some((w) => !GENERIC.has(w));
}

/** One letter added, missing or wrong ("christnas" / "christmas"). */
function oneLetterOff(x, y) {
  if (x === y || Math.abs(x.length - y.length) > 1) return x === y;
  let i = 0;
  while (i < x.length && x[i] === y[i]) i++;
  const [s, t] = [x.slice(i), y.slice(i)];
  return s.slice(1) === t.slice(1) || s.slice(1) === t || s === t.slice(1);
}

// Text read from a picture (This Week in Van's slides) gets a letter wrong now
// and then: long words that are one letter off count as the same word.
const fromImage = (e) => !!e._ocr;
const hasWord = (set, w, fuzzy) => set.has(w) || (fuzzy && w.length >= 6 && [...set].some((x) => x.length >= 6 && oneLetterOff(w, x)));

export function sameEvent(a, b) {
  if (!venuesMatch(a, b) || !timesMatch(a, b)) return false;
  // One website listing a name at two times that day: two shows (11:30 and
  // 12:45), not one listed twice. Posts are different: a later post may
  // correct the time.
  if (separateShows(a, b)) return false;
  if (titlesMatch(a.title, b.title)) return true;
  // Same day (the caller groups by date), same place, about the same time,
  // and every word naming one event is in the other's name: one event listed
  // twice ("PYRAMIDO" and "Pyramido at Aura Nightclub (Dec 4)").
  const A = eventWords(a, b);
  const B = eventWords(b, a);
  if (!A.size || !B.size) return false;
  const [small, big] = A.size <= B.size ? [A, B] : [B, A];
  const fuzzy = fromImage(a) || fromImage(b);
  if (![...small].every((w) => hasWord(big, w, fuzzy))) return sameSale(a, b, A, B);
  if ([...small].join('').length < 4) return false; // "dj", "go": too little to go on
  if (sameKnownVenue(a, b) || small.size >= 2) return true;
  // One listing doesn't say where ("PYRAMIDO at SAGA Fridays"): a single,
  // distinctive name is enough only when both give nearly the same start time.
  const [word] = small;
  return small.size === 1 && (!a.venue || !b.venue) && word.length >= 6 && !GENERIC.has(word)
    && !!a.start && !!b.start && Math.abs(minutes(a.start) - minutes(b.start)) <= 30;
}

// Single words that name a kind of night rather than one event.
const GENERIC = new Set([
  'karaoke', 'trivia', 'comedy', 'jazz', 'brunch', 'market', 'bingo', 'drag', 'burlesque', 'improv', 'standup',
  'reggae', 'techno', 'disco', 'house', 'salsa', 'bachata', 'tango', 'swing', 'country', 'acoustic', 'session',
  'sessions', 'fridays', 'saturdays', 'sundays', 'thursdays', 'party', 'social', 'mixer', 'workshop', 'screening',
  'concert', 'festival', 'christmas', 'xmas', 'holiday', 'halloween', 'birthday', 'fundraiser', 'showcase', 'openmic',
  'nye', 'eve', 'new', 'year', 'annual', 'night', 'nightlife', 'corporate', 'gala', 'dance', 'live', 'things',
  'term', 'class', 'classes', 'lesson', 'lessons', 'course', 'drop', 'weekly', 'program', 'camp', 'beginner', 'intro',
]);

// When copies merge, the one from the best source leads (its title, type,
// time and link come first): a direct ticket page beats a mention.
const SOURCE_RANK = { showpass: 0, ticketmaster: 1, venues: 1, cityofvancouver: 2, guides: 3, ical: 3, tavily: 4, instagram: 5 };

/** Showpass, ticket sellers and the venues' own sites sell tickets; posts and listing sites only mention. */
export function isSeller(e) {
  return sourceRank(e) <= 1;
}

export function sourceRank(e) {
  if (e._src && e._src in SOURCE_RANK) return SOURCE_RANK[e._src];
  const name = e.sources?.[0]?.name || '';
  if (/^showpass$/i.test(name)) return 0;
  if (/^instagram/i.test(name)) return 5;
  return 3;
}

function completeness(e) {
  return (e.start ? 4 : 0) + (e.end ? 1 : 0) + (e.price ? 1 : 0) + (e.venue ? 1 : 0)
    + (e.address ? 1 : 0) + (e.description ? 1 : 0) + (e.image ? 1 : 0);
}

function addSources(target, from) {
  const seen = new Set(target.sources.map((s) => s.url));
  for (const s of from.sources) {
    if (!seen.has(s.url)) {
      target.sources.push(s);
      seen.add(s.url);
    }
  }
}

// The note on an event read from a weekly-guide slide, with nothing else to say about it.
const LISTED = /^(?:(?:Early|Late) show\. )?Listed by @\S+ under /;

function mergeGroup(group) {
  const sorted = [...group].sort((x, y) => sourceRank(x) - sourceRank(y) || completeness(y) - completeness(x));
  const base = structuredClone(sorted[0]);
  for (const other of sorted.slice(1)) {
    // The leading listing has no time: take one from another listing.
    if (!base.start && other.start && !base.multipleDates) {
      base.start = other.start;
      base.end = other.end;
      if (other.doors) base.doors = other.doors;
      if (other.overnight) base.overnight = true;
    }
    if (!base.doors && other.doors && base.start === other.start) base.doors = other.doors;
    // The leading listing's time is flagged as maybe wrong (set in another
    // time zone): the other listing's time is used, and the flagged one noted.
    if (base.start && other.start && base.start !== other.start && /time may be off/i.test(base.timeNote || '') && !/time may be off/i.test(other.timeNote || '')) {
      const was = base.start;
      base.start = other.start;
      base.end = other.end ?? null;
      base.doors = other.doors ?? null;
      base.timeNote = `Time from ${other.sources?.[0]?.name || 'another listing'}. ${base.sources?.[0]?.name || 'The first link'} shows ${clock(was)}, set in another time zone.`;
    }
    if (base.start && other.start && Math.abs(minutes(base.start) - minutes(other.start)) > 90 && !base.timeNote) {
      base.timeNote = `${other.sources?.[0]?.name || 'Another listing'} lists ${clock(other.start)}. Check the link.`;
    }
    if (LISTED.test(base.description || '') && other.description && !LISTED.test(other.description)) base.description = other.description;
    for (const k of ['end', 'endDate', 'venue', 'address', 'price', 'description', 'image', 'lat', 'lon', 'status']) {
      if (k === 'end' && (!base.start || base.start !== other.start)) continue; // only an end for the same start
      if (base[k] == null && other[k] != null) base[k] = other[k];
    }
    if (!base._typeFixed && (!base.type || base.type === 'other') && other.type && other.type !== 'other') base.type = other.type;
    base._hints = [...new Set([...(base._hints || []), ...(other._hints || [])])];
    addSources(base, other);
    if (!other.test) delete base.test;
  }
  const listings = ticketListings(sorted);
  if (listings) base.listings = listings;
  return base;
}

/**
 * Each ticket page of a merged event, as it is listed there (name, time,
 * price, description), when two or more places sell it. Mentions (Instagram,
 * listing sites, calendars) are not listings.
 */
function ticketListings(group) {
  const seen = new Set();
  const out = [];
  for (const x of group) {
    const url = x.sources?.[0]?.url;
    if (!isSeller(x) || !url || seen.has(url)) continue;
    seen.add(url);
    out.push({
      name: x.sources[0].name,
      url,
      title: x.title,
      start: x.start || null,
      end: x.end || null,
      doors: x.doors || null,
      price: x.price || null,
      description: x.description ? String(x.description).slice(0, 700) : null,
    });
  }
  return out.length >= 2 ? out : null;
}

/**
 * events: normalized events (already typed or not).
 * Returns a new, merged list. Long-running events (e.g. a festival listed as
 * one 5-week event by one source and as nightly events by another) stay, but
 * record the dates another listing already covers in `coveredDates` so the app
 * can avoid showing both.
 */
export function dedupe(events) {
  // "Multiple dates" series are handled like long-running listings: they
  // merge with each other and lend their links to single dates they cover.
  const isLong = (e) => e.longRunning || (e.multipleDates && e.endDate);
  const long = events.filter(isLong);
  const short = events.filter((e) => !isLong(e));

  // 1. Merge short events that share a date.
  const byDate = new Map();
  for (const e of short) {
    if (!byDate.has(e.date)) byDate.set(e.date, []);
    byDate.get(e.date).push(e);
  }
  const mergedShort = [];
  for (const list of byDate.values()) {
    const used = new Array(list.length).fill(false);
    for (let i = 0; i < list.length; i++) {
      if (used[i]) continue;
      const group = [list[i]];
      used[i] = true;
      for (let j = i + 1; j < list.length; j++) {
        // A listing without a time must not bridge two separate showings.
        if (!used[j] && !group.some((g) => separateShows(g, list[j]))
          && group.some((g) => sameEvent(g, list[j]) || onlyShowingEach(g, list[j], list))) {
          group.push(list[j]);
          used[j] = true;
        }
      }
      mergedShort.push(group.length > 1 ? mergeGroup(group) : structuredClone(list[i]));
    }
  }

  // 2. Merge long-running events with each other when their spans overlap.
  const mergedLong = [];
  const usedL = new Array(long.length).fill(false);
  for (let i = 0; i < long.length; i++) {
    if (usedL[i]) continue;
    const group = [long[i]];
    usedL[i] = true;
    for (let j = i + 1; j < long.length; j++) {
      const b = long[j];
      if (usedL[j]) continue;
      const overlaps = group.some((g) => g.date <= b.endDate && b.date <= g.endDate && titlesMatch(g.title, b.title) && venuesMatch(g, b));
      if (overlaps) {
        group.push(b);
        usedL[j] = true;
      }
    }
    const m = group.length > 1 ? mergeGroup(group) : structuredClone(long[i]);
    m.date = group.reduce((d, g) => (g.date < d ? g.date : d), m.date);
    m.endDate = group.reduce((d, g) => (g.endDate > d ? g.endDate : d), m.endDate);
    mergedLong.push(m);
  }

  // 3. A long-running event and a single-day listing of the same thing: the
  //    single-day one keeps its times and gains the long one's links.
  for (const L of mergedLong) {
    const covered = new Set();
    for (const S of mergedShort) {
      if (S.date >= L.date && S.date <= L.endDate && titlesMatch(S.title, L.title) && venuesMatch(S, L)) {
        addSources(S, L);
        if ((!S.type || S.type === 'other') && L.type) S.type = L.type;
        if (!S.price && L.price) S.price = L.price;
        covered.add(S.date);
      }
    }
    if (covered.size) L.coveredDates = [...covered].sort();
  }

  return [...mergedShort, ...mergedLong];
}
