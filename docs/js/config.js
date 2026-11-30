// Where the app finds its data. The website reads events.json next to it; the
// Android app (stage 4) reads it from the GitHub Pages site.

export const REPO = 'delizur/vancouver-events';
export const PAGES_URL = 'https://delizur.github.io/vancouver-events/';
export const RUN_WORKFLOW_URL = `https://github.com/${REPO}/actions/workflows/collect.yml`;

export const isNative = () => !!globalThis.Capacitor?.isNativePlatform?.();

/** Folder holding events.json (or events.enc.json when password-protected). */
export function dataBase() {
  return isNative() ? `${PAGES_URL}data/` : 'data/';
}

// Used if events.json can't be loaded at all (same list as lib/classify.mjs).
export const FALLBACK_TYPES = [
  { id: 'rave', label: 'Rave / club night', icon: 'headphones' },
  { id: 'concert', label: 'Concert / live music', icon: 'guitar' },
  { id: 'market', label: 'Market / craft fair', icon: 'basket' },
  { id: 'arts', label: 'Arts workshop / art crawl', icon: 'palette' },
  { id: 'festival', label: 'Festival / community', icon: 'tent' },
  { id: 'stage', label: 'Comedy / theatre', icon: 'masks' },
  { id: 'film', label: 'Film / movies', icon: 'film' },
  { id: 'sports', label: 'Sports / fitness', icon: 'ball' },
  { id: 'tours', label: 'Tours / food & drink', icon: 'fork' },
  { id: 'other', label: 'Other', icon: 'pin' },
];
