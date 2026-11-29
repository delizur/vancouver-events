// Type corrections from the app (lib/corrections.mjs). Invented test data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateCorrection, addCorrection, applyCorrections } from '../lib/corrections.mjs';
import { parseIssueBody } from '../scripts/add-correction.mjs';
import { TYPES } from '../lib/classify.mjs';

const ids = TYPES.map((t) => t.id);

test('a fix sent as an issue is read and checked', () => {
  const body = 'Sent from the app.\n\n```json\n{"title":"[TEST] Marking Party","url":"https://x.test/1","type":"other","was":"rave"}\n```\n';
  const { correction } = validateCorrection(parseIssueBody(body), ids);
  assert.deepEqual([correction.title, correction.url, correction.type], ['[TEST] Marking Party', 'https://x.test/1', 'other']);
  assert.match(validateCorrection({ title: 'x', type: 'nonsense' }, ids).error, /Unknown type/);
  assert.match(validateCorrection({ type: 'other' }, ids).error, /name or link/);
  assert.equal(validateCorrection({ title: 'x', url: 'javascript:alert(1)', type: 'other' }, ids).correction.url, null);
  assert.equal(parseIssueBody('no json here'), null);
});

test('fixes apply by link or by name (every date of a series), newest wins', () => {
  let file = addCorrection({ corrections: [] }, { title: '[TEST] Marking Party', url: null, type: 'arts' });
  file = addCorrection(file, { title: '[TEST] marking party 2026', url: null, type: 'other' });
  assert.equal(file.corrections.length, 1);
  file = addCorrection(file, { title: 'Something', url: 'https://x.test/9', type: 'concert' });
  const evs = [
    { title: '[TEST] Marking Party', type: 'rave', sources: [{ url: 'https://x.test/1' }] },
    { title: '[TEST] MARKING PARTY', type: 'rave', sources: [{ url: 'https://x.test/2' }] },
    { title: 'Renamed listing', type: 'stage', sources: [{ url: 'https://x.test/9' }] },
    { title: 'Unrelated', type: 'rave', sources: [] },
  ];
  assert.equal(applyCorrections(evs, file), 3);
  assert.deepEqual(evs.map((e) => e.type), ['other', 'other', 'concert', 'rave']);
  assert.equal(evs[0].typeCorrected, true);
  assert.equal(evs[3].typeCorrected, undefined);
});
