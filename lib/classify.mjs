// Sorts events into types. Each type scores points from words in the title
// (strongest), the description, and the categories the source itself gives
// ("hints"). The highest score wins; ties go to the type earliest in
// PRIORITY.

export const TYPES = [
  { id: 'rave', label: 'Rave / Club Night', icon: 'headphones' },
  { id: 'concert', label: 'Concert / Live Music', icon: 'guitar' },
  { id: 'market', label: 'Market / Craft Fair', icon: 'basket' },
  { id: 'arts', label: 'Art / Workshops', icon: 'palette' },
  { id: 'festival', label: 'Festival / Community', icon: 'tent' },
  { id: 'stage', label: 'Comedy / Theatre', icon: 'masks' },
  { id: 'film', label: 'Film / Movies', icon: 'film' },
  { id: 'sports', label: 'Fitness / Outdoors', icon: 'mountain' }, // things you take part in
  { id: 'games', label: 'Sports Matches', icon: 'ball' }, // matches you watch
  { id: 'tours', label: 'Tours / Food & Drink', icon: 'fork' },
  { id: 'trivia', label: 'Trivia / Games', icon: 'dice' },
  { id: 'other', label: 'Other', icon: 'pin' },
];

// Ties: specific types before broad ones.
const MIN_SCORE = 2;
// A game ("UBC Basketball vs Victoria") before the sport you could play.
const PRIORITY = ['rave', 'concert', 'film', 'stage', 'games', 'sports', 'tours', 'market', 'arts', 'festival', 'trivia', 'other'];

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
    'candlelight(?=:)',
    'concert', 'concerts', 'live music', 'in concert', 'world tour', 'farewell tour', 'global tour', 'north american tour',
    'live band', 'band', 'bands', 'symphony', 'symphonic', 'orchestra', 'quartet', 'choir', 'jazz', 'blues', 'folk',
    'bluegrass', 'singer', 'songwriter', 'acoustic', 'recital', 'hip hop', 'rap', 'r&b', 'rock', 'punk', 'metal',
    'indie', 'country', 'gig', 'album release', 'opera', 'tribute', 'messiah', 'a cappella', 'carols?', 'classical',
    'unplugged', 'chamber music',
  ]),
  market: W([
    '\\w*mrkt',
    'market', 'markets', 'night market', 'craft fair', 'crafts? fair', 'makers', 'flea', 'bazaar', 'artisans?',
    'vendors?', 'pop-?up shop', 'farmers', 'swap meet', 'holiday fair', 'christmas fair', 'maker fair',
    'vintage sale', 'record fair', 'book fair', 'plant sale', 'swap', 'card show', 'expo', 'bridal show',
    'trade show', 'flea market', 'craft sale', 'artisan sale',
  ]),
  arts: W([
    'workshop', 'workshops', 'class', 'classes', 'crawl', 'culture crawl', 'open studios?', 'studio tour',
    'art walk', 'gallery', 'exhibition', 'exhibit', 'art show', 'painting', 'paint night', 'pottery', 'ceramics',
    'drawing', 'sketch', 'sketchbook', 'printmaking', 'watercolou?r', 'sculpture', 'life drawing', 'craft night',
    'knitting', 'embroidery', 'zine', 'decorating', 'cartooning', 'comic maker', 'wreath', 'crochet', 'weaving', 'calligraphy', 'welding', 'woodwork(?:ing)?', 'woodturning', 'sewing', 'photography walk', 'art', 'arts', 'making', 'diy', 'make your own',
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
  // Fitness / Outdoors: things you take part in. A sport's name alone
  // ("drop-in volleyball") is playing it; "vs" makes it a game to watch.
  sports: W([
    'hockey', 'soccer', 'football', 'basketball', 'baseball', 'rugby', 'marathon', 'half marathon', '10k', '5k',
    'fun run', 'race', 'tournament', 'goalie', 'skating', 'swim clinic', 'swimming',
    'yoga', 'pilates', 'spin class', 'fitness', 'workout', 'bootcamp', 'archery', 'dodgeball', 'climbing',
    'bouldering', 'run club', 'running', 'trail run(?:ning)?', 'group run', 'social run', 'muay thai', 'taekwondo',
    'martial arts', 'volleyball', 'badminton', 'lacrosse', 'pickleball', 'tennis',
    'hike', 'hikes', 'hiking', 'scramble', 'snowshoe(?:ing)?', 'ski', 'skiing', 'ski touring', 'splitboard(?:ing)?',
    'backcountry', 'mountaineering', 'cycling', 'bike ride', 'group ride', 'mountain bik(?:e|ing)', 'mtb',
    'trail day', 'trail building', 'paddle', 'paddling', 'kayak(?:ing)?', 'canoe(?:ing)?', 'surfing',
  ]),
  // Sports Matches: games you watch.
  games: W([
    'canucks', 'whitecaps', 'bc lions', 'vancouver warriors', 'goldeneyes', 'vancouver giants', 'vancouver canadians',
    'thunderbirds', 'red leafs', 'game \\d', 'home game', 'home opener', 'vs\\.?', 'versus', 'viewing party',
    'watch party', 'playoffs?', 'wrestling', 'boxing', 'mma', 'ufc', 'wwe', 'svns', 'fight night',
  ]),
  tours: W([
    'tours?', 'walking tour', 'food tour', 'guided walk', 'walk-?through', 'tasting', 'tastings', 'brunch',
    'dinner', 'cruise', 'brewery', 'breweries', 'winery', 'wine', 'beer', 'cocktails?', 'culinary', 'food crawl',
    'pub crawl', 'high tea', 'afternoon tea', 'whisk(?:e)?y', 'sake', 'food truck', 'bake sale', 'samosa',
    'cooking class', 'supper club',
  ]),
  trivia: W([
    'trivia', 'quiz', 'bingo', 'board ?games?', 'games? night', 'tabletop', 'poker', 'chess', 'mahjong', 'cribbage', 'magic: the gathering',
    'dungeons (?:&|and) dragons', 'jigsaw', 'puzzle (?:night|race|competition)',
  ]),
};

// Words that look like a type but usually aren't, checked against the title.
const NOT = {
  rave: W(['open house', 'house of', 'house concert', 'dj workshop', 'dj lessons?', 'dj class', 'electronics? (?:waste|recycling|items?|devices?|equipment)']),
  arts: W([
    'art of', 'martial arts', 'state of the art',
    // a yoga or spin class is fitness, not an arts workshop
    'yoga', 'pilates', 'spin class', 'fitness', 'skating', 'swim', 'goalie', 'muay thai', 'taekwondo', 'archery',
  ]),
  festival: W([
    'fair trade', 'crafts? fair', 'makers? fair', 'holiday fair', 'christmas fair', 'book fair', 'record fair',
    'job fair', 'career fair', 'science fair',
  ]),
  concert: W(['rock climbing', 'rock paper', 'band practice', 'band ?saw', 'metal fabrication', 'metal ?work(?:ing)?', 'sheet metal', 'welding']),
  market: W(['capital markets?', 'stock market', 'housing market', 'market club', 'marketing', 'market research']),
  tours: W([
    'world tour', 'farewell tour', 'global tour', 'north american? tour', 'canadian tour', 'on tour', 'tour dates',
    'new tour', "(?:his|her|their) tour", 'touring',
    // a band or comedian's tour, not a guided tour
    'headline tour', 'headlining tour', 'album tour', 'anniversary tour', 'reunion tour', 'european tour',
    'tour 20\\d\\d', '20\\d\\d tour',
    'dinner theatre', 'dinner theater', 'murder mystery dinner', 'boat party', 'party cruise', 'nightlife',
  ]),
  stage: W(['film festival', 'comics? (?:book|maker|making|art|con|jam|adventure|workshop)s?', 'graphic novels?']),
  // "80s vs 90s Night" is a dance party, not a game.
  games: W(['candlelight', '\\d0s vs\\.?', "\\d0's vs\\.?", 'vs\\.? \\d0s']),
  // A film's "running time", a band "climbing the charts", surf rock.
  sports: W(['running time', 'running order', 'up and running', 'surf rock', 'ski mask', 'climbing the charts']),
};

// Talks, meetings and conferences are "other", however they're categorised.
const OTHER = W([
  'conference', 'networking', 'seminar', 'webinar', 'info session', 'information session', 'general meeting', 'agm',
  'career fair', 'job fair', 'volunteering', 'study session', 'exam prep', 'final review',
  // Student and business competitions ("Sauder Capital Markets Challenge").
  'case competition', 'case challenge', 'pitch competition', 'hackathon', 'capital markets', 'stock pitch', 'recycling',
]);

// A trivia or games night is one wherever it's held (a brewery, a pub).
const QUIZ = W(['trivia', 'quiz night', 'pub quiz', 'poker', 'board ?games?', 'games night', 'mahjong']);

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
  [/\bclass(es)?\b|workshop|gallery|exhibit|cartoon|visual art|\barts?\b/, 'arts', 2],
  [/\bsports?\b|fitness|\brun(ning)?\b|hockey|soccer|football|basketball/, 'sports', 2],
  [/festival|\bfairs?\b|celebration/, 'festival', 2],
  [/seasonal|holiday|community|cultur|family/, 'festival', 1],
];

const hintText = (h) => String(h).toLowerCase().replace(/_/g, ' ');

/**
 * Scores every type for an event and keeps the reasons:
 * { type, scores: { rave: 3, … }, reasons: [{ type, points, why }] }.
 */
export function score(ev) {
  const scores = Object.fromEntries(TYPES.map((t) => [t.id, 0]));
  const reasons = [];
  const add = (type, points, why) => {
    scores[type] += points;
    reasons.push({ type, points, why });
  };
  // "Lord Huron @ Orpheum Theatre": what comes after "@" is the venue, not the event.
  const title = (ev.title || '').replace(/\s@\s.*$/, '');
  const desc = ev.description || '';

  let titled = false; // the title itself says what it is
  const descHits = [];
  // At a music venue (config.json hint "live music"), "… Tour" is a band's tour.
  const musicVenue = (ev._hints || []).some((h) => hintText(h) === 'live music');
  for (const [type, re] of Object.entries(RULES)) {
    const t = type === 'tours' && musicVenue ? title.replace(/\btours?\b/gi, '') : title;
    const hit = t.match(re);
    if (hit && !(NOT[type] && NOT[type].test(t))) {
      add(type, 3, `title word "${hit[0]}"`);
      titled = true;
    } else if (hit) {
      reasons.push({ type, points: 0, why: `title word "${hit[0]}" ignored here ("${t.match(NOT[type])[0]}")` });
    }
    // "rave reviews" is praise, not a rave; the title exceptions ("capital
    // markets", "world tour") apply to the description too.
    let dd = type === 'rave' ? desc.replace(/\brave reviews?\b/gi, '') : desc;
    if (NOT[type]) dd = dd.replace(new RegExp(NOT[type].source, 'gi'), ' ');
    const d = dd.match(re);
    if (d) descHits.push([type, d[0]]);
  }
  // Description words count double when neither the title nor the source
  // says what it is ("Theatresports™" from a web page): then the
  // description is all there is.
  const sourceSays = (ev._hints || []).some((h) => HINT_MAP.some(([re]) => re.test(hintText(h))));
  const only = !titled && !sourceSays;
  for (const [type, word] of descHits) add(type, only ? 2 : 1, `description word "${word}"${only ? ' (nothing else to go on)' : ''}`);
  const other = title.match(OTHER);
  if (other) add('other', 6, `"${other[0]}" in the title (talks, meetings and the like)`);
  const quiz = title.match(QUIZ);
  if (quiz) add('trivia', 3, `"${quiz[0]}" in the title is a trivia or games night`);
  // Club nights often have a plain title ("SIAAH") but a description full
  // of club words: two or more different ones count like a title word.
  const clubWords = new Set((desc.match(CLUB_DESC) || []).map((x) => x.toLowerCase().replace(/\s+/g, ' ')));
  if (clubWords.size >= 2) add('rave', 2, `club words in the description (${[...clubWords].slice(0, 4).join(', ')})`);
  // Theatre credits are a clear sign of a stage show.
  const credits = desc.match(/\b(?:directed by|adapted by|playwright|choreograph(?:ed|y) by)\b/i);
  if (credits) add('stage', 2, `theatre credits ("${credits[0]}")`);
  // Who presents it: "Timbre Concerts presents…", "MRG LIVE presents…" is a
  // gig when the title is just a name; comedy promoters and festivals mean
  // comedy.
  const gig = desc.match(/\b(?:concerts?|live|music)\s+presents?\b|\balbum release\b|\blive music\b/i);
  if (!titled && gig) add('concert', 3, `"${gig[0]}" in the description (the title is just a name)`);
  const comedy = desc.match(/\b(?:comedy presents?|just for laughs|improv(?:ised)? comedy|stand-?up comedy|comedic|comedians?|comic\b(?! (?:book|art|strip|maker|making|con|adventure|store|jam))|stand-?up comics?)\b/i);
  if (comedy) add('stage', 4, `"${comedy[0]}" in the description`);
  // A title ending in Run / Walk / Race ("The Big Elf Run"): a sports outing.
  const run = title.match(/\b(?:fun )?(?:run|walk|race|ride|swim)(?:\s*(?:&|and)\s*walk)?\s*(?:20\d\d)?\s*$/i);
  if (run) add('sports', 3, `title ends in "${run[0].trim()}"`);
  // "FLAMES @ STEELERS": an away team at a home team.
  if (/^[A-Z0-9 .'&-]{2,} @ [A-Z0-9 .'&-]{2,}$/.test((ev.title || '').trim())) add('games', 3, 'title looks like "AWAY @ HOME"');
  // "UBC Men's Rugby at Meraloma RC": a team's game, home or away.
  const team = title.match(/\b(?:men'?s|women'?s)\s+[\w -]{3,25}?\s+(?:vs\.?|at)\s/i);
  if (team) add('games', 3, `a team's game ("${team[0].trim()}")`);

  // Each type can gain from source categories at most once, so a source that
  // lists three festival-ish categories can't outvote a clear title.
  const hinted = {};
  for (const h of ev._hints || []) {
    const hint = hintText(h);
    if (hint.startsWith('tag:')) continue; // free-text tags are too noisy
    for (const [re, type, pts] of HINT_MAP) {
      if (re.test(hint)) {
        if (!hinted[type] || pts > hinted[type].pts) hinted[type] = { pts, hint };
        break;
      }
    }
  }
  for (const [type, { pts, hint }] of Object.entries(hinted)) add(type, pts, `source category "${hint}"`);

  // Strong source signals.
  for (const h of ev._hints || []) {
    const hint = hintText(h);
    if (hint === 'genre:dance/electronic') add('rave', 3, 'source genre "dance/electronic"');
    // A ticket seller's or a team's games: matches to watch.
    if (hint === 'segment:sports') add('games', 4, 'source segment "sports" (a game to watch)');
    // An account that almost always posts one kind of event (config.json accountTypes).
    const usual = hint.match(/^usually:(\w+)$/);
    if (usual && usual[1] in scores) add(usual[1], 3, `the account usually posts ${label(usual[1])}`);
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
  return { type: bestScore >= MIN_SCORE ? best : 'other', scores, reasons };
}

export function classify(ev) {
  return score(ev).type;
}

const label = (id) => TYPES.find((t) => t.id === id)?.label || id;

/**
 * Plain-language explanation of how an event was sorted, and what it would
 * have taken to get `wanted` instead (for the reply to a "Wrong type" issue).
 */
export function explain(ev, wanted = null) {
  const { type, scores, reasons } = score(ev);
  const lines = [];
  const counted = reasons.filter((x) => x.points > 0);
  if (!counted.length) {
    lines.push(`Nothing in the title, description or source categories pointed to a type, so it was sorted as **${label('other')}**.`);
  } else {
    lines.push(`Sorted as **${label(type)}**${type === 'other' && scores.other < MIN_SCORE ? ` (no type reached ${MIN_SCORE} points)` : ''}. Points:`);
    const byType = {};
    for (const x of counted) (byType[x.type] ??= []).push(x);
    for (const [t, xs] of Object.entries(byType).sort((a, b) => scores[b[0]] - scores[a[0]])) {
      lines.push(`- ${label(t)}: ${scores[t]} (${xs.map((x) => `${x.why} +${x.points}`).join('; ')})`);
    }
  }
  for (const x of reasons.filter((y) => y.points === 0)) lines.push(`- ${x.why}`);
  if (wanted && wanted !== type) {
    // Points it lacked: to reach the minimum, or to beat the winner outright.
    const gap = type === 'other' && scores.other < MIN_SCORE ? MIN_SCORE - scores[wanted] : scores[type] - scores[wanted] + 1;
    lines.push('', scores[wanted]
      ? `${label(wanted)} had ${scores[wanted]} point(s), ${gap} short.`
      : `Nothing pointed to ${label(wanted)}: no title word, description word or source category for it.`);
  }
  return lines.join('\n');
}
