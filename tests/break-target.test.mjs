import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSchedules } from '../schedule-config.mjs';
import {
  clockHourTargetPlan,
  allocateDailyTarget,
  plannedProduction,
} from '../public/production-targets.js';
import { buildProductionDefaults } from '../production-defaults.mjs';
import {
  productionWindows,
  buildLineMonitor,
  productiveSeconds,
  defaultMonitoring,
} from '../public/monitor.js';
import { schedulePreview, scheduleIssues } from '../public/schedule-preview.js';
import { translate } from '../public/i18n.js';
import { mesClockSchedules } from '../public/production-schedules.js';

function fixture() {
  return {
    version: 1,
    lines: ['A'],
    models: ['M1', 'M2'],
    productionUnits: ['M1', 'M2'].map((model) => ({ line: 'A', model, dailyTarget: null })),
    lineTargetOverrides: { A: 400 },
    rows: ['M1', 'M2'].map((model, index) => ({
      id: index + 1,
      line: 'A',
      model,
      station: 'Pack',
      active: true,
    })),
    schedules: {
      day: [
        { id: 'p1', kind: 'production', start: '08:00', end: '09:00' },
        { id: 'b1', kind: 'break', start: '09:00', end: '10:00' },
        { id: 'b2', kind: 'break', start: '10:00', end: '10:15' },
        { id: 'p2', kind: 'production', start: '10:15', end: '11:00' },
      ],
      night: [
        { id: 'bn', kind: 'break', start: '23:30', end: '00:30' },
        { id: 'pn', kind: 'production', start: '00:30', end: '01:30' },
      ],
    },
  };
}

test('legacy breaks stay excluded while explicit target choices validate and preserve slot IDs', () => {
  const config = fixture();
  const fail = (status, code) => {
    throw Object.assign(new Error(code), { status });
  };
  const original = structuredClone(config.schedules);
  assert.deepEqual(normalizeSchedules(config.schedules, original, fail), original);
  for (const value of [true, false]) {
    config.schedules.day[1].includeTarget = value;
    const normalized = normalizeSchedules(config.schedules, original, fail);
    assert.equal(normalized.day[1].includeTarget, value);
    assert.equal(normalized.day[1].id, 'b1');
    assert.deepEqual(scheduleIssues(normalized), []);
  }
  for (const value of [null, 0, 1, 'true', 'false', {}]) {
    config.schedules.day[1].includeTarget = value;
    assert.throws(() => normalizeSchedules(config.schedules, original, fail), /errSchedule/);
    assert.ok(scheduleIssues(config.schedules).length);
  }
});

test('full, partial-hour and overnight breaks allocate only their opted-in minutes with exact daily totals', () => {
  const config = fixture();
  const all = () => [...config.schedules.day, ...config.schedules.night];
  let plan = clockHourTargetPlan(all(), 400);
  assert.equal(plan[9].target, 0);
  assert.equal(plan[23].target, 0);
  assert.equal(plan[10].minutes, 45);
  assert.equal(plan[0].minutes, 30);
  assert.equal(
    plan.reduce((sum, hour) => sum + hour.target, 0),
    400,
  );
  for (const slot of all().filter((slot) => slot.kind === 'break')) slot.includeTarget = true;
  plan = clockHourTargetPlan(all(), 400);
  assert.equal(plan[8].target, 80);
  assert.equal(plan[9].target, 80);
  assert.equal(plan[10].target, 80);
  assert.equal(plan[23].target, 40);
  assert.equal(plan[0].target, 80);
  assert.equal(plan[9].minutes, 0, 'Target opt-in does not create productive time');
  assert.equal(
    plan.reduce((sum, hour) => sum + hour.target, 0),
    400,
  );
  for (const target of [0, 1, 7, 400, 99999999]) {
    assert.equal(
      clockHourTargetPlan(all(), target).reduce((sum, hour) => sum + hour.target, 0),
      target,
    );
    assert.equal(
      allocateDailyTarget(config, target, 'A').reduce((sum, slot) => sum + slot.target, 0),
      target,
    );
  }
});

test('each model gets the full manual goal and break targets without changing its productive hours', () => {
  const config = fixture();
  const originalHours = plannedProduction(config, 400, 'A').hours;
  config.schedules.day[1].includeTarget = true;
  const defaults = ['day', 'night'].map((shift) => buildProductionDefaults(config, shift));
  for (const row of config.rows) {
    assert.equal(defaults[0][row.id].dailyTarget + defaults[1][row.id].dailyTarget, 400);
    const pause = defaults[0][row.id].slots.find((slot) => slot.id === 'b1');
    assert.ok(pause.target > 0);
    assert.equal(pause.kind, 'break');
    assert.equal(pause.includeTarget, true);
  }
  assert.equal(plannedProduction(config, 400, 'A').hours, originalHours);
  assert.equal(
    plannedProduction(config, 400, 'A', 'day').target +
      plannedProduction(config, 400, 'A', 'night').target,
    400,
  );
});

test('included break targets remain visible while idle time and break state remain excluded', () => {
  const config = fixture();
  const now = Date.parse('2026-12-03T09:30:00+07:00');
  const before = productionWindows(config, '2026-12-03', 'day');
  config.schedules.day[1].includeTarget = true;
  config.monitoring = defaultMonitoring(config);
  config.monitoring.rules = [];
  const after = productionWindows(config, '2026-12-03', 'day');
  assert.deepEqual(after, before);
  assert.equal(productiveSeconds(after, Date.parse('2026-12-03T09:00:00+07:00'), now), 0);
  const records = Object.values(buildProductionDefaults(config, 'day'));
  const cards = buildLineMonitor(config, records, '2026-12-03', 'day', {}, now);
  for (const card of cards) {
    assert.equal(card.periodState, 'breakMonitoring');
    assert.equal(card.active, false);
    assert.ok(card.series.find((slot) => slot.id === 'b1').target > 0);
    assert.equal(
      card.target,
      records.find((record) => record.rowId === card.source).dailyTarget,
    );
  }
});

test('localized schedule previews show numeric zero for excluded breaks and targets for included breaks', () => {
  const config = fixture();
  for (const language of ['zh', 'en', 'th']) {
    const render = () =>
      schedulePreview(config, config.schedules, 'A', {
        t: (key) => translate(language, key),
        esc: String,
      });
    assert.match(render(), /09:00–10:00<\/td><td>[^<]+<\/td><td>0<\/td>/);
    config.schedules.day[1].includeTarget = true;
    assert.match(render(), /09:00–10:00<\/td><td>[^<]+<\/td><td>[1-9]\d*<\/td>/);
    config.schedules.day[1].includeTarget = false;
    assert.notEqual(translate(language, 'breakIncludeTarget'), 'breakIncludeTarget');
  }
});

test('MES idle duration excludes actual breaks even when their clock-hour target is enabled', () => {
  for (const includeTarget of [false, true]) {
    const original = fixture();
    original.schedules.day[1].includeTarget = includeTarget;
    const config = {
      ...original,
      mesReporting: true,
      schedules: mesClockSchedules(original, 'A'),
      mesTargetSchedules: {
        A: ['day', 'night'].flatMap((shift) =>
          original.schedules[shift].map((slot) => ({ ...slot, shift })),
        ),
      },
    };
    config.monitoring = defaultMonitoring(config);
    const now = Date.parse('2026-12-03T09:30:00+07:00');
    const records = Object.values(buildProductionDefaults(config, 'day')).map((record) => ({
      ...record,
      rowSnapshot: config.rows.find((row) => row.id === record.rowId),
      slots: record.slots.map((slot) => ({ ...slot, actual: slot.start === '08:00' ? 10 : 0 })),
      updatedAt: new Date(now).toISOString(),
    }));
    const activity = Object.fromEntries(
      config.rows.map((row) => [
        row.id,
        {
          observationStartedAt: '2026-12-03T02:00:00Z',
          observedAt: new Date(now).toISOString(),
          comparedAt: new Date(now).toISOString(),
          expiresAt: new Date(now + 600000).toISOString(),
        },
      ]),
    );
    const cards = buildLineMonitor(config, records, '2026-12-03', 'day', activity, now);
    assert.ok(cards.every((card) => card.idleSeconds === 0));
    assert.ok(
      cards.every((card) => card.series.find((slot) => slot.start === '09:00').actual === 0),
    );
  }
});
