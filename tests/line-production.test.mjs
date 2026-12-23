import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  upgradeProductionDefaults,
  buildProductionDefaults,
  allocateDailyTarget,
} from '../production-defaults.mjs';
import { lineDailyTarget } from '../public/production-targets.js';

test('legacy line presets migrate from the output station without rewriting mapping defaults', () => {
  const config = {
    lines: ['A', 'B', 'C'],
    rows: [
      { id: 1, line: 'A', station: 'Test', active: true, dailyTarget: 100 },
      { id: 2, line: 'A', station: 'Pack', active: true, dailyTarget: 200 },
      { id: 3, line: 'B', station: 'Pack', active: true, dailyTarget: 300 },
    ],
    monitoring: { outputSources: { A: 2 } },
  };
  const before = structuredClone(config.rows);
  assert.equal(upgradeProductionDefaults(config), true);
  assert.deepEqual(
    Object.fromEntries(config.productionUnits.map((unit) => [unit.line, unit.dailyTarget])),
    { A: 200, B: 300, C: null },
  );
  assert.equal(Object.hasOwn(config, 'lineTargets'), false);
  assert.deepEqual(
    config.rows,
    before.map((row) => ({ ...row, model: 'Default' })),
  );
  config.lineTargetOverrides = { A: 0 };
  assert.equal(upgradeProductionDefaults(config), false);
  assert.equal(lineDailyTarget(config, 'A'), 0);
});

test('one line preset allocates identical station targets and preserves the whole-day total', () => {
  const config = {
    lines: ['A'],
    lineTargets: { A: 1001 },
    personnel: [],
    lineStaffing: {},
    version: 1,
    rows: [
      { id: 1, line: 'A', active: true, dailyTarget: 99 },
      { id: 2, line: 'A', active: true, dailyTarget: 999 },
    ],
    schedules: {
      day: [{ id: 'd', kind: 'production', start: '08:00', end: '08:20' }],
      night: [{ id: 'n', kind: 'production', start: '23:00', end: '00:00' }],
    },
  };
  const day = buildProductionDefaults(config, 'day'),
    night = buildProductionDefaults(config, 'night');
  assert.deepEqual(day[1].slots, day[2].slots);
  assert.deepEqual(night[1].slots, night[2].slots);
  assert.equal(day[1].dailyTarget + night[1].dailyTarget, 1001);
  assert.equal(day[1].slots[0].targetShared, undefined);
  config.lineTargets.A = null;
  assert.equal(buildProductionDefaults(config, 'day')[1].dailyTarget, null);
});

test('daily target allocation covers both shifts, excludes breaks, and preserves every unit', () => {
  const config = {
    schedules: {
      day: [
        { id: 'd1', kind: 'production', start: '08:00', end: '08:20' },
        { id: 'b1', kind: 'break', start: '08:20', end: '09:00' },
        { id: 'd2', kind: 'production', start: '09:00', end: '10:00' },
      ],
      night: [{ id: 'n1', kind: 'production', start: '23:20', end: '00:00' }],
    },
  };
  assert.deepEqual(
    allocateDailyTarget(config, 12).map((slot) => [slot.id, slot.target]),
    [
      ['d1', 2],
      ['d2', 6],
      ['n1', 4],
    ],
  );
  assert.deepEqual(
    allocateDailyTarget(config, 1).map((slot) => slot.target),
    [0, 1, 0],
  );
  for (const target of [0, 1, 2, 7, 101, 99999999]) {
    const slots = allocateDailyTarget(config, target);
    assert.equal(
      slots.reduce((sum, slot) => sum + slot.target, 0),
      target,
    );
    assert.ok(slots.every((slot) => Number.isSafeInteger(slot.target) && slot.target >= 0));
  }
  assert.deepEqual(
    allocateDailyTarget(config, 0).map((slot) => slot.target),
    [0, 0, 0],
  );
  assert.deepEqual(
    allocateDailyTarget(config, null).map((slot) => slot.target),
    [null, null, null],
  );
  const slots = allocateDailyTarget(config, 120);
  assert.equal(
    slots.reduce((sum, slot) => sum + slot.minutes, 0),
    120,
  );
  assert.equal(slots.find((slot) => slot.id === 'd1').target, (120 * 20) / 120);
  assert.equal(
    slots.some((slot) => slot.id === 'b1'),
    false,
  );
  config.rows = [{ id: 3, line: 'CD303', active: true, dailyTarget: 120 }];
  assert.equal(buildProductionDefaults(config, 'day')[3].dailyTarget, 80);
  assert.equal(buildProductionDefaults(config, 'night')[3].dailyTarget, 40);
  config.schedules.night[0].end = '23:40';
  assert.deepEqual(
    allocateDailyTarget(config, 2).map((slot) => slot.target),
    [1, 1, 0],
  );
});

test('retiring old settings preserves existing model profiles and unmodeled staff', () => {
  const sharedStaff = { day: ['worker'], night: [], owners: [] };
  const defaultModel = { line: 'A', model: 'Default', dailyTarget: 0, staffing: sharedStaff };
  const otherModel = {
    line: 'A',
    model: 'Other',
    dailyTarget: 300,
    staffing: { day: [], night: [], owners: [] },
  };
  const config = {
    lines: ['A', 'B'],
    models: ['Default', 'Other'],
    rows: [],
    personnel: [],
    lineTargets: { A: 500, B: null },
    lineStaffing: { B: sharedStaff },
    productionUnits: [defaultModel, otherModel],
  };
  assert.equal(upgradeProductionDefaults(config), true);
  assert.deepEqual(config.productionUnits, [defaultModel, otherModel]);
  assert.deepEqual(config.lineStaffingOverrides, { B: sharedStaff });
  assert.equal(Object.hasOwn(config, 'lineTargets'), false);
  assert.equal(Object.hasOwn(config, 'lineStaffing'), false);
  assert.equal(upgradeProductionDefaults(config), false);
});
