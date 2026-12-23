import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeConfigurationChanges } from '../public/catalog-settings.js';

const fixture = () => ({
  version: 10,
  rows: [{ id: 1, line: 'A', station: 'Test', job: null }],
  stations: ['Test'],
  lineTargetOverrides: { A: 100, B: 200 },
  mes: {
    lines: [{ id: 'a', name: 'A', groups: [{ id: 'test', name: 'Test', active: true }] }],
  },
  productionUnits: [{ line: 'A', model: 'M1', dailyTarget: null }],
});

test('MES discovery during editing preserves new identities and the edited target', () => {
  const baseline = fixture(),
    draft = fixture(),
    current = fixture();
  draft.lineTargetOverrides.A = 125;
  current.version++;
  current.stations.push('Pack');
  current.mes.lines[0].groups.push({ id: 'pack', name: 'Pack', active: true });
  current.rows.push({ id: 2, line: 'A', station: 'Pack', job: null });
  current.productionUnits.push({ line: 'A', model: 'M2', dailyTarget: null });
  const untouched = structuredClone({ baseline, draft, current });
  const merged = mergeConfigurationChanges(baseline, draft, current);
  assert.deepEqual(merged, { ...current, lineTargetOverrides: { A: 125, B: 200 } });
  assert.deepEqual({ baseline, draft, current }, untouched);
});

test('different fields on the same line and unrelated user edits can merge', () => {
  const baseline = fixture(),
    draft = fixture(),
    current = fixture();
  draft.mes.lines[0].groups[0].job = 'QA';
  draft.rows[0].job = 'QA';
  draft.lineStaffingOverrides = { A: { day: ['one'], night: [], owners: [] } };
  current.mes.lines[0].groups[0].active = false;
  current.lineTargetOverrides.B = 250;
  current.lineStaffingOverrides = { B: { day: ['two'], night: [], owners: [] } };
  const merged = mergeConfigurationChanges(baseline, draft, current);
  assert.deepEqual(merged.mes.lines[0].groups[0], {
    id: 'test',
    name: 'Test',
    active: false,
    job: 'QA',
  });
  assert.equal(merged.lineTargetOverrides.B, 250);
  assert.deepEqual(Object.keys(merged.lineStaffingOverrides).sort(), ['A', 'B']);
});

test('overlapping edits, edit against deletion and maintenance resets retain conflict protection', () => {
  for (const mutation of [
    (current) => {
      current.lineTargetOverrides.A = 150;
    },
    (current) => {
      delete current.lineTargetOverrides.A;
    },
    (current) => {
      current.staffingResetVersion = 11;
    },
  ]) {
    const baseline = fixture(),
      draft = fixture(),
      current = fixture();
    draft.lineTargetOverrides.A = 125;
    current.version++;
    mutation(current);
    const before = structuredClone(draft);
    assert.throws(() => mergeConfigurationChanges(baseline, draft, current), {
      code: 'errConfigConflict',
    });
    assert.deepEqual(draft, before);
  }
});

test('deleting or editing a group cannot overwrite a concurrent change to it', () => {
  const baseline = fixture(),
    draft = fixture(),
    current = fixture();
  draft.mes.lines[0].groups = [];
  current.mes.lines[0].groups[0].job = 'QA';
  assert.throws(() => mergeConfigurationChanges(baseline, draft, current), {
    code: 'errConfigConflict',
  });
  const alternate = fixture();
  alternate.mes.lines[0].groups = [];
  assert.throws(() => mergeConfigurationChanges(baseline, current, alternate), {
    code: 'errConfigConflict',
  });
});

test('station reordering keeps concurrently discovered stations and rejects competing reorders', () => {
  const baseline = fixture();
  baseline.stations = ['Test', 'Pack', 'Inspect'];
  const draft = structuredClone(baseline),
    current = structuredClone(baseline);
  draft.stations = ['Pack', 'Test', 'Inspect'];
  current.stations.push('New');
  assert.deepEqual(mergeConfigurationChanges(baseline, draft, current).stations, [
    'Pack',
    'Test',
    'Inspect',
    'New',
  ]);
  current.stations = ['Inspect', 'Test', 'Pack'];
  assert.throws(() => mergeConfigurationChanges(baseline, draft, current), {
    code: 'errConfigConflict',
  });
});
