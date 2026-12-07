// Recreation catalogues on ACTIVENet ("activecommunities.com"): Metro
// Vancouver Regional Parks' nature programs, the City of Vancouver's
// community centre programs. Read through the public activity search the
// catalogue's own page uses (anc.ca.apm.activecommunities.com/<org>/rest/
// activities/list). Only one-day activities with a date: courses over weeks
// aren't events. A big catalogue (the City's 16,000 programs) is searched for
// `keywords` only (bird walk, hike, paddle, ...).

import { fetchText, allowedByRobots, sleep } from '../http.mjs';
import { todayLocal, addDays } from '../time.mjs';
import { htmlText, readTime } from './pages.mjs';

const PER_PAGE = 50;
const MAX_PAGES = 6; // per keyword

const listUrl = (site) => `https://anc.ca.apm.activecommunities.com/${site.org}/rest/activities/list?locale=en-US`;

function searchBody(keyword, from, to) {
  return {
    activity_search_pattern: {
      skills: [], time_after_str: '', days_of_week: null, activity_select_param: 2, center_ids: [], time_before_str: '', open_spots: null,
      activity_id: null, activity_category_ids: [], date_before: to, min_age: null, date_after: from, activity_type_ids: [], site_ids: [],
      for_map: false, geographic_area_ids: [], season_ids: [], activity_department_ids: [], activity_other_category_ids: [],
      child_season_ids: [], activity_keyword: keyword, instructor_ids: [], max_age: null, custom_price_from: '', custom_price_to: '',
    },
    activity_transfer_pattern: {},
  };
}

/** "Burnaby Lake Regional Park, Burnaby" -> venue and town; "*Dunbar Cmty Centre" -> "Dunbar Cmty Centre". */
function place(label) {
  const parts = String(label || '').replace(/^\*/, '').split(',').map((s) => s.trim()).filter(Boolean);
  return { venue: parts[0] || null, address: parts.length > 1 ? parts.slice(1).join(', ') : null };
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function toRaw(a, site) {
  if (!a?.only_one_day || !/^\d{4}-\d{2}-\d{2}$/.test(a.date_range_start || '') || !a.name) return null;
  const title = htmlText(a.name);
  if (/\b(?:cancell?ed|waitlist|permits?|court booking)\b/i.test(title)) return null;
  // The catalogue's search is loose ("outdoor" finds pickleball court bookings):
  // a keyword has to be in the activity's own name.
  if (site.keywords?.length && !new RegExp(`\\b(?:${site.keywords.map(esc).join('|')})`, 'i').test(title)) return null;
  // Children's programs (a camp for 6-12) aren't for this calendar.
  if (a.age_max_year > 0 && a.age_max_year < 18) return null;
  const [from, to] = String(a.time_range || '').split(/\s*-\s*/);
  const start = readTime(from);
  const { venue, address } = place(a.location?.label);
  const full = /full/i.test(a.urgent_message?.status_description || '');
  const notes = [a.ages && a.ages !== 'Any' ? `Ages ${a.ages}.` : null, full ? 'Full: waitlist only.' : null, a.enroll_now?.href ? 'Sign up through the link.' : null].filter(Boolean);
  return {
    sourceId: `${site.org}-${a.id}`,
    title,
    date: a.date_range_start,
    start,
    end: start ? readTime(to) : null,
    venue,
    address,
    description: [notes.join(' '), htmlText(a.desc)].filter(Boolean).join('\n\n'),
    sources: [{ name: site.name, url: String(a.detail_url || '').replace(/\?locale=en-US$/, '') || site.homepage }],
    hints: [...(site.hints || [])],
    test: site.test,
  };
}

/** Fixture: { items: [activity, ...] }. */
export function parse(data, site, from = '0000-01-01', to = '9999-12-31') {
  return (data.items || []).map((a) => toRaw(a, site)).filter((e) => e && e.date >= from && e.date <= to);
}

export async function collect(site, ctx) {
  const url = listUrl(site);
  if (!(await allowedByRobots(url, ctx.ua))) throw new Error('robots.txt does not allow it');
  const from = ctx.from || todayLocal();
  const to = ctx.to || addDays(from, 90);
  const seen = new Map();
  for (const keyword of site.keywords?.length ? site.keywords : ['']) {
    for (let page = 1; page <= MAX_PAGES; page++) {
      const text = await fetchText(url, {
        ua: ctx.ua,
        method: 'POST',
        timeoutMs: 30000,
        headers: { 'Content-Type': 'application/json;charset=utf-8', Accept: 'application/json', page_info: JSON.stringify({ order_by: '', page_number: page, total_records_per_page: PER_PAGE }) },
        body: JSON.stringify(searchBody(keyword, from, to)),
      });
      const j = JSON.parse(text);
      const items = j?.body?.activity_items;
      if (!Array.isArray(items)) throw new Error('unexpected activity list (has the site changed?)');
      for (const a of items) if (a?.id != null) seen.set(a.id, a);
      await sleep(700);
      if (page >= (j.headers?.page_info?.total_page || 1)) break;
    }
  }
  return parse({ items: [...seen.values()] }, { ...site }, from, to);
}
