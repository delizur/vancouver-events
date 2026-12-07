// Weekly runs and meet-ups that a club states on its own page ("Date & Time
// Weekly Thursday (6:15pm)"), shown on every such day of the window. Each
// night the page is read and must still say it, word for word (`check`): if
// the club changes or drops it, the runs drop out and the panel says why.
// Only clubs that keep their own schedule page current belong here (a
// directory of clubs from years ago doesn't).
//
// site: { name, url, runs: [{ title, day: "Thursday", time: "18:15", check, venue, address }] }

import { fetchText, allowedByRobots } from '../http.mjs';
import { todayLocal, addDays, weekday } from '../time.mjs';
import { htmlText } from './pages.mjs';

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const squash = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();

/** The page's own words about the run: the first long line that names its day. */
function about(text, day) {
  return text.split('\n').map((l) => l.trim()).find((l) => l.length > 60 && l.toLowerCase().includes(day.toLowerCase())) || null;
}

/** -> { events, missing: [titles whose schedule the page no longer states] } */
export function parse(html, site, from, to) {
  const text = htmlText(html);
  const flat = squash(text);
  const events = [];
  const missing = [];
  for (const run of site.runs || []) {
    const dow = DAYS.indexOf(String(run.day || '').toLowerCase());
    if (dow < 0 || !/^\d{2}:\d{2}$/.test(run.time || '') || !run.check) continue;
    if (!flat.includes(squash(run.check))) {
      missing.push(run.title);
      continue;
    }
    const words = about(text, run.day);
    const description = [`Every ${run.day} (as the club's page says; check it for holiday changes).`, words].filter(Boolean).join('\n\n');
    for (let d = from; d <= to; d = addDays(d, 1)) {
      if (weekday(d) !== dow) continue;
      events.push({
        sourceId: `${site.name}|${run.title}|${d}`,
        title: run.title,
        date: d,
        start: run.time,
        end: null,
        venue: run.venue || null,
        address: run.address || null,
        description,
        series: false,
        sources: [{ name: site.name, url: site.url }],
        hints: [...(site.hints || [])],
        test: site.test,
      });
    }
  }
  return { events, missing };
}

export async function collect(site, ctx) {
  if (!(await allowedByRobots(site.url, ctx.ua))) throw new Error('robots.txt does not allow it');
  const from = ctx.from || todayLocal();
  const { events, missing } = parse(await fetchText(site.url, { ua: ctx.ua }), site, from, ctx.to || addDays(from, 90));
  if (missing.length && !events.length) throw new Error(`the page no longer gives the schedule for ${missing.join(', ')}`);
  return events;
}
