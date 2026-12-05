// Fixes for everyone, with accounts (step 4): a wrong type, a wrong area,
// removing an event (or bringing one back), and ideas. Friends' go to the
// owner as suggestions; the owner's own count as approved. Approved fixes
// show for everyone straight away (applied here to the events, with the same
// rules the collector uses), and the nightly collection saves them in the
// repository's correction files (scripts/save-suggestions.mjs).
//
// Without accounts the app opens a GitHub issue with the same details instead.

import { validateCorrection, applyCorrections } from './shared/corrections.js';
import { validateRemoval, applyRemovals } from './shared/removals.js';

// --- what a fix says (the same details a GitHub issue carried) -----------------

export const typePayload = (e, type) => ({ title: e.title, url: e.sources?.[0]?.url || null, type, was: e._origType || e.type || null, date: e.date });

export const areaPayload = (e, area, was) => ({ venue: e.venue || null, title: e.title, date: e.date, area, was: was || null });

export const removePayload = (e, { scope, reason, note = '' }) => ({
  id: e.id, title: e.title, date: e.date, endDate: e.endDate || null, start: e.start || null, venue: e.venue || null,
  urls: (e.sources || []).slice(0, 20).map((s) => s.url), scope: scope === 'title' || scope === 'all' ? 'all' : 'date', reason,
  note: String(note || '').replace(/`/g, "'").trim().slice(0, 200),
});

/** One line saying what a suggestion asks for. */
export function describe(s, { typeLabel = (t) => t, reasons = {} } = {}) {
  const p = s.payload || {};
  const when = (x) => (x.scope === 'all' ? 'every date' : x.date);
  if (s.kind === 'type') return `“${p.title}” (${p.date}) is ${typeLabel(p.type)}${p.was ? `, not ${typeLabel(p.was)}` : ''}`;
  if (s.kind === 'area') return `${p.venue ? `Everything at ${p.venue}` : `“${p.title}”`} is in ${p.area}${p.was && p.was !== 'Not known' ? `, not ${p.was}` : ''}`;
  if (s.kind === 'remove') return `Remove “${p.title}” (${when(p)}): ${reasons[p.reason] || p.reason}${p.note ? `. “${p.note}”` : ''}`;
  if (s.kind === 'restore') return `Bring back “${p.title}” (${when(p)})`;
  if (s.kind === 'idea') return String(p.text || '');
  return s.kind;
}

/**
 * Approved fixes not yet in the published events: apply them to `data` (its
 * events, removals list and area fixes). Returns how many applied.
 */
export function applyApproved(data, approved, { typeIds, today }) {
  if (!data || !Array.isArray(data.events) || !approved?.length) return 0;
  const corrections = [];
  const removals = [];
  const areas = [];
  for (const s of approved) {
    if (s.kind === 'type') {
      const { correction } = validateCorrection(s.payload, typeIds);
      if (correction) corrections.push(correction);
    } else if (s.kind === 'remove') {
      const { removal } = validateRemoval(s.payload, today);
      if (removal) removals.push(removal);
    } else if (s.kind === 'area' && s.payload?.area && (s.payload.venue || s.payload.title)) {
      areas.push({ venue: s.payload.venue || null, title: s.payload.venue ? null : s.payload.title, area: s.payload.area });
    }
  }
  if (corrections.length) applyCorrections(data.events, { corrections });
  if (removals.length) {
    data.events = applyRemovals(data.events, { removals }).events;
    // As the published list has them (lib/removals.mjs publicList).
    data.removals = [...(data.removals || []), ...removals.map(({ id, title, date, endDate, start, venue, scope, reason, added }) => ({ id, title, date, endDate, start, venue, scope, reason, added }))];
  }
  if (areas.length) data.areaFixes = [...(data.areaFixes || []), ...areas];
  return corrections.length + removals.length + areas.length;
}

/** The database calls (auth: js/auth.js). */
export function createSuggestions(auth) {
  const me = () => auth.current()?.user?.id || null;
  return {
    /** 'owner' or 'member' (from your profile). */
    async role() {
      const rows = await auth.rest(`profiles?select=role&id=eq.${encodeURIComponent(me())}`);
      return rows?.[0]?.role === 'owner' ? 'owner' : 'member';
    },
    /** Send a fix or an idea: approved at once for the owner, waiting for others. */
    async send(kind, payload, { owner = false } = {}) {
      const body = { kind, payload, status: owner ? 'approved' : 'pending', ...(owner ? { decided_at: new Date().toISOString(), decided_by: me() } : {}) };
      await auth.rest('suggestions', { method: 'POST', body, headers: { Prefer: 'return=minimal' } });
    },
    /** Approved fixes the nightly collection hasn't saved yet (everyone sees them at once). */
    approvedFixes() {
      return auth.rest('suggestions?select=id,kind,payload&status=eq.approved&saved_at=is.null&kind=in.(type,area,remove)&order=id.asc');
    },
    /** The owner: everyone's (latest first). Others: their own. */
    async list({ owner = false } = {}) {
      const rows = await auth.rest('suggestions?select=id,user_id,kind,payload,status,created_at,decided_at,saved_at,result&order=created_at.desc&limit=100');
      return owner ? rows : (rows || []).filter((r) => r.user_id === me());
    },
    /** Everyone's names, by id. */
    async names() {
      const rows = await auth.rest('profiles?select=id,display_name');
      return new Map((rows || []).map((r) => [r.id, r.display_name || 'Someone']));
    },
    /** The owner approves or rejects one. */
    decide(id, status) {
      return auth.rest(`suggestions?id=eq.${Number(id)}`, { method: 'PATCH', body: { status, decided_at: new Date().toISOString(), decided_by: me() }, headers: { Prefer: 'return=minimal' } });
    },
    /** Take back one of yours that's still waiting. */
    withdraw(id) {
      return auth.rest(`suggestions?id=eq.${Number(id)}&status=eq.pending`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
    },
  };
}
