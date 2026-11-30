// Sorts events into types. Each type scores points from words in the title
// (strongest), the description, and the categories the source itself gives
// ("hints"). The highest score wins; ties go to the type earliest in
// PRIORITY.

export const TYPES = [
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

// Ties: specific types before broad ones.
const MIN_SCORE = 2;
const PRIORITY = ['rave', 'concert', 'film', 'stage', 'sports', 'tours', 'market', 'arts', 'festival', 'other'];

const W = (words) => new RegExp(`\\b(?:${words.join('|')})\\b`, 'i');

const RULES = {
  rave: W([
    'rave', 'raves', 'techno', 'tech house', 'deep house', 'house music', 'house night', 'house & techno',
    'drum (?:&|and|n) bass', 'dnb', 'd&b', 'jungle', 'dubstep', 'bass music', 'riddim', 'trance', 'psytrance',
    'hardstyle', 'hard techno', 'uk garage', 'breakbeat', 'club night', 'afterhours?', 'after party',
    '\\d0s vs\\.? \\d0s', 'dance party',
    'warehouse', 'all night long', 'dj set', 'djs?', 'b2b', 'edm', 'electronic', 'boiler room', 'disco night',
    'amapiano', 'reggaeton night', 'dance party', 'nightclub', 'open to close', 'boat party', 'nightlife', 'all night',
  ]),
  concert: W([
    'concert', 'concerts', 'live music', 'in concert', 'world tour', 'farewell tour', 'global tour', 'north american tour',
    'live band', 'band', 'bands', 'symphony', 'symphonic', 'orchestra', 'quartet', 'choir', 'jazz', 'blues', 'folk',
    'bluegrass', 'singer', 'songwriter', 'acoustic', 'recital', 'hip hop', 'rap', 'r&b', 'rock', 'punk', 'metal',
    'indie', 'country', 'gig', 'album release', 'opera', 'tribute', 'messiah', 'a cappella', 'carols?', 'classical',
    'unplugged', 'chamber music',
  ]),
  market: W([
    'market', 'markets', 'night market', 'craft fair', 'crafts? fair', 'makers', 'flea', 'bazaar', 'artisans?',
    'vendors?', 'pop-?up shop', 'farmers', 'swap meet', 'holiday fair', 'christmas fair', 'maker fair',
    'vintage sale', 'record fair', 'book fair', 'plant sale', 'swap', 'card show', 'expo', 'bridal show',
    'trade show', 'flea market', 'craft sale', 'artisan sale',
  ]),
  arts: W([
    'workshop', 'workshops', 'class', 'classes', 'crawl', 'culture crawl', 'open studios?', 'studio tour',
    'art walk', 'gallery', 'exhibition', 'exhibit', 'art show', 'painting', 'paint night', 'pottery', 'ceramics',
    'drawing', 'sketch', 'sketchbook', 'printmaking', 'watercolou?r', 'sculpture', 'life drawing', 'craft night',
    'knitting', 'embroidery', 'zine', 'photography walk', 'art', 'arts', 'making', 'diy', 'make your own',
    'lantern making', 'book launch', 'author talk',
  ]),
  festival: W([
    'festival', 'fest', 'celebration', 'parade', 'lights', 'lantern', 'carnival', 'fair', 'block party',
    'community', 'fireworks', 'cultural', 'heritage', 'new year', 'lunar new year', 'diwali', 'pride',
    'chanukah', 'hanukkah', 'polar bear swim', 'holiday party', 'gala', 'lumina', 'light walk', 'illuminations?',
  ]),
  film: W([
    'films?', 'movies?', 'cinema', 'screenings?', 'film festival', 'documentary', 'double feature', 'matinee',
    'anime', '35mm', '70mm', '4k restoration', "director'?s cut", 'q&a with (?:the )?director', 'filmmakers?',
  ]),
  stage: W([
    'comedy', 'comic', 'stand-?up', 'improv', 'improvised', 'comedian', 'theatre', 'theater', 'play', 'musical', 'jfl',
    'ballet', 'nutcracker', 'dance performance', 'drag', 'cabaret', 'burlesque', 'showgirl', 'magic show',
    'storytelling', 'poetry', 'spoken word', 'open mic', 'sketch comedy',
    'roast', 'yuk yuk\'?s', 'laugh', 'pantomime', 'panto', 'directed by', 'adapted by', 'playwright', 'the cast',
  ]),
  sports: W([
    'canucks', 'whitecaps', 'bc lions', 'warriors', 'canadians', 'hockey', 'soccer', 'football', 'basketball',
    'baseball', 'rugby', 'marathon', 'half marathon', '10k', '5k', 'fun run', 'race', 'tournament', 'wrestling',
    'boxing', 'mma', 'ufc', 'game \\d', 'home game', 'vs\\.?', 'viewing party', 'goalie', 'skating', 'swim clinic',
    'yoga', 'pilates', 'spin class', 'fitness', 'workout', 'bootcamp', 'archery', 'dodgeball', 'climbing',
    'run club', 'muay thai', 'taekwondo', 'martial arts', 'volleyball', 'badminton',
  ]),
  tours: W([
    'tours?', 'walking tour', 'food tour', 'guided walk', 'walk-?through', 'tasting', 'tastings', 'brunch',
    'dinner', 'cruise', 'brewery', 'breweries', 'winery', 'wine', 'beer', 'cocktails?', 'culinary', 'food crawl',
    'pub crawl', 'high tea', 'afternoon tea', 'whisk(?:e)?y', 'sake', 'food truck', 'bake sale', 'samosa',
    'cooking class', 'supper club',
  ]),
};

// Words that look like a type but usually aren't, checked against the title.
const NOT = {
  rave: W(['open house', 'house of', 'house concert', 'dj workshop', 'dj lessons?', 'dj class']),
  arts: W([
    'art of', 'martial arts', 'state of the art',
    // a yoga or spin class is fitness, not an arts workshop
    'yoga', 'pilates', 'spin class', 'fitness', 'skating', 'swim', 'goalie', 'muay thai', 'taekwondo', 'archery',
  ]),
  festival: W([
    'fair trade', 'crafts? fair', 'makers? fair', 'holiday fair', 'christmas fair', 'book fair', 'record fair',
    'job fair', 'career fair', 'science fair',
  ]),
  concert: W(['rock climbing', 'rock paper', 'band practice']),
  market: W(['capital markets?', 'stock market', 'housing market', 'market club', 'marketing', 'market research']),
  tours: W([
    'world tour', 'farewell tour', 'global tour', 'north american? tour', 'canadian tour', 'on tour', 'tour dates',
    // a band or comedian's tour, not a guided tour
    'headline tour', 'headlining tour', 'album tour', 'anniversary tour', 'reunion tour', 'european tour',
    'tour 20\\d\\d', '20\\d\\d tour',
    'dinner theatre', 'dinner theater', 'murder mystery dinner', 'boat party', 'party cruise', 'nightlife',
  ]),
  stage: W(['film festival']),
  // "80s vs 90s Night" is a dance party, not a game.
  sports: W(['\\d0s vs\\.?', "\\d0's vs\\.?", 'vs\\.? \\d0s']),
};

// Talks, meetings and conferences are "other", however they're categorised.
const OTHER = W([
  'conference', 'networking', 'seminar', 'webinar', 'info session', 'information session', 'general meeting', 'agm',
  'career fair', 'job fair', 'volunteering', 'study session', 'exam prep', 'final review', 'trivia', 'poker',
]);

const CLUB_DESC = /\b(?:techno|house|drum (?:&|and|n) bass|dnb|jungle|dubstep|bass|trance|djs?|edm|electronic|nightclub|dance ?floor|afterhours?|rave|disco|amapiano|reggaeton|uk garage|breakbeat)\b/gi;

// Source categories ("hints") -> [type, points], first match wins. Hints are
// lower-cased and underscores become spaces ("fairs_and_festivals" -> "fairs
// and festivals"). Broad categories like "community and culture" or "family
// friendly" are weak: they shouldn't outvote a clear one like "comedy".
const HINT_MAP = [
  [/dance\/electronic|\belectronic|nightlife|\bclubs?\b|\braves?\b|\bedm\b/, 'rave', 2],
  [/comedy/, 'stage', 3],
  [/\bfilms?\b(?! media)|movie|cinema|screening/, 'film', 3],
  [/film media/, 'film', 1], // Showpass's broad "film, media and entertainment"
  [/theatre|theater|performing|\bdance\b|\bmagic\b|broadway|opera|musical/, 'stage', 2],
  [/classical|symphony|orchestra|choir|chamber/, 'concert', 2],
  [/\bmusic|concert|\blive\b/, 'concert', 2],
  [/market|shopping|\bcrafts?\b|vendor|bazaar/, 'market', 2],
  [/food|beverage|\bdrink|culinary|\bwine|\bbeer/, 'tours', 1],
  [/travel|\btours?\b|sightseeing/, 'tours', 1],
  [/\bclass(es)?\b|workshop|gallery|exhibit|visual art|\barts?\b/, 'arts', 2],
  [/\bsports?\b|fitness|\brun(ning)?\b|hockey|soccer|football|basketball/, 'sports', 2],
  [/festival|\bfairs?\b|celebration/, 'festival', 2],
  [/seasonal|holiday|community|cultur|family/, 'festival', 1],
];

const hintText = (h) => String(h).toLowerCase().replace(/_/g, ' ');

export function classify(ev) {
  const scores = Object.fromEntries(TYPES.map((t) => [t.id, 0]));
  // "Lord Huron @ Orpheum Theatre": what comes after "@" is the venue, not the event.
  const title = (ev.title || '').replace(/\s@\s.*$/, '');
  const desc = ev.description || '';

  let titled = false; // the title itself says what it is
  // At a music venue (config.json hint "live music"), "… Tour" is a band's tour.
  const musicVenue = (ev._hints || []).some((h) => hintText(h) === 'live music');
  for (const [type, re] of Object.entries(RULES)) {
    const t = type === 'tours' && musicVenue ? title.replace(/\btours?\b/gi, '') : title;
    const titleHit = re.test(t) && !(NOT[type] && NOT[type].test(t));
    if (titleHit) {
      scores[type] += 3;
      titled = true;
    }
    if (re.test(desc)) scores[type] += 1;
  }
  if (OTHER.test(title)) scores.other += 6;
  // Club nights often have a plain title ("SIAAH") but a description full
  // of club words: two or more different ones count like a title word.
  const clubWords = new Set((desc.match(CLUB_DESC) || []).map((w) => w.toLowerCase().replace(/\s+/g, ' ')));
  if (clubWords.size >= 2) scores.rave += 2;
  // Theatre credits are a clear sign of a stage show.
  if (/\b(?:directed by|adapted by|playwright|choreograph(?:ed|y) by)\b/i.test(desc)) scores.stage += 2;
  // Who presents it: "Timbre Concerts presents…", "MRG LIVE presents…" is a
  // gig when the title is just a name; comedy promoters and festivals mean
  // comedy.
  if (!titled && /\b(?:concerts?|live|music)\s+presents?\b|\balbum release\b|\blive music\b/i.test(desc)) scores.concert += 3;
  if (/\b(?:comedy presents?|just for laughs|improv(?:ised)? comedy|stand-?up comedy|comedic|comedian|comic\b(?! book))\b/i.test(desc)) scores.stage += 4;
  // "FLAMES @ STEELERS": an away team at a home team.
  if (/^[A-Z0-9 .'&-]{2,} @ [A-Z0-9 .'&-]{2,}$/.test((ev.title || '').trim())) scores.sports += 3;

  // Each type can gain from source categories at most once, so a source that
  // lists three festival-ish categories can't outvote a clear title.
  const hinted = {};
  for (const h of ev._hints || []) {
    const hint = hintText(h);
    if (hint.startsWith('tag:')) continue; // free-text tags are too noisy
    for (const [re, type, pts] of HINT_MAP) {
      if (re.test(hint)) {
        hinted[type] = Math.max(hinted[type] || 0, pts);
        break;
      }
    }
  }
  for (const [type, pts] of Object.entries(hinted)) scores[type] += pts;

  // Strong source signals.
  for (const h of ev._hints || []) {
    const hint = hintText(h);
    if (hint === 'genre:dance/electronic') scores.rave += 3;
    if (hint === 'segment:sports') scores.sports += 4;
  }

  let best = 'other';
  let bestScore = 0;
  for (const id of PRIORITY) {
    if (scores[id] > bestScore) {
      best = id;
      bestScore = scores[id];
    }
  }
  // One passing word in a description isn't enough to decide a type.
  return bestScore >= MIN_SCORE ? best : 'other';
}
