// Sorts events into types. Each type scores points from words in the title
// (strongest), the description, and the categories the source itself gives
// ("hints"). The highest score wins; ties go to the type listed first.

export const TYPES = [
  { id: 'rave', label: 'Rave / club night', icon: 'headphones' },
  { id: 'concert', label: 'Concert / live music', icon: 'guitar' },
  { id: 'market', label: 'Market / craft fair', icon: 'basket' },
  { id: 'arts', label: 'Arts workshop / art crawl', icon: 'palette' },
  // Suggested extra types: sources supply lots of these.
  { id: 'festival', label: 'Festival / community', icon: 'tent' },
  { id: 'stage', label: 'Comedy / theatre', icon: 'masks' },
  { id: 'sports', label: 'Sports', icon: 'ball' },
  { id: 'other', label: 'Other', icon: 'pin' },
];

const W = (words) => new RegExp(`\\b(?:${words.join('|')})\\b`, 'i');

const RULES = {
  rave: W([
    'rave', 'raves', 'techno', 'tech house', 'deep house', 'house music', 'house night', 'house & techno',
    'drum (?:&|and|n) bass', 'dnb', 'd&b', 'jungle', 'dubstep', 'bass music', 'riddim', 'trance', 'psytrance',
    'hardstyle', 'hard techno', 'uk garage', 'breakbeat', 'breaks', 'club night', 'afterhours?', 'after party',
    'warehouse', 'all night long', 'dj set', 'djs?', 'b2b', 'edm', 'electronic', 'boiler room', 'disco night',
    'amapiano', 'reggaeton night', 'dance party', 'nightclub', 'open to close',
  ]),
  concert: W([
    'concert', 'live music', 'in concert', 'tour', 'live band', 'band', 'bands', 'symphony', 'orchestra',
    'quartet', 'choir', 'jazz', 'blues', 'folk', 'bluegrass', 'singer', 'songwriter', 'acoustic', 'recital',
    'hip hop', 'rap', 'r&b', 'rock', 'punk', 'metal', 'indie', 'country', 'gig', 'album release', 'opera',
  ]),
  market: W([
    'market', 'markets', 'night market', 'craft fair', 'crafts? fair', 'makers', 'flea', 'bazaar', 'artisans?',
    'vendors?', 'pop-?up shop', 'farmers', 'swap meet', 'holiday fair', 'christmas fair', 'maker fair',
    'vintage sale', 'record fair', 'book fair', 'plant sale',
  ]),
  arts: W([
    'workshop', 'workshops', 'class', 'classes', 'crawl', 'culture crawl', 'open studios?', 'studio tour',
    'art walk', 'gallery', 'exhibition', 'exhibit', 'art show', 'painting', 'paint night', 'pottery', 'ceramics',
    'drawing', 'sketch', 'printmaking', 'watercolou?r', 'sculpture', 'life drawing', 'craft night', 'knitting',
    'embroidery', 'zine', 'photography walk', 'art', 'arts',
  ]),
  festival: W([
    'festival', 'fest', 'celebration', 'parade', 'lights', 'lantern', 'carnival', 'fair', 'block party',
    'community', 'fireworks', 'cultural', 'heritage', 'new year', 'lunar new year', 'diwali', 'pride',
  ]),
  stage: W([
    'comedy', 'stand-?up', 'improv', 'comedian', 'theatre', 'theater', 'play', 'musical', 'ballet', 'dance performance',
    'drag', 'cabaret', 'burlesque', 'magic show', 'storytelling', 'poetry', 'spoken word', 'film', 'screening',
  ]),
  sports: W([
    'canucks', 'whitecaps', 'bc lions', 'warriors', 'canadians', 'hockey', 'soccer', 'football', 'basketball',
    'baseball', 'rugby', 'marathon', 'half marathon', '10k', '5k', 'fun run', 'race', 'tournament', 'wrestling',
    'boxing', 'mma', 'ufc', 'game \\d', ' vs\\.? ',
  ]),
};

// Words that look like a type but usually aren't, checked against the title.
const NOT = {
  rave: W(['open house', 'house of', 'house concert', 'dj workshop', 'dj lessons?', 'dj class']),
  arts: W(['art of', 'martial arts', 'state of the art']),
  festival: W([
    'fair trade', 'crafts? fair', 'makers? fair', 'holiday fair', 'christmas fair', 'book fair', 'record fair',
    'job fair', 'career fair', 'science fair',
  ]),
  concert: W(['rock climbing', 'rock paper', 'band practice', 'tour of', 'walking tour', 'food tour', 'brewery tour']),
};

// Source categories ("hints") -> type, first match wins. Hints are lower-cased
// and underscores become spaces ("fairs_and_festivals" -> "fairs and festivals").
const HINT_MAP = [
  [/dance\/electronic|\belectronic|nightlife|\bclubs?\b|\braves?\b|\bedm\b/, 'rave'],
  [/comedy|theatre|theater|performing|\bdance\b|\bfilm|\bmagic\b/, 'stage'],
  [/\bmusic|concert|\blive\b/, 'concert'],
  [/market|shopping|\bcrafts?\b|vendor|bazaar/, 'market'],
  [/\bclass(es)?\b|workshop|\barts?\b|gallery|exhibit|\bcultur/, 'arts'],
  [/\bsports?\b|fitness|\brun(ning)?\b|hockey|soccer|football|basketball/, 'sports'],
  [/festival|\bfairs?\b|seasonal|holiday|celebration|community|family/, 'festival'],
];

const hintText = (h) => String(h).toLowerCase().replace(/_/g, ' ');

export function classify(ev) {
  const scores = Object.fromEntries(TYPES.map((t) => [t.id, 0]));
  const title = ev.title || '';
  const desc = ev.description || '';

  for (const [type, re] of Object.entries(RULES)) {
    const titleHit = re.test(title) && !(NOT[type] && NOT[type].test(title));
    if (titleHit) scores[type] += 3;
    if (re.test(desc)) scores[type] += 1;
  }

  // Each type can gain from source categories at most once, so a source that
  // lists three festival-ish categories can't outvote a clear title.
  const hinted = new Set();
  for (const h of ev._hints || []) {
    const hint = hintText(h);
    for (const [re, type] of HINT_MAP) {
      if (re.test(hint)) {
        if (!hinted.has(type)) scores[type] += 2;
        hinted.add(type);
        break;
      }
    }
  }

  // Strong source signals.
  for (const h of ev._hints || []) {
    const hint = hintText(h);
    if (hint === 'genre:dance/electronic') scores.rave += 3;
    if (hint === 'segment:sports') scores.sports += 4;
  }

  let best = 'other';
  let bestScore = 0;
  for (const t of TYPES) {
    if (scores[t.id] > bestScore) {
      best = t.id;
      bestScore = scores[t.id];
    }
  }
  return best;
}
