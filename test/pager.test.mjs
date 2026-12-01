// When a swipe turns the page (docs/js/pager.js). The moving parts are
// checked in a browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shouldTurn, slideTime, dragAxis } from '../docs/js/pager.js';

const width = 400;

test('a slow swipe turns past 40% of the width, either way', () => {
  assert.equal(shouldTurn({ dx: -170, velocity: 0, width }), true);
  assert.equal(shouldTurn({ dx: 170, velocity: 0, width }), true);
  assert.equal(shouldTurn({ dx: -150, velocity: -0.1, width }), false);
});

test('a flick turns early; flicking back cancels', () => {
  assert.equal(shouldTurn({ dx: -60, velocity: -0.8, width }), true);
  assert.equal(shouldTurn({ dx: -10, velocity: -0.8, width }), false, 'a tap that slipped');
  assert.equal(shouldTurn({ dx: -300, velocity: 0.8, width }), false);
});

test('scrolling up and down is not a swipe', () => {
  assert.equal(dragAxis(3, 4), null);
  assert.equal(dragAxis(20, 5), 'x');
  assert.equal(dragAxis(20, 20), 'y');
  assert.equal(dragAxis(2, -30), 'y');
});

test('the rest of the slide is quicker when there is less to go', () => {
  assert.equal(slideTime(400, width), 300);
  assert.ok(slideTime(100, width) < slideTime(300, width));
  assert.equal(slideTime(5, width), 120);
});
