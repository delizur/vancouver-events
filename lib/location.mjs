// Listings that only name the venue (This Week in Van, Instagram) get its
// address and map position from another listing at the same place, when
// every listing that gives one agrees on the building.

import { venueKey, streetKey } from '../docs/js/places.js';

/** Fills in address / lat / lon in place. Returns how many events got one. */
export function borrowLocations(events) {
  const known = new Map(); // venue key -> { streets: Set, address, lat, lon }
  for (const e of events) {
    const k = venueKey(e.venue);
    const street = streetKey(e.address);
    if (!k || !street) continue;
    if (!known.has(k)) known.set(k, { streets: new Set(), address: null, lat: null, lon: null });
    const v = known.get(k);
    v.streets.add(street);
    v.address ||= e.address;
    if (v.lat == null && Number.isFinite(e.lat) && Number.isFinite(e.lon)) Object.assign(v, { lat: e.lat, lon: e.lon });
  }
  let n = 0;
  for (const e of events) {
    if (e.address || Number.isFinite(e.lat)) continue;
    const v = known.get(venueKey(e.venue));
    if (!v || v.streets.size !== 1) continue; // two buildings under one name: don't pick
    e.address = v.address;
    if (v.lat != null) Object.assign(e, { lat: v.lat, lon: v.lon });
    n++;
  }
  return n;
}
