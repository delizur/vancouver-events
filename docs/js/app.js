// Vancouver Events calendar app. Reads data/events.json (written daily by
// collect.mjs) and shows it as a month, week or day calendar, always in
// Vancouver time.

import { vancouverNow, fmtDate, fmtTime, timeText, shortTime, whenText, sourceLinks, moreText, addDays, previewText } from './format.js';
import * as cal from './calendar.js';
import { locate, venueKey, groupVenues, groupAreas, UNKNOWN_AREA, AREA_CHOICES } from './places.js';
import { createPager, wireSwipe } from './pager.js';
import { icon } from './icons.js';
import { googleCalendarUrl, buildIcs, importIcs } from './gcal.js';
import * as store from './store.js';
import { dataBase, RUN_WORKFLOW_URL, FALLBACK_TYPES, isNative, REPO } from './config.js';
import { fetchEvents, askPassword, unlockWith, LockedError, isProtected, hasSavedKey, forgetPassword } from './lock.js';
import { createAuth, loadAuthConfig, explain } from './auth.js';
import { createSync } from './sync.js';
import { typePayload, areaPayload, removePayload, describe, applyApproved, createSuggestions } from './suggest.js';

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = (u) => {
  try {
    const x = new URL(u);
    return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : null;
  } catch {
    return null;
  }
};

const VIEWS = ['month', 'week', 'day'];

const state = {
  alldayOpen: false, // the all-day row shows everything (folded each time the app opens)
  data: null,
  types: FALLBACK_TYPES,
  selected: store.getTypes(), // null until chosen on first launch
  prices: store.getPrices(), // price bands shown (null: all)
  mine: store.getMine(),
  view: 'month',
  date: vancouverNow().date,
  byKey: new Map(),
  stripOpen: { ongoing: false, series: false, posts: false }, // all folded each time the app opens
  moreLists: [],
  prefs: store.getPrefs(), // likes, removed events, type and area fixes (in your account when signed in)
  onlyLiked: false,
  places: store.getPlaces(), // [{ kind: 'venue' | 'area', key, label }]: show only these (saved; [] = everywhere)
  where: new Map(), // event -> { venue, area }
  openPlaces: new Set(), // unfolded in the Location tab's Venues and Neighbourhoods
  locTab: 'filter', // the Location tab's part shown (Filter first)
  venueSearch: '',
  auth: null, // accounts (Supabase), when the site is set up for them
  sync: null, // keeps your likes, removals, fixes, own events and choices in your account
  suggest: null, // fixes for everyone, with accounts (js/suggest.js)
  role: null, // 'owner' (approves suggestions) or 'member'
  approved: [], // approved fixes not yet in the published events
  pending: 0, // suggestions waiting for the owner
  all: [],
};

const today = () => vancouverNow().date;
const typeInfo = (id) => state.types.find((t) => t.id === id) || state.types.find((t) => t.id === 'other') || FALLBACK_TYPES.at(-1);
const typeOf = (e) => (state.types.some((t) => t.id === e.type) ? e.type : 'other');
const keyOf = (e) => (e.mine ? `m:${e.id}` : `e:${e.id}`);

// --- data ----------------------------------------------------------------------

// The types before "known types" were remembered (Film was added after).
const FIRST_TYPES = ['rave', 'concert', 'market', 'arts', 'festival', 'stage', 'sports', 'tours', 'other'];

function setData(data) {
  state.data = data;
  // The app's own list, plus any type the data has that this copy of the app
  // doesn't know yet (before "Other").
  const extra = (Array.isArray(data?.types) ? data.types : []).filter((t) => !FALLBACK_TYPES.some((x) => x.id === t.id));
  state.types = [...FALLBACK_TYPES.slice(0, -1), ...extra, FALLBACK_TYPES.at(-1)];
  // A type added since you chose yours (e.g. Film) starts switched on.
  if (state.selected) {
    const known = store.getKnownTypes() || FIRST_TYPES;
    const fresh = state.types.map((t) => t.id).filter((id) => !known.includes(id));
    if (fresh.length) state.selected = [...state.selected, ...fresh];
    store.setTypes(state.selected, state.types.map((t) => t.id));
  }
  if (state.approved.length) applyApproved(data, state.approved, { typeIds: state.types.map((t) => t.id), today: today() });
  if (store.relinkLikes(data?.events || [])) state.prefs = store.getPrefs();
  indexEvents();
}

/**
 * Every event as it should be shown: your type fixes applied, and marked as
 * liked / removed / "you might like".
 */
function indexEvents() {
  const p = state.prefs;
  state.byKey = new Map();
  state.all = [];
  for (const raw of [...(state.data?.events || []), ...state.mine]) {
    const key = keyOf(raw);
    const fix = p.typeFix[key];
    const e = {
      ...raw,
      type: fix || raw.type,
      _key: key,
      _fixedHere: !!fix && fix !== raw.type,
      _origType: raw.type,
      _liked: p.liked.includes(key),
      _hidden: !raw.mine && store.isHidden(p, key, raw),
      _similar: raw.mine ? null : store.similarReason(p, key, raw),
    };
    state.byKey.set(key, e);
    state.all.push(e);
  }
  state.where = locate(state.all, areaFixes());
}

function savePrefs(p) {
  state.prefs = p;
  indexEvents();
  render();

}

/** Area corrections: sent ones (in events.json), then this device's. */
function areaFixes() {
  const mineHere = Object.entries(state.prefs.areaFix || {}).map(([k, area]) => (k.startsWith('v:') ? { venueKey: k.slice(2), area } : { id: k.slice(2), area }));
  return [...(state.data?.areaFixes || []), ...mineHere];
}

/** What a "wrong area" fix is keyed by: the venue (every event there), or the event. */
const areaPlace = (e) => (venueKey(e.venue) ? `v:${venueKey(e.venue)}` : `e:${e.id}`);

/** Is its cheapest ticket in a price band you chose? */
const priceOk = (e) => !state.prices || state.prices.includes(cal.priceBand(e));

/** Is it at one of the venues or in one of the areas chosen (always true when none is)? */
function atPlace(e) {
  if (!state.places.length) return true;
  const w = state.where.get(e);
  return state.places.some((p) => (p.kind === 'venue' ? w?.venue : w?.area) === p.key);
}

const isChosenPlace = (kind, key) => state.places.some((p) => p.kind === kind && p.key === key);

/** Events to show: collected ones of the chosen types (not hidden), plus all of your own. */
function visibleEvents() {
  const chosen = state.selected ?? state.types.map((t) => t.id);
  const collected = cal.filterTypes(state.all.filter((e) => !e.mine && !e._hidden && priceOk(e)), chosen);
  const list = [...collected, ...state.all.filter((e) => e.mine)].filter(atPlace);
  return state.onlyLiked ? list.filter((e) => e._liked || e.mine) : list;
}

async function loadData({ fresh = false } = {}) {
  let data;
  try {
    data = await fetchEvents(dataBase(), { fresh });
  } catch (err) {
    if (!(err instanceof LockedError)) throw err;
    data = state.auth ? await unlockFromAccount(err.cause) : await askPassword(err.cause, dataBase()); // e.g. the password was changed
  }
  if (!Array.isArray(data?.events)) throw new Error('events.json has no events');
  setData(data);
  store.setCachedData(data);
  return data;
}

// --- accounts (Supabase) -------------------------------------------------------------

/** Signed in: get the events file's password from Supabase and unlock it. */
async function unlockFromAccount(envelope = null) {
  let password;
  try {
    password = await state.auth.dataPassword();
  } catch (err) {
    if (err.status === 401) {
      await signOut(); // the account was removed, or signed out elsewhere
      throw new Error('Signed out');
    }
    throw new Error(err.status === 404 ? err.message : 'Can’t reach the internet to finish signing in. Connect and tap refresh.');
  }
  return unlockWith(password, envelope, dataBase());
}

/** The sign-in screen (Google, or a link or code by email). The app waits behind it. */
function showSignIn(message = '') {
  const root = $('#signin');
  const err = $('.err', root);
  const ok = $('.ok', root);
  const redirect = `${location.origin}${location.pathname}`;
  document.documentElement.classList.remove('gate');
  document.documentElement.classList.add('signing');
  root.hidden = false;
  err.textContent = message;
  $('#signin-google').href = state.auth.googleUrl(redirect);
  const form = $('#signin-form');
  const codeForm = $('#signin-code');
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const btn = $('button', form);
    const email = form.elements.email.value.trim();
    err.textContent = '';
    ok.textContent = '';
    btn.disabled = true;
    btn.textContent = 'Sending…';
    try {
      await state.auth.sendLink(email, redirect);
      ok.textContent = `Sent to ${email}. Open the link in the email, or type its code below. They work once, for an hour.`;
      codeForm.hidden = false;
      codeForm.dataset.email = email;
      codeForm.elements.code.focus();
    } catch (e) {
      err.textContent = /^Enter /.test(e.message) ? e.message : explain(e);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Email me a link';
    }
  };
  codeForm.onsubmit = async (ev) => {
    ev.preventDefault();
    const btn = $('button', codeForm);
    err.textContent = '';
    btn.disabled = true;
    try {
      await state.auth.verifyCode(codeForm.dataset.email, codeForm.elements.code.value);
      location.reload();
    } catch (e) {
      err.textContent = /^Enter /.test(e.message) ? e.message
        : e.status === 403 || /expired|invalid/i.test(e.message) ? 'That code isn’t right, or it has expired. Check it, or email yourself a new one.' : explain(e);
      btn.disabled = false;
    }
  };
}

/** Sign out here: forget the session, the unlock key and the events copy. */
async function signOut() {
  await state.auth?.signOut();
  forgetPassword();
  store.clearCachedData();
  if (state.auth) {
    store.clearPersonal(); // it's in your account
    state.sync?.reset();
  }
}

/** Keep what's yours in your account (js/sync.js). Resolves after the first sync. */
function startSync() {
  state.sync = createSync(state.auth, store, {
    // The account changed something here (another device): show it.
    onApplied: () => {
      state.prefs = store.getPrefs();
      state.mine = store.getMine();
      state.selected = store.getTypes() ?? state.selected;
      state.prices = store.getPrices();
      state.places = store.getPlaces();
      applyTheme();
      indexEvents();
      render();
      if ($('#filters').open && !$('#filters').dataset.first) openFilters({ tab: state.menuTab });
    },
    onStatus: () => showAccount(),
  });
  store.onChange(() => state.sync.schedule());
  addEventListener('online', () => state.sync.schedule(0));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') state.sync.schedule(0);
  });
  return state.sync.run();
}

const SYNC_WORDS = { saving: 'saving…', saved: 'saved to your account', waiting: 'changes will be saved when you’re online' };

/** The menu's "Signed in as …" line, with whether your changes are saved. */
function showAccount() {
  $('#account-row').hidden = !state.auth;
  if (!state.auth) return;
  const who = state.auth.current()?.user;
  const words = SYNC_WORDS[state.sync?.status()];
  $('#account-row .who').textContent = `${who?.email ? `Signed in as ${who.email}` : 'Signed in'}${words ? ` · ${words}` : ''}`;
}

/** The theme chosen in the menu (Automatic follows the phone). */
function applyTheme() {
  const t = store.getTheme();
  if (t === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t;
  // The phone's status bar colour.
  for (const m of $$('meta[name="theme-color"]')) {
    m.dataset.auto ||= m.content;
    m.content = t === 'dark' ? '#121216' : t === 'light' ? '#f7f7f8' : m.dataset.auto;
  }
  for (const b of $$('[data-theme-opt]')) b.setAttribute('aria-checked', String(b.dataset.themeOpt === t));
}

// --- routing: #view/date ---------------------------------------------------------

function readHash() {
  const [v, d] = location.hash.replace(/^#\/?/, '').split('/');
  if (VIEWS.includes(v)) state.view = v;
  if (/^\d{4}-\d{2}-\d{2}$/.test(d || '')) state.date = d;
}

// How the next render should move in: a slide from the side you're going to
// (a jump to another date), or a small zoom when switching between month,
// week and day. Page turns are moved by the pager instead. Off when the phone
// asks for reduced motion.
let motion = null;
const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function go(view = state.view, date = state.date) {
  pager.finish();
  if (view !== state.view) motion = { zoom: view === 'month' ? -1 : 1 };
  else if (date !== state.date) motion = motion || { dir: date > state.date ? 1 : -1 };
  state.view = view;
  state.date = date;
  const hash = `#${view}/${date}`;
  if (location.hash !== hash) history.replaceState(null, '', hash);
  render();
}

/** The date one month, week or day on (1) or back (-1). */
function neighbourDate(dir) {
  const d = state.date;
  if (state.view === 'month') return cal.addMonths(d, dir);
  return addDays(d, state.view === 'week' ? 7 * dir : dir);
}

function turnPage(dir) {
  motion = { none: true }; // the pager has already moved it into place
  go(state.view, neighbourDate(dir));
}

/** Run fn as if the neighbouring date were showing, changing nothing. */
function asNeighbour(dir, fn) {
  const saved = { date: state.date, pick: state.pick, moreLists: state.moreLists };
  state.date = neighbourDate(dir);
  state.moreLists = [];
  try {
    return fn();
  } finally {
    Object.assign(state, saved);
  }
}

const pager = createPager({
  main: $('#main'),
  draw: (dir) => asNeighbour(dir, pageHtml),
  turn: turnPage,
  starting: (dir) => { $('#label').textContent = asNeighbour(dir, headerLabel); },
  reduced: reduceMotion,
});

function step(dir) {
  if (!state.data && !state.mine.length) go(state.view, neighbourDate(dir));
  else pager.slide(dir);
}

// --- pieces -----------------------------------------------------------------------

function chip(e, { time = true, range = false, sub = false, date = false } = {}) {
  const t = typeOf(e);
  const info = typeInfo(t);
  const struck = e.status && /cancel/i.test(e.status);
  const tm = range ? `<span class="tm">${esc(range)}</span>` : time && e.start ? `<span class="tm">${esc(shortTime(e))}</span>` : '';
  const when = date ? (e.multipleDates || e.multiDay ? whenText(e, today()) : `${fmtDate(e.date, today())} · ${timeText(e)}`) : timeText(e);
  const subline = sub ? `<span class="sub">${esc([when, e.venue].filter(Boolean).join(' · '))}</span>` : '';
  const label = `${e.title}. ${info.label}${e.start ? `, ${shortTime(e)}` : ''}${e._liked ? '. Liked' : e._similar ? '. You might like this' : ''}`;
  const mark = e._liked ? `<span class="mark liked">${icon('heart', { size: 12 })}</span>` : e._similar ? `<span class="mark similar">${icon('sparkle', { size: 12 })}</span>` : '';
  const cls = `chip type-${t}${e.mine ? ' mine' : ''}${struck ? ' struck' : ''}${e._liked ? ' liked' : ''}`;
  if (sub) {
    return `<button type="button" class="${cls} has-sub" data-key="${esc(keyOf(e))}" aria-label="${esc(label)}">`
      + `<span class="top">${icon(info.icon, { size: 14 })}<span class="t">${esc(e.title)}</span>${mark}</span>${subline}</button>`;
  }
  return `<button type="button" class="${cls}" data-key="${esc(keyOf(e))}" aria-label="${esc(label)}">`
    + `${icon(info.icon, { size: 14 })}${range ? '' : tm}<span class="t">${esc(e.title)}</span>${mark}${range ? tm : ''}</button>`;
}

/** "Ongoing" and "Multiple dates" strips for from..to. `days` adds a bar showing which days. */
function strips(evs, from, to, days = null) {
  const ongoing = cal.ongoingIn(evs, from, to);
  const series = cal.seriesIn(evs, from, to);
  const posts = state.onlyLiked || state.places.length ? [] : (state.data?.posts || []).filter((p) => safeUrl(p.url));
  if (!ongoing.length && !series.length && !posts.length) return '';
  const t = today();
  const until = (e) => `until ${fmtDate(e.endDate, t, { weekday: false })}`;
  const bar = (e) => (days
    ? `<div class="span-cells type-${typeOf(e)}" aria-hidden="true">${days.map((d) => `<i class="${cal.ongoingVisibleOn(e, d) ? 'on' : ''}"></i>`).join('')}</div>`
    : '');
  let html = '<div class="strips">';
  if (ongoing.length) {
    html += `<details class="strip" data-strip="ongoing"${state.stripOpen.ongoing ? ' open' : ''}><summary>Ongoing <span class="muted">· ${ongoing.length}</span></summary><div class="strip-body">`
      + ongoing.map((e) => chip(e, { range: until(e) }) + bar(e)).join('') + '</div></details>';
  }
  if (series.length) {
    html += `<details class="strip" data-strip="series"${state.stripOpen.series ? ' open' : ''}><summary>Multiple dates – see link <span class="muted">· ${series.length}</span></summary><div class="strip-body">`
      + series.map((e) => chip(e, { range: until(e) })).join('') + '</div></details>';
  }
  if (posts.length) {
    // Recent posts whose captions don't clearly give a date: never put on the calendar.
    html += `<details class="strip" data-strip="posts"${state.stripOpen.posts ? ' open' : ''}><summary>Check post for details <span class="muted">· ${posts.length}</span></summary><div class="strip-body">`
      + '<p class="small muted">Recent posts that may be events, but don’t clearly say when. Open the post to check.</p>'
      + posts.map((p) => `<a class="post" href="${esc(safeUrl(p.url))}" target="_blank" rel="noopener">`
        + `<span class="post-head">${icon('link', { size: 14 })}<strong>@${esc(p.account)}</strong><span class="muted"> · posted ${esc(fmtDate(p.posted, t, { weekday: false }))}</span></span>`
        + `<span class="post-text">${esc(p.text || '(no caption)')}</span></a>`).join('')
      + '</div></details>';
  }
  return html + '</div>';
}

// --- views ------------------------------------------------------------------------

const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function renderMonth(evs) {
  const weeks = cal.monthGrid(state.date);
  const month = state.date.slice(0, 7);
  const first = `${month}-01`;
  const last = addDays(cal.addMonths(first, 1), -1);
  const t = today();
  const wide = matchMedia('(min-width: 760px)').matches;
  const max = 4;
  if (!state.pick || state.pick.slice(0, 7) !== month) state.pick = t.slice(0, 7) === month ? t : first;
  const pick = state.pick;
  let html = strips(evs, first, last);
  html += `<div class="month"><div class="dow">${DOW.map((d) => `<span>${d}</span>`).join('')}</div><div class="mgrid">`;
  for (const week of weeks) {
    for (const d of week) {
      const { timed, allday } = cal.forDate(evs, d);
      const items = [...allday, ...timed];
      const cls = [d.slice(0, 7) !== month && 'other-month', d === t && 'is-today', !wide && d === pick && 'is-picked'].filter(Boolean).join(' ');
      const aria = `${fmtDate(d, t, { long: true })}${items.length ? `, ${items.length} event${items.length === 1 ? '' : 's'}` : ', nothing on'}`;
      if (wide) {
        html += `<div class="mcell ${cls}"><button class="mdate" data-day="${d}" aria-label="${esc(aria)}">${Number(d.slice(8))}</button>`;
        html += items.slice(0, max).map((e) => chip(e, { time: cal.kind(e) === 'timed' })).join('');
        if (items.length > max) html += `<button class="more" data-day="${d}">+${items.length - max} more</button>`;
        html += '</div>';
      } else {
        // Phone: titles don't fit, so each cell shows type icons; the picked
        // day's events are listed in full below the grid.
        const ICONS = 5;
        const icons = items.slice(0, ICONS).map((e) => `<span class="type-${typeOf(e)}">${icon(typeInfo(typeOf(e)).icon, { size: 14 })}</span>`).join('');
        html += `<button class="mcell ${cls}" data-pick="${d}" aria-label="${esc(aria)}" aria-pressed="${d === pick}"><span class="mdate">${Number(d.slice(8))}</span>`
          + `<span class="micons">${icons}${items.length > ICONS ? `<span class="mmore">+${items.length - ICONS}</span>` : ''}</span></button>`;
      }
    }
  }
  html += '</div>';
  if (!wide) {
    const { timed, allday } = cal.forDate(evs, pick);
    const items = [...allday, ...timed];
    html += `<section class="agenda" aria-label="Events on ${esc(fmtDate(pick, t, { long: true }))}">
      <div class="agenda-head"><h2>${esc(fmtDate(pick, t, { long: true }))}</h2><button class="text-btn" data-day="${pick}">Day view</button></div>
      ${items.length ? items.map((e) => chip(e, { sub: true })).join('') : '<p class="muted">Nothing listed on this day.</p>'}
    </section>`;
  }
  return `${html}</div>`;
}

function timeGrid(days, evs, { day = false } = {}) {
  const t = today();
  const per = days.map((d) => cal.forDate(evs, d));
  const wide = matchMedia('(min-width: 760px)').matches;
  const maxCols = day ? (wide ? 6 : 3) : (wide ? 3 : 2);
  const layouts = per.map((p) => cal.layoutCapped(p.timed, maxCols));
  const startH = Math.min(...layouts.map((l) => cal.gridStartHour(l)));
  const hours = 24 - startH;
  const n = days.length;
  let html = `<div class="tgrid-wrap${day ? ' day' : ''}" style="--days:${n}">`;
  html += `<div class="tg-head"><span class="zoom"><button type="button" data-zoom="-1" aria-label="Zoom out (less space per hour)">−</button><button type="button" data-zoom="1" aria-label="Zoom in (more space per hour)">+</button></span>`;
  for (const d of days) {
    const [dow] = fmtDate(d, t).split(',');
    html += `<button data-day="${d}" class="${d === t ? 'is-today' : ''}" aria-label="${esc(fmtDate(d, t, { long: true }))}"><span class="d">${dow}</span><span class="n">${Number(d.slice(8))}</span></button>`;
  }
  html += '</div>';
  if (per.some((p) => p.allday.length)) {
    // Long all-day lists are folded to the first few (liked ones first); "+N
    // more" or the label opens the whole row.
    const cap = day || wide ? 3 : 2;
    const folds = (p) => p.allday.length > cap + 1;
    const open = state.alldayOpen;
    const label = per.some(folds)
      ? `<button type="button" class="lbl" data-allday aria-expanded="${open}" aria-label="All day: ${open ? 'show fewer' : 'show all'}">All day<span class="chev">${open ? '▴' : '▾'}</span></button>`
      : '<span class="lbl">All day</span>';
    html += `<div class="tg-allday">${label}`;
    for (const p of per) {
      const list = [...p.allday].sort((a, b) => !!b._liked - !!a._liked);
      const shown = open || !folds(p) ? list : list.slice(0, cap);
      html += `<div>${shown.map((e) => chip(e, { time: false, sub: day })).join('')}`;
      if (shown.length < list.length) html += `<button type="button" class="ad-more" data-allday aria-label="${list.length - shown.length} more all-day events">+${list.length - shown.length}${day || wide ? ' more' : ''}</button>`;
      else if (open && folds(p) && day) html += '<button type="button" class="ad-more" data-allday>Show fewer</button>';
      html += '</div>';
    }
    html += '</div>';
  }
  html += `<div class="tg-body" data-start="${startH}"><div class="tg-hours">${Array.from({ length: hours }, (_, i) => `<div>${fmtTime(`${String(startH + i).padStart(2, '0')}:00`)}</div>`).join('')}</div>`;
  const now = vancouverNow();
  days.forEach((d, i) => {
    html += `<div class="tg-col${d === t ? ' is-today' : ''}" style="height:calc(var(--hour) * ${hours})">`;
    for (const l of layouts[i]) {
      const top = (l.start - startH * 60) / 60;
      const h = (l.end - l.start) / 60;
      const pos = `top:calc(var(--hour) * ${top});height:max(22px, calc(var(--hour) * ${h}));left:${(l.col / l.cols) * 100}%;width:${100 / l.cols}%`;
      if (l.more) {
        state.moreLists.push({ date: d, events: l.more });
        const label = `${l.more.length} more events from ${fmtTime(cal.minutes2time(l.start))}`;
        html += `<div class="tg-ev" style="${pos}"><button class="more-block" data-more="${state.moreLists.length - 1}" aria-label="${esc(label)}">+${l.more.length}<span>more</span></button></div>`;
      } else {
        html += `<div class="tg-ev" style="${pos}">${chip(l.event, { time: !day, sub: day })}</div>`;
      }
    }
    if (d === now.date) {
      const m = cal.minutes(now.time) - startH * 60;
      if (m >= 0) html += `<div class="now-line" style="top:calc(var(--hour) * ${m / 60})" aria-hidden="true"></div>`;
    }
    html += '</div>';
  });
  html += '</div>';
  const empty = per.every((p) => !p.timed.length && !p.allday.length);
  if (empty && day) html += `<p class="empty">Nothing on this day${(state.selected && state.selected.length < state.types.length) || state.prices ? ' for the types and prices you chose' : ''}.</p>`;
  return `${html}</div>`;
}

function renderWeek(evs) {
  const days = cal.daysOfWeek(state.date);
  return strips(evs, days[0], days[6], days) + timeGrid(days, evs);
}

function renderDay(evs) {
  return strips(evs, state.date, state.date) + timeGrid([state.date], evs, { day: true });
}

function headerLabel() {
  const t = today();
  const d = state.date;
  if (state.view === 'month') return `${MONTH_NAMES[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
  if (state.view === 'week') {
    const days = cal.daysOfWeek(d);
    const a = fmtDate(days[0], t, { weekday: false });
    const b = fmtDate(days[6], t, { weekday: false });
    return days[0].slice(5, 7) === days[6].slice(5, 7) ? `${a} – ${Number(days[6].slice(8))}${b.includes(',') ? b.slice(b.indexOf(',')) : ''}` : `${a} – ${b}`;
  }
  return fmtDate(d, t);
}

/** The current view's page. */
function pageHtml() {
  const evs = visibleEvents();
  const p = state.places;
  const names = p.slice(0, 3).map((x) => esc(x.label)).join(', ') + (p.length > 3 ? ` +${p.length - 3} more` : '');
  const bar = p.length ? `<div class="place-bar">${icon('pin', { size: 16 })}<span>Only: <strong>${names}</strong></span><span class="spacer"></span><button type="button" class="text-btn" data-place-edit>Change</button><button type="button" class="text-btn" data-place-clear>Show all</button></div>` : '';
  return bar + (state.view === 'month' ? renderMonth(evs) : state.view === 'week' ? renderWeek(evs) : renderDay(evs));
}

function render() {
  pager.finish();
  pager.clear();
  $('#label').textContent = headerLabel();
  for (const b of $$('.seg button')) b.setAttribute('aria-selected', String(b.dataset.view === state.view));
  const main = $('#main');
  if (!state.data && !state.mine.length) return;
  state.moreLists = [];
  main.innerHTML = pageHtml();
  animateIn(main);
  document.documentElement.style.setProperty('--bar-h', `${$('.bar').offsetHeight}px`);
  if ($('#filters').open && $('#filters').dataset.first !== '1') renderLists();
}

/** Play the pending transition on the newly drawn view. */
function animateIn(main) {
  const m = motion;
  motion = null;
  main.style.transform = '';
  main.style.opacity = '';
  if (!m || m.none || reduceMotion() || !main.animate) return;
  const from = m.zoom
    ? { transform: `scale(${m.zoom > 0 ? 0.97 : 1.03})`, opacity: 0.4 }
    : { transform: `translateX(${m.dir * 48}px)`, opacity: 0.2 };
  main.animate([from, { transform: 'none', opacity: 1 }], { duration: m.zoom ? 200 : 240, easing: 'cubic-bezier(.2,.7,.2,1)' });
}

// --- event details ----------------------------------------------------------------

function mapsUrl(e) {
  const q = e.lat != null && e.lon != null ? `${e.lat},${e.lon}` : [e.venue, e.address].filter(Boolean).join(', ');
  return q ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}` : null;
}

function openDetail(e) {
  const t = today();
  const info = typeInfo(typeOf(e));
  const fact = (ic, html) => `<div class="fact">${icon(ic)}<div>${html}</div></div>`;

  let when;
  if (e.multipleDates || e.multiDay) {
    when = esc(whenText(e, t));
  } else {
    when = `${esc(fmtDate(e.date, t, { long: true }))}<br>${esc(timeText(e))}`;
  }
  if (e.timeNote) when += `<br><span class="err">${esc(e.timeNote)}</span>`;
  const facts = [fact('calendar', when)];
  if (e.venue || e.address) {
    const m = mapsUrl(e);
    facts.push(fact('map', `${e.venue ? `<strong>${esc(e.venue)}</strong>` : ''}${e.venue && e.address ? '<br>' : ''}${esc(e.address || '')}${m ? `<br><a href="${esc(m)}" target="_blank" rel="noopener">Open in maps</a>` : ''}`));
  }
  if (!e.mine) {
    const area = state.where.get(state.byKey.get(keyOf(e)) || e)?.area || UNKNOWN_AREA;
    const mineFix = state.prefs.areaFix?.[areaPlace(e)];
    facts.push(fact('pin', `${esc(area === UNKNOWN_AREA ? 'Area not known' : area)}${mineFix ? ' <span class="muted small">(set by you) <button class="link" data-undo-area>Undo</button></span>' : ''} · <button class="link" data-panel-open="area" aria-expanded="false">Wrong area?</button>`));
  }
  facts.push(fact('ticket', esc(e.priceLabel || 'Price not listed')));

  const listings = (e.listings || []).filter((l) => safeUrl(l.url));
  const hasListings = listings.length >= 2;
  const listed = new Set(hasListings ? listings.map((l) => l.url) : []);
  const otherSources = (e.sources || []).filter((s) => !listed.has(s.url));
  const groups = new Map();
  for (const s of otherSources) {
    const u = safeUrl(s.url);
    if (!u) continue;
    if (!groups.has(s.name)) groups.set(s.name, []);
    if (!groups.get(s.name).includes(u)) groups.get(s.name).push(u);
  }
  const links = sourceLinks(otherSources).filter((s) => safeUrl(s.url)).map((s) => {
    const all = groups.get(s.name) || [];
    const extra = all.slice(1);
    return `<div class="link-row"><a class="link-btn" href="${esc(safeUrl(s.url))}" target="_blank" rel="noopener">${icon('link', { size: 16 })}${esc(s.name)}</a>`
      + (extra.length ? `<details class="more-links"><summary>${esc(moreText(s.more))}</summary><ul>${extra.map((u, i) => `<li><a href="${esc(u)}" target="_blank" rel="noopener">${esc(s.name)} link ${i + 2}</a></li>`).join('')}</ul></details>` : '')
      + '</div>';
  }).join('');

  const status = e.status ? `<span class="status-badge">${esc(e.status)}</span>` : '';
  const testBadge = e.test || state.data?.testData ? '<span class="status-badge">Test data</span>' : '';
  const mineBadge = e.mine ? '<span class="muted small">Added by you</span>' : '';

  const fixedNote = e._fixedHere
    ? `<div class="small muted">You changed the type from ${esc(typeInfo(e._origType).label)}. <button class="link" data-undo-type>Undo</button></div>`
    : e.typeCorrected ? '<div class="small muted">Type corrected by you.</div>' : '';
  const similar = e._similar ? `<div class="small similar-note">${icon('sparkle', { size: 14 })} You might like this: ${esc(e._similar)}</div>` : '';
  const words = sendWords();
  const typeOptions = state.types.map((ty) => `<option value="${esc(ty.id)}"${ty.id === typeOf(e) ? ' selected' : ''}>${esc(ty.label)}</option>`).join('');
  const actions = e.mine ? '' : `
    <div class="actions">
      <button class="act${e._liked ? ' on' : ''}" data-like aria-pressed="${e._liked}">${icon('heart', { size: 18 })}${e._liked ? 'Liked' : 'Like'}</button>
      <button class="act" data-panel-open="remove" aria-expanded="false">${icon('trash', { size: 18 })}Remove…</button>
      <button class="act" data-panel-open="type" aria-expanded="false">${icon('tag', { size: 18 })}Wrong type?</button>
    </div>
    <div class="act-panel remove" data-panel="remove" hidden>
      <label>Remove <select data-rm-scope>
        <option value="event">just this event</option>
        <option value="title">every date of it</option>
        ${e.venue ? `<option value="venue">everything at ${esc(e.venue.length > 32 ? `${e.venue.slice(0, 31)}…` : e.venue)}</option>` : ''}
      </select></label>
      <label>Why? <select data-rm-reason>${Object.entries(REMOVE_REASONS).map(([id, label]) => `<option value="${id}">${esc(label)}</option>`).join('')}</select></label>
      <label>Details (optional) <input data-rm-note maxlength="200" autocomplete="off" placeholder="What’s wrong, or which event it repeats"></label>
      <p class="small muted" data-rm-help></p>
      <div class="row gap" style="flex-wrap:wrap"><span class="spacer"></span><button class="text-btn" data-rm="here">Remove on this device</button><button class="primary" data-rm="send">${words.remove}</button></div>
    </div>
    <div class="act-panel remove" data-panel="area" hidden>
      <label>${e.venue ? `Which area is ${esc(e.venue)} in?` : 'Which area is it in?'} <select data-area>${areaOptions(e)}</select></label>
      <p class="small muted">${e.venue ? `For every event at ${esc(e.venue)}. ` : ''}<strong>Save</strong> changes it on this device. ${words.help}</p>
      <div class="row gap" style="flex-wrap:wrap"><span class="spacer"></span><button class="text-btn" data-savearea>Save</button><button class="primary" data-sendarea>${words.fix}</button></div>
    </div>
    <div class="act-panel" data-panel="type" hidden>
      <label>What type is it really? <select data-typefix>${typeOptions}</select></label>
      <p class="small muted"><strong>Save</strong> changes it on this device. ${words.help}</p>
      <div class="row gap" style="flex-wrap:wrap"><span class="spacer"></span><button class="text-btn" data-savetype>Save</button><button class="primary" data-sendfix>${words.fix}</button></div>
    </div>`;

  const dlg = $('#detail');
  const switching = dlg.dataset.ev !== keyOf(e); // another event (not a refresh after a like etc.)
  dlg.dataset.ev = keyOf(e);
  dlg.innerHTML = `<div class="sheet-in">
    <div class="sheet-head">${state.detailBack ? `<button class="icon-btn" data-back aria-label="Back to the list">${icon('left')}</button>` : ''}<h2 id="detail-title">${esc(e.title)}</h2><button class="icon-btn" data-close aria-label="Close">${icon('close')}</button></div>
    <div><span class="type-badge type-${typeOf(e)}">${icon(info.icon, { size: 16 })}${esc(info.label)}</span>${status}${testBadge} ${mineBadge}</div>
    ${fixedNote}${similar}
    ${actions}
    <div class="facts">${facts.join('')}</div>
    ${e.description ? descHtml(e.description) : ''}
    ${hasListings ? listingsHtml(listings) : ''}
    ${links ? `<div class="links"><div class="muted small">${e.mine ? 'Link' : hasListings ? 'Also listed on' : 'Where it’s listed'}</div>${links}</div>` : ''}
    ${e.multipleDates ? '' : `<div class="link-row"><a class="link-btn" href="${esc(googleCalendarUrl(e))}" target="_blank" rel="noopener">${icon('calendar', { size: 16 })}Add to Google Calendar</a></div>`}
    ${e.mine ? `<div class="row gap"><span class="spacer"></span><button class="text-btn" data-edit="${esc(e.id)}">${icon('edit', { size: 16 })} Edit</button></div>` : ''}
  </div>`;
  if (!dlg.open) dlg.showModal();
  if (switching) dlg.scrollTop = 0;
  const track = $('.listings-track', dlg);
  if (track) track.addEventListener('scroll', () => showListing(track), { passive: true });
}

/** Ticket pages for one event (several places sell it): swipe between them. */
function listingsHtml(listings) {
  const card = (l, i) => {
    const when = l.start ? timeText({ start: l.start, end: l.end, doors: l.doors }) : null;
    const facts = [when, l.priceLabel].filter(Boolean).join(' · ');
    return `<article class="listing-card" aria-label="Listing ${i + 1} of ${listings.length}: ${esc(l.name)}">
      <div class="listing-src">${esc(l.name)}</div>
      <div class="listing-title">${esc(l.title)}</div>
      ${facts ? `<div class="small muted">${esc(facts)}</div>` : ''}
      ${l.description ? `<p class="small listing-desc">${esc(l.description.length > 260 ? `${l.description.slice(0, 260).trimEnd()}…` : l.description)}</p>` : ''}
      <a class="link-btn" href="${esc(safeUrl(l.url))}" target="_blank" rel="noopener">${icon('ticket', { size: 16 })}Tickets on ${esc(l.name)}</a>
    </article>`;
  };
  return `<div class="listings">
    <div class="listings-head"><span class="muted small">${listings.length} ticket listings</span>
      <span class="listings-nav"><button class="icon-btn" data-lnav="-1" aria-label="Previous listing">${icon('left', { size: 18 })}</button><span class="listings-pos small muted">1 / ${listings.length}</span><button class="icon-btn" data-lnav="1" aria-label="Next listing">${icon('right', { size: 18 })}</button></span></div>
    <div class="listings-track" tabindex="0">${listings.map(card).join('')}</div>
    <div class="listings-dots" aria-hidden="true">${listings.map((_, i) => `<span${i ? '' : ' class="on"'}></span>`).join('')}</div>
  </div>`;
}

/** Which listing is in view: update "2 / 3" and the dots. */
function showListing(track) {
  const cards = [...track.children];
  const i = Math.max(0, Math.min(cards.length - 1, Math.round(track.scrollLeft / (cards[0]?.offsetWidth + 10 || 1))));
  const box = track.closest('.listings');
  $('.listings-pos', box).textContent = `${i + 1} / ${cards.length}`;
  [...$('.listings-dots', box).children].forEach((d, k) => d.classList.toggle('on', k === i));
  return i;
}

// Long descriptions show a preview with "See more" (the full text is kept).
function descHtml(text) {
  const short = previewText(text);
  if (!short) return `<div class="desc">${esc(text)}</div>`;
  return `<div class="desc-wrap"><div class="desc" data-desc-short>${esc(short)}</div>`
    + `<div class="desc" data-desc-full hidden>${esc(text)}</div>`
    + '<button type="button" class="link see-more" data-see-more aria-expanded="false">See more</button></div>';
}

/** Like / remove / wrong-type buttons on the details sheet. Returns true if handled. */
function curate(ev, dlg) {
  const more = ev.target.closest('[data-see-more]');
  if (more) {
    const wrap = more.closest('.desc-wrap');
    const open = more.getAttribute('aria-expanded') !== 'true';
    $('[data-desc-short]', wrap).hidden = open;
    $('[data-desc-full]', wrap).hidden = !open;
    more.setAttribute('aria-expanded', String(open));
    more.textContent = open ? 'See less' : 'See more';
    if (!open) wrap.scrollIntoView({ block: 'nearest' });
    return true;
  }
  const key = dlg.dataset.ev;
  const e = state.byKey.get(key);
  if (!e) return false;
  const btn = (sel) => ev.target.closest(sel);

  if (btn('[data-like]')) {
    savePrefs(store.toggleLike(key, { ...e, type: e._origType }));
    openDetail(state.byKey.get(key));
    return true;
  }
  const open = btn('[data-panel-open]');
  if (open) {
    for (const p of $$('[data-panel]', dlg)) p.hidden = p.dataset.panel !== open.dataset.panelOpen || !p.hidden;
    for (const b of $$('[data-panel-open]', dlg)) b.setAttribute('aria-expanded', String(!$(`[data-panel="${b.dataset.panelOpen}"]`, dlg).hidden));
    removeHelp(dlg);
    return true;
  }
  const rm = btn('[data-rm]');
  if (rm) {
    const scope = $('[data-rm-scope]', dlg).value;
    const send = rm.dataset.rm === 'send' && scope !== 'venue';
    const how = { scope, reason: $('[data-rm-reason]', dlg).value, note: $('[data-rm-note]', dlg).value };
    savePrefs(store.hide(scope, key, e));
    dlg.close();
    const what = scope === 'event' ? 'Removed' : scope === 'title' ? 'All dates removed' : `Everything at ${e.venue} removed`;
    if (send) {
      sendFix('remove', removePayload(e, how), () => removeIssueUrl(e, how), {
        github: `${what}. Finish sending it on GitHub.`, approved: `${what} for everyone.`, pending: `${what} here, and suggested for everyone.`, failed: `${what} on this device. The suggestion couldn’t be sent (no connection?).`,
      });
    } else toast(`${what} on this device. Undo in Menu → Removed.`);
    return true;
  }
  if (btn('[data-undo-area]')) {
    savePrefs(store.setAreaFix(areaPlace(e), null));
    openDetail(state.byKey.get(key));
    return true;
  }
  const saveArea = btn('[data-savearea]');
  const sendArea = btn('[data-sendarea]');
  if (saveArea || sendArea) {
    const area = $('[data-area]', dlg).value;
    if (!area) {
      toast('Choose an area first.');
      return true;
    }
    const was = state.where.get(e)?.area;
    savePrefs(store.setAreaFix(areaPlace(e), area));
    openDetail(state.byKey.get(key));
    if (sendArea) {
      sendFix('area', areaPayload(e, area, was), () => areaIssueUrl(e, area, was), {
        github: 'Saved. Finish sending the fix on GitHub.', approved: 'Area fixed for everyone.', pending: 'Changed here, and suggested for everyone.', failed: 'Changed on this device. The suggestion couldn’t be sent (no connection?).',
      });
    } else toast('Area changed on this device.');
    return true;
  }
  if (btn('[data-undo-type]')) {
    savePrefs(store.setTypeFix(key, null));
    openDetail(state.byKey.get(key));
    return true;
  }
  const save = btn('[data-savetype]');
  const send = btn('[data-sendfix]');
  if (save || send) {
    const type = $('[data-typefix]', dlg).value;
    savePrefs(store.setTypeFix(key, type === e._origType ? null : type));
    openDetail(state.byKey.get(key));
    if (send) {
      sendFix('type', typePayload(e, type), () => fixIssueUrl(e, type), {
        github: 'Saved. Finish sending the fix on GitHub.', approved: 'Type fixed for everyone.', pending: 'Changed here, and suggested for everyone.', failed: 'Changed on this device. The suggestion couldn’t be sent (no connection?).',
      });
    } else toast('Type changed on this device.');
    return true;
  }
  return false;
}

// Same ids as lib/removals.mjs.
const REMOVE_REASONS = {
  'not-interested': 'Not interested',
  duplicate: 'Duplicate of another event',
  'wrong-info': 'Wrong date, time, place or details',
  'not-real': 'Doesn’t exist, or was cancelled',
  'not-event': 'Not an event',
  other: 'Something else',
};

/** "@name" in an event's title, without notifying that person on GitHub. */
const quiet = (s) => String(s).replace(/@(?=[A-Za-z0-9])/g, '@\u200b');

/** What the two Remove buttons will do, for the choices made. */
function removeHelp(dlg) {
  const box = $('[data-rm-help]', dlg);
  if (!box) return;
  const venue = $('[data-rm-scope]', dlg).value === 'venue';
  const error = $('[data-rm-reason]', dlg).value !== 'not-interested';
  $('[data-rm="send"]', dlg).disabled = venue;
  const words = sendWords();
  box.innerHTML = venue ? 'A whole venue is removed on this device only.'
    : !state.auth ? `<strong>Send to GitHub</strong> removes it on every device: it opens GitHub with the details filled in; tap <strong>Submit new issue</strong> there (it’s public).${error ? ' The reply says where the event came from, and the mistake is kept so it can be fixed.' : ''}`
      : state.role === 'owner' ? `<strong>${words.remove}</strong> takes it off every device straight away.${error ? ' The mistake is kept so it can be fixed.' : ''}`
        : `<strong>${words.remove}</strong> removes it on this device, and asks for it to be removed for everyone.`;
}

/** A pre-filled GitHub issue that the "Save fixes" workflow turns into a removal (or takes one back). */
function removeIssueUrl(e, { scope, reason, note = '' }, restore = false) {
  const data = removePayload(e, { scope, reason, note });
  const what = quiet(`**${e.title}** (${data.scope === 'all' ? 'every date' : e.date})`);
  const body = restore
    ? `Sent from the Vancouver Events app. Tap **Submit new issue**; it's handled automatically and this issue closes itself.\n\nBring back ${what}.`
    : `Sent from the Vancouver Events app. Tap **Submit new issue**; it's handled automatically and this issue closes itself.\n\nRemove ${what}: ${REMOVE_REASONS[reason]}.${data.note ? `\n\n> ${quiet(data.note)}` : ''}`;
  const title = `${restore ? 'Restore' : 'Remove'} event: ${quiet(e.title.slice(0, 80))}`;
  return `https://github.com/${REPO}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(`${body}\n\n\`\`\`json\n${JSON.stringify(data, null, 1)}\n\`\`\`\n`)}`;
}

function areaOptions(e) {
  const now = state.where.get(state.byKey.get(keyOf(e)) || e)?.area;
  const opt = (a) => `<option${a === now ? ' selected' : ''}>${esc(a)}</option>`;
  return `${now === UNKNOWN_AREA || !now ? '<option value="" selected disabled>Choose…</option>' : ''}<optgroup label="Vancouver">${AREA_CHOICES.vancouver.map(opt).join('')}</optgroup><optgroup label="Around Vancouver">${AREA_CHOICES.around.map(opt).join('')}</optgroup>`;
}

/** A pre-filled GitHub issue that saves a neighbourhood correction (areas.json). */
function areaIssueUrl(e, area, was) {
  const fix = areaPayload(e, area, was);
  const where = e.venue ? `everything at **${quiet(e.venue)}**` : `**${quiet(e.title)}** (${e.date})`;
  const body = `Sent from the Vancouver Events app. Tap **Submit new issue**; it's saved automatically and this issue closes itself.\n\nThe area of ${where} should be **${area}**${was && was !== UNKNOWN_AREA ? `, not ${was}` : ''}.\n\n\`\`\`json\n${JSON.stringify(fix, null, 1)}\n\`\`\`\n`;
  return `https://github.com/${REPO}/issues/new?title=${encodeURIComponent(`Area fix: ${quiet((e.venue || e.title).slice(0, 80))} → ${area}`)}&body=${encodeURIComponent(body)}`;
}

/** A GitHub issue with your idea (nothing reads it automatically). */
function ideaIssueUrl(text) {
  const first = text.split('\n')[0].replace(/\s+/g, ' ').trim();
  const title = `Idea: ${first.length > 70 ? `${first.slice(0, 69)}…` : first}`;
  return `https://github.com/${REPO}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(`${text.trim()}\n\n_Sent from the Vancouver Events app._\n`)}`;
}

/** A pre-filled GitHub issue that the "Save fixes" workflow turns into a correction. */
function fixIssueUrl(e, type) {
  const fix = typePayload(e, type);
  const label = typeInfo(type).label;
  const body = `Sent from the Vancouver Events app. Tap **Submit new issue**; it's saved automatically and this issue closes itself.\n\n**${quiet(e.title)}** (${e.date}) should be **${label}**, not ${typeInfo(e._origType).label}.\n\n\`\`\`json\n${JSON.stringify(fix, null, 1)}\n\`\`\`\n`;
  const title = `Type fix: ${quiet(e.title.slice(0, 80))} → ${label}`;
  return `https://github.com/${REPO}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
}

// --- fixes for everyone (accounts: suggestions; otherwise a GitHub issue) --------------

/** What the "for everyone" buttons say: without accounts, with, and for the owner. */
function sendWords() {
  if (!state.auth) {
    return { fix: 'Save and send fix', remove: 'Remove and send to GitHub', help: '<strong>Save and send fix</strong> also fixes it for every device: it opens GitHub with the fix filled in; tap <strong>Submit new issue</strong> there.' };
  }
  if (state.role === 'owner') return { fix: 'Save for everyone', remove: 'Remove for everyone', help: '<strong>Save for everyone</strong> fixes it on every device straight away.' };
  return { fix: 'Save and suggest for everyone', remove: 'Remove here and suggest for everyone', help: '<strong>Save and suggest for everyone</strong> also asks for it to be fixed for everyone (once it’s approved).' };
}

/**
 * Send a fix for everyone: a suggestion (approved at once for the owner, then
 * shown everywhere), or without accounts the GitHub issue `issueUrl()` makes.
 * `said`: what to tell you for each outcome.
 */
async function sendFix(kind, payload, issueUrl, said) {
  if (!state.auth || !state.suggest) {
    window.open(issueUrl(), '_blank', 'noopener');
    toast(said.github);
    return;
  }
  const owner = state.role === 'owner';
  try {
    await state.suggest.send(kind, payload, { owner });
  } catch {
    toast(said.failed);
    return;
  }
  if (owner && ['type', 'area', 'remove'].includes(kind)) {
    const s = { kind, payload };
    state.approved.push(s);
    if (state.data) applyApproved(state.data, [s], { typeIds: state.types.map((t) => t.id), today: today() });
    indexEvents();
    render();
    if ($('#detail').open && $('#detail').dataset.ev && state.byKey.get($('#detail').dataset.ev)) openDetail(state.byKey.get($('#detail').dataset.ev));
  }
  toast(owner ? said.approved : said.pending); // after redrawing (the message sits in the open sheet)
}

/** Signed in: your role, the approved fixes not yet published, and the Suggestions tab. */
async function startFixes() {
  state.suggest = createSuggestions(state.auth);
  try {
    state.role = await state.suggest.role();
    localStorage.setItem('ve.role.v1', state.role);
  } catch {
    state.role = localStorage.getItem('ve.role.v1') || 'member'; // offline: as last time
  }
  try {
    state.approved = (await state.suggest.approvedFixes()) || [];
  } catch {
    state.approved = [];
  }
  if (state.approved.length && state.data) {
    applyApproved(state.data, state.approved, { typeIds: state.types.map((t) => t.id), today: today() });
    indexEvents();
    render();
  }
  if (state.role === 'owner') countPending();
}

/** How many suggestions wait for you (the tab's badge). */
async function countPending() {
  try {
    const list = await state.suggest.list({ owner: true });
    state.pending = list.filter((s) => s.status === 'pending').length;
  } catch { /* offline: keep the last count */ }
  if ($('#filters').open) renderLists();
}

const KIND_LABELS = { type: 'Type', area: 'Area', remove: 'Remove', restore: 'Bring back', idea: 'Idea' };

/** The Suggestions tab: for the owner, everyone's (waiting first) with Approve / Reject; for others, their own. */
async function renderSuggestions() {
  const box = $('[data-panel="suggestions"]');
  if (!state.suggest) {
    box.innerHTML = '<p class="small muted">Sign in to see suggestions.</p>';
    return;
  }
  const owner = state.role === 'owner';
  box.innerHTML = '<p class="small muted">Loading…</p>';
  let list;
  let names = new Map();
  try {
    [list, names] = await Promise.all([state.suggest.list({ owner }), owner ? state.suggest.names() : Promise.resolve(new Map())]);
  } catch {
    box.innerHTML = '<p class="small muted">Can’t reach your account right now. Try again when you’re online.</p>';
    return;
  }
  state.pending = owner ? list.filter((s) => s.status === 'pending').length : 0;
  const typeLabel = (t) => typeInfo(t).label;
  const when = (iso) => (iso ? new Date(iso).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', timeZone: 'America/Vancouver' }) : '');
  const statusOf = (s) => (s.status === 'pending' ? 'Waiting for approval'
    : s.status === 'rejected' ? 'Not accepted'
      : s.kind === 'idea' ? 'Noted'
        : s.saved_at ? (/^Not saved/.test(s.result || '') ? 'Approved, but couldn’t be saved' : 'Approved and saved') : 'Approved (saved in tonight’s collection)');
  const row = (s) => `<div class="sugg">
      <div><span class="badge">${esc(KIND_LABELS[s.kind] || s.kind)}</span> ${esc(describe(s, { typeLabel, reasons: REMOVE_REASONS }))}</div>
      <div class="small muted">${owner ? `${esc(names.get(s.user_id) || 'Someone')} · ` : ''}${esc(when(s.created_at))} · ${esc(statusOf(s))}</div>
      ${s.result && /^Not saved/.test(s.result) ? `<div class="small muted">${esc(s.result.slice(0, 300))}</div>` : ''}
      ${owner && s.status === 'pending' ? `<div class="row gap"><span class="spacer"></span><button type="button" class="text-btn" data-decide="rejected" data-id="${s.id}">Reject</button><button type="button" class="primary" data-decide="approved" data-id="${s.id}">Approve</button></div>`
        : !owner && s.status === 'pending' ? `<div class="row gap"><span class="spacer"></span><button type="button" class="text-btn" data-withdraw="${s.id}">Take back</button></div>` : ''}
    </div>`;
  const waiting = list.filter((s) => s.status === 'pending');
  const rest = list.filter((s) => s.status !== 'pending');
  state.suggestionList = list;
  box.innerHTML = (owner
    ? `<h3 class="list-h">Waiting for you <span class="muted">· ${waiting.length}</span></h3>${waiting.map(row).join('') || '<p class="small muted">Nothing waiting.</p>'}`
      + (rest.length ? `<h3 class="list-h">Decided</h3>${rest.map(row).join('')}` : '')
    : (list.length ? list.map(row).join('') : '<p class="small muted">You haven’t suggested anything yet. Use “Wrong type?”, “Wrong area?” or “Remove…” on an event.</p>'))
    + `<p class="small muted">${owner ? 'Approved fixes show for everyone straight away; tonight’s collection saves them for good.' : 'Your suggestions go to the person who runs the app.'}</p>`;
  renderLists();
}

function toast(msg) {
  let t = $('#toast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'toast';
    t.setAttribute('role', 'status');
  }
  // Inside an open sheet, or it would sit behind it.
  (document.querySelector('dialog[open]') || document.body).append(t);
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.remove('show'), 3000);
}

/**
 * The events behind a "+N" block, as a list to pick from. An event opened
 * from it gets a back arrow to this list (until the sheet is closed).
 */
function openList(list, scroll = 0) {
  if (!list) return;
  state.detailBack = list;
  const t = today();
  const first = list.events[0];
  const dlg = $('#detail');
  dlg.innerHTML = `<div class="sheet-in">
    <div class="sheet-head"><h2 id="detail-title">${esc(fmtDate(list.date, t))} · from ${esc(fmtTime(first.start))}</h2><button class="icon-btn" data-close aria-label="Close">${icon('close')}</button></div>
    <div class="agenda list">${list.events.map((e) => chip(e, { sub: true })).join('')}</div>
  </div>`;
  delete dlg.dataset.ev; // a list, not one event
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = scroll;
}

// --- type filters -----------------------------------------------------------------

function openFilters({ first = false, tab = 'types' } = {}) {
  const counts = {};
  for (const e of state.data?.events || []) counts[typeOf(e)] = (counts[typeOf(e)] || 0) + 1;
  const chosen = new Set(state.selected ?? state.types.map((t) => t.id));
  $('#type-list').innerHTML = state.types.map((t) => `<label class="type-opt type-${t.id}">${icon(t.icon)}<span>${esc(t.label)} <span class="n">${counts[t.id] || 0}</span></span><input type="checkbox" name="type" value="${esc(t.id)}"${chosen.has(t.id) ? ' checked' : ''}></label>`).join('');
  renderPriceRange();
  renderWhere();
  $('#filters-intro').hidden = !first;
  $('#curate-opts').hidden = first;
  $('#menu-tabs').hidden = first;
  $('#filters-title').textContent = first ? 'Which events do you want to see?' : 'Menu';
  $('#only-liked').checked = state.onlyLiked;
  $('#lock-device').hidden = !!state.auth || !isProtected();
  showAccount();
  $('[data-backup]').innerHTML = `${icon('download', { size: 16 })}Save backup`;
  $('[data-restore]').innerHTML = `${icon('upload', { size: 16 })}Restore backup`;
  $('#filters').dataset.first = first ? '1' : '';
  renderLists();
  showTab(first ? 'types' : tab);
  showLoc(state.locTab);
  if (!$('#filters').open) $('#filters').showModal();
}

/** The Location tab's Filter, Venues or Neighbourhoods. */
function showLoc(name) {
  state.locTab = name;
  for (const b of $$('#filters [data-loc]')) b.setAttribute('aria-selected', String(b.dataset.loc === name));
  for (const p of $$('#filters [data-locpanel]')) p.hidden = p.dataset.locpanel !== name;
}

/**
 * The Location tab's Filter: areas and venues with upcoming events (of the
 * types and prices chosen), and any you ticked, in three foldable groups.
 */
function renderWhere() {
  const p = places();
  const opt = (kind, g) => `<label class="price-opt" data-name="${esc(venueSearchText(g.label))}"><span>${esc(g.label)} <span class="n">${g.events.length}</span></span><input type="checkbox" name="where" data-kind="${kind}" value="${esc(g.key)}" data-label="${esc(g.label)}"${isChosenPlace(kind, g.key) ? ' checked' : ''}></label>`;
  // Ticked ones stay listed (to untick) even with nothing coming up.
  // (each in its own group: an area in Vancouver or around it).
  const inVancouver = new Set(AREA_CHOICES.vancouver);
  const fits = { 'where-van': (x) => inVancouver.has(x.key), 'where-around': (x) => !inVancouver.has(x.key), 'where-venues': () => true };
  const withTicked = (id, kind, groups) => [...groups, ...state.places.filter((x) => x.kind === kind && fits[id](x) && !groups.some((g) => g.key === x.key)).map((x) => ({ key: x.key, label: x.label, events: [] }))];
  const group = (id, title, kind, groups, extra = '') => {
    const list = withTicked(id, kind, groups).sort((a, b) => a.label.localeCompare(b.label));
    const ticked = list.filter((g) => isChosenPlace(kind, g.key)).length;
    const open = state.openPlaces.has(id);
    return `<details class="strip where-sec" data-place="${id}"${open ? ' open' : ''}><summary>${title} <span class="muted small">· ${list.length}${ticked ? ` · ${ticked} ticked` : ''}</span></summary><div class="strip-body">`
      + `${extra}<div class="price-list">${list.map((g) => opt(kind, g)).join('') || '<p class="small muted">None with upcoming events.</p>'}</div></div></details>`;
  };
  const search = `<input type="search" id="where-search" placeholder="Find a venue" aria-label="Find a venue to tick" autocomplete="off" value="${esc(state.whereSearch || '')}">`;
  $('#where-list').innerHTML = group('where-van', 'Vancouver', 'area', p.areas.vancouver)
    + group('where-around', 'Around Vancouver', 'area', p.areas.around)
    + group('where-venues', 'Venues', 'venue', p.venue, search);
  filterWhereVenues();
  const n = state.places.length;
  $('#where-sum').textContent = n ? `· ${n}` : '';
}

/** Hide the Filter's venues that don't match its search box. */
function filterWhereVenues() {
  const q = venueSearchText(state.whereSearch);
  for (const l of $$('[data-place="where-venues"] .price-opt')) l.hidden = !!q && !l.dataset.name.includes(q);
}

function showTab(name) {
  if (name === 'suggestions' && !state.auth) name = 'types';
  state.menuTab = name;
  if (name === 'suggestions') renderSuggestions();
  for (const b of $$('#menu-tabs [data-tab]')) b.setAttribute('aria-selected', String(b.dataset.tab === name));
  for (const p of $$('#filters [data-panel]')) p.hidden = p.dataset.panel !== name;
}

const byDate = (a, b) => a.date.localeCompare(b.date) || (a.start || '').localeCompare(b.start || '');
const isPast = (e) => (e.endDate || e.date) < today();

/** A list of events, upcoming first then (folded away) past ones. `extra(e)` adds a row under each. */
function eventList(events, empty, extra = () => '') {
  if (!events.length) return empty ? `<p class="small muted">${empty}</p>` : '';
  const up = events.filter((e) => !isPast(e)).sort(byDate);
  const past = events.filter(isPast).sort(byDate).reverse();
  const item = (e) => `<div class="list-item">${chip(e, { sub: true, date: true })}${extra(e)}</div>`;
  return up.map(item).join('')
    + (past.length ? `<details class="past"><summary>Past · ${past.length}</summary>${past.map(item).join('')}</details>` : '');
}

// --- Location tab: venues and neighbourhoods ---------------------------------------------------------

const MAJOR_VENUE = 5; // upcoming events for a venue to be listed straight away
const PLACE_EVENTS = 40; // listed at once under one place

/** Upcoming events of the chosen types (what the Location tab counts). */
function placeEvents() {
  const chosen = state.selected ?? state.types.map((t) => t.id);
  return cal.filterTypes(state.all.filter((e) => !e._hidden && !isPast(e) && priceOk(e)), chosen);
}

const placeId = (kind, key) => `${kind}:${key}`;

function placeRow(kind, g, sub = '') {
  const id = placeId(kind, g.key);
  const on = isChosenPlace(kind, g.key);
  return `<details class="place" data-place="${esc(id)}"${state.openPlaces.has(id) ? ' open' : ''}><summary><span class="place-name">${esc(g.label)}${sub ? `<span class="muted small"> ${esc(sub)}</span>` : ''}</span>${on ? '<span class="badge on">in filter</span>' : ''}<span class="badge">${g.events.length}</span></summary>`
    + `<div class="place-body">${state.openPlaces.has(id) ? placeBody(kind, g) : ''}</div></details>`;
}

function placeBody(kind, g) {
  const list = [...g.events].sort(byDate);
  const on = isChosenPlace(kind, g.key);
  const more = list.length - PLACE_EVENTS;
  return `<button type="button" class="text-btn" data-place-toggle data-kind="${kind}" data-key-of="${esc(g.key)}" data-label="${esc(g.label)}">${icon('pin', { size: 16 })} ${on ? 'Remove from the calendar filter' : 'Add to the calendar filter'}</button>`
    + list.slice(0, PLACE_EVENTS).map((e) => `<div class="list-item">${chip(e, { sub: true, date: true })}</div>`).join('')
    + (more > 0 ? `<p class="small muted">${more} more; add it to the calendar filter to see them all.</p>` : '');
}

/** The groups the two tabs list: { venue: [...], area: [...] }. */
function places() {
  const evs = placeEvents();
  const areas = groupAreas(evs, state.where);
  return { venue: groupVenues(evs, state.where), areas, area: [...areas.vancouver, ...areas.around, ...areas.unknown] };
}

function renderPlaces() {
  const p = places();
  $('[data-locpanel="venues"]').innerHTML = `<input type="search" id="venue-search" placeholder="Find a venue" aria-label="Find a venue" autocomplete="off" value="${esc(state.venueSearch)}">
    <div id="venue-list" class="list-panel"></div>`;
  renderVenueList(p.venue);
  const section = (title, list) => (list.length ? `<h3 class="list-h">${title}</h3>${list.map((a) => placeRow('area', a)).join('')}` : '');
  $('[data-locpanel="areas"]').innerHTML = (section('Vancouver neighbourhoods', p.areas.vancouver) + section('Around Vancouver', p.areas.around)
    + section('No location given', p.areas.unknown) || '<p class="small muted">No upcoming events of the types you chose.</p>')
    + '<p class="small muted">Neighbourhoods are based on the City of Vancouver’s local area map, with a few borders moved. Contains information licensed under the Open Government Licence – Vancouver.</p>';
}

function renderVenueList(all = places().venue) {
  const q = venueSearchText(state.venueSearch);
  const row = (v) => placeRow('venue', v, v.area === UNKNOWN_AREA ? '' : v.area);
  if (q) {
    const hits = all.filter((v) => venueSearchText(v.label).includes(q) || v.key.includes(q) || v.events.some((e) => venueSearchText(e.venue).includes(q)));
    $('#venue-list').innerHTML = hits.length ? hits.map(row).join('') : '<p class="small muted">No venue with upcoming events matches.</p>';
    return;
  }
  const major = all.filter((v) => v.events.length >= MAJOR_VENUE);
  const rest = all.filter((v) => v.events.length < MAJOR_VENUE).sort((a, b) => a.label.localeCompare(b.label));
  const open = state.openPlaces.has('rest');
  $('#venue-list').innerHTML = (all.length ? '' : '<p class="small muted">No upcoming events of the types you chose.</p>')
    + major.map(row).join('')
    + (rest.length ? `<details class="past" data-place="rest"${open ? ' open' : ''}><summary>All other venues · ${rest.length}</summary><div class="list-panel">${rest.map(row).join('')}</div></details>` : '');
}

const venueSearchText = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f'’.]/g, '').toLowerCase().trim();

/** Limit the calendar to these areas and venues ([]: everywhere). Saved on this device. */
function setPlaces(list) {
  state.places = list;
  store.setPlaces(list);
  render();
  if ($('#filters').open) {
    renderWhere();
    renderPlaces();
  }
}

/** Add a place to the filter, or take it out. */
function togglePlace(kind, key, label) {
  setPlaces(isChosenPlace(kind, key) ? state.places.filter((p) => !(p.kind === kind && p.key === key)) : [...state.places, { kind, key, label }]);
}

/** The Liked, My events, Removed and Fixed tabs, and the counts on the tabs. */
function renderLists() {
  const p = state.prefs;
  const liked = state.all.filter((e) => e._liked);
  const mine = state.all.filter((e) => e.mine);
  const fixed = state.all.filter((e) => e._fixedHere);
  const sentFixes = state.all.filter((e) => e.typeCorrected && !e._fixedHere);
  $('#liked-label').innerHTML = `${icon('heart', { size: 18 })} Only show events I liked <span class="n">${liked.length}</span>`;

  const exportBtn = (liked.length || mine.length)
    ? `<button type="button" class="text-btn" data-export-ics>${icon('download', { size: 16 })} Export liked + my events (.ics)</button>` : '';
  $('[data-panel="liked"]').innerHTML = `<div class="row wrap">${exportBtn}</div>`
    + eventList(liked, 'Nothing liked yet. Tap ♥ Like on an event to save it here.');
  $('[data-panel="mine"]').innerHTML = `<div class="row wrap"><button type="button" class="text-btn" data-add-mine>${icon('plus', { size: 16 })} Add an event</button>`
    + `<button type="button" class="text-btn" data-import-ics>${icon('upload', { size: 16 })} Import a calendar file (.ics)</button>${exportBtn}</div>`
    + `<div class="import-box" hidden><label>Type for the imported events <select id="import-type">${state.types.map((t) => `<option value="${esc(t.id)}">${esc(t.label)}</option>`).join('')}</select></label>`
    + '<p class="small muted">Events from today to 6 months ahead are added to My events on this device. Importing the same file again updates them instead of adding copies.</p>'
    + '<div class="row gap"><span class="spacer"></span><button type="button" class="primary" data-pick-ics>Choose file…</button></div></div>'
    + eventList(mine, 'You haven’t added any events yet (for example something you found on Resident Advisor).');
  renderHiddenList();
  renderPlaces();
  $('[data-panel="fixed"]').innerHTML = eventList(fixed, sentFixes.length ? '' : 'No type changes yet. Use “Wrong type?” on an event.',
    (e) => `<div class="row gap small list-extra"><span class="muted">Was ${esc(typeInfo(e._origType).label)}</span><span class="spacer"></span><button type="button" class="text-btn" data-undo-fix="${esc(e._key)}">Undo</button></div>`)
    + (sentFixes.length ? `<h3 class="list-h">Fixed for every device <span class="muted">· ${sentFixes.length}</span></h3>${eventList(sentFixes, '')}` : '');

  const counts = {
    liked: liked.length,
    mine: mine.length,
    hidden: p.hidden.events.length + p.hidden.titles.length + p.hidden.venues.length + (state.data?.removals?.length || 0),
    fixed: fixed.length + sentFixes.length,
    suggestions: state.role === 'owner' ? state.pending : 0,
  };
  $('#menu-tabs [data-tab="suggestions"]').hidden = !state.auth;
  $('#idea-help').innerHTML = !state.auth ? 'Opens a GitHub issue with your text filled in; tap <strong>Submit new issue</strong> there (it’s public). Nothing is changed automatically.'
    : state.role === 'owner' ? 'Kept in your Suggestions tab.' : 'Sent to the person who runs the app (in their Suggestions tab).';
  $('[data-idea]').textContent = state.auth ? 'Send' : 'Open on GitHub';
  for (const b of $$('[data-theme-opt]')) b.setAttribute('aria-checked', String(b.dataset.themeOpt === store.getTheme()));
  for (const b of $$('#menu-tabs [data-tab]')) {
    b.dataset.label ||= b.textContent.trim();
    const n = counts[b.dataset.tab];
    b.innerHTML = `${esc(b.dataset.label)}${n ? `<span class="badge">${n}</span>` : ''}`;
  }
}

function renderHiddenList() {
  const h = state.prefs.hidden;
  const show = (kind, value) => `<button type="button" class="text-btn" data-unhide="${esc(kind)}" data-value="${esc(value)}">Show again</button>`;
  const parts = [];
  const single = h.events.map((k) => state.byKey.get(k)).filter(Boolean);
  const gone = h.events.length - single.length;
  if (single.length || gone) {
    parts.push('<h3 class="list-h">Single events</h3>'
      + single.sort(byDate).map((e) => `<div class="list-item">${chip(e, { sub: true, date: true })}<div class="row small list-extra"><span class="spacer"></span>${show('events', e._key)}</div></div>`).join('')
      + (gone ? `<p class="small muted">${gone} more have passed or are removed on every device.</p>` : ''));
  }
  const rule = (kind, value, label, match) => {
    const n = state.all.filter((e) => !e.mine && match(e)).length;
    return `<div class="row gap hidden-row"><span>${esc(label)} <span class="muted">· ${n} event${n === 1 ? '' : 's'}</span></span><span class="spacer"></span>${show(kind, value)}</div>`;
  };
  // Show the real name (hidden rules store a simplified one).
  const realName = (field, v) => state.all.find((e) => store.norm(e[field]) === v)?.[field] || v;
  if (h.titles.length) parts.push('<h3 class="list-h">Every date of</h3>' + h.titles.map((v) => {
    const [t, at] = v.split('@');
    const match = (e) => store.titleKey(e) === v || store.norm(e.title) === v;
    return rule('titles', v, `“${realName('title', t)}”${at ? ` at ${realName('venue', at)}` : ''}`, match);
  }).join(''));
  if (h.venues.length) parts.push('<h3 class="list-h">Everything at</h3>' + h.venues.map((v) => rule('venues', v, realName('venue', v), (e) => store.norm(e.venue) === v)).join(''));
  const all = state.data?.removals || [];
  if (all.length) {
    const label = (r) => `${r.title} · ${r.scope === 'all' ? 'every date' : fmtDate(r.date, today())}`;
    parts.push(`<h3 class="list-h">Removed on every device <span class="muted">· ${all.length}</span></h3>`
      + [...all].reverse().map((r) => `<div class="row gap hidden-row"><span>${esc(label(r))} <span class="muted small">${esc(REMOVE_REASONS[r.reason] || '')}</span></span><span class="spacer"></span><button type="button" class="text-btn" data-restore-event="${all.indexOf(r)}">Restore</button></div>`).join('')
      + `<p class="small muted">${!state.auth ? 'Restore opens GitHub; tap <strong>Submit new issue</strong>. ' : state.role === 'owner' ? '' : 'Restore asks for it to come back. '}The event comes back with the next collection.</p>`);
  }
  $('#hidden-list').innerHTML = parts.length ? parts.join('')
    : '<p class="small muted">Nothing removed. Use “Remove…” on an event to remove it, every date of it, or everything at its venue.</p>';
}

/** Buttons inside the filter sheet. Returns true if handled. */
function filterAction(ev) {
  const tab = ev.target.closest('[data-tab]');
  if (tab) {
    showTab(tab.dataset.tab);
    return true;
  }
  const loc = ev.target.closest('[data-loc]');
  if (loc) {
    showLoc(loc.dataset.loc);
    return true;
  }
  const th = ev.target.closest('[data-theme-opt]');
  if (th) {
    store.setTheme(th.dataset.themeOpt);
    applyTheme();
    return true;
  }
  const dec = ev.target.closest('[data-decide]');
  if (dec) {
    const s = state.suggestionList?.find((x) => String(x.id) === dec.dataset.id);
    dec.disabled = true;
    state.suggest.decide(dec.dataset.id, dec.dataset.decide).then(() => {
      if (s && dec.dataset.decide === 'approved' && ['type', 'area', 'remove'].includes(s.kind)) {
        state.approved.push(s);
        if (state.data) applyApproved(state.data, [s], { typeIds: state.types.map((t) => t.id), today: today() });
        indexEvents();
        render();
      }
      toast(dec.dataset.decide === 'approved' ? (s?.kind === 'idea' ? 'Noted.' : 'Approved: fixed for everyone.') : 'Rejected.');
      renderSuggestions();
    }, () => {
      dec.disabled = false;
      toast('Couldn’t reach your account. Try again.');
    });
    return true;
  }
  const wd = ev.target.closest('[data-withdraw]');
  if (wd) {
    wd.disabled = true;
    state.suggest.withdraw(wd.dataset.withdraw).then(() => renderSuggestions(), () => { wd.disabled = false; toast('Couldn’t reach your account. Try again.'); });
    return true;
  }
  const tog = ev.target.closest('[data-place-toggle]');
  if (tog) {
    togglePlace(tog.dataset.kind, tog.dataset.keyOf, tog.dataset.label);
    return true;
  }
  if (ev.target.closest('[data-where-clear]')) {
    setPlaces([]);
    return true;
  }
  if (ev.target.closest('[data-idea]')) {
    const box = $('#idea-text');
    const text = box.value.trim();
    if (!text) {
      toast('Write your idea first.');
      box.focus();
      return true;
    }
    box.value = '';
    sendFix('idea', { text: text.slice(0, 2000) }, () => ideaIssueUrl(text), {
      github: 'Finish sending it on GitHub.', approved: 'Idea saved in Suggestions.', pending: 'Sent. Thanks!', failed: 'Couldn’t send it (no connection?). Try again later.',
    });
    return true;
  }
  if (ev.target.closest('[data-add-mine]')) {
    openAdd();
    return true;
  }
  if (ev.target.closest('[data-export-ics]')) {
    exportIcs();
    return true;
  }
  if (ev.target.closest('[data-import-ics]')) {
    const box = $('.import-box');
    box.hidden = !box.hidden;
    return true;
  }
  if (ev.target.closest('[data-pick-ics]')) {
    $('#import-file').click();
    return true;
  }
  const undo = ev.target.closest('[data-undo-fix]');
  if (undo) {
    savePrefs(store.setTypeFix(undo.dataset.undoFix, null));
    return true;
  }
  const back = ev.target.closest('[data-restore-event]');
  if (back) {
    const r = state.data?.removals?.[Number(back.dataset.restoreEvent)];
    if (r) {
      sendFix('restore', removePayload(r, r), () => removeIssueUrl(r, r, true), {
        github: 'Finish restoring it on GitHub.', approved: 'It comes back with tonight’s collection.', pending: 'Asked for it to come back.', failed: 'Couldn’t send it (no connection?). Try again later.',
      });
      // Not removed on this device either, once it's back.
      if (r.id) store.unhide('events', `e:${r.id}`);
      savePrefs(r.scope === 'all' ? store.unhide('titles', store.titleKey(r)) : store.getPrefs());
      renderLists();
    }
    return true;
  }
  const u = ev.target.closest('[data-unhide]');
  if (u) {
    savePrefs(store.unhide(u.dataset.unhide, u.dataset.value));
    renderHiddenList();
    return true;
  }
  if (ev.target.closest('[data-backup]')) {
    const blob = new Blob([store.exportBackup()], { type: 'application/json' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `vancouver-events-backup-${today()}.json` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast('Backup saved to your downloads.');
    return true;
  }
  if (ev.target.closest('[data-restore]')) {
    $('#restore-file').click();
    return true;
  }
  return false;
}

/** Download liked events and your own events as one calendar file. */
function exportIcs() {
  const events = state.all.filter((e) => e._liked || e.mine);
  const { text, count, skipped } = buildIcs(events);
  download(text, `vancouver-events-${today()}.ics`, 'text/calendar');
  toast(`${count} event${count === 1 ? '' : 's'} saved to a calendar file${skipped ? ` (${skipped} with multiple dates left out)` : ''}.`);
}

function download(text, filename, type) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([text], { type })), download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

async function importFrom(file) {
  try {
    const t = today();
    const events = importIcs(await file.text(), { from: t, to: addDays(t, 182), type: $('#import-type')?.value || 'other' });
    state.mine = store.saveManyMine(events);
    indexEvents();
    render();
    toast(events.length ? `Imported ${events.length} event${events.length === 1 ? '' : 's'} into My events.` : 'No events from today on in that file.');
  } catch (err) {
    toast(err.message || 'That file couldn’t be read.');
  }
}

async function restoreFrom(file) {
  try {
    const r = store.importBackup(await file.text());
    state.selected = store.getTypes();
    state.mine = store.getMine();
    state.prefs = store.getPrefs();
    indexEvents();
    render();
    $('#filters').close();
    toast(`Restored: ${r.liked} liked, ${r.myEvents} of your own events.`);
  } catch (err) {
    toast(err instanceof SyntaxError ? 'That file isn’t a backup.' : err.message);
  }
}

function saveFilters() {
  state.onlyLiked = $('#only-liked').checked;
  const ids = $$('#type-list input:checked').map((i) => i.value);
  state.selected = ids;
  store.setTypes(ids, state.types.map((t) => t.id));
  state.prices = readPrices();
  store.setPrices(state.prices);
  const where = $$('#where-list input:checked').map((i) => ({ kind: i.dataset.kind, key: i.value, label: i.dataset.label }))
    .filter((p, i, all) => all.findIndex((x) => x.kind === p.kind && x.key === p.key) === i);
  state.places = where;
  store.setPlaces(where);
  render();
}

// --- price slider ---------------------------------------------------------------------

/** The slider's stops, cheapest first ('none', no price listed, is a tick of its own). */
const PRICE_STOPS = cal.PRICE_BANDS.filter((b) => b.id !== 'none').map((b) => b.id);
const STOP_LABELS = ['Free', '$10', '$25', '$50', '$100', '$100+'];
const STOP_AMOUNT = [0, 10, 25, 50, 100];

/** Events per price band (every collected event). */
function priceCounts() {
  const n = {};
  for (const e of state.data?.events || []) n[cal.priceBand(e)] = (n[cal.priceBand(e)] || 0) + 1;
  return n;
}

/** Where along the slider stop i is (its thumb is 28px wide). */
const stopAt = (i) => `calc(14px + ${i / (PRICE_STOPS.length - 1)} * (100% - 28px))`;

/** Set the slider from the saved choice. */
function renderPriceRange() {
  const chosen = state.prices ?? cal.PRICE_BANDS.map((b) => b.id);
  const idx = PRICE_STOPS.map((id, i) => (chosen.includes(id) ? i : -1)).filter((i) => i >= 0);
  $('#price-lo').value = idx.length ? Math.min(...idx) : 0;
  $('#price-hi').value = idx.length ? Math.max(...idx) : PRICE_STOPS.length - 1;
  $('#price-none').checked = chosen.includes('none');
  $('#pr-ticks').innerHTML = STOP_LABELS.map((l, i) => `<span style="left:${stopAt(i)}">${l}</span>`).join('');
  $('#pr-dots').innerHTML = STOP_LABELS.map((l, i) => `<i style="left:${stopAt(i)}"></i>`).join('');
  $('#price-none-n').textContent = priceCounts().none || 0;
  showPriceRange();
}

/** The fill between the two ends, and what they mean in words. */
function showPriceRange() {
  const lo = Number($('#price-lo').value);
  const hi = Number($('#price-hi').value);
  const last = PRICE_STOPS.length - 1;
  $('.pr-fill').style.left = stopAt(lo);
  $('.pr-fill').style.width = `calc(${(hi - lo) / last} * (100% - 28px))`;
  for (const d of $$('#pr-dots i')) d.classList.toggle('on', $$('#pr-dots i').indexOf(d) >= lo && $$('#pr-dots i').indexOf(d) <= hi);
  // When both ends meet at the right, the lower one goes on top so it can be dragged back.
  $('#price-lo').style.zIndex = lo >= last / 2 ? 3 : 2;
  let text;
  if (lo === 0 && hi === last) text = 'Any price';
  else if (lo === hi) text = cal.PRICE_BANDS[lo].label;
  else if (lo === 0) text = `Free – $${STOP_AMOUNT[hi]}`;
  else if (hi === last) text = lo === 1 ? 'Any paid price' : `$${STOP_AMOUNT[lo - 1]} and up`;
  else text = lo === 1 ? `Up to $${STOP_AMOUNT[hi]} (not free)` : `$${STOP_AMOUNT[lo - 1]} – $${STOP_AMOUNT[hi]}`;
  const n = priceCounts();
  const count = PRICE_STOPS.slice(lo, hi + 1).reduce((s, id) => s + (n[id] || 0), 0) + ($('#price-none').checked ? n.none || 0 : 0);
  $('#price-sum').innerHTML = `<strong>${esc(text)}</strong> <span class="muted">· ${count} events${$('#price-none').checked ? ', incl. no price listed' : ''}</span>`;
}

/** The price bands the slider and the "no price listed" tick choose (null: all). */
function readPrices() {
  const lo = Number($('#price-lo').value);
  const hi = Number($('#price-hi').value);
  const ids = PRICE_STOPS.slice(Math.min(lo, hi), Math.max(lo, hi) + 1);
  if ($('#price-none').checked) ids.push('none');
  return ids.length === cal.PRICE_BANDS.length ? null : ids;
}

/** A tick changed in the menu: apply it now, and update the Location tab's counts. */
function applyFilters() {
  saveFilters();
  showPriceRange();
  renderWhere();
  renderPlaces();
}

// --- refresh and source status --------------------------------------------------------

function fmtStamp(iso) {
  if (!iso) return 'never';
  const d = new Date(iso);
  const now = Date.now();
  const mins = Math.round((now - d.getTime()) / 60000);
  const local = d.toLocaleString('en-CA', { timeZone: 'America/Vancouver', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  if (mins < 2) return `just now (${local})`;
  if (mins < 90) return `${mins} min ago (${local})`;
  const h = Math.round(mins / 60);
  if (h < 36) return `${h} h ago (${local})`;
  return `${Math.round(h / 24)} days ago (${local})`;
}

function statusHtml({ loading = false, error = null } = {}) {
  const d = state.data;
  const label = { ok: 'Working', error: 'Problem', not_configured: 'Not set up', disabled: 'Turned off', not_run: 'Not run yet' };
  const sources = (d?.sources || []).map((s) => `<div class="src">
      <div class="row"><span class="dot ${esc(s.status)}"></span><strong>${esc(s.name)}</strong><span class="spacer"></span><span class="muted small">${esc(label[s.status] || s.status)} · ${Number(s.count) || 0} events</span></div>
      <div class="small">Last updated: ${esc(fmtStamp(s.lastSuccess))}</div>
      ${s.message ? `<div class="small muted">${esc(s.message)}</div>` : ''}
    </div>`).join('');
  return `<div class="sheet-in">
    <div class="sheet-head"><h2 id="status-title">Event sources</h2><button class="icon-btn" data-close aria-label="Close">${icon('close')}</button></div>
    ${loading ? '<p class="muted">Checking for the latest events…</p>' : ''}
    ${error ? `<p class="err">Couldn’t load new events (${esc(error)}). Showing the last ones saved on this device.</p>` : ''}
    ${d ? `<p>Collected ${esc(fmtStamp(d.generatedAt))} · ${d.events.length} events.</p>` : ''}
    <div>${sources}</div>
    <p class="small muted">Events are collected automatically every night at about 3:15 AM. To collect them now, open GitHub, tap <strong>Run workflow</strong>, wait 2–5 minutes, then refresh here.</p>
    <div class="row gap" style="flex-wrap:wrap">
      <a class="link-btn" href="${esc(RUN_WORKFLOW_URL)}" target="_blank" rel="noopener">${icon('link', { size: 16 })}Run workflow on GitHub</a>
      ${isNative() ? '' : '<a class="link-btn" href="check.html">Data check page</a>'}
      <span class="spacer"></span>
      <button class="primary" data-reload>${icon('refresh', { size: 16 })} Refresh</button>
    </div>
  </div>`;
}

async function refresh() {
  const dlg = $('#status');
  dlg.innerHTML = statusHtml({ loading: true });
  if (!dlg.open) dlg.showModal();
  try {
    await loadData({ fresh: true });
    dlg.innerHTML = statusHtml();
    showNotice();
    render();
  } catch (err) {
    dlg.innerHTML = statusHtml({ error: err.message });
  }
}

function showNotice() {
  const n = $('#notice');
  const d = state.data;
  const msgs = [];
  if (d?.testData) msgs.push('TEST DATA — built from saved sample files, not a live collection.');
  if (d?.generatedAt && Date.now() - Date.parse(d.generatedAt) > 36 * 3600 * 1000) {
    msgs.push(`These events were collected ${fmtStamp(d.generatedAt)}. Tap refresh to check for newer ones.`);
  }
  const broken = (d?.sources || []).filter((s) => s.status === 'error');
  if (broken.length) msgs.push(`${broken.map((s) => s.name).join(', ')} had a problem at the last update; its earlier events are still shown.`);
  n.textContent = msgs.join(' ');
  n.hidden = !msgs.length;
}

// --- your own events ----------------------------------------------------------------

function openAdd(values = {}) {
  const form = $('#add-form');
  form.reset();
  $('#add-type').innerHTML = state.types.map((t) => `<option value="${esc(t.id)}">${esc(t.label)}</option>`).join('');
  for (const el of $$('.err', form)) el.textContent = '';
  const v = { date: state.view === 'month' ? '' : state.date, type: 'other', ...values };
  for (const [k, val] of Object.entries(v)) {
    if (form.elements[k] && val != null) form.elements[k].value = val;
  }
  $('#add-title').textContent = v.id ? 'Edit my event' : 'Add to my calendar';
  $('#add-delete').hidden = !v.id;
  $('#add').showModal();
  (v.title ? form.elements.date : form.elements.title).focus();
}

function editValues(e) {
  return {
    id: e.id, title: e.title, date: e.date, endDate: e.overnight ? '' : e.endDate || '', start: e.start || '', end: e.end || '',
    type: e.type, venue: e.venue || '', address: e.address || '', url: e.sources?.[0]?.url || '', price: e.priceLabel || '', notes: e.description || '',
  };
}

function submitAdd(ev) {
  ev.preventDefault();
  const form = ev.target;
  const values = Object.fromEntries(new FormData(form));
  const res = store.validateMine(values);
  for (const el of $$('.err', form)) el.textContent = res.errors?.[el.dataset.for] || '';
  if (res.errors) {
    form.elements[Object.keys(res.errors)[0]]?.focus();
    return;
  }
  state.mine = store.saveMine(res.event);
  indexEvents();
  $('#add').close();
  go(state.view === 'month' ? 'month' : 'day', res.event.date);
}

// --- start up -------------------------------------------------------------------------

function wire() {
  $('#prev').innerHTML = icon('left');
  $('#next').innerHTML = icon('right');
  $('#filter-btn').innerHTML = icon('menu');
  $('#refresh-btn').innerHTML = icon('refresh');
  $('#add-btn').innerHTML = icon('plus');
  for (const b of $$('[data-close]')) if (!b.textContent.trim() && b.classList.contains('icon-btn')) b.innerHTML = icon('close');

  $('#prev').onclick = () => step(-1);
  $('#next').onclick = () => step(1);
  $('#today').onclick = () => go(state.view, today());
  for (const b of $$('.seg button')) b.onclick = () => go(b.dataset.view, state.date);
  $('#filter-btn').onclick = () => openFilters();
  $('#refresh-btn').onclick = refresh;
  $('#add-btn').onclick = () => openAdd();

  $('#main').addEventListener('click', (ev) => {
    const c = ev.target.closest('[data-key]');
    if (c) return openDetail(state.byKey.get(c.dataset.key));
    if (ev.target.closest('[data-place-clear]')) return setPlaces([]);
    if (ev.target.closest('[data-place-edit]')) {
      state.locTab = 'filter';
      return openFilters({ tab: 'location' });
    }
    const d = ev.target.closest('[data-day]');
    if (d) return go('day', d.dataset.day);
    const m = ev.target.closest('[data-more]');
    if (m) return openList(state.moreLists[Number(m.dataset.more)]);
    if (ev.target.closest('[data-allday]')) {
      state.alldayOpen = !state.alldayOpen;
      render();
      if (!state.alldayOpen) $('.tg-allday')?.scrollIntoView({ block: 'nearest' });
      return undefined;
    }
    const p = ev.target.closest('[data-pick]');
    if (p) {
      pager.finish(); // a second tap while the page is still turning
      const picked = p.dataset.pick;
      state.pick = picked;
      // A day of the month before or after: turn to that month, that day picked.
      if (picked.slice(0, 7) !== state.date.slice(0, 7)) {
        step(picked > state.date ? 1 : -1);
        return undefined;
      }
      render();
      $('.agenda')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  });
  $('#main').addEventListener('toggle', (ev) => {
    const s = ev.target.closest?.('[data-strip]');
    if (s) state.stripOpen[s.dataset.strip] = s.open;
  }, true);

  // Dialogs: close buttons, tapping outside, and actions inside.
  for (const dlg of $$('dialog')) {
    dlg.addEventListener('click', (ev) => {
      if (ev.target === dlg || ev.target.closest('[data-close]')) {
        ev.preventDefault();
        dlg.close();
        return;
      }
      if (ev.target.closest('[data-reload]')) refresh();
      const nav = ev.target.closest('[data-lnav]');
      if (dlg.id === 'detail' && nav) {
        const track = $('.listings-track', dlg);
        const card = track?.children[0];
        if (card) track.scrollBy({ left: Number(nav.dataset.lnav) * (card.offsetWidth + 10), behavior: 'smooth' });
        return;
      }
      if (dlg.id === 'detail' && ev.target.closest('[data-back]')) {
        openList(state.detailBack, state.listScroll || 0);
        return;
      }
      if (dlg.id === 'detail' && curate(ev, dlg)) return;
      if (dlg.id === 'filters' && filterAction(ev)) return;
      const k = ev.target.closest('[data-key]');
      if (k && dlg.id === 'detail' && !dlg.dataset.ev) state.listScroll = dlg.scrollTop; // for the back arrow
      if (k) openDetail(state.byKey.get(k.dataset.key));
      const edit = ev.target.closest('[data-edit]');
      if (edit) {
        const e = state.mine.find((x) => x.id === edit.dataset.edit);
        dlg.close();
        if (e) openAdd(editValues(e));
      }
    });
  }
  // A place's events are filled in when it's unfolded.
  $('#filters').addEventListener('toggle', (ev) => {
    const d = ev.target.closest?.('[data-place]');
    if (!d) return;
    const id = d.dataset.place;
    if (d.open) state.openPlaces.add(id);
    else state.openPlaces.delete(id);
    const body = $(':scope > .place-body', d);
    if (!d.open || !body || body.innerHTML) return;
    const [kind, ...key] = id.split(':');
    const g = places()[kind]?.find((x) => x.key === key.join(':'));
    if (g) body.innerHTML = placeBody(kind, g);
  }, true);
  $('#filters').addEventListener('input', (ev) => {
    if (ev.target.id === 'where-search') {
      state.whereSearch = ev.target.value;
      return filterWhereVenues();
    }
    if (ev.target.id !== 'venue-search') return;
    state.venueSearch = ev.target.value;
    renderVenueList();
  });
  $('#filters').addEventListener('keydown', (ev) => { if (/^(venue|where)-search$/.test(ev.target.id) && ev.key === 'Enter') ev.preventDefault(); });
  $('#filters-form').addEventListener('submit', (ev) => {
    if (ev.submitter?.value === 'save') saveFilters();
  });
  $('#detail').addEventListener('close', () => { state.detailBack = null; });
  $('#detail').addEventListener('change', (ev) => { if (ev.target.matches('[data-rm-scope], [data-rm-reason]')) removeHelp($('#detail')); });
  $('#filters').addEventListener('close', () => {
    // First launch closed without choosing: show everything (changeable later).
    if (state.selected == null) {
      state.selected = state.types.map((t) => t.id);
      store.setTypes(state.selected, state.types.map((t) => t.id));
      render();
    }
  });
  // Ticks apply straight away (Done just closes the menu).
  const tickAll = (list, on) => () => {
    $$(`${list} input`).forEach((i) => { i.checked = on; });
    applyFilters();
  };
  $('#types-all').onclick = tickAll('#type-list', true);
  $('#types-none').onclick = tickAll('#type-list', false);
  $('#prices-all').onclick = () => {
    $('#price-lo').value = 0;
    $('#price-hi').value = PRICE_STOPS.length - 1;
    $('#price-none').checked = true;
    showPriceRange();
    applyFilters();
  };
  // The ends can't cross: dragging one past the other stops at it.
  $('#filters').addEventListener('input', (ev) => {
    if (ev.target.id !== 'price-lo' && ev.target.id !== 'price-hi') return;
    const lo = $('#price-lo');
    const hi = $('#price-hi');
    if (Number(lo.value) > Number(hi.value)) ev.target.value = ev.target === lo ? hi.value : lo.value;
    showPriceRange();
  });
  $('#filters').addEventListener('change', (ev) => {
    if (ev.target.matches('#type-list input, #price-range input, #price-none, #where-list input, #only-liked')) applyFilters();
  });
  // A tap shows the pressed colour until the finger lifts (at least briefly, so a
  // quick tap is seen), and not when the touch turns into a scroll.
  document.addEventListener('pointerdown', (ev) => {
    if (ev.pointerType === 'mouse') return;
    const el = ev.target.closest('.icon-btn, .text-btn, .chip, .ad-more, .link-btn, .act, .post, .zoom button');
    if (!el) return;
    el.classList.add('pressed');
    const t0 = Date.now();
    const off = () => {
      document.removeEventListener('pointerup', off);
      document.removeEventListener('pointercancel', off);
      setTimeout(() => el.classList.remove('pressed'), Math.max(0, 150 - (Date.now() - t0)));
    };
    document.addEventListener('pointerup', off);
    document.addEventListener('pointercancel', off);
  }, { passive: true });
  $('#add-form').addEventListener('submit', submitAdd);
  $('#lock-device').onclick = () => {
    forgetPassword();
    location.reload();
  };
  $('#sign-out').onclick = async () => {
    let unsaved = '';
    if (state.sync) {
      await state.sync.run();
      if (state.sync.status() !== 'saved') unsaved = '\n\nThis device can’t reach your account right now: changes made here since it last could will be lost.';
    }
    if (!confirm(`Sign out on this device? Your likes and other saved things stay in your account.${unsaved}`)) return;
    await signOut();
    location.reload();
  };
  $('#import-file').addEventListener('change', (ev) => { const f = ev.target.files?.[0]; if (f) importFrom(f); ev.target.value = ''; });
  $('#restore-file').addEventListener('change', (ev) => { const f = ev.target.files?.[0]; if (f) restoreFrom(f); ev.target.value = ''; });
  $('#add-delete').onclick = () => {
    const id = $('#add-form').elements.id.value;
    if (id && confirm('Delete this event from your calendar?')) {
      state.mine = store.deleteMine(id);
      indexEvents();
      $('#add').close();
      render();
    }
  };

  window.addEventListener('hashchange', () => { readHash(); render(); });
  window.addEventListener('keydown', (ev) => {
    if (document.querySelector('dialog[open]') || /input|select|textarea/i.test(ev.target.tagName)) return;
    if (ev.key === 'ArrowLeft') step(-1);
    if (ev.key === 'ArrowRight') step(1);
  });
  let resizeT;
  window.addEventListener('resize', () => { clearTimeout(resizeT); resizeT = setTimeout(render, 150); });

  // Swipe left/right to move between months, weeks or days (js/pager.js).
  wireSwipe($('#main'), pager, { reduced: reduceMotion, onTurn: turnPage });
}

// --- vertical zoom of the week/day time grid (like Google Calendar) ---------------

const HOUR_MIN = 24;
const HOUR_MAX = 160;
const HOUR_KEY = 've.hourHeight.v1';

function hourHeight() {
  return parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--hour')) || 52;
}

/**
 * Set the height of one hour in pixels, keeping the time at screen position
 * `anchorY` (default: middle of the screen) where it was.
 */
function setHourHeight(px, anchorY = innerHeight / 2) {
  const body = $('.tg-body');
  const old = hourHeight();
  const next = Math.round(Math.min(HOUR_MAX, Math.max(HOUR_MIN, px)));
  if (next === old) return;
  let hoursAtAnchor = null;
  if (body) hoursAtAnchor = (anchorY - body.getBoundingClientRect().top) / old;
  document.documentElement.style.setProperty('--hour', `${next}px`);
  try { localStorage.setItem(HOUR_KEY, String(next)); } catch { /* private mode */ }
  if (body && hoursAtAnchor != null) {
    const drift = body.getBoundingClientRect().top + hoursAtAnchor * next - anchorY;
    window.scrollBy(0, drift);
  }
}

function wireZoom() {
  const saved = Number(localStorage.getItem(HOUR_KEY));
  if (saved >= HOUR_MIN && saved <= HOUR_MAX) document.documentElement.style.setProperty('--hour', `${saved}px`);

  const main = $('#main');
  main.addEventListener('click', (ev) => {
    const z = ev.target.closest('[data-zoom]');
    if (z) setHourHeight(hourHeight() * (z.dataset.zoom === '1' ? 1.25 : 0.8));
  });
  // Ctrl/⌘ + mouse wheel (or trackpad pinch on a computer).
  main.addEventListener('wheel', (ev) => {
    if (!(ev.ctrlKey || ev.metaKey) || !ev.target.closest('.tgrid-wrap')) return;
    ev.preventDefault();
    setHourHeight(hourHeight() * Math.exp(-ev.deltaY * 0.004), ev.clientY);
  }, { passive: false });
  // Two-finger pinch on a phone: stretch or squeeze the hours.
  let pinch = null;
  const gap = (t) => Math.max(30, Math.abs(t[0].clientY - t[1].clientY));
  main.addEventListener('touchstart', (ev) => {
    if (ev.touches.length === 2 && ev.target.closest('.tgrid-wrap')) {
      pinch = { d: gap(ev.touches), h: hourHeight() };
    }
  }, { passive: true });
  main.addEventListener('touchmove', (ev) => {
    if (!pinch || ev.touches.length !== 2) return;
    ev.preventDefault();
    const mid = (ev.touches[0].clientY + ev.touches[1].clientY) / 2;
    setHourHeight(pinch.h * (gap(ev.touches) / pinch.d), mid);
  }, { passive: false });
  main.addEventListener('touchend', (ev) => { if (ev.touches.length < 2) pinch = null; });
}

/** A link shared to the app from the phone's share menu (Web Share Target). */
function handleShare() {
  const p = new URLSearchParams(location.search);
  if (!p.has('share-target')) return;
  const values = store.fromShare({ title: p.get('title') || '', text: p.get('text') || '', url: p.get('url') || '' });
  history.replaceState(null, '', location.pathname + location.hash);
  openAdd({ ...values, date: '' }); // the date is never guessed from a shared link
}
// The Android app passes shared links here (stage 4).
window.vancouverEventsShare = (payload) => openAdd({ ...store.fromShare(payload || {}), date: '' });

async function start() {
  const cfg = await loadAuthConfig();
  state.auth = cfg ? createAuth(cfg) : null;
  const back = state.auth ? state.auth.handleRedirect() : null; // returning from Google or an email link
  readHash();
  wire();
  wireZoom();
  if (!location.hash) history.replaceState(null, '', `#${state.view}/${state.date}`);

  // Accounts: nothing shows until you're signed in. (Online, the session is
  // renewed here; an account that was removed is signed out.)
  if (state.auth) {
    if (state.auth.signedIn()) await state.auth.token();
    if (!state.auth.signedIn()) {
      forgetPassword();
      store.clearCachedData();
      showSignIn(back?.error || '');
      return;
    }
  }

  // A password-protected site shows nothing until it is unlocked.
  let loadErr = null;
  try {
    await loadData();
  } catch (err) {
    loadErr = err;
  }
  if (state.auth && !state.auth.signedIn()) {
    showSignIn('You’ve been signed out. Sign in again.');
    return;
  }
  if (!state.data && isProtected() && !hasSavedKey() && !state.auth) {
    // Protected, not unlocked on this device, and the data couldn't be loaded.
    const data = await askPassword(null, dataBase());
    setData(data);
    store.setCachedData(data);
    loadErr = null;
  }
  document.documentElement.classList.remove('gate');
  if (!state.data) {
    const cached = store.getCachedData();
    if (cached?.events) setData(cached);
    else indexEvents();
  }
  if (loadErr) {
    const err = loadErr;
    if (!state.data) {
      $('#main').innerHTML = `<p class="empty">Couldn’t load events (${esc(err.message)}).<br>Check your connection and tap refresh. Your own events are still here.</p>`;
      if (!state.mine.length) {
        handleShare();
        return;
      }
    }
  }
  // Signed in: your likes and choices from your account (a new device waits a
  // moment for them rather than asking which types you want).
  if (state.auth) {
    const first = startSync();
    startFixes();
    if (state.selected == null) await Promise.race([first, new Promise((ok) => setTimeout(ok, 5000))]);
  }
  showNotice();
  render();
  if (state.selected == null) openFilters({ first: true });
  handleShare();

  if ('serviceWorker' in navigator && !isNative() && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

start();

