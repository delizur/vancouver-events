// Shared rules for outdoor club trip lists (ACC Vancouver, BCMC). Clubs list
// trips everywhere (the Rockies, Peru, Japan); only trips near Vancouver, or
// leaving from it, are kept.

// Downtown Vancouver (config.json "center").
const CENTER = { lat: 49.2827, lon: -123.1207 };
// A day's drive: Whistler ~95 km, the Coquihalla ~150, Duffey Lake ~180.
export const MAX_KM = 200;

// Places near Vancouver (or meeting points in it), for trips without a map
// position: matched in the title and the location / meeting point only (a
// description saying "carpool from Vancouver" says nothing about where the
// trip goes). Regular expressions, matched as whole words.
export const NEARBY = [
  'vancouver', 'north shore', 'burnaby', 'coquitlam', 'port moody', 'belcarra', 'anmore', 'deep cove', 'ambleside',
  'squamish', 'whistler', 'sea to sky', 'garibaldi', 'elfin lakes?', 'diamond head', 'red heather', 'black tusk', 'panorama ridge',
  'pemberton', 'pebble creek', 'callaghan', 'brandywine', 'tantalus', 'haberl', 'howe sound', 'smoke bluffs', 'stawamus', 'murrin',
  'seymour', 'cypress', 'grouse', 'hollyburn', 'lynn (?:canyon|valley|peak)', 'golden ears', 'maple ridge', 'chilliwack', 'cheam',
  'harrison', 'fraser valley', 'manning', 'coquihalla', 'duffey', 'joffre', 'cayoosh', 'mt\\.? baker', 'mount baker', 'heliotrope',
  'st\\.? david\'?s', 'base ?5', 'cb5', 'hive north shore',
];

const rad = (x) => (x * Math.PI) / 180;
export function distanceKm(a, b) {
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/** A map position, unless it's missing or the 0,0 some feeds put for none. */
export function position(lat, lon) {
  return Number.isFinite(lat) && Number.isFinite(lon) && !(lat === 0 && lon === 0) ? { lat, lon } : null;
}

const nearbyRe = (words) => new RegExp(`\\b(?:${words.join('|')})\\b`, 'i');
const DEFAULT_RE = nearbyRe(NEARBY);

/** Near Vancouver: by map position when known, else a nearby place named. */
export function isNearby(site, { pos, text }) {
  if (pos) return distanceKm(site.center || CENTER, pos) <= (site.maxKm ?? MAX_KM);
  const re = site.nearby ? nearbyRe(site.nearby) : DEFAULT_RE;
  return re.test(text || '');
}

/** Called off, or only a sign-up for the club's volunteer instructors. */
export function skipTitle(title) {
  return /\bcancel+ed\b/i.test(title) || /\bvolunteer instructors?\b/i.test(title);
}

/** "Course (STGT)  ***STUDENT SIGN-UP***" -> "Course (STGT) (student sign-up)". */
export function cleanTitle(title) {
  return String(title || '')
    .replace(/\*{2,}\s*([^*]+?)\s*\*{2,}/g, (_, w) => `(${w.toLowerCase()})`)
    .replace(/\s+/g, ' ').trim();
}

/**
 * A time that isn't on the 5 minutes (2:44 PM, 12:23 AM) is the moment the
 * trip was entered, left in place when the organiser gave no time: not used.
 */
export function realTime(t) {
  return /^\d{2}:\d{2}$/.test(t || '') && Number(t.slice(3)) % 5 === 0 ? t : null;
}

/**
 * start/end ({ date, time }) -> the fields of an event. A time that isn't
 * real (above) is left out, and so is an end at the very moment of the start
 * (a placeholder, not an end).
 */
export function tripTimes(start, end) {
  const timed = !!realTime(start.time) && (!end?.time || !!realTime(end.time));
  const sameMoment = end && end.date === start.date && end.time === start.time;
  const endDate = end?.date && end.date !== start.date ? end.date : null;
  return {
    date: start.date,
    start: timed ? start.time : null,
    endDate,
    end: timed && !sameMoment ? end?.time || null : null,
  };
}

// Club categories for courses, practice sessions and socials: several
// separate meetings, not one outing.
const NOT_A_TRIP = /\b(?:training|instruction(?:al)?|courses?|programs?|social|first aid)\b/i;

/**
 * One outing from start to end (a ski week at a hut), going by the club's
 * categories: shown on each of its days, not as "Multiple dates".
 */
export function isTrip(categories, title) {
  const cats = (categories || []).filter(Boolean);
  return cats.length > 0 && !cats.some((c) => NOT_A_TRIP.test(c)) && !/\bcourse\b/i.test(title || '');
}

/** "Garibaldi Park Centennial Trip Series" names a set of single trips, not dates in a run. */
export const seriesFlag = (title) => (/\btrip series\b/i.test(title) ? false : undefined);
