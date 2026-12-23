import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { TestDatabase, postgresTestEnv } from './test-database.mjs';
import { initializeDatabase } from '../database.mjs';
import { applyDatabaseMigrations } from '../database-migrations.mjs';
import { productionAnalysis } from '../mes-analysis.mjs';
import { deriveMesCatalog } from '../mes-catalog.mjs';
import { stationEvents, detHpMapping } from '../mes-adapter.mjs';
import { normalizeMesConfig } from '../public/mes-config.js';
import { hourlyMesReport } from '../mes-hourly.mjs';
import { buildLineMonitor } from '../public/monitor.js';
import {
  writeProductionIssue,
  voidProductionIssue,
  editProductionIssue,
  readProductionIssues,
} from '../production-notes.mjs';

const date = '2026-11-25';

test('issue filters select whole lines across hours, models and stations and retain revoked audit history', (t) => {
  const f = fixture(t);
  f.config.lineTargetOverrides = { A: 400, B: 400 };
  f.config.monitoring.groups = [{ id: 'one', name: 'First', lines: ['A'] }];
  f.station([
    f.raw(),
    f.raw({ SECTION: '09:00-10:00', LASTDATE: '2026-11-25 09:29:00', PASS_QTY: 20 }),
    f.raw({
      SECTION: '10:00-11:00',
      LASTDATE: '2026-11-25 10:04:00',
      MODEL_NAME: 'ECD2',
      MO_NUMBER: 'WO2',
      PASS_QTY: 30,
    }),
  ]);
  f.station([f.raw({ GROUP_NAME: 'TEST', PASS_QTY: 40 })], 'TEST');
  const bLine = f.config.mes.lines[1];
  const request = {
    lineId: bLine.id,
    lineName: 'B',
    groupName: 'PACKING CDBU',
    factory: 'DET_HP',
  };
  const bRows = [f.raw({ LINE_NAME: 'B', PASS_QTY: 7 })];
  f.put(
    'station',
    'B-packing',
    request,
    [bRows],
    stationEvents([bRows], detHpMapping.station, '20261125', request),
  );
  const user = { id: null, username: 'tester' };
  const analyze = (day, filters) => f.analyze(filters);
  const writeIssue = (index, issueId) => {
    const line = f.config.mes.lines[index];
    f.db.exec('BEGIN IMMEDIATE');
    try {
      const result = writeProductionIssue(
        f.db,
        f.config,
        {
          date,
          lineId: line.id,
          groupId: line.groups[0].id,
          model: 'ECD1',
          mo: 'WO1',
          startAt: Date.parse(date + 'T08:00:00+07:00'),
          requestId: randomUUID(),
          issues: [{ issueId, description: line.name + ' note' }],
        },
        user,
        analyze,
      );
      f.db.exec('COMMIT');
      return result;
    } catch (error) {
      f.db.exec('ROLLBACK');
      throw error;
    }
  };
  const first = writeIssue(0, 'equipment');
  writeIssue(1, 'material');
  const baseline = f.analyze({ presentation: 'production', line: 'A' });
  const selected = f.analyze({ presentation: 'production', issues: ['equipment'] });
  assert.ok(selected.stationSeries.every((station) => station.line === 'A'));
  assert.deepEqual(selected.stationSeries, baseline.stationSeries);
  assert.ok(selected.hours.some((hour) => hour.hour === 9 && hour.actual === 20));
  const otherModel = f.analyze({
    presentation: 'production',
    issues: ['equipment'],
    model: 'ECD2',
    mo: 'WO2',
  });
  assert.equal(otherModel.stationSeries[0].actual, 30);
  const otherStation = f.analyze({
    presentation: 'production',
    issues: ['equipment'],
    groups: ['TEST'],
  });
  assert.equal(otherStation.stationSeries[0].actual, 40);
  assert.equal(otherStation.stationSeries[0].group, 'TEST');
  assert.deepEqual(
    f.analyze({ presentation: 'production', issues: ['equipment', 'material'] }).available
      .lines,
    ['A', 'B'],
  );
  const empty = f.analyze({ presentation: 'production', issues: ['quality'] });
  assert.deepEqual(empty.stationSeries, []);
  assert.deepEqual(empty.hours, []);
  assert.equal(empty.available.issues.length, 3);
  f.db.exec('BEGIN IMMEDIATE');
  voidProductionIssue(f.db, first.ids[0], user);
  f.db.exec('COMMIT');
  const revoked = f.analyze({ presentation: 'production', line: 'A' });
  assert.equal(revoked.issues.length, 0);
  assert.equal(revoked.issueHistory[0].voided, true);
  assert.equal(revoked.issueHistory[0].voided_by, 'tester');
  assert.ok(revoked.issueHistory[0].voided_at);
  assert.deepEqual(
    f.analyze({ presentation: 'production', issues: ['equipment'] }).stationSeries,
    [],
  );
  assert.equal(
    f.db
      .prepare(
        "SELECT count(*)::int AS n FROM security_audit WHERE action='production_issues_void'",
      )
      .get().n,
    1,
  );
});

test('annotation validation follows the historical report period rather than the current line clock', (t) => {
  const f = fixture(t);
  const line = f.config.mes.lines[0],
    group = line.groups[0];
  const historicalAt = Date.parse('2026-11-24T23:00:00+07:00');
  const input = {
    date,
    lineId: line.id,
    groupId: group.id,
    model: 'ECD1',
    mo: 'WO1',
    startAt: historicalAt,
    issues: [{ issueId: 'equipment', description: '' }],
    requestId: randomUUID(),
  };
  const analyze = () => ({
    available: { models: ['ECD1'], orders: ['WO1'] },
    stationSeries: [
      {
        group: group.mesName,
        hours: [{ startAt: historicalAt, actual: 7 }],
      },
    ],
  });
  f.db.exec('BEGIN IMMEDIATE');
  try {
    writeProductionIssue(f.db, f.config, input, { id: null, username: 'tester' }, analyze);
    f.db.exec('COMMIT');
  } catch (error) {
    f.db.exec('ROLLBACK');
    throw error;
  }
  assert.equal(readProductionIssues(f.db, f.config, date)[0].startAt, historicalAt);
  assert.throws(
    () =>
      writeProductionIssue(
        f.db,
        f.config,
        { ...input, startAt: historicalAt + 3600000, requestId: randomUUID() },
        { id: null, username: 'tester' },
        analyze,
      ),
    (error) => error.status === 400,
  );
});

test('MES analysis, hourly records and targets come only from GROUPRECORD data and recollection', (t) => {
  const f = fixture(t);
  f.config.lineTargetOverrides = { A: 400 };
  f.station([f.raw({ PASS_QTY: 23 })]);
  const filters = {
    line: 'A',
    group: 'PACKING CDBU',
    model: 'ECD1',
    mo: 'WO1',
    presentation: 'production',
  };
  const now = Date.parse(date + 'T10:05:00+07:00');
  const baseline = f.analyze(filters),
    hourly = hourlyMesReport(f.db, f.config, date, 'day', now);
  assert.deepEqual(f.analyze(filters), baseline);
  assert.deepEqual(hourlyMesReport(f.db, f.config, date, 'day', now), hourly);
  assert.equal(f.analyze(filters).stationSeries[0].actual, 23);
  assert.equal(f.analyze(filters).stationSeries[0].target, 400);
  assert.equal(Object.hasOwn(f.analyze(filters), 'adjustments'), false);
  assert.equal(Object.hasOwn(f.analyze(filters), 'annotationTargets'), false);
  assert.equal(
    f.analyze(filters).stationSeries[0].hours.find((h) => h.hour === 9).state,
    'missing',
  );
  f.station([f.raw({ PASS_QTY: 30 })]);
  assert.equal(f.analyze(filters).stationSeries[0].actual, 30);
  assert.equal(
    hourlyMesReport(f.db, f.config, date, 'day', now)
      .records.find((r) => r.rowSnapshot.line === 'A')
      .slots.find((h) => h.hour === 8).actual,
    30,
  );
});

test('multiple issues preserve separate descriptions, localized snapshots, atomic validation, scoped reads, edit conflicts and revocation', (t) => {
  const f = fixture(t);
  f.station([f.raw()]);
  const line = f.config.mes.lines[0],
    group = line.groups[0],
    user = { id: null, username: 'tester' };
  const analyze = (day, filters) => f.analyze(filters);
  const input = {
    date,
    lineId: line.id,
    groupId: group.id,
    model: 'ECD1',
    mo: 'WO1',
    startAt: Date.parse(date + 'T08:00:00+07:00'),
    requestId: randomUUID(),
    issues: [
      { issueId: 'equipment', description: '機台修復' },
      { issueId: 'material', description: '等待材料' },
    ],
  };
  const write = (input) => {
    f.db.exec('BEGIN IMMEDIATE');
    try {
      const value = writeProductionIssue(f.db, f.config, input, user, analyze);
      f.db.exec('COMMIT');
      return value;
    } catch (error) {
      f.db.exec('ROLLBACK');
      throw error;
    }
  };
  const result = write(input);
  assert.equal(result.ids.length, 2);
  assert.equal(write(input).repeated, true);
  let report = f.analyze({ presentation: 'production', line: 'A' });
  assert.deepEqual(
    report.issues.map((entry) => entry.description).sort(),
    ['機台修復', '等待材料'].sort(),
  );
  assert.equal(f.analyze({ presentation: 'production', line: 'B' }).issues.length, 0);
  assert.throws(() =>
    write({
      ...input,
      requestId: randomUUID(),
      issues: [input.issues[0], { issueId: 'unknown', description: 'bad' }],
    }),
  );
  assert.equal(readProductionIssues(f.db, f.config, date).length, 2);
  f.db.exec('BEGIN IMMEDIATE');
  editProductionIssue(
    f.db,
    result.ids[0],
    { description: '已恢復', expectedDescription: '機台修復' },
    user,
  );
  f.db.exec('COMMIT');
  assert.throws(
    () =>
      editProductionIssue(
        f.db,
        result.ids[0],
        { description: 'overwrite', expectedDescription: '機台修復' },
        user,
      ),
    (error) => error.status === 409,
  );
  f.db.exec('BEGIN IMMEDIATE');
  voidProductionIssue(f.db, result.ids[1], user);
  f.db.exec('COMMIT');
  report = f.analyze({ presentation: 'production', line: 'A' });
  assert.equal(report.issues.length, 1);
  assert.equal(report.issues[0].description, '已恢復');
  assert.equal(readProductionIssues(f.db, f.config, date).length, 2);
});
function fixture(t) {
  const key = 'trace-' + randomUUID();
  postgresTestEnv(key);
  const db = new TestDatabase(key);
  initializeDatabase(db);
  t.after(() => db.close());
  const config = {
    version: 1,
    plant: 'BP9',
    lines: ['A', 'B'],
    models: ['ECD1-Description'],
    stations: ['Legacy'],
    jobs: ['Job'],
    rows: [],
    productionUnits: [
      {
        line: 'A',
        model: 'ECD1',
        dailyTarget: 240,
        staffing: { day: [], night: [], owners: [] },
      },
    ],
    monitoring: { unitOutputSources: {} },
    schedules: {
      day: [{ id: 'day', kind: 'production', start: '00:00', end: '12:00' }],
      night: [{ id: 'night', kind: 'production', start: '12:00', end: '00:00' }],
    },
  };
  config.mes = normalizeMesConfig({ enabled: true, apiGroups: true }, config);
  for (const line of config.mes.lines)
    line.groups = [
      {
        id: 'pack-' + line.id,
        name: 'PACKING CDBU',
        mesName: 'PACKING CDBU',
        discovered: true,
        active: true,
        enabled: true,
      },
      {
        id: 'test-' + line.id,
        name: 'TEST',
        mesName: 'TEST',
        discovered: true,
        active: true,
        enabled: true,
      },
    ];
  for (const line of config.mes.lines) {
    line.outputGroupIds = [line.groups[0].id];
    // As the daily keyword defaults would set them: details show both stations.
    line.detailGroupIds = line.groups.map((group) => group.id);
    line.groupsConfigured = true;
  }
  config.mes.intervals.station = 600;
  const put = (
    kind,
    identity,
    request,
    pages,
    normalized = null,
    sourceDate = '20261125',
    syncedAt = '2026-11-25T10:00:00+07:00',
  ) => {
    const hash = createHash('sha256').update(JSON.stringify(pages)).digest('hex');
    const payload = { request: { factory: 'DET_HP', ...request }, pages };
    db.prepare(
      `INSERT INTO mes_snapshots(site_id,kind,identity,query_date,payload,normalized,source_hash,synced_at) VALUES(1,?,?,?,?,?,?,?) ON CONFLICT(site_id,kind,identity,query_date) DO UPDATE SET payload=excluded.payload,normalized=excluded.normalized,source_hash=excluded.source_hash`,
    ).run(
      kind,
      identity,
      kind === 'station' ? sourceDate : '',
      JSON.stringify(payload),
      normalized ? JSON.stringify(normalized) : null,
      hash,
      syncedAt,
    );
  };
  const raw = (changes = {}) => ({
    LINE_NAME: 'A',
    GROUP_NAME: 'PACKING CDBU',
    MO_NUMBER: 'WO1',
    MODEL_NAME: 'ECD1',
    WORK_DATE: '20261125',
    SECTION: '08:00-09:00',
    PASS_QTY: 10,
    FAIL_QTY: 0,
    REPASS_QTY: 0,
    REFAIL_QTY: 0,
    LASTDATE: '2026-11-25 08:30:00',
    ...changes,
  });
  const station = (rows, group = 'PACKING CDBU', normalized = true) => {
    const request = { lineId: config.mes.lines[0].id, lineName: 'A', groupName: group };
    const value = normalized
      ? stationEvents([rows], detHpMapping.station, '20261125', {
          ...request,
          factory: 'DET_HP',
        })
      : null;
    put('station', group, request, [rows], value);
  };
  const analyze = (filters = {}) =>
    productionAnalysis(db, config, date, filters, Date.parse('2026-11-25T10:05:00+07:00'));
  return { db, config, put, raw, station, analyze };
}

test('every station appears in details while overview line totals and targets follow the output stations', (t) => {
  const f = fixture(t);
  f.config.mes.hourly = true;
  f.config.mes.managedCatalogs = true;
  f.config.models = ['ECD1', 'EXTRA'];
  f.config.lineTargetOverrides = { A: 400 };
  f.station([f.raw()]);
  f.station(
    [
      f.raw({ GROUP_NAME: 'TEST', PASS_QTY: 900 }),
      f.raw({ GROUP_NAME: 'TEST', MODEL_NAME: 'EXTRA', MO_NUMBER: 'WO2', PASS_QTY: 700 }),
    ],
    'TEST',
  );
  const report = f.analyze({ line: 'A' });
  assert.deepEqual(report.available.groups.sort(), ['PACKING CDBU', 'TEST']);
  assert.equal(report.hours.find((hour) => hour.hour === 8).actual, 10);
  assert.equal(
    report.hours.reduce((sum, hour) => sum + hour.target, 0),
    400,
  );
  assert.equal(report.stations.find((station) => station.name === 'TEST').actual, 1600);
  assert.equal(
    f.analyze({ line: 'A', group: 'TEST' }).hours.find((hour) => hour.hour === 8).actual,
    1600,
  );
  const overview = hourlyMesReport(
    f.db,
    f.config,
    date,
    'all',
    Date.parse('2026-11-25T10:05:00+07:00'),
  );
  assert.deepEqual(overview.reportConfig.stations.sort(), ['PACKING CDBU', 'TEST']);
  const total = (station) =>
    overview.records
      .filter((record) => record.rowSnapshot.station === station)
      .reduce(
        (sum, record) =>
          sum + record.slots.reduce((part, slot) => part + (slot.actual || 0), 0),
        0,
      );
  assert.equal(total('PACKING CDBU'), 10);
  assert.equal(total('TEST'), 1600);
  overview.reportConfig.monitoring.rules ??= [];
  const card = buildLineMonitor(
    overview.reportConfig,
    overview.records,
    date,
    'all',
    overview.activity,
    Date.parse('2026-11-25T10:05:00+07:00'),
  ).filter((item) => item.line === 'A');
  assert.equal(
    card.reduce((sum, item) => sum + (item.actual || 0), 0),
    10,
    'Line output adds only the selected output stations',
  );
  assert.equal(
    f.db.prepare("SELECT count(*) AS n FROM mes_snapshots WHERE kind='station'").get().n,
    2,
  );
});

test('new validated models get line targets before catalog reconciliation and archived breaks keep their captured plan', (t) => {
  const f = fixture(t);
  f.config.lineTargetOverrides = { A: 400 };
  f.config.schedules = {
    day: [
      { id: 'p1', kind: 'production', start: '08:00', end: '09:00' },
      { id: 'b', kind: 'break', start: '09:00', end: '10:00', includeTarget: false },
      { id: 'p2', kind: 'production', start: '10:00', end: '11:00' },
    ],
    night: [{ id: 'n', kind: 'production', start: '20:00', end: '21:00' }],
  };
  f.station([
    f.raw({ SECTION: '09:00-10:00', PASS_QTY: 5, LASTDATE: '2026-11-25 09:20:00' }),
    f.raw({
      MODEL_NAME: 'NEW-MODEL',
      SECTION: '09:00-10:00',
      PASS_QTY: 2,
      LASTDATE: '2026-11-25 09:20:00',
    }),
  ]);
  let current = f.analyze({ line: 'A', model: 'NEW-MODEL' });
  assert.equal(
    current.hours.reduce((sum, hour) => sum + (hour.target ?? 0), 0),
    400,
  );
  assert.equal(current.hours.find((hour) => hour.hour === 9).target, 0);
  assert.equal(
    current.hours.find((hour) => hour.hour === 9).actual,
    2,
    'Break target exclusion does not discard real output',
  );
  assert.ok(!f.config.productionUnits.some((unit) => unit.model === 'NEW-MODEL'));
  const captured = {
    schedule: structuredClone([...f.config.schedules.day, ...f.config.schedules.night]),
    lineDailyTarget: 400,
    productionUnits: [{ line: 'A', model: 'ECD1', dailyTarget: 400 }],
  };
  f.db
    .prepare(
      "UPDATE mes_snapshots SET normalized=jsonb_set(normalized,'{context}',?::jsonb) WHERE kind='station'",
    )
    .run(JSON.stringify(captured));
  f.config.schedules.day[1].includeTarget = true;
  current = f.analyze({ line: 'A', model: 'NEW-MODEL' });
  assert.equal(current.hours.find((hour) => hour.hour === 9).target, 100);
  assert.equal(current.hours.find((hour) => hour.hour === 9).actual, 2);
  f.config.lineTargetOverrides.A = 800;
  const at = Date.parse('2026-11-26T12:00:00+07:00');
  const archived = productionAnalysis(
    f.db,
    f.config,
    date,
    { line: 'A', model: 'NEW-MODEL' },
    at,
  );
  assert.equal(
    archived.hours.reduce((sum, hour) => sum + (hour.target ?? 0), 0),
    400,
  );
  assert.equal(archived.hours.find((hour) => hour.hour === 9).target, 0);
  assert.equal(archived.hours.find((hour) => hour.hour === 9).actual, 2);
  const report = hourlyMesReport(f.db, f.config, date, 'day', at);
  const record = report.records.find((record) => record.rowSnapshot.model === 'NEW-MODEL');
  assert.equal(record.sourceDailyTarget, 400);
  assert.equal(record.slots.find((slot) => slot.hour === 9).target, 0);
  assert.deepEqual(
    record.slots.map((slot) => slot.target),
    archived.hours
      .filter((hour) => record.slots.some((slot) => slot.hour === hour.hour))
      .map((hour) => hour.target),
  );
  assert.deepEqual(
    f.db.prepare("SELECT normalized FROM mes_snapshots WHERE kind='station'").get().normalized
      .context,
    captured,
  );
});

test('line detail association options do not include another line, MO, parent or route', (t) => {
  const f = fixture(t);
  f.station([f.raw()]);
  const other = f.raw({ LINE_NAME: 'B', MODEL_NAME: 'OTHER', MO_NUMBER: 'OTHER_MO' });
  const request = {
    factory: 'DET_HP',
    lineId: f.config.mes.lines[1].id,
    lineName: 'B',
    groupName: 'PACKING CDBU',
  };
  f.put(
    'station',
    'other',
    request,
    [[other]],
    stationEvents([[other]], detHpMapping.station, '20261125', request),
  );
  const result = f.analyze({ line: 'A' });
  assert.deepEqual(result.available.lines, ['A']);
  assert.deepEqual(result.available.models, ['ECD1']);
  assert.deepEqual(result.available.orders, ['WO1']);
  assert.equal(Object.hasOwn(result.available, 'parents'), false);
  assert.equal(Object.hasOwn(result.available, 'routes'), false);
  assert.ok(result.traces.every((row) => row.line === 'A'));
  assert.equal(
    f.analyze({ line: 'B', model: 'Missing' }).hours.some((hour) => hour.actual !== null),
    false,
  );
});

test('business analysis shares hour, station, model and MO filters across the chart and hourly table', (t) => {
  const f = fixture(t);
  f.station([
    f.raw(),
    f.raw(),
    f.raw({ SECTION: '09:00-10:00', PASS_QTY: 6, LASTDATE: '2026-11-25 09:29:00' }),
    f.raw({ MO_NUMBER: 'WO2', MODEL_NAME: 'ECD2', PASS_QTY: 4 }),
  ]);
  f.station([f.raw({ GROUP_NAME: 'TEST', PASS_QTY: 99 })], 'TEST');
  // By default every station is listed; only output stations count to the line.
  const every = f.analyze({ line: 'A', presentation: 'production' });
  assert.deepEqual(
    every.stationSeries.map((row) => [row.name, row.output, row.actual]),
    [
      ['PACKING CDBU', true, 20],
      ['TEST', false, 99],
    ],
  );
  assert.equal(
    every.hours.reduce((sum, row) => sum + (row.actual ?? 0), 0),
    20,
    'The line total adds only output stations',
  );
  const all = f.analyze({ line: 'A', group: 'PACKING CDBU', presentation: 'production' });
  assert.equal(
    all.hours.reduce((sum, row) => sum + (row.actual ?? 0), 0),
    20,
    'Duplicates are not counted',
  );
  for (const key of [
    'traces',
    'anomalies',
    'targetReasons',
    'definitions',
    'records',
    'pagination',
    'workOrders',
    'models',
    'stations',
  ])
    assert.equal(Object.hasOwn(all, key), false, key);
  const hourly = f.analyze({
    line: 'A',
    group: 'PACKING CDBU',
    hour: '9',
    presentation: 'production',
  });
  assert.equal(hourly.hours.length, 1);
  assert.equal(hourly.hours[0].actual, 6);
  assert.equal(hourly.cumulative[0].actual, 6);
  assert.equal(hourly.available.hours.length, 24, 'Changing hours must remain possible');
  const station = f.analyze({
    line: 'A',
    group: 'TEST',
    hour: '8',
    presentation: 'production',
  });
  assert.equal(station.hours[0].actual, 99);
  assert.equal(
    station.hours[0].target,
    all.hours.find((hour) => hour.hour === 8).target,
    'Every station uses the same line plan',
  );
  const model = f.analyze({
    line: 'A',
    group: 'PACKING CDBU',
    model: 'ECD2',
    mo: 'WO2',
    presentation: 'production',
  });
  assert.equal(model.hours.find((row) => row.hour === 8).actual, 4);
  const empty = f.analyze({
    line: 'A',
    group: 'PACKING CDBU',
    model: 'Missing',
    presentation: 'production',
  });
  assert.ok(empty.hours.every((row) => row.actual === 0 && !row.received));
  assert.ok(
    empty.hours.filter((row) => row.state !== 'future').every((row) => row.state === 'missing'),
    'Hours without data are N/A, not zero',
  );
});

test('an empty later response retains a native model suffix in scoped production details', (t) => {
  const f = fixture(t);
  f.config.models = ['ECD1-B'];
  f.config.productionUnits[0].model = 'ECD1-B';
  f.station([f.raw({ MODEL_NAME: 'ECD1-B' })]);
  f.db.exec(`UPDATE mes_snapshots SET payload=jsonb_set(
    jsonb_set(payload,'{effectivePages}',payload->'pages'),'{pages}','[[]]'::jsonb)
    WHERE kind='station'`);
  const result = f.analyze({ line: 'A', model: 'ECD1-B' });
  assert.equal(result.hours[8].actual, 10);
  assert.deepEqual(result.available.models, ['ECD1-B']);
  assert.equal(result.traces[0].model, 'ECD1-B');
});

test('station comparisons share complete line targets and count missing, future and partial hours without changing evidence', (t) => {
  const f = fixture(t);
  f.config.lineTargetOverrides = { A: 400 };
  const rows = [
    f.raw(),
    f.raw({ SECTION: '09:00-10:00', PASS_QTY: 0, LASTDATE: '2026-11-25 09:20:00' }),
    f.raw({ SECTION: '10:00-11:00', PASS_QTY: 3, LASTDATE: '2026-11-25 10:02:00' }),
    f.raw({ SECTION: '11:00-12:00', PASS_QTY: 999, LASTDATE: '2026-11-25 11:20:00' }),
  ];
  f.station(rows);
  f.station([f.raw({ GROUP_NAME: 'TEST', PASS_QTY: 30 })], 'TEST');
  const before = f.db
    .prepare('SELECT payload,normalized FROM mes_snapshots ORDER BY identity')
    .all();
  const options = {
    line: 'A',
    model: 'ECD1',
    groups: ['PACKING CDBU', 'TEST'],
    presentation: 'production',
  };
  const result = f.analyze(options);
  assert.equal(result.stationSeries.length, 2);
  assert.equal(result.hours.length, 24, 'Line hours follow the output stations only');
  assert.equal(
    result.hours.reduce((total, hour) => total + hour.actual, 0),
    13,
    'A non-output station never adds to the line hours',
  );
  const [pack, station] = result.stationSeries;
  assert.equal(pack.hours.length, 24);
  assert.equal(pack.actual, 13);
  assert.equal(pack.target, 400);
  assert.equal(station.actual, 30);
  assert.equal(station.target, 400);
  assert.deepEqual(
    pack.hours.map((hour) => hour.target),
    station.hours.map((hour) => hour.target),
  );
  assert.equal(pack.hours.find((hour) => hour.hour === 7).state, 'missing');
  assert.equal(pack.hours.find((hour) => hour.hour === 9).state, 'zero');
  assert.equal(pack.hours.find((hour) => hour.hour === 10).state, 'partial');
  assert.equal(pack.hours.find((hour) => hour.hour === 10).actual, 3);
  assert.equal(pack.hours.find((hour) => hour.hour === 11).state, 'future');
  assert.equal(pack.hours.find((hour) => hour.hour === 11).actual, 0);
  assert.equal(pack.cumulative.at(-1).actual, 13);
  assert.equal(pack.cumulative.at(-1).target, 400);
  assert.ok(pack.hours.every((hour) => Number.isFinite(hour.actual)));
  assert.deepEqual(
    f.db.prepare('SELECT payload,normalized FROM mes_snapshots ORDER BY identity').all(),
    before,
  );
  assert.equal(f.analyze({ ...options, groups: [] }).stationSeries.length, 0);
  f.station(rows.map((row) => (row.SECTION === '10:00-11:00' ? { ...row, PASS_QTY: 8 } : row)));
  assert.equal(
    f.analyze(options).stationSeries[0].actual,
    18,
    'A later valid result replaces the current-hour quantity',
  );
  f.config.lineTargetOverrides.A = 0;
  const zero = f.analyze(options).stationSeries[0];
  assert.equal(zero.target, 0);
  assert.equal(zero.actual, 18);
  f.config.lineTargetOverrides.A = null;
  assert.equal(f.analyze(options).stationSeries[0].target, null);
  f.station(rows.map((row) => (row.SECTION === '10:00-11:00' ? { ...row, PASS_QTY: 0 } : row)));
  const zeroHour = f.analyze(options).stationSeries[0].hours.find((hour) => hour.hour === 10);
  assert.equal(zeroHour.state, 'zero');
  assert.equal(zeroHour.partial, true);
});

test('hourly trace deduplicates records and MOs without adding output across stations', (t) => {
  const f = fixture(t);
  const second = f.raw({ MO_NUMBER: 'WO2', MODEL_NAME: 'ECD2', PASS_QTY: 4 });
  f.config.models = ['ECD1', 'ECD2'];
  f.station([
    f.raw(),
    f.raw(),
    f.raw({ MO_NUMBER: 'WO1', MODEL_NAME: 'ECD1', GROUP_NAME: 'PACKING CDBU', PASS_QTY: 10 }),
    second,
  ]);
  f.station([f.raw({ GROUP_NAME: 'TEST', PASS_QTY: 99 })], 'TEST');
  const result = f.analyze({ hour: '8' });
  assert.equal(result.hours[8].actual, 14);
  assert.equal(result.hours[9].actual, null);
  assert.equal(result.workOrders.find((item) => item.name === 'WO1').actual, 10);
  assert.equal(result.models.find((item) => item.name === 'ECD2').actual, 4);
  assert.equal(
    result.traces.filter((item) => item.reason === 'duplicate_source_record').length,
    2,
  );
  assert.equal(
    result.hourlyOrders.find((item) => item.mo === 'WO1' && item.group === 'PACKING CDBU')
      .actual,
    10,
  );
  assert.equal(result.hourlyOrders.find((item) => item.mo === 'WO1').parentMo, undefined);
  assert.equal(result.hourlyOrders.find((item) => item.mo === 'WO1').route, undefined);
  assert.equal(
    f.analyze({ group: 'TEST' }).hours[8].actual,
    99,
    'A station filter reads that station',
  );
  assert.equal(f.analyze({ mo: 'WO2' }).hours[8].target, null);
});

test('analysis lists every station while line totals add only the output stations', (t) => {
  const f = fixture(t);
  f.config.models = ['ECD1'];
  const line = f.config.mes.lines[0];
  line.stationCollectionMode = 'output';
  line.outputGroupIds = [line.groups[0].id];
  f.station([f.raw()]);
  f.station([f.raw({ GROUP_NAME: 'TEST', PASS_QTY: 99 })], 'TEST');
  const result = f.analyze({ line: 'A', hour: '8' });
  // Every GROUP_NAME station stays visible; line totals add only output stations.
  assert.deepEqual(result.available.groups.sort(), ['PACKING CDBU', 'TEST']);
  assert.deepEqual(result.stations.map((item) => item.name).sort(), ['PACKING CDBU', 'TEST']);
  assert.equal(result.pagination.total, 2);
  // Production details show the keyword detail stations by default, or none.
  const shown = () =>
    f
      .analyze({ line: 'A', presentation: 'production' })
      .stationSeries.map((item) => item.name)
      .sort();
  assert.deepEqual(shown(), ['PACKING CDBU', 'TEST']);
  line.detailGroupIds = [line.groups[1].id];
  assert.deepEqual(shown(), ['TEST']);
  delete line.detailGroupIds;
  assert.deepEqual(shown(), []);
  line.detailGroupIds = line.groups.map((group) => group.id);
  assert.equal(result.hours[8].actual, 10);
  assert.equal(f.analyze({ line: 'A', group: 'TEST' }).pagination.total, 1);
  line.outputGroupIds = [line.groups[1].id];
  assert.equal(f.analyze({ line: 'A' }).hours[8].actual, 99);
  line.outputGroupIds = [line.groups[0].id, line.groups[1].id];
  assert.equal(f.analyze({ line: 'A' }).hours[8].actual, 109, 'Output stations add up');
  line.outputGroupIds = [];
  assert.equal(f.analyze({ line: 'A' }).hours[8].actual, null);
  assert.equal(f.analyze({ line: 'A' }).pagination.total, 2);
  delete line.outputGroupIds;
  line.stationCollectionMode = 'output';
  line.groups[0].name = 'Packing display name';
  f.config.rows = [
    { id: 5, line: 'A', model: 'ECD1', station: 'Packing display name', active: true },
  ];
  f.config.monitoring.unitOutputSources = { '["A","ECD1"]': 5 };
  assert.equal(
    f.analyze({ line: 'A' }).hours[8].actual,
    10,
    'Saved source aliases resolve to the actual MES station',
  );
});

test('analysis uses the shift start date, orders overnight hours and rejects previous-night and future quantities', (t) => {
  const f = fixture(t);
  f.config.schedules = {
    day: [{ id: 'd', kind: 'production', start: '07:40', end: '19:40' }],
    night: [{ id: 'n', kind: 'production', start: '19:40', end: '07:40' }],
  };
  const request = {
    lineId: f.config.mes.lines[0].id,
    lineName: 'A',
    groupName: 'PACKING CDBU',
  };
  const save = (sourceDate, items) => {
    const rows = items.map((row) => ({
      ...row,
      LASTDATE: `${sourceDate.slice(0, 4)}-${sourceDate.slice(4, 6)}-${sourceDate.slice(6)} ${row.SECTION.slice(6)}:00`,
    }));
    f.put(
      'station',
      'PACKING CDBU',
      request,
      [rows],
      stationEvents([rows], detHpMapping.station, sourceDate, {
        ...request,
        factory: 'DET_HP',
      }),
      sourceDate,
      '2026-11-26T10:00:00+07:00',
    );
  };
  save('20261125', [
    f.raw({ SECTION: '00:00-01:00', PASS_QTY: 99 }),
    f.raw({ SECTION: '20:00-21:00', PASS_QTY: 5 }),
  ]);
  save('20261126', [
    f.raw({ WORK_DATE: '20261126', SECTION: '00:00-01:00', PASS_QTY: 7 }),
    f.raw({ WORK_DATE: '20261126', SECTION: '08:00-09:00', PASS_QTY: 11 }),
    f.raw({ WORK_DATE: '20261126', SECTION: '20:00-21:00', PASS_QTY: 100 }),
  ]);
  const now = Date.parse('2026-11-26T10:01:00+07:00');
  const yesterday = productionAnalysis(f.db, f.config, '2026-11-25', { shift: 'night' }, now);
  assert.equal(yesterday.hours[0].hour, 19);
  assert.equal(yesterday.hours.find((h) => h.hour === 0).actual, 7);
  assert.equal(yesterday.hours.find((h) => h.hour === 20).actual, 5);
  assert.equal(yesterday.workOrders[0].actual, 12);
  assert.equal(yesterday.cumulative.at(-1).knownActual, 12);
  assert.ok(!yesterday.traces.some((item) => item.quantity === 99 || item.quantity === 11));
  const business = productionAnalysis(
    f.db,
    f.config,
    '2026-11-25',
    { shift: 'night', line: 'A', presentation: 'production' },
    now,
  );
  assert.deepEqual(
    business.hours.filter((row) => row.actual > 0).map((row) => [row.calendarDate, row.actual]),
    [
      ['2026-11-25', 5],
      ['2026-11-26', 7],
    ],
    'Business rows follow source calendar dates across midnight',
  );
  const today = productionAnalysis(f.db, f.config, '2026-11-26', { shift: 'night' }, now);
  assert.ok(today.hours.every((h) => h.actual === null && h.status === 'not_elapsed'));
  assert.equal(today.workOrders.length, 0, 'Future raw rows cannot appear in quantity charts');
  assert.equal(today.traces[0].reason, 'future_source_period');
  assert.equal(today.traces[0].included, false);
  assert.equal(today.hours.find((h) => h.hour === 0).calendarDate, '2026-11-27');
  const all = productionAnalysis(f.db, f.config, '2026-11-26', {}, now);
  assert.equal(all.hours.length, 24);
  assert.equal(all.hours[0].hour, 7);
  assert.equal(all.hours.find((h) => h.hour === 8).actual, 11);
  assert.ok(!all.traces.some((item) => item.quantity === 7));
});
test('explicit zero, empty source, rejected fields and target allocation remain distinct', (t) => {
  const f = fixture(t);
  f.station([f.raw({ PASS_QTY: 0 })]);
  assert.equal(f.analyze().hours[8].status, 'explicit_zero');
  f.config.mesTargetSources = { A: 'api' };
  const apiTarget = f.analyze();
  assert.equal(apiTarget.hours[8].target, 10);
  assert.equal(apiTarget.hours[8].achievement, 0);
  assert.deepEqual(apiTarget.targetReasons, []);
  f.station([]);
  const missing = f.analyze({ hour: '8' });
  assert.equal(missing.hours[8].actual, null);
  f.station([f.raw({ PASS_QTY: null })], 'PACKING CDBU', false);
  assert.equal(f.analyze().hours[8].actual, null);
});

test('each observed model receives the complete manual line target', (t) => {
  const f = fixture(t);
  f.config.productionUnits.push({
    line: 'A',
    model: 'SECOND-API',
    dailyTarget: 120,
    staffing: {},
  });
  f.config.lineTargetOverrides = { A: 240 };
  f.config.models.push('SECOND-API');
  f.config.rows.push({ ...f.config.rows[0], id: 100, model: 'SECOND-API' });
  f.station([
    f.raw({ PASS_QTY: 1 }),
    f.raw({ MO_NUMBER: 'WO2', MODEL_NAME: 'SECOND-API', PASS_QTY: 2 }),
  ]);
  assert.equal(f.analyze().hours[8].target, 20);
  const model = f.analyze({ model: 'ECD1' });
  assert.equal(model.hours[8].target, 10);
  assert.deepEqual(model.targetReasons, []);
  f.config.productionUnits.push({ line: 'A', model: 'OLD-MODEL', dailyTarget: 240 });
  assert.equal(
    f.analyze().hours[8].target,
    20,
    'Models without source data must not inflate the report target',
  );
  f.config.lineTargetOverrides.A = 0;
  assert.equal(f.analyze().hours[8].target, 0);
  f.config.lineTargetOverrides.A = null;
  assert.equal(f.analyze().hours[8].target, null);
});
test('conflicts, route ambiguity and cross-line orders never inflate totals', (t) => {
  const f = fixture(t);
  f.station([f.raw(), f.raw({ PASS_QTY: 20 })], 'PACKING CDBU', false);
  assert.equal(f.analyze().hours[8].actual, null);
  f.station([f.raw()]);
  const result = f.analyze({ hour: '8' });
  assert.equal(result.hours[8].actual, 10);
  assert.equal(Object.hasOwn(result.hourlyOrders[0], 'route'), false);
  assert.ok(!result.anomalies.some((item) => item.code === 'ambiguous_order_route'));
  f.station([f.raw(), f.raw({ MO_NUMBER: 'WO2', PASS_QTY: 3 })]);
  f.station([f.raw()]);
  const retained = f.analyze();
  // Each GROUPRECORD read covers the whole hour: the latest read is authoritative.
  assert.equal(retained.hours[8].actual, 10);
  assert.equal(retained.hours[8].complete, true);
});
test('missing output-station evidence marks line totals incomplete while station evidence remains readable', (t) => {
  const f = fixture(t);
  f.station([f.raw()]);
  f.config.mes.lines[0].groups = [];
  const result = f.analyze();
  assert.equal(result.hours[8].actual, null);
  assert.equal(result.hours[8].status, 'no_data');
  assert.deepEqual(result.traces, []);
  assert.deepEqual(result.workOrders, []);
  assert.equal(f.analyze({ group: 'PACKING CDBU' }).hours[8].actual, null);
});

test('valid station quantities reach overview during failed refreshes without optional metadata or staffing', (t) => {
  const f = fixture(t);
  const now = Date.parse('2026-11-25T10:05:00+07:00');
  const line = f.config.mes.lines[0];
  line.stationCollectionMode = 'output';
  line.outputGroupIds = [line.groups[0].id];
  f.config.mes.managedCatalogs = true;
  f.config.productionUnits = [];
  f.config.models = [];
  f.config.rows = [];
  f.config.monitoring.groups = [];
  f.config.monitoring.rules = [];
  const raw = f.raw({
    MODEL_NAME: 'NEW-MODEL',
    SECTION: '10:00-11:00',
    LASTDATE: '2026-11-25 10:04:00',
    PASS_QTY: 4,
  });
  f.station([raw]);
  const request = {
    factory: 'DET_HP',
    lineId: line.id,
    lineName: line.mesName,
    groupName: 'PACKING CDBU',
  };
  f.db
    .prepare(
      `INSERT INTO mes_sync_jobs(site_id,kind,identity,request,status,error,last_success_at)
    VALUES(1,'station','PACKING CDBU',?,'error','MES HTTP 400','2026-11-25T10:00:00+07:00')`,
    )
    .run(JSON.stringify(request));
  f.db
    .prepare(
      `INSERT INTO mes_sync_attempts(site_id,kind,identity,query_date,request,status,error,payload)
    VALUES(1,'station','PACKING CDBU','20261125',?,'error','Invalid MES response',?)`,
    )
    .run(JSON.stringify(request), JSON.stringify({ pages: [[{ ...raw, PASS_QTY: null }]] }));
  const analysis = f.analyze();
  assert.equal(analysis.hours[10].actual, 4);
  assert.equal(analysis.hours[10].complete, false);
  assert.equal(analysis.hours[10].status, 'data_anomaly');
  assert.equal(analysis.stationHours.find((cell) => cell.hour === 10).actual, 4);
  assert.equal(analysis.workOrders.find((order) => order.name === 'WO1').actual, 4);
  assert.ok(analysis.traces.some((trace) => trace.reason === 'rejected_source_response'));
  assert.ok(!analysis.anomalies.some((issue) => issue.code === 'order_metadata_missing'));
  const report = hourlyMesReport(f.db, f.config, date, 'day', now);
  assert.equal(report.records.length, 1);
  assert.equal(report.records[0].slots.find((slot) => slot.hour === 10).actual, 4);
  const cards = buildLineMonitor(report.reportConfig, report.records, date, 'day', {}, now);
  assert.deepEqual(
    cards.map((card) => card.line),
    ['A', 'B'],
  );
  assert.equal(cards[0].actual, 4);
  assert.ok(cards[0].availability.includes('lineApiFailed'));
  assert.equal(cards[1].actual, null);
});

test('source filtering, pagination and source views never expose credentials', (t) => {
  const f = fixture(t);
  f.station([f.raw({ Authorization: 'secret-token' }), f.raw({ MO_NUMBER: 'WO2' })]);
  const result = f.analyze({
    hour: '8',
    mo: 'WO1',
    parent: 'PARENT',
    route: 'Route',
    limit: '1',
  });
  assert.equal(result.pagination.total, 1);
  assert.equal(result.traces[0].quantity, 10);
  assert.ok(!JSON.stringify(result).includes('secret-token'));
  assert.ok(result.traces[0].sourceHash);
  assert.equal(Object.hasOwn(result.traces[0], 'orderSource'), false);
});
test('native suffix model identities keep targets and row IDs stable across repeated catalog refreshes', (t) => {
  const f = fixture(t);
  f.config.mes.lines[0].groupsConfigured = true;
  f.config.mes.lines[0].groups = f.config.mes.lines[0].groups.slice(0, 1);
  f.config.productionUnits = ['ECD18010040', 'ECD18010040-B'].map((model, index) => ({
    line: 'A',
    model,
    dailyTarget: index + 100,
    staffing: { day: [], night: [], owners: [] },
  }));
  f.station([
    f.raw({ MODEL_NAME: 'ECD18010040' }),
    f.raw({ MODEL_NAME: 'ECD18010040-B', MO_NUMBER: 'WO2', PASS_QTY: 3 }),
  ]);
  const sources = f.db.prepare('SELECT * FROM mes_snapshots').all();
  let nextId = 500;
  const first = deriveMesCatalog(f.config, sources, () => nextId++);
  const second = deriveMesCatalog(first, sources, () => {
    throw new Error('Unchanged native identities must not allocate new rows');
  });
  assert.deepEqual(second, first);
  assert.deepEqual(
    second.productionUnits
      .filter((unit) => unit.line === 'A')
      .map((unit) => [unit.model, unit.dailyTarget]),
    [
      ['ECD18010040', 100],
      ['ECD18010040-B', 101],
    ],
  );
});

test('GROUPRECORD catalog rebuild is scoped, deduplicated and drops unreported mappings', (t) => {
  const f = fixture(t);
  f.station([f.raw()]);
  const historical = {
    id: 99,
    line: 'A',
    model: 'Legacy',
    station: 'Old',
    job: 'Job',
    active: true,
  };
  f.config.rows = [historical];
  const sources = f.db.prepare('SELECT * FROM mes_snapshots').all();
  let nextId = 100;
  const rebuilt = deriveMesCatalog(f.config, sources, () => nextId++);
  assert.deepEqual(rebuilt.models, ['ECD1']);
  assert.equal(Object.hasOwn(rebuilt.mesCatalog.models[0], 'descriptions'), false);
  assert.ok(rebuilt.stations.includes('PACKING CDBU'));
  // Saved records keep their own row snapshot: unreported mappings are dropped.
  assert.equal(
    rebuilt.rows.some((row) => row.id === 99),
    false,
  );
  assert.ok(rebuilt.rows.every((row) => row.job === null && !row.deleted));
  const again = deriveMesCatalog(rebuilt, sources, () => {
    throw new Error('Duplicate row allocation');
  });
  assert.deepEqual(again, rebuilt);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM mes_snapshots').get().n, 1);
});
test('versioned migrations are repeatable, checksummed and roll back failed schema changes', (t) => {
  const { db } = fixture(t);
  assert.deepEqual(applyDatabaseMigrations(db), []);
  const folder = mkdtempSync(path.join(tmpdir(), 'bp-migration-'));
  t.after(() => {
    if (
      !path.resolve(folder).startsWith(path.resolve(tmpdir()) + path.sep) ||
      !path.basename(folder).startsWith('bp-migration-')
    )
      throw new Error('Unsafe migration test cleanup');
    rmSync(folder, { recursive: true, force: true });
  });
  const directory = pathToFileURL(folder + path.sep);
  writeFileSync(
    path.join(folder, '999_failure.sql'),
    'CREATE TABLE rollback_probe(id integer); SELECT no_such_migration_function();',
  );
  assert.throws(() => applyDatabaseMigrations(db, directory));
  assert.equal(db.prepare("SELECT to_regclass('rollback_probe') AS probe").get().probe, null);
  assert.equal(
    db
      .prepare("SELECT count(*) AS n FROM schema_migrations WHERE version='999_failure.sql'")
      .get().n,
    0,
  );
});
