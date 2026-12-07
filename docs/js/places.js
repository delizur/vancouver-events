// Which venue and which neighbourhood an event is at, for the menu's Venues
// and Neighbourhoods lists. Nothing here is looked up online: neighbourhoods come from
// the coordinates a source gives (or another event at the same place gives),
// the city in the address, or the short list of venues below.

import { AREAS } from './areas.js';

const plain = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/['’.]/g, '').replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// --- venues ------------------------------------------------------------------

// Not a place you can go to.
const NO_VENUE = /^(?:location tba.*|tba|tbd|to be (?:announced|confirmed)|city ?wide.*|various.*|multiple.*|online|virtual|vancouver(?: bc)?|downtown vancouver|refer to .*|secret .*|see .*)$/;
// An address rather than a name ("1860 East Mall", "East Pender Street").
const ADDRESS = /^(?:\d+\w* .*\b|(?:east |west |e |w )?\w+ )(?:st|street|ave|avenue|blvd|boulevard|rd|road|mall|way|broadway|drive|place)$/;

// One place with several names (or rooms).
const SAME = [
  [/^viff cent(?:re|er)|^vancity theatre|^viff .*cinema/, 'viff centre'],
  [/\bevergreen (?:cultural|arts)\b/, 'evergreen cultural centre'],
  [/^guilt (?:and )?co/, 'guilt and co'],
  [/doug mitchell thunderbird/, 'doug mitchell thunderbird sports centre'],
  [/^(?:the )?rickshaw/, 'rickshaw'],
  [/^(?:the )?roxy\b/, 'roxy'],
  [/^(?:the )?cinematheque/, 'cinematheque'],
  [/^roundhouse/, 'roundhouse'],
  [/^(?:the )?wise (?:hall|lounge)|^(?:the )?wise$/, 'wise hall'],
  [/^famee furlane/, 'famee furlane'],
  [/^strange fellows/, 'strange fellows'],
  [/^fable diner/, 'fable diner'],
  [/^(?:the )?lamplighter/, 'lamplighter'],
  [/^donnellans/, 'donnellans'],
  [/^(?:the )?pit(?: pub)?$/, 'pit'],
  [/^revue stage/, 'revue stage'],
  [/^bc place(?: stadium)?$/, 'bc place'], // a name, though it reads like an address ("... Place")
];
const GENERIC = /\b(?:theatre|theater|cabaret|nightclub|night club|lounge|vancouver|bc)\b/g;

/** A venue's name without the words that differ from site to site; null when it isn't a place. */
export function venueKey(venue) {
  const v = plain(venue);
  if (!v || NO_VENUE.test(v)) return null;
  for (const [re, k] of SAME) if (re.test(v)) return k;
  if (ADDRESS.test(v)) return null;
  const short = v.replace(/^the /, '').replace(GENERIC, ' ').replace(/\s+/g, ' ').trim();
  return short || v;
}

// --- neighbourhoods ----------------------------------------------------------

export const UNKNOWN_AREA = 'Not known';

const DRIVE = 'Commercial Drive (Grandview-Woodland)';
const RENAMED = { 'Grandview-Woodland': DRIVE };

// Where the official borders differ from what people call the area (checked
// first): [west, south, east, north].
const LOCALLY = [
  [DRIVE, [-123.074, 49.2588, -123.064, 49.264]], // Commercial & Broadway, down to 12th (the Rio)
  [DRIVE, [-123.0788, 49.2625, -123.077, 49.285]], // both sides of Clark Drive
  ['Strathcona', [-123.1012, 49.2735, -123.099, 49.2795]], // both sides of Main, Union to Terminal
  ['Kerrisdale', [-123.17, 49.2335, -123.15, 49.2365]], // both sides of W 41st in Kerrisdale village
];
// Outside the city's neighbourhood map.
const BOXES = [
  ['Stanley Park', [-123.162, 49.2945, -123.1165, 49.3155]],
  ['UBC', [-123.275, 49.235, -123.2115, 49.2815]],
];

function inside(lon, lat, ring) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/** The Vancouver neighbourhood at a point, or null outside the city. */
export function areaAt(lat, lon) {
  const within = ([, [w, s, e, n]]) => lon >= w && lon <= e && lat >= s && lat <= n;
  const local = LOCALLY.find(within);
  if (local) return local[0];
  const a = AREAS.find((x) => inside(lon, lat, x.ring))?.name;
  return RENAMED[a] || a || BOXES.find(within)?.[0] || null;
}

// Longest names first, so "North Vancouver" isn't read as "Vancouver".
const CITIES = ['North Vancouver', 'West Vancouver', 'New Westminster', 'Port Coquitlam', 'Port Moody', 'Pitt Meadows', 'Maple Ridge',
  'Bowen Island', 'White Rock', 'Deep Cove', 'Abbotsford', 'Chilliwack', 'Squamish', 'Whistler', 'Coquitlam', 'Richmond', 'Steveston', 'Burnaby', 'Langley',
  'Gibsons', 'Sechelt', 'Surrey', 'Cloverdale', 'Ladner', 'Tsawwassen', 'Delta', 'Anmore', 'Mission', 'Victoria'];
const PART_OF = { 'Deep Cove': 'North Vancouver', Steveston: 'Richmond', Cloverdale: 'Surrey', Ladner: 'Delta', Tsawwassen: 'Delta', Anmore: 'Port Moody' };
const cityRe = CITIES.map((c) => [c, new RegExp(`(?:^|,)\\s*${c}\\s*(?:,|$|\\bB\\.?C\\b)`, 'i')]);

/** A city other than Vancouver named in an address ("1657 140 St, Surrey, BC"). */
export function cityIn(address) {
  const s = String(address || '');
  const c = cityRe.find(([, re]) => re.test(s))?.[0];
  return c ? PART_OF[c] || c : null;
}

// A city in the venue's name ("Port Coquitlam Recreation Centre"); not the
// names that are also streets and hotels in Vancouver.
const nameCity = (venue) => {
  const v = ` ${plain(venue)} `;
  const c = CITIES.find((x) => v.includes(` ${x.toLowerCase()} `));
  return c && !['Victoria', 'Mission', 'Delta', 'Richmond'].includes(c) ? PART_OF[c] || c : null;
};

// Venues whose sources never say where they are (written by hand).
const KNOWN = {
  Downtown: ['Comedy After Dark', 'Underground Comedy Club', 'Guilt & Co', 'The Roxy', 'The Cambie', 'Yale Saloon', "Frankie's Jazz Club", 'The Lamplighter',
    "Riley's Fish & Steak", 'The Lobby Lounge & Rawbar', 'Good Co. Granville', 'Good Co', 'Dublin Calling', 'Tyrant Studios', "Donnellan's Irish Pub",
    'Vancouver Convention Centre', 'Harbour Convention Centre', 'Jack Poole Plaza', '2nd Floor Gastown', 'VIFF Centre', 'The Cinematheque', 'Dirty Apron',
    'The Dirty Apron Cooking School', 'Roundhouse', 'Orpheum', 'Vogue Theatre', 'Commodore Ballroom', 'Queen Elizabeth Theatre', 'Vancouver Playhouse', 'Rogers Arena', 'BC Place',
    'Vancouver Art Gallery', 'Aura Nightclub', 'Downtown Farmers Market', 'Trees Organic Coffee (450 Granville)'],
  'West End': ['The Junction', 'Junction Pub', 'Sylvia Hotel', 'Numbers', 'Celebrities', 'Celebrities Nightclub', 'English Bay Beach', 'English Bay'],
  Strathcona: ['The Heatley', 'The Astoria', 'MakerLabs', "Lana Lou's", 'Rickshaw Theatre', 'Ivanhoe Pub', 'The Cobalt'],
  'Mount Pleasant': ['Biltmore Cabaret', 'The Birdhouse', 'Anza Club', 'Red Gate', 'Red Gate Arts Society', 'Steamworks Mount Pleasant', 'Fable Diner', 'Electric Bicycle Brewing', 'Take Your Time', 'Creekside Community Recreation Centre', 'Fox Cabaret'],
  [DRIVE]: ['Rio Theatre', 'Princeton Pub', 'Princeton Pub & Grill', 'WISE Hall', 'Green Auto', 'Strange Fellows Brewing', 'East Van Brewing', 'York Theatre', 'The Cultch', 'Commercial Legion #179', 'Pivot Theatre'],
  'Hastings-Sunrise': ["Baaad Anna's", 'Famee Furlane', 'PNE', 'Pacific Coliseum', 'PNE Forum'],
  Kitsilano: ["Wolf & Hound", "The Wolf & Hound", 'Billy Bishop Legion', 'Mel Lehan Hall', 'Hollywood Theatre', 'Kitsilano Farmers Market'],
  'Riley Park': ["Hero's Welcome", 'The Main', 'Riley Park Farmers Market'],
  Fairview: ['The Improv Centre', 'Improv Centre', 'Granville Island', 'Revue Stage', 'Waterfront Theatre'],
  'South Cambie': ['Douglas Park Community Centre'],
  Richmond: ['Gateway Theatre'],
  UBC: ["Koerner's Pub", 'The Pit', 'The Pit Pub', 'Chan Centre', 'Chan Centre for the Performing Arts', 'UBC',
    'War Memorial Gymnasium', 'Doug Mitchell Thunderbird Sports Centre', 'Thunderbird Stadium', 'UBC Aquatic Centre', 'Gerald McGavin UBC Rugby Centre'],
};
const knownVenue = new Map(Object.entries(KNOWN).flatMap(([area, list]) => list.map((v) => [venueKey(v) || plain(v), area])));

// A building with no city or coordinates given.
const KNOWN_STREETS = { '2033 w 4th': 'Kitsilano', '1675 discovery': 'West Point Grey', '2195 w 45th': 'Kerrisdale', '2750 granville': 'Fairview', '1869 venables': DRIVE, '1201 franklin': DRIVE, '648 kingsway': 'Mount Pleasant', '450 granville': 'Downtown', '917 main': 'Strathcona', '1601 johnston': 'Fairview', '162 w 1st': 'Mount Pleasant' };

const STREET = /^\s*(?:#?\w+\s*-\s*)?(\d+\s+(?:[nsew]\b\.?\s+|east\s+|west\s+|north\s+|south\s+)?[\p{L}\p{N}'’]+)/iu;
/** "1515 West 41st Ave, Vancouver" -> "1515 w 41st": the same building, however it's written. */
export function streetKey(address) {
  const m = String(address || '').match(STREET);
  return m ? plain(m[1]).replace(/\b(east|west|north|south)\b/, (d) => d[0]) : null;
}

/**
 * Where each event is: Map(event -> { venue: key or null, area }). Events at
 * a place some other source locates get its neighbourhood.
 */
export function locate(events, fixes = []) {
  // Your corrections first: { venue | venueKey | id | title, area }.
  const fixV = new Map();
  const fixId = new Map();
  const fixT = new Map();
  for (const f of fixes || []) {
    if (!AREA_NAMES.has(f?.area)) continue;
    const vk = f.venueKey || venueKey(f.venue);
    if (vk) fixV.set(vk, f.area);
    else if (f.id) fixId.set(f.id, f.area);
    else if (f.title) fixT.set(plain(f.title), f.area);
  }
  const fixed = (e, venue) => fixId.get(e.id) || (venue ? fixV.get(venue) : fixT.get(plain(e.title))) || null;
  const byVenue = new Map();
  const byStreet = new Map();
  const vote = (m, k, area) => {
    if (!k) return;
    if (!m.has(k)) m.set(k, {});
    m.get(k)[area] = (m.get(k)[area] || 0) + 1;
  };
  const own = (e) => {
    const city = cityIn(e.address);
    if (city) return city;
    if (Number.isFinite(e.lat) && Number.isFinite(e.lon)) return areaAt(e.lat, e.lon) || nameCity(e.address) || nameCity(e.venue);
    return null;
  };
  for (const e of events) {
    const a = own(e);
    if (!a) continue;
    vote(byVenue, venueKey(e.venue), a);
    vote(byStreet, streetKey(e.address) || streetKey(e.venue), a);
  }
  // A chain or a travelling market in two neighbourhoods says nothing about a third listing.
  const sure = (m, k) => {
    const v = k && m.get(k);
    if (!v) return null;
    const [[area, n], second] = Object.entries(v).sort((x, y) => y[1] - x[1]);
    return !second || n >= second[1] * 4 ? area : null;
  };
  const out = new Map();
  for (const e of events) {
    const venue = venueKey(e.venue);
    const street = streetKey(e.address) || streetKey(e.venue);
    // A venue is in one neighbourhood, even when one listing's pin is across the street.
    const area = fixed(e, venue) || cityIn(e.address) || sure(byVenue, venue) || knownVenue.get(venue) || own(e) || sure(byStreet, street) || KNOWN_STREETS[street] || nameCity(e.venue) || UNKNOWN_AREA;
    out.set(e, { venue, area });
  }
  return out;
}

const tops = (counts) => Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0]?.[0] || '';

const LABELS = { 'viff centre': 'VIFF Centre', 'evergreen cultural centre': 'Evergreen Cultural Centre' };

/** Venues with their events, busiest first: [{ key, label, area, events }]. */
export function groupVenues(events, where) {
  const m = new Map();
  for (const e of events) {
    const w = where.get(e);
    if (!w?.venue) continue;
    if (!m.has(w.venue)) m.set(w.venue, { key: w.venue, names: {}, areas: {}, events: [] });
    const g = m.get(w.venue);
    g.events.push(e);
    g.names[e.venue.trim()] = (g.names[e.venue.trim()] || 0) + 1;
    g.areas[w.area] = (g.areas[w.area] || 0) + 1;
  }
  return [...m.values()].map(({ key, names, areas, events: list }) => ({ key, label: LABELS[key] || tops(names), area: tops(areas), events: list }))
    .sort((a, b) => b.events.length - a.events.length || a.label.localeCompare(b.label));
}

const IN_VANCOUVER = new Set([...AREAS.map((a) => RENAMED[a.name] || a.name), ...BOXES.map(([n]) => n)]);

/** Every area you can choose when correcting one. */
export const AREA_CHOICES = {
  vancouver: [...IN_VANCOUVER].sort((a, b) => a.localeCompare(b)),
  around: [...new Set(CITIES.map((c) => PART_OF[c] || c))].sort((a, b) => a.localeCompare(b)),
};
export const AREA_NAMES = new Set([...AREA_CHOICES.vancouver, ...AREA_CHOICES.around]);

/** { vancouver, around, unknown }: areas with their events, by name. */
export function groupAreas(events, where) {
  const m = new Map();
  for (const e of events) {
    const { area } = where.get(e) || { area: UNKNOWN_AREA };
    if (!m.has(area)) m.set(area, { key: area, label: area, events: [] });
    m.get(area).events.push(e);
  }
  const all = [...m.values()].sort((a, b) => a.label.localeCompare(b.label));
  return {
    vancouver: all.filter((a) => IN_VANCOUVER.has(a.key)),
    around: all.filter((a) => !IN_VANCOUVER.has(a.key) && a.key !== UNKNOWN_AREA),
    unknown: all.filter((a) => a.key === UNKNOWN_AREA),
  };
}
