// Events that have happened stay on the calendar for `daysBehind` days
// (kept from the previous output). Events are invented [TEST] data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildOutput, pastEvents } from '../collect.mjs';
import { makeEvent } from '../lib/event.mjs';

const ev = (title, date, extra = {}) => makeEvent({ title, date, start: '20:00', sources: [{ name: 'Showpass', url: `https://s.test/${encodeURIComponent(title)}` }], ...extra });
const ctx = { from: '2026-12-10', to: '2027-03-10', keepFrom: '2026-11-10', corrections: { corrections: [] } };

test('past events from the last output are kept for 30 days', () => {
  const previous = [
    ev('[TEST] Last Week Show', '2026-12-03'),
    ev('[TEST] Too Old Show', '2026-11-01'),
    ev('[TEST] Long Run', '2026-11-01', { endDate: '2026-11-20' }),
    ev('[TEST] Still Listed', '2026-12-12'),
  ];
  const today = [ev('[TEST] Still Listed', '2026-12-12'), ev('[TEST] New Show', '2026-12-20')];
  const out = buildOutput([{ status: { id: 'x' }, events: today }], ctx, previous);
  assert.deepEqual(out.events.map((e) => e.title), ['[TEST] Long Run', '[TEST] Last Week Show', '[TEST] Still Listed', '[TEST] New Show']);
  assert.equal(out.window.pastFrom, '2026-11-10');
});

test('nothing kept without a previous output or with daysBehind 0', () => {
  assert.deepEqual(pastEvents([], [], ctx), []);
  assert.deepEqual(pastEvents([ev('[TEST] A', '2026-12-01')], [], { ...ctx, keepFrom: '2026-12-10' }), []);
});
