import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hourlyTargets, hourlyMesReport, mesModelName } from '../mes-hourly.mjs';
import { scheduleFor, clockHourShift, productionDate } from '../public/production-schedules.js';
import { productionWindows, buildLineMonitor } from '../public/monitor.js';
import { allocateDailyTarget } from '../public/production-targets.js';
import { normalizeMesConfig, mesLineQueryName } from '../public/mes-config.js';
import { randomUUID } from 'node:crypto';
import { TestDatabase, postgresTestEnv } from './test-database.mjs';
import { initializeDatabase } from '../database.mjs';
import { createMesSync } from '../mes-sync.mjs';
import { groupRecordResponse } from './group-record-mock.mjs';

const schedule = [
  { id: 'a', kind: 'production', start: '07:40', end: '08:00' },
  { id: 'b', kind: 'break', start: '10:00', end: '10:10' },
  { id: 'c', kind: 'production', start: '10:10', end: '11:00' },
  { id: 'n', kind: 'production', start: '23:30', end: '00:30' },
];
test('master lines and the 1F group remain visible without API identities or station configuration', () => {
  const { config } = fixture();
  config.lines.push('CDS3-01', 'CDS3-02');
  config.monitoring.groups = [{ id: 'first-floor', name: '1F', lines: ['CDS3-01', 'CDS3-02'] }];
  config.mes = normalizeMesConfig(config.mes, config);
  config.productionUnits = [];
  config.rows = [];
  config.mes.lines.find((line) => line.name === 'CDS3-02').enabled = false;
  const before = structuredClone(config);
  const db = { prepare: () => ({ all: () => [] }) };
  const report = hourlyMesReport(
    db,
    config,
    '2026-11-25',
    'day',
    Date.parse('2026-11-25T10:26:00+07:00'),
  );
  assert.deepEqual(config, before);
  assert.deepEqual(report.reportConfig.lines, config.lines);
  assert.equal(report.reportConfig.monitoring.groups[0].name, '1F');
  assert.deepEqual(report.reportConfig.monitoring.groups[0].lines, ['CDS3-01', 'CDS3-02']);
  assert.deepEqual(report.reportConfig.productionUnits, []);
  assert.deepEqual(report.records, []);
  const cards = buildLineMonitor(
    report.reportConfig,
    [],
    '2026-11-25',
    'day',
    {},
    Date.parse('2026-11-25T10:26:00+07:00'),
  );
  assert.equal(cards.length, config.lines.length);
  const missing = cards.find((line) => line.line === 'CDS3-01');
  assert.equal(missing.model, null);
  assert.equal(missing.lineOnly, true);
  assert.equal(missing.actual, null);
  assert.ok(missing.availability.includes('lineNotConfigured'));
  assert.ok(missing.availability.includes('lineNoApiData'));
  assert.ok(
    cards.find((line) => line.line === 'CDS3-02').availability.includes('lineDisabled'),
  );
});

test('API failures and stale sources remain explicit when lines have no current production rows', () => {
  const { config } = fixture();
  config.lines.push('Empty');
  config.mes = normalizeMesConfig(config.mes, config);
  const jobs = config.mes.lines.map((line, index) => ({
    identity: line.id,
    kind: 'station',
    request: { lineId: line.id },
    status: index ? 'success' : 'error',
    last_success_at: '2026-11-24T00:00:00Z',
  }));
  const db = { prepare: (sql) => ({ all: () => (sql.includes('mes_sync_jobs') ? jobs : []) }) };
  const report = hourlyMesReport(
    db,
    config,
    '2026-11-25',
    'day',
    Date.parse('2026-11-25T10:26:00+07:00'),
  );
  assert.ok(report.reportConfig.lineAvailability.A.includes('lineApiFailed'));
  assert.ok(report.reportConfig.lineAvailability.Empty.includes('lineApiStale'));
});

test('a saved legacy output source remains visible without current snapshots or on API failure', () => {
  const { config } = fixture();
  config.mes.enabled = true;
  const line = config.mes.lines[0];
  delete line.outputGroupId;
  line.stationCollectionMode = 'output';
  line.groups.push({ id: 'not-selected', name: 'Test', enabled: true, active: true });
  config.rows[0].station = 'PACKING CDBU';
  config.monitoring.outputSources = { A: config.rows[0].id };
  const now = Date.parse('2026-11-25T10:26:00+07:00');
  const jobs = [
    { kind: 'station', identity: 'packing', request: { lineId: line.id }, status: 'error' },
  ];
  const db = { prepare: (sql) => ({ all: () => (sql.includes('mes_sync_jobs') ? jobs : []) }) };
  const before = structuredClone(config);
  const card = () => {
    const report = hourlyMesReport(db, config, '2026-11-25', 'day', now);
    return buildLineMonitor(
      report.reportConfig,
      report.records,
      '2026-11-25',
      'day',
      report.activity,
      now,
    ).find((item) => item.line === 'A');
  };
  let result = card();
  assert.equal(result.sourceLabel, 'PACKING CDBU');
  assert.equal(result.sourceConfigured, true);
  assert.equal(result.actual, null, 'A failed request must not fabricate zero production');
  assert.equal(result.blink, false);
  assert.ok(result.availability.includes('lineApiFailed'));
  assert.deepEqual(config, before, 'Reporting must not rewrite the saved source');
  line.outputGroupIds = [];
  result = card();
  assert.equal(result.sourceLabel, null, 'An explicitly cleared source stays unconfigured');
  assert.equal(result.sourceConfigured, false);
  delete line.outputGroupIds;
  line.groups[0].active = false;
  result = card();
  assert.equal(
    result.sourceLabel,
    null,
    'Inactive and unselected stations cannot become sources',
  );
  assert.equal(result.sourceConfigured, false);
});
test('configured MES spellings replace stale compact defaults without replacing explicit aliases', () => {
  assert.equal(mesLineQueryName('CD3-03', 'CD303'), 'CD3-03');
  assert.equal(mesLineQueryName('CDS3-01', 'CDS301'), 'CDS3-01');
  assert.equal(mesLineQueryName('CDS-305', 'CDS305'), 'CDS-305');
  assert.equal(mesLineQueryName('Display line', 'CD3-04'), 'CD3-04');
  assert.equal(mesLineQueryName('CDS-305', 'CDS3-05'), 'CDS3-05');
  const names = [
    'CD3-03',
    'CD3-04',
    'CD3-05',
    'CD3-06',
    'CD3-07',
    'CDS3-01',
    'CDS3-02',
    'CDS3-03',
    'CDS3-04',
    'CDS-305',
    'CDS3-06',
    'CDS3-07',
    'CD3-08',
  ];
  const mes = normalizeMesConfig(
    {
      lines: names.map((name, index) => ({
        name,
        id: 'line-' + index,
        mesName: name.replaceAll('-', ''),
      })),
    },
    { lines: names, rows: [] },
  );
  assert.equal(mes.lines.length, 13);
  assert.ok(mes.lines.every((line) => line.enabled && line.name === line.mesName));
});

test('hourly midnight scope uses the Thai calendar date and never selects yesterday production day', () => {
  const { config } = fixture();
  const now = Date.parse('2026-11-26T00:15:00+07:00');
  assert.equal(productionDate(now), '2026-11-26');
  assert.equal(clockHourShift(config, now), 'night');
  assert.equal(clockHourShift(config, Date.parse('2026-11-26T08:15:00+07:00')), 'day');
});

test('catalog ECD descriptions resolve to complete MES codes across lines, never a partial SKU', () => {
  assert.equal(mesModelName('ECD17020037-HPRV2-12KW'), 'ECD17020037');
  assert.equal(mesModelName('ECD16010094-ORV3-PSU-3KW-AutoLine'), 'ECD16010094');
  assert.equal(mesModelName('ECD90000051'), 'ECD90000051');
  assert.equal(mesModelName('N/A'), 'N/A');
  assert.notEqual(mesModelName('ECD17020037-HPRV2-12KW'), 'ECD1702003');
});

test('missing GROUPRECORD data keeps the configured line visible without inventing a model', () => {
  const { config } = fixture();
  const report = hourlyMesReport(
    { prepare: () => ({ all: () => [] }) },
    config,
    '2026-11-25',
    'day',
    Date.parse('2026-11-25T10:26:00+07:00'),
  );
  assert.deepEqual(report.reportConfig.lines, config.lines);
  assert.deepEqual(report.records, []);
  const cards = buildLineMonitor(
    report.reportConfig,
    [],
    '2026-11-25',
    'day',
    {},
    Date.parse('2026-11-25T10:26:00+07:00'),
  );
  assert.equal(cards.find((card) => card.line === 'A').lineOnly, true);
  assert.equal(cards.find((card) => card.line === 'A').actual, null);
});

test('hourly reporting shows every matching configured line rather than only the original alias', () => {
  const { config, source } = fixture();
  const names = ['CD3-03', 'CD3-04', 'CDS-305'];
  const models = ['ECD17020037-HPRV2-12KW', 'ECD16010094-ORV3-PSU-3KW', 'ECD90000051'];
  config.lines = names;
  config.productionUnits = names.map((line, index) => ({
    line,
    model: models[index],
    dailyTarget: 130,
  }));
  config.mes = normalizeMesConfig({ hourly: true, apiGroups: true }, config);
  const snapshots = config.mes.lines.map((line, index) => {
    line.groups = [
      {
        id: 'group-' + index,
        name: 'PACKING CDBU',
        mesName: 'PACKING CDBU',
        enabled: true,
        active: true,
        discovered: true,
      },
    ];
    return {
      ...source,
      identity: 'group-' + index,
      request: { ...source.request, lineId: line.id, lineName: line.name },
      normalized: {
        ...source.normalized,
        modelAliases: {},
        sections: source.normalized.sections.map((item) => ({
          ...item,
          model: mesModelName(models[index]),
        })),
      },
    };
  });
  const db = { prepare: () => ({ all: () => snapshots }) };
  const report = hourlyMesReport(
    db,
    config,
    '2026-11-25',
    'day',
    Date.parse('2026-11-26T01:00:00+07:00'),
  );
  assert.deepEqual(report.reportConfig.lines, names);
  assert.equal(report.records.length, 3);
});
test('clock-hour targets count productive minutes, exclude breaks and preserve integer totals', () => {
  const targets = hourlyTargets(schedule, 130);
  assert.equal(targets[7], 20);
  assert.equal(targets[10], 50);
  assert.equal(targets[0], 30);
  assert.equal(targets[23], 30);
  assert.equal(targets[8], 0);
  for (const target of [0, 1, 2, 1799, 1800])
    assert.equal(
      hourlyTargets(schedule, target).reduce((sum, value) => sum + value, 0),
      target,
    );
  assert.ok(hourlyTargets(schedule, null).every((value) => value === null));
});

function fixture() {
  const config = {
    version: 1,
    lines: ['A', 'Unknown line'],
    models: ['MODEL-A-description'],
    rows: [{ id: 1, line: 'A', model: 'MODEL-A-description', station: 'HI', active: true }],
    productionUnits: [
      {
        line: 'A',
        model: 'MODEL-A-description',
        dailyTarget: 130,
        staffing: { day: [], night: [], owners: [] },
      },
    ],
    schedules: { day: schedule.slice(0, 3), night: schedule.slice(3) },
    monitoring: { groups: [], rules: [] },
  };
  config.mes = normalizeMesConfig(null, config);
  config.mes.lines[0].groupsConfigured = true;
  config.mes.hourly = true;
  const line = config.mes.lines[0];
  line.mesName = 'CD3-04';
  line.groups = [
    {
      id: 'packing',
      name: 'PACKING CDBU',
      mesName: 'PACKING CDBU',
      enabled: true,
      active: true,
      discovered: true,
    },
  ];
  line.outputGroupId = 'packing';
  config.mes.lines[1].enabled = false;
  const section = (from, to, qty) => ({
    start: `2026-11-25T${from}:00+07:00`,
    end: `2026-11-25T${to}:00+07:00`,
    timestamp: `2026-11-25T${from}:00+07:00`,
    quantity: qty,
    model: 'MODEL-A',
    mo: 'MO-1',
  });
  const source = {
    identity: 'packing',
    synced_at: '2026-11-26T00:00:00+07:00',
    request: {
      factory: 'DET_HP',
      lineId: line.id,
      lineName: line.mesName,
      groupName: 'PACKING CDBU',
    },
    normalized: {
      mode: 'section-quantity',
      modelAliases: { 'MODEL-A-description': 'MODEL-A' },
      sections: [
        section('10:00', '10:30', 4),
        section('10:30', '11:00', 6),
        section('00:00', '00:30', 3),
      ],
    },
  };
  const db = { prepare: () => ({ all: () => [source] }) };
  return { config, db, source };
}

test('native model suffixes stay distinct from legacy display descriptions', () => {
  const { config, source, db } = fixture();
  config.productionUnits = ['ECD18010040', 'ECD18010040-B'].map((model) => ({
    line: 'A',
    model,
    dailyTarget: null,
  }));
  source.normalized.modelAliases = {};
  source.normalized.sections = [
    { ...source.normalized.sections[0], model: 'ECD18010040', quantity: 3 },
    { ...source.normalized.sections[1], model: 'ECD18010040-B', quantity: 5 },
  ];
  const report = hourlyMesReport(
    db,
    config,
    '2026-11-25',
    'day',
    Date.parse('2026-11-26T01:00:00+07:00'),
  );
  assert.deepEqual(
    report.records.map((record) => [
      record.rowSnapshot.model,
      record.slots.reduce((sum, slot) => sum + (slot.actual ?? 0), 0),
    ]),
    [
      ['ECD18010040', 3],
      ['ECD18010040-B', 5],
    ],
  );
});

test('every GROUP_NAME station is reported while monitor totals add the selected output stations', () => {
  const { config, source } = fixture();
  const line = config.mes.lines[0];
  line.stationCollectionMode = 'output';
  line.outputGroupIds = ['packing'];
  line.groups.push({
    id: 'test',
    name: 'TEST',
    mesName: 'TEST',
    discovered: true,
    enabled: true,
    active: true,
  });
  const other = structuredClone(source);
  other.identity = 'test';
  other.request.groupName = 'TEST';
  other.normalized.sections.forEach((item) => {
    item.quantity = 999;
  });
  const db = {
    prepare: (sql) => ({
      all: () =>
        sql.includes('mes_sync_jobs')
          ? [{ kind: 'station', identity: line.id, request: other.request, status: 'success' }]
          : [source, other],
    }),
  };
  const now = Date.parse('2026-11-26T01:00:00+07:00');
  const card = (report) =>
    buildLineMonitor(
      report.reportConfig,
      report.records,
      '2026-11-25',
      'day',
      report.activity,
      now,
    ).find((item) => item.line === 'A');
  const report = hourlyMesReport(db, config, '2026-11-25', 'day', now);
  assert.deepEqual(report.reportConfig.stations.sort(), ['PACKING CDBU', 'TEST']);
  const hour = (station) =>
    report.records
      .find((record) => record.rowSnapshot.station === station)
      .slots.find((slot) => slot.hour === 10).actual;
  assert.equal(hour('PACKING CDBU'), 10);
  assert.ok(hour('TEST') >= 999, 'Other stations keep their own quantities');
  const packing = card(report).actual;
  assert.ok(packing > 0);
  line.outputGroupIds = ['packing', 'test'];
  const both = hourlyMesReport(db, config, '2026-11-25', 'day', now);
  const testTotal = both.records
    .find((record) => record.rowSnapshot.station === 'TEST')
    .slots.reduce((sum, slot) => sum + (slot.actual ?? 0), 0);
  assert.equal(card(both).actual, packing + testTotal, 'Output stations are added up');
  line.outputGroupIds = [];
  const empty = hourlyMesReport(db, config, '2026-11-25', 'day', now);
  assert.ok(empty.reportConfig.lineAvailability.A.includes('lineOutputNotConfigured'));
  assert.equal(card(empty).sourceConfigured, false);
  assert.equal(card(empty).actual, null);
});
test('legacy API target flags cannot suppress saved manual targets', () => {
  const { config, db } = fixture();
  config.mesTargetSources = { A: 'api' };
  const report = hourlyMesReport(
    db,
    config,
    '2026-11-25',
    'day',
    Date.parse('2026-11-26T10:00:00+07:00'),
  );
  assert.ok(report.records.length);
  assert.ok(report.records.every((record) => record.sourceDailyTarget === 130));
  assert.ok(report.records.some((record) => record.slots.some((slot) => slot.target > 0)));
  assert.equal(config.productionUnits[0].dailyTarget, 130);
});

test("models discovered after midnight inherit the captured line target without borrowing today's target", () => {
  const { config, source, db } = fixture();
  config.lineTargetOverrides = { A: 900 };
  source.normalized.context = {
    schedule,
    productionUnits: [{ line: 'A', model: 'MODEL-A-description', dailyTarget: 400 }],
  };
  source.normalized.sections.push({
    ...source.normalized.sections[1],
    model: 'NEW-MODEL',
    quantity: 2,
  });
  const before = structuredClone({ config, source });
  const report = hourlyMesReport(
    db,
    config,
    '2026-11-25',
    'day',
    Date.parse('2026-11-26T10:00:00+07:00'),
  );
  assert.equal(report.records.length, 2);
  assert.deepEqual(
    report.records.map((record) => record.sourceDailyTarget),
    [400, 400],
  );
  assert.deepEqual(
    report.records[0].slots.map((slot) => slot.target),
    report.records[1].slots.map((slot) => slot.target),
  );
  assert.equal(report.records[0].slots.find((slot) => slot.hour === 10).actual, 10);
  assert.equal(report.records[1].slots.find((slot) => slot.hour === 10).actual, 2);
  assert.deepEqual(
    { config, source },
    before,
    'Read projection must not rewrite settings or historical snapshots',
  );
});

test('captured line targets preserve zero, explicit clears, conflicting legacy plans and unknown history', () => {
  const { config, source, db } = fixture();
  config.lineTargetOverrides = { A: 900 };
  source.normalized.sections.push({ ...source.normalized.sections[1], model: 'NEW-MODEL' });
  const context = (source.normalized.context = {
    schedule,
    productionUnits: [{ line: 'A', model: 'MODEL-A-description', dailyTarget: 400 }],
  });
  const report = () =>
    hourlyMesReport(db, config, '2026-11-25', 'day', Date.parse('2026-11-26T10:00:00+07:00'));
  for (const dailyTarget of [null, 200]) {
    context.productionUnits.push({ line: 'A', model: 'OTHER', dailyTarget });
    assert.equal(
      report().records.find((record) => record.rowSnapshot.model === 'NEW-MODEL')
        .sourceDailyTarget,
      null,
    );
    assert.equal(
      report().records.find((record) => record.rowSnapshot.model === 'MODEL-A-description')
        .sourceDailyTarget,
      400,
    );
    context.productionUnits.pop();
  }
  context.lineDailyTarget = 0;
  assert.ok(
    report().records.every((record) => record.slots.every((slot) => slot.target === 0)),
  );
  context.lineDailyTarget = null;
  assert.ok(
    report().records.every((record) => record.slots.every((slot) => slot.target === null)),
  );
  context.lineDailyTarget = 400;
  context.historicalPlanUnknown = true;
  assert.ok(
    report().records.every((record) => record.slots.every((slot) => slot.target === null)),
  );
});

test('an ongoing night shift uses the live line target until its production day ends', () => {
  const { config, source, db } = fixture();
  config.lineTargetOverrides = { A: 900 };
  source.normalized.context = { schedule, lineDailyTarget: 400, productionUnits: [] };
  source.normalized.sections.push({ ...source.normalized.sections[2], model: 'NEW-MODEL' });
  const active = hourlyMesReport(
    db,
    config,
    '2026-11-25',
    'night',
    Date.parse('2026-11-26T00:15:00+07:00'),
  );
  assert.ok(active.records.every((record) => record.sourceDailyTarget === 900));
  const ended = hourlyMesReport(
    db,
    config,
    '2026-11-25',
    'night',
    Date.parse('2026-11-26T00:31:00+07:00'),
  );
  assert.ok(ended.records.every((record) => record.sourceDailyTarget === 400));
});

test('the selected production date owns its captured plan regardless of snapshot storage order', () => {
  const { config, source } = fixture();
  config.lineTargetOverrides = { A: 900 };
  source.query_date = '20261125';
  source.normalized.context = { schedule, lineDailyTarget: 400, productionUnits: [] };
  const next = structuredClone(source);
  next.query_date = '20261126';
  next.normalized.context.lineDailyTarget = 900;
  next.normalized.sections = [
    {
      ...next.normalized.sections[2],
      model: 'NEW-MODEL',
      start: '2026-11-26T00:00:00+07:00',
      timestamp: '2026-11-26T00:00:00+07:00',
    },
  ];
  const now = Date.parse('2026-11-26T10:00:00+07:00');
  const reversed = hourlyMesReport(
    { prepare: () => ({ all: () => [next, source] }) },
    config,
    '2026-11-25',
    'night',
    now,
  );
  const ordered = hourlyMesReport(
    { prepare: () => ({ all: () => [source, next] }) },
    config,
    '2026-11-25',
    'night',
    now,
  );
  assert.deepEqual(reversed.records, ordered.records);
  assert.ok(reversed.records.every((record) => record.sourceDailyTarget === 400));
});

test('hourly MES reports aggregate across breaks and assign midnight to the next calendar date', () => {
  const { config, db } = fixture(),
    before = JSON.stringify(config),
    now = Date.parse('2026-11-26T01:00:00+07:00');
  const day = hourlyMesReport(db, config, '2026-11-25', 'day', now),
    night = hourlyMesReport(db, config, '2026-11-25', 'night', now);
  assert.equal(day.records.length, 1);
  assert.deepEqual(day.reportConfig.lines, config.lines);
  assert.ok(day.records.every((record) => record.rowSnapshot.line === 'A'));
  assert.equal(day.reportConfig.rows[0].station, 'PACKING CDBU');
  assert.equal(day.records[0].slots.find((slot) => slot.start === '10:00').actual, 10);
  assert.equal(day.records[0].slots.find((slot) => slot.start === '10:00').target, 50);
  assert.equal(night.records[0].slots.find((slot) => slot.start === '00:00').actual, null);
  assert.equal(day.records[0].rowId, night.records[0].rowId);
  const plan = allocateDailyTarget(day.reportConfig, 130, 'A');
  assert.equal(
    plan.reduce((sum, slot) => sum + slot.target, 0),
    130,
  );
  assert.equal(plan.find((slot) => slot.start === '10:00').minutes, 50);
  assert.equal(scheduleFor(day.reportConfig, 'A', 'all')[0].start, '07:00');
  assert.equal(
    productionWindows(day.reportConfig, '2026-11-25', 'night').find(
      (slot) => slot.start === '00:00',
    ).startAt,
    Date.parse('2026-11-26T00:00:00+07:00'),
  );
  const combined = {
    ...day.records[0],
    slots: [...day.records[0].slots, ...night.records[0].slots],
  };
  const monitor = buildLineMonitor(
    day.reportConfig,
    [combined],
    '2026-11-25',
    'all',
    {},
    now,
  )[0];
  assert.equal(monitor.actual, 10);
  assert.equal(JSON.stringify(config), before, 'Reporting must not rewrite editable config');
});
test('today night cannot borrow this morning; yesterday night joins next-day DB snapshots once', () => {
  const { config, source } = fixture();
  config.schedules = {
    day: [{ id: 'd', start: '07:40', end: '19:40', kind: 'production' }],
    night: [{ id: 'n', start: '19:40', end: '07:40', kind: 'production' }],
  };
  const next = {
    ...source,
    synced_at: '2026-11-26T10:00:00+07:00',
    normalized: {
      ...source.normalized,
      sections: [
        {
          ...source.normalized.sections[2],
          start: '2026-11-26T00:00:00+07:00',
          timestamp: '2026-11-26T00:00:00+07:00',
          quantity: 7,
        },
      ],
    },
  };
  const db = { prepare: () => ({ all: () => [source, next] }) };
  const now = Date.parse('2026-11-26T10:01:00+07:00');
  const yesterday = hourlyMesReport(db, config, '2026-11-25', 'night', now);
  assert.equal(yesterday.records.length, 1, 'Two dates must not create duplicate station rows');
  const midnight = yesterday.records[0].slots.find((slot) => slot.hour === 0);
  assert.equal(midnight.actual, 7, 'Use next-day midnight, never selected-date midnight (3)');
  assert.equal(midnight.calendarDate, '2026-11-26');
  const today = hourlyMesReport(db, config, '2026-11-26', 'night', now);
  assert.ok(today.records[0].slots.every((slot) => slot.actual === null));
  assert.equal(today.records[0].slots[0].start, '19:00');
  assert.equal(
    today.records[0].slots.find((slot) => slot.hour === 0).calendarDate,
    '2026-11-27',
  );
  const windows = productionWindows(today.reportConfig, '2026-11-26', 'all');
  assert.equal(windows.length, 24);
  assert.equal(windows[0].startAt, Date.parse('2026-11-26T07:00:00+07:00'));
  assert.equal(windows.at(-1).endAt, Date.parse('2026-11-27T07:00:00+07:00'));
});
test('validated station models remain visible without catalog metadata; unknown groups stay hidden', () => {
  const { config, db, source } = fixture();
  source.synced_at = '2026-11-25T10:25:00+07:00';
  const now = Date.parse('2026-11-25T10:26:00+07:00');
  const report = hourlyMesReport(db, config, '2026-11-25', 'day', now);
  assert.equal(report.records[0].slots.find((slot) => slot.start === '11:00').actual, null);
  assert.equal(
    hourlyMesReport(db, config, '2026-11-25', 'day', now).records[0].rowId,
    report.records[0].rowId,
  );
  source.normalized.sections = [{ ...source.normalized.sections[0], model: 'UNKNOWN' }];
  const independent = hourlyMesReport(db, config, '2026-11-25', 'day', now);
  assert.equal(independent.records.length, 1);
  assert.equal(independent.records[0].rowSnapshot.model, 'UNKNOWN');
  assert.equal(
    independent.records[0].slots.find((slot) => slot.start === '11:00').actual,
    null,
  );
  source.identity = 'unknown-group';
  assert.equal(
    hourlyMesReport(db, config, '2026-11-25', 'day', now).records.length,
    1,
    'A retired internal ID may use the exact same configured MES route',
  );
  source.request.groupName = 'UNKNOWN GROUP';
  assert.equal(hourlyMesReport(db, config, '2026-11-25', 'day', now).records.length, 0);
});

test('429 honors Retry-After without rapid retries or clearing earlier source data', async (t) => {
  const key = 'rate-limit-' + randomUUID();
  postgresTestEnv(key);
  const db = new TestDatabase(key);
  initializeDatabase(db);
  t.after(() => db.close());
  const config = {
    version: 1,
    lines: ['A'],
    rows: [{ id: 1, line: 'A', station: 'Pack', active: true }],
  };
  config.mes = normalizeMesConfig(null, config);
  config.mes.enabled = true;
  config.mes.lines[0].outputGroupIds = [config.mes.lines[0].groups[0].id];
  db.prepare('INSERT INTO site_settings(site_id,value) VALUES(1,?)').run(
    JSON.stringify(config),
  );
  let calls = 0,
    limited = false;
  const sync = createMesSync({
    options: db.options,
    headers: {},
    fetcher: async (input) => {
      calls++;
      return limited
        ? new Response('{}', { status: 429, headers: { 'Retry-After': '120' } })
        : groupRecordResponse(input, { Pack: 4 });
    },
  });
  t.after(() => sync.stop());
  await sync.tick();
  const before = db.prepare('SELECT source_hash FROM mes_snapshots').get().source_hash;
  limited = true;
  db.exec('UPDATE mes_sync_jobs SET next_due_at=now()');
  const start = Date.now();
  const first = calls;
  await sync.tick();
  const job = db.prepare('SELECT status,error,next_due_at FROM mes_sync_jobs').get();
  assert.equal(job.error, 'MES HTTP 429');
  assert.ok(Date.parse(job.next_due_at) >= start + 119000);
  assert.equal(calls, first + 1, '429 must not trigger immediate retries');
  await sync.tick();
  assert.equal(calls, first + 1);
  assert.equal(db.prepare('SELECT source_hash FROM mes_snapshots').get().source_hash, before);
});
