import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  detHpMapping,
  stationEvents,
  mergeStationData,
  stationObservationActivity,
} from '../mes-adapter.mjs';
import { normalizeMesConfig } from '../public/mes-config.js';
import { defaultMonitoring, buildLineMonitor } from '../public/monitor.js';
import { hourlyMesReport } from '../mes-hourly.mjs';
import { createMesSync } from '../mes-sync.mjs';
import { aggregateMonitorSeries, trendSvg } from '../public/dashboard.js';
import { initializeDatabase } from '../database.mjs';
import { postgresTestEnv, TestDatabase } from './test-database.mjs';
import { groupRecordRequest } from './group-record-mock.mjs';

const route = { factory: 'DET_HP', lineId: 'line-a', lineName: 'A', groupName: 'Pack' };
const raw = (quantity, at, section = '08:00-09:00', model = 'M1', mo = 'MO-1') => ({
  LINE_NAME: 'A',
  GROUP_NAME: 'Pack',
  WORK_DATE: '20261201',
  SECTION: section,
  MO_NUMBER: mo,
  MODEL_NAME: model,
  PASS_QTY: quantity,
  FAIL_QTY: 0,
  REPASS_QTY: 0,
  REFAIL_QTY: 0,
  LASTDATE: `2026-12-01 ${at}`,
});
function update(previous, rows, at, options) {
  const pages = [rows];
  const result = mergeStationData(
    previous,
    pages,
    stationEvents(pages, detHpMapping.station, '20261201', route),
    route,
    at,
    options,
  );
  return {
    payload: { request: route, pages, effectivePages: result.effectivePages },
    normalized: result.normalized,
    synced_at: at,
    query_date: '20261201',
  };
}

test('unchanged quantities, downwards corrections and historical backfill never reset the last production time', () => {
  let saved = update(null, [raw(10, '08:10:00')], '2026-12-01T01:11:00Z');
  saved = update(saved, [raw(10, '08:20:00')], '2026-12-01T01:21:00Z');
  assert.equal(saved.normalized.sections[0].lastIncreaseAt, '2026-12-01T01:10:00.000Z');
  saved = update(saved, [raw(12, '08:25:00')], '2026-12-01T01:26:00Z');
  assert.equal(saved.normalized.sections[0].lastIncreaseAt, '2026-12-01T01:25:00.000Z');
  saved = update(saved, [raw(8, '08:29:00')], '2026-12-01T01:30:00Z');
  assert.equal(saved.normalized.sections[0].lastIncreaseAt, '2026-12-01T01:25:00.000Z');
  saved = update(saved, [raw(1, '09:05:00', '09:00-10:00')], '2026-12-01T02:06:00Z');
  assert.equal(
    saved.normalized.sections.at(-1).lastIncreaseAt,
    '2026-12-01T02:05:00.000Z',
    'A smaller count in a new period is new production',
  );
  saved = update(saved, [raw(99, '07:59:00', '07:00-08:00')], '2026-12-01T03:00:00Z');
  saved = update(saved, [], '2026-12-01T04:00:00Z');
  assert.equal(
    saved.normalized.sections
      .map((item) => item.lastIncreaseAt)
      .sort()
      .at(-1),
    '2026-12-01T02:05:00.000Z',
  );
  assert.equal(saved.normalized.sections.length, 3);
});

test('idle observations compare saved polls, never source LASTDATE or the shift start', () => {
  const state = (saved, model = 'M1', at = saved.synced_at) =>
    stationObservationActivity([JSON.parse(JSON.stringify(saved))], model, Date.parse(at));
  let saved = update(null, [raw(10, '08:10:00')], '2026-12-01T02:00:00Z');
  assert.equal(state(saved).observationStartedAt, '2026-12-01T02:00:00Z');
  assert.equal(state(saved).lastIncreaseAt, null, 'First fetch establishes a baseline');
  assert.equal(state(saved).comparedAt, null);
  saved = update(saved, [raw(10, '08:15:00')], '2026-12-01T02:05:00Z');
  assert.equal(state(saved).observationStartedAt, '2026-12-01T02:00:00Z');
  assert.equal(state(saved).comparedAt, '2026-12-01T02:05:00Z');
  assert.equal(
    state(saved).lastIncreaseAt,
    null,
    'LASTDATE-only changes do not indicate output',
  );
  saved = update(saved, [raw(4, '09:07:00', '09:00-10:00')], '2026-12-01T02:10:00Z');
  assert.equal(
    state(saved).lastIncreaseAt,
    '2026-12-01T02:10:00Z',
    'A smaller new-period quantity is production',
  );
  saved = update(saved, [raw(5, '09:08:00', '09:00-10:00')], '2026-12-01T02:15:00Z');
  assert.equal(
    state(saved).lastIncreaseAt,
    '2026-12-01T02:15:00Z',
    'Count increase uses observation time',
  );
  saved = update(saved, [raw(3, '09:09:00', '09:00-10:00')], '2026-12-01T02:20:00Z');
  assert.equal(state(saved).lastIncreaseAt, '2026-12-01T02:15:00Z');
  saved = update(
    saved,
    [raw(99, '07:59:00', '07:00-08:00'), raw(3, '09:09:00', '09:00-10:00')],
    '2026-12-01T02:25:00Z',
  );
  assert.equal(
    state(saved).lastIncreaseAt,
    '2026-12-01T02:15:00Z',
    'Old missing periods are not live output',
  );
  saved = update(saved, [], '2026-12-01T02:30:00Z');
  assert.equal(
    state(saved).observedAt,
    '2026-12-01T02:25:00Z',
    'Empty responses cannot confirm unchanged production',
  );
  saved = update(saved, [raw(3, '09:09:00', '09:00-10:00')], '2026-12-01T02:40:00Z');
  assert.equal(
    state(saved).observationStartedAt,
    '2026-12-01T02:40:00Z',
    'A collection outage is not confirmed idle time',
  );
  saved = update(saved, [raw(3, '09:09:00', '09:00-10:00')], '2026-12-01T02:45:00Z', {
    interrupted: true,
  });
  assert.equal(state(saved).observationStartedAt, '2026-12-01T02:45:00Z');
  assert.equal(state(saved).lastIncreaseAt, null);
  assert.equal(state(saved).comparedAt, null);
  assert.equal(
    state(saved, 'M2').observedAt,
    undefined,
    'Models cannot borrow another model’s comparison',
  );
  assert.equal(
    state(saved, 'M1', '2026-12-02T02:45:00Z').observedAt,
    undefined,
    'Historical repair is not a current-day sample',
  );
});

test('real PostgreSQL collection captures the manual line target for models first seen after midnight', async (t) => {
  const key = 'station-overnight-target-' + randomUUID();
  postgresTestEnv(key);
  const db = new TestDatabase(key);
  initializeDatabase(db);
  t.after(() => db.close());
  const config = {
    version: 1,
    lines: ['A'],
    models: ['M1'],
    stations: ['Pack'],
    jobs: [],
    rows: [{ id: 1, line: 'A', model: 'M1', station: 'Pack', active: true }],
    productionUnits: [{ line: 'A', model: 'M1', dailyTarget: null }],
    lineTargetOverrides: { A: 400 },
    schedules: {
      day: [{ id: 'd', kind: 'production', start: '08:00', end: '09:00' }],
      night: [
        { id: 'n', kind: 'production', start: '20:00', end: '21:00' },
        { id: 'b', kind: 'break', start: '21:00', end: '22:00' },
        { id: 'n2', kind: 'production', start: '22:00', end: '07:00' },
      ],
    },
  };
  config.monitoring = defaultMonitoring(config);
  config.mes = normalizeMesConfig({ enabled: true, hourly: true }, config);
  config.mes.lines[0].outputGroupIds = [config.mes.lines[0].groups[0].id];
  db.prepare('INSERT INTO site_settings(site_id,value) VALUES(1,?)').run(
    JSON.stringify(config),
  );
  let at = '2026-12-01T23:50:00+07:00';
  const sync = createMesSync({
    options: db.options,
    headers: {},
    now: () => new Date(at),
    fetcher: async (input) => {
      const { line, start } = groupRecordRequest(input);
      // M1 is produced at 20:00 on Dec 1; M2 first appears after midnight.
      const output = { '2026-12-01 20:00': ['M1', 10], '2026-12-02 00:00': ['M2', 3] }[start];
      return Response.json({
        RESULT: 'OK',
        MESSAGE: output
          ? [
              {
                LINE_NAME: line,
                GROUP_NAME: 'Pack',
                MO_NUMBER: 'MO-1',
                MODEL_NAME: output[0],
                PASS_QTY: output[1],
                FAIL_QTY: 0,
                REPASS_QTY: 0,
                REFAIL_QTY: 0,
                LASTDATE: start + ':29',
              },
            ]
          : [],
      });
    },
  });
  t.after(() => sync.stop());
  await sync.tick();
  const first = db
    .prepare("SELECT normalized FROM mes_snapshots WHERE query_date='20261201'")
    .get().normalized.context;
  assert.equal(first.lineDailyTarget, 400);
  assert.deepEqual(
    first.productionUnits.map((unit) => unit.model),
    ['M1'],
  );
  // Start from the stored settings: the first read marked its stations as reported.
  Object.assign(
    config,
    JSON.parse(db.prepare('SELECT value FROM site_settings WHERE site_id=1').get().value),
  );
  config.schedules.night[1].includeTarget = true;
  config.version++;
  db.prepare('UPDATE site_settings SET value=? WHERE site_id=1').run(JSON.stringify(config));
  at = '2026-12-01T23:55:00+07:00';
  db.exec('UPDATE mes_sync_jobs SET next_due_at=now()');
  await sync.tick();
  const published = db
    .prepare("SELECT normalized FROM mes_snapshots WHERE query_date='20261201'")
    .get().normalized.context;
  assert.equal(published.schedule.find((slot) => slot.id === 'b').includeTarget, true);
  assert.equal(published.configVersion, config.version);
  at = '2026-12-02T01:05:00+07:00';
  db.exec('UPDATE mes_sync_jobs SET next_due_at=now()');
  await sync.tick();
  assert.equal(
    db.prepare("SELECT normalized FROM mes_snapshots WHERE query_date='20261202'").get()
      .normalized.context.lineDailyTarget,
    400,
  );
  const latest = JSON.parse(
    db.prepare('SELECT value FROM site_settings WHERE site_id=1').get().value,
  );
  latest.lineTargetOverrides.A = 900;
  latest.schedules.night[1].includeTarget = false;
  const report = hourlyMesReport(
    db,
    latest,
    '2026-12-01',
    'all',
    Date.parse('2026-12-02T08:30:00+07:00'),
  );
  assert.deepEqual(
    report.records.map((record) => record.rowSnapshot.model),
    ['M1', 'M2'],
  );
  for (const record of report.records) {
    assert.equal(record.sourceDailyTarget, 400);
    assert.equal(record.dailyTarget, 400);
    assert.ok(
      record.slots.find((slot) => slot.hour === 21).target > 0,
      'The active-day break setting survives after the production day ends',
    );
  }
  assert.deepEqual(
    report.records.map((record) =>
      record.slots.reduce((sum, slot) => sum + (slot.actual || 0), 0),
    ),
    [10, 3],
  );
  assert.deepEqual(
    db.prepare("SELECT normalized FROM mes_snapshots WHERE query_date='20261201'").get()
      .normalized.context,
    published,
  );
  db.prepare('UPDATE site_settings SET value=? WHERE site_id=1').run(
    JSON.stringify({ ...latest, version: latest.version + 1 }),
  );
  at = '2026-12-02T09:00:00+07:00';
  db.exec('UPDATE mes_sync_jobs SET next_due_at=now()');
  await sync.tick();
  assert.deepEqual(
    db.prepare("SELECT normalized FROM mes_snapshots WHERE query_date='20261201'").get()
      .normalized.context,
    published,
  );
});

test('real PostgreSQL reports apply the complete manual line target to each model', (t) => {
  const key = 'station-target-' + randomUUID();
  postgresTestEnv(key);
  const db = new TestDatabase(key);
  initializeDatabase(db);
  t.after(() => db.close());
  const config = {
    version: 1,
    lines: ['A'],
    models: ['M1', 'M2'],
    stations: ['Pack'],
    jobs: [],
    rows: [
      { id: 1, line: 'A', station: 'Pack', model: 'M1', active: true },
      { id: 2, line: 'A', station: 'Pack', model: 'M2', active: true },
    ],
    productionUnits: ['M1', 'M2'].map((model) => ({ line: 'A', model, dailyTarget: null })),
    lineTargetOverrides: { A: 400 },
    schedules: {
      day: [{ id: 'd', kind: 'production', start: '08:00', end: '09:00' }],
      night: [{ id: 'n', kind: 'production', start: '20:00', end: '21:00' }],
    },
  };
  config.monitoring = defaultMonitoring(config);
  config.mes = normalizeMesConfig(
    { enabled: true, hourly: true, managedCatalogs: true },
    config,
  );
  const line = config.mes.lines[0];
  line.id = route.lineId;
  line.outputGroupIds = [line.groups[0].id];
  const rows = [raw(10, '08:10:00'), raw(3, '08:20:00', '08:00-09:00', 'M2')];
  const saved = update(null, rows, '2026-12-01T02:00:00Z');
  db.prepare(
    "INSERT INTO mes_snapshots(site_id,kind,identity,query_date,payload,normalized,source_hash) VALUES(1,'station',?,'20261201',?,?,'fixture')",
  ).run(line.groups[0].id, JSON.stringify(saved.payload), JSON.stringify(saved.normalized));
  const now = Date.parse('2026-12-01T08:45:00+07:00');
  const report = hourlyMesReport(db, config, '2026-12-01', 'day', now);
  const cards = buildLineMonitor(
    report.reportConfig,
    report.records,
    '2026-12-01',
    'day',
    report.activity,
    now,
  );
  assert.equal(cards.length, 2);
  for (const card of cards) {
    const hour = card.series.find((slot) => slot.start === '08:00');
    assert.equal(hour.target, 200);
    assert.equal(card.target, 200, 'Each model receives the complete day-shift target');
    const svg = trendSvg(
      card.series.map((slot) => ({
        ...slot,
        target: slot.target,
        slot,
      })),
      {
        t: (key) => key,
        esc: String,
        number: String,
        config: report.reportConfig,
      },
      true,
    );
    assert.match(svg, /aria-label="hourlyTrend"/);
    assert.match(svg, /class="trend-target"[^>]+d="M/);
  }
  const aggregate = aggregateMonitorSeries(cards, []);
  assert.equal(aggregate.find((item) => item.slot.start === '08:00').target, 400);
  assert.equal(aggregate.find((item) => item.slot.start === '08:00').actual, 13);
  config.lineTargetOverrides.A = 0;
  const zero = hourlyMesReport(db, config, '2026-12-01', 'day', now);
  const zeroCards = buildLineMonitor(
    zero.reportConfig,
    zero.records,
    '2026-12-01',
    'day',
    zero.activity,
    now,
  );
  assert.equal(zeroCards[0].series.find((slot) => slot.start === '08:00').target, 0);

  const persist = (snapshot) =>
    db
      .prepare(
        "UPDATE mes_snapshots SET payload=?,normalized=?,synced_at=? WHERE site_id=1 AND kind='station' AND identity=? AND query_date='20261201'",
      )
      .run(
        JSON.stringify(snapshot.payload),
        JSON.stringify(snapshot.normalized),
        snapshot.synced_at,
        line.groups[0].id,
      );
  const monitored = (at) => {
    const time = Date.parse(at);
    const view = hourlyMesReport(db, config, '2026-12-01', 'day', time);
    return buildLineMonitor(
      view.reportConfig,
      view.records,
      '2026-12-01',
      'day',
      view.activity,
      time,
    );
  };
  let observation = update(null, rows, '2026-12-01T01:40:00Z');
  persist(observation);
  assert.equal(monitored('2026-12-01T01:45:00Z')[0].idleSeconds, null);
  observation = update(observation, rows, '2026-12-01T01:45:00Z');
  persist(observation);
  assert.equal(monitored('2026-12-01T01:45:00Z')[0].idleSeconds, 300);
  observation = update(
    observation,
    [...rows, raw(1, '08:46:00', '08:00-09:00', 'M1', 'MO-2')],
    '2026-12-01T01:47:00Z',
  );
  persist(observation);
  let monitoredCards = monitored('2026-12-01T01:48:00Z');
  assert.equal(monitoredCards.find((card) => card.model === 'M1').idleSeconds, 60);
  assert.equal(
    monitoredCards.find((card) => card.model === 'M2').idleSeconds,
    480,
    'Another model’s new output does not reset this model',
  );
  const restarted = new TestDatabase(key);
  try {
    const view = hourlyMesReport(
      restarted,
      config,
      '2026-12-01',
      'day',
      Date.parse('2026-12-01T01:49:00Z'),
    );
    monitoredCards = buildLineMonitor(
      view.reportConfig,
      view.records,
      '2026-12-01',
      'day',
      view.activity,
      Date.parse('2026-12-01T01:49:00Z'),
    );
    assert.equal(
      monitoredCards.find((card) => card.model === 'M1').idleSeconds,
      120,
      'Reopening PostgreSQL preserves the comparison baseline',
    );
  } finally {
    restarted.close();
  }

  config.monitoring.rules.forEach((rule) => (rule.enabled = rule.type === 'idle'));
  const card = (at) => monitored(at).find((item) => item.model === 'M1');
  const currentRows = [...rows, raw(1, '08:46:00', '08:00-09:00', 'M1', 'MO-2')];
  for (const [at, seconds, color] of [
    ['2026-12-01T01:50:00Z', 180, null],
    ['2026-12-01T01:52:00Z', 300, 'yellow'],
    ['2026-12-01T01:57:00Z', 600, 'red'],
  ]) {
    observation = update(observation, currentRows, at);
    persist(observation);
    const result = card(at);
    assert.equal(result.idleSeconds, seconds, 'Unchanged polls retain the last increase');
    assert.equal(result.rule?.color ?? null, color);
    assert.equal(result.blink, color !== null);
  }
  observation = update(
    observation,
    [...rows, raw(2, '08:46:00', '08:00-09:00', 'M1', 'MO-2')],
    '2026-12-01T01:58:00Z',
  );
  persist(observation);
  let result = card('2026-12-01T01:58:00Z');
  assert.equal(result.idleSeconds, 0, 'A saved increase clears idle immediately');
  assert.equal(result.rule, null);
  assert.equal(result.blink, false);

  observation = update(
    observation,
    [raw(11, '08:10:00'), raw(2, '08:46:00', '08:00-09:00', 'M1', 'MO-2')],
    '2026-12-01T01:59:00Z',
  );
  persist(observation);
  result = card('2026-12-01T01:59:00Z');
  assert.equal(
    result.idleSeconds,
    0,
    'An existing period increasing between successful polls counts',
  );
  assert.equal(result.rule, null);
  assert.equal(result.blink, false);
});
