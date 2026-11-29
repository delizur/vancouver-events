import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify } from '../lib/classify.mjs';

const t = (title, hints = [], description = null) => classify({ title, _hints: hints, description });

test('club nights and raves', () => {
  assert.equal(t('Fortune Sound Club presents: Deep House Sundays'), 'rave');
  assert.equal(t('Bass Coast Warehouse Rave'), 'rave');
  assert.equal(t('Drum & Bass Night w/ Example DJ'), 'rave');
  assert.equal(t('Example Artist', ['segment:music', 'genre:dance/electronic']), 'rave');
});

test('concerts', () => {
  assert.equal(t('Example Band - Live in Concert'), 'concert');
  assert.equal(t('VSO: Holiday Symphony'), 'concert');
  assert.equal(t('Example Singer', ['segment:music', 'genre:rock']), 'concert');
});

test('markets and craft fairs', () => {
  assert.equal(t('Vancouver Christmas Market 2026', ['fairs_and_festivals', 'seasonal_and_holiday']), 'market');
  assert.equal(t('Example Craft Fair', ['Community']), 'market');
  assert.equal(t('Eastside Flea'), 'market');
});

test('arts workshops and art crawls', () => {
  assert.equal(t('Eastside Culture Crawl'), 'arts');
  assert.equal(t('Pottery Wheel Workshop for Beginners'), 'arts');
  assert.equal(t('Weekly Life Drawing', ['Workshop', 'class']), 'arts');
});

test('suggested extra types', () => {
  assert.equal(t('VanDusen Festival of Lights', ['fairs_and_festivals']), 'festival');
  assert.equal(t('Stand-Up Comedy Showcase'), 'stage');
  assert.equal(t('Canucks vs. Oilers'), 'sports');
  assert.equal(t('Something', ['segment:sports']), 'sports');
});

test('look-alike words do not mislead', () => {
  assert.notEqual(t('Open House at Example Community Centre'), 'rave');
  assert.notEqual(t('Walking Tour of Gastown'), 'concert');
  assert.notEqual(t('Martial Arts Demo'), 'arts');
  assert.equal(t('Neighbourhood Meeting'), 'other');
});
