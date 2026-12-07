// An NHL team's home games (the Canucks), from the schedule data the NHL's
// own website uses (api-web.nhle.com, no key; its robots.txt allows it).
// Rogers Arena's own calendar turns away automated readers, so the games come
// from here. Times are exact (UTC); postponed and cancelled games are left out.

import { fetchJson, allowedByRobots } from '../http.mjs';
import { toLocal, todayLocal, addDays } from '../time.mjs';

const feedUrl = (site) => `https://api-web.nhle.com/v1/club-schedule-season/${site.team}/now`;
const name = (t) => [t?.placeName?.default, t?.commonName?.default].filter(Boolean).join(' ');
const KIND = { 1: 'Preseason: ', 3: 'Playoffs: ' };

export function parse(data, site, from = '0000-01-01', to = '9999-12-31') {
  const out = [];
  for (const g of data.games || []) {
    if (g.homeTeam?.abbrev !== site.team || g.neutralSite) continue;
    if (['PPD', 'CNCL', 'SUSP'].includes(g.gameScheduleState)) continue;
    const at = g.startTimeUTC ? toLocal(g.startTimeUTC) : null;
    const date = at?.date || g.gameDate;
    if (!date || date < from || date > to) continue;
    // "TBD": the date is set, the time isn't yet.
    const timed = at && g.gameScheduleState === 'OK';
    out.push({
      sourceId: `nhl-${g.id}`,
      title: `${KIND[g.gameType] || ''}${name(g.awayTeam)} at ${name(g.homeTeam)}`,
      date,
      start: timed ? at.time : null,
      end: null,
      venue: g.venue?.default || site.venue || null,
      address: site.address || null,
      sources: [{ name: site.name, url: g.gameCenterLink ? `https://www.nhl.com${g.gameCenterLink}` : site.homepage }],
      hints: ['segment:sports', ...(site.hints || [])],
      test: site.test,
    });
  }
  return out;
}

export async function collect(site, ctx) {
  const url = feedUrl(site);
  if (!(await allowedByRobots(url, ctx.ua))) throw new Error('robots.txt does not allow it');
  const data = await fetchJson(url, { ua: ctx.ua, timeoutMs: 30000 });
  if (!Array.isArray(data?.games)) throw new Error('unexpected schedule (has the site changed?)');
  const from = ctx.from || todayLocal();
  return parse(data, site, from, ctx.to || addDays(from, 90));
}
