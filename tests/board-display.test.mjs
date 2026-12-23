import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardDisplayDefaults, boardDisplayPreferences } from '../public/board-display.js';

test('fullscreen display defaults show interface sections and leave optional charts off', () => {
  assert.deepEqual(boardDisplayPreferences(), {
    header: true,
    filters: true,
    group: true,
    countdown: true,
    trend: false,
    share: false,
    rotation: 0,
  });
});
test('saved false is preserved; legacy chart choices migrate without overriding new choices', () => {
  assert.equal(
    boardDisplayPreferences({ group: false, trend: false, share: true }).group,
    false,
  );
  assert.equal(boardDisplayPreferences({ trend: false }).trend, false);
  assert.equal(boardDisplayPreferences({ share: true }).share, true);
});
test('invalid values and unknown keys cannot hide controls or become DOM preferences', () => {
  const value = boardDisplayPreferences({
    header: 'false',
    filters: 0,
    alerts: null,
    unknown: false,
  });
  assert.deepEqual(value, boardDisplayDefaults);
  assert.equal(Object.hasOwn(value, 'unknown'), false);
});
test('restoring defaults returns an independent copy', () => {
  const preferences = boardDisplayPreferences();
  preferences.header = false;
  assert.equal(boardDisplayPreferences().header, true);
});

test('countdown preference defaults on and preserves an explicit saved false', () => {
  assert.equal(boardDisplayPreferences().countdown, true);
  assert.equal(boardDisplayPreferences({ countdown: false }).countdown, false);
});

test('rotation is explicit, validated and never inherited from the retired portrait layout', () => {
  assert.equal(boardDisplayPreferences({ rotation: 90 }).rotation, 90);
  assert.equal(boardDisplayPreferences(null).rotation, 0);
  assert.equal(boardDisplayPreferences({ orientation: 'portrait', group: false }).rotation, 0);
  assert.equal(boardDisplayPreferences({ orientation: 'portrait', group: false }).group, false);
  assert.equal(
    Object.hasOwn(boardDisplayPreferences({ orientation: 'portrait' }), 'orientation'),
    false,
  );
  for (const rotation of ['90', true, 180, -90, null])
    assert.equal(boardDisplayPreferences({ rotation }).rotation, 0);
});
