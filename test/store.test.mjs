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

test('likes, hiding and type fixes (saved on this device)', async () => {
  const s = await import('../docs/js/store.js');
  const ev = { title: '[TEST] Candlelight: Example 2026', venue: 'Example Church', type: 'concert' };
  let p = s.toggleLike('e:1', ev);
  assert.deepEqual(p.liked, ['e:1']);
  assert.equal(s.similarReason(p, 'e:2', { title: '[TEST] Candlelight: Example', venue: 'Elsewhere' }), 'Another date of something you liked');
  assert.match(s.similarReason(p, 'e:3', { title: 'Other', venue: 'example church' }), /Example Church|example church/);
  assert.equal(s.similarReason(p, 'e:1', ev), null, 'already liked');
  p = s.toggleLike('e:1', ev);
  assert.deepEqual(p.liked, []);

  p = s.hide('title', 'e:5', ev);
  assert.ok(s.isHidden(p, 'e:9', { ...ev, title: '[TEST] candlelight - example' }), 'every date of a series');
  assert.ok(!s.isHidden(p, 'e:9', { ...ev, venue: 'Somewhere Else' }), 'the same name at another place stays');
  assert.ok(s.isHidden({ ...p, hidden: { ...p.hidden, titles: [s.norm(ev.title)] } }, 'e:9', { ...ev, venue: 'Anywhere' }), 'a bare name, hidden before places counted');
  p = s.hide('venue', 'e:5', { venue: 'Club X' });
  assert.ok(s.isHidden(p, 'e:7', { title: 'Y', venue: 'CLUB X' }));
  p = s.unhide('venues', 'club x');
  assert.ok(!s.isHidden(p, 'e:7', { title: 'Y', venue: 'CLUB X' }));

  p = s.setTypeFix('e:5', 'other');
  assert.equal(p.typeFix['e:5'], 'other');

  const backup = s.exportBackup();
  s.setPrefs({ liked: [], hidden: { events: [], titles: [], venues: [] }, typeFix: {}, likedInfo: {} });
  s.importBackup(backup);
  assert.equal(s.getPrefs().typeFix['e:5'], 'other');
  assert.throws(() => s.importBackup('{"app":"other"}'), /not a Vancouver Events backup/);
});

test('a liked event keeps its like under a new id; never guessed when two fit', async () => {
  const s = await import('../docs/js/store.js');
  s.setPrefs({ liked: [], hidden: { events: [], titles: [], venues: [] }, typeFix: {}, likedInfo: {} });
  const e = { id: 'old1', title: '[TEST] Show', venue: 'The Pearl', date: '2026-12-05', start: '20:00' };
  s.toggleLike('e:old1', e);
  assert.equal(s.relinkLikes([e]), 0, 'same id: nothing to do');
  const now = [{ ...e, id: 'new1' }, { ...e, id: 'new2', date: '2026-12-12' }];
  assert.equal(s.relinkLikes(now), 1);
  assert.deepEqual(s.getPrefs().liked, ['e:new1']);
  // Liked before dates were kept: only when a single event fits.
  const bare = { title: e.title, venue: e.venue, type: '' };
  s.setPrefs({ ...s.getPrefs(), liked: ['e:gone'], likedInfo: { 'e:gone': bare } });
  assert.equal(s.relinkLikes(now), 0);
  assert.equal(s.relinkLikes([now[1]]), 1);
  assert.deepEqual([s.getPrefs().liked, s.getPrefs().likedInfo['e:new2'].date], [['e:new2'], '2026-12-12']);
  s.toggleLike('e:new2', now[1]);
  // An event that has ended stays as it is.
  s.toggleLike('e:new1', now[0]);
  assert.equal(s.relinkLikes([now[1]]), 0);
});
