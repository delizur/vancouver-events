// Your own events and shared links (docs/js/store.js). Invented test data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateMine, fromShare, linkName, getMine, saveMine, deleteMine, getTypes, setTypes } from '../docs/js/store.js';

test('adding your own event: times kept exactly as typed', () => {
  const { event } = validateMine({ title: ' [TEST] Warehouse night ', date: '2026-12-12', start: '22:00', end: '04:00', type: 'rave', url: 'https://ra.co/events/123' });
  assert.equal(event.title, '[TEST] Warehouse night');
  assert.deepEqual([event.date, event.start, event.end, event.endDate, event.overnight, event.multiDay], ['2026-12-12', '22:00', '04:00', '2026-12-13', true, false]);
  assert.deepEqual(event.sources, [{ name: 'Resident Advisor', url: 'https://ra.co/events/123' }]);
  assert.equal(event.mine, true);
});

test('no time given means "Time not listed", never a guess', () => {
  const { event } = validateMine({ title: '[TEST] Pop-up', date: '2026-12-12' });
  assert.equal(event.start, null);
  assert.equal(event.end, null);
  assert.deepEqual(event.sources, []);
});

test('form mistakes are explained', () => {
  const { errors } = validateMine({ title: '', date: '', end: '22:00', url: 'ra.co/x' });
  assert.deepEqual(Object.keys(errors).sort(), ['date', 'end', 'title', 'url']);
  assert.ok(validateMine({ title: 'x', date: '2026-12-12', endDate: '2026-12-10' }).errors.endDate);
});

test('saving, editing and deleting your events', () => {
  const a = validateMine({ title: '[TEST] A', date: '2026-12-01' }).event;
  saveMine(a);
  saveMine({ ...a, title: '[TEST] A edited' });
  assert.deepEqual(getMine().map((e) => e.title), ['[TEST] A edited']);
  deleteMine(a.id);
  assert.deepEqual(getMine(), []);
  assert.equal(getTypes(), null, 'first launch: nothing chosen yet');
  setTypes(['rave', 'rave', 'concert']);
  assert.deepEqual(getTypes(), ['rave', 'concert']);
});

test('a shared link fills in the name and link, but no date', () => {
  assert.deepEqual(
    fromShare({ title: 'Example Artist at Example Club', text: 'Check this out https://ra.co/events/2000001', url: '' }),
    { title: 'Example Artist at Example Club', url: 'https://ra.co/events/2000001', notes: 'Check this out' },
  );
  assert.deepEqual(fromShare({ text: 'https://www.instagram.com/p/ABC123/' }), { title: '', url: 'https://www.instagram.com/p/ABC123/', notes: '' });
  assert.equal(linkName('https://www.instagram.com/p/x'), 'Instagram');
  assert.equal(linkName('https://example.org/e'), 'example.org');
});
