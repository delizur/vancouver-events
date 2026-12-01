// Event guides (config.json sources.guides.sites): regional and themed guides
// that list other places' events (Granville Island, Discover Surrey, BC Ale
// Trail, ...). Read with the same readers as the venue websites, but kept
// apart from them: a guide mentions events, it doesn't sell tickets.

import * as venues from './venues.mjs';

export const id = 'guides';
export const name = 'Event guides';
export const keyName = null;
export const fixture = 'guides.json';

export const sitesFor = (ctx) => venues.sitesFor(ctx, id);
export const notConfigured = (ctx) => (sitesFor(ctx).length ? null : 'No event guides listed in config.json');
export const collect = (ctx, opts = {}) => venues.collect(ctx, { ...opts, key: id });
export const parse = venues.parse;
