// The Vancouver Warriors' (NLL lacrosse) schedule page, which carries the
// season's games as data inside the page ("events":[{ game_date (UTC),
// home_team, away_team, location, game_status, ... }]). Only home games.
// Rogers Arena's own calendar turns away automated readers, so the games come
// from the team's site.

import { fetchText, allowedByRobots } from '../http.mjs';
import { toLocal, todayLocal, addDays } from '../time.mjs';

const OLD_PACIFIC = 'America/Los_Angeles'; // the clock changes B.C. used to have

/** The games array from the page (its JSON sits in the page as an escaped string). */
export function gamesIn(html) {
  const t = String(html).replace(/\\"/g, '"');
  const at = t.indexOf('"events":[{');
  if (at < 0) return null;
  const from = at + '"events":'.length;
  let depth = 0;
  let inString = false;
  for (let i = from; i < t.length; i++) {
    const c = t[i];
    if (inString) {
      if (c === '\\') i++;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') inString = true;
    else if (c === '[') depth++;
    else if (c === ']' && --depth === 0) {
      try {
        return JSON.parse(t.slice(from, i + 1));
      } catch {
        return null;
      }
    }
  }
  return null;
}

const note = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);

export function parse(html, site, from = '0000-01-01', to = '9999-12-31') {
  const games = gamesIn(html);
  if (!games) return null;
  const out = [];
  for (const g of games) {
    if (g.home_team !== site.team || g.status !== 'published') continue;
    if (/postpone|cancel/i.test(g.game_status || '')) continue;
    // The site's times are worked out with the old Pacific clock (winter =
    // UTC-8, from before B.C. stayed on UTC-7): read that way, every home game
    // matched Rogers Arena's own listing (7:00 PM) when checked on 2026-12-06.
    const at = toLocal(g.game_date, OLD_PACIFIC);
    if (!at || at.date < from || at.date > to) continue;
    // A theme night ("Country Night") is worth knowing; the notes are short.
    const extra = [note(g.community_night), note(g.warriors_game_note)].filter(Boolean);
    out.push({
      sourceId: `warriors-${g.id}`,
      title: `${g.away_team} at ${g.home_team}`,
      date: at.date,
      start: at.time,
      end: null,
      timeNote: 'Check the time on the link: the team\'s site may be an hour off.',
      venue: g.location || site.venue || null,
      address: g.location === 'Rogers Arena' ? '800 Griffiths Way, Vancouver' : null,
      description: extra.join('\n') || null,
      sources: [{ name: site.name, url: site.url }],
      hints: ['segment:sports', ...(site.hints || [])],
      test: site.test,
    });
  }
  return out;
}

export async function collect(site, ctx) {
  if (!(await allowedByRobots(site.url, ctx.ua))) throw new Error('robots.txt does not allow it');
  const from = ctx.from || todayLocal();
  const out = parse(await fetchText(site.url, { ua: ctx.ua, timeoutMs: 30000 }), site, from, ctx.to || addDays(from, 90));
  if (!out) throw new Error('No schedule found in the page (has the site changed?)');
  return out;
}
