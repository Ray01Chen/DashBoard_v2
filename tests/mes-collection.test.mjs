import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  collectionConfig,
  collectionGroups,
  outputStationGroups,
  normalizeMesConfig,
  validMesConfig,
} from '../public/mes-config.js';
import {
  lineConfigurationMarkup,
  setLineOutputStations,
} from '../public/line-configuration.js';
import { postgresTestEnv, TestDatabase } from './test-database.mjs';
import { initializeDatabase } from '../database.mjs';
import { createMesSync } from '../mes-sync.mjs';
import { mesStatus } from '../mes-output.mjs';
import { groupRecordRequest } from './group-record-mock.mjs';

function fixture() {
  const config = {
    version: 1,
    lines: ['A', 'B', 'C'],
    stations: ['Pack', 'Test'],
    jobs: [],
    rows: ['A', 'B', 'C'].flatMap((line, index) =>
      ['Pack', 'Test'].map((station, offset) => ({
        id: index * 2 + offset + 1,
        line,
        station,
        model: 'M',
        active: true,
      })),
    ),
    productionUnits: ['A', 'B', 'C'].map((line) => ({ line, model: 'M' })),
    schedules: { day: [], night: [] },
    monitoring: {},
  };
  config.mes = normalizeMesConfig({ enabled: true }, config);
  return config;
}

test('enabled GROUPRECORD collection defaults to output totals and rejects obsolete modes', () => {
  const config = fixture();
  assert.ok(config.mes.lines.every((line) => line.stationCollectionMode === 'output'));
  assert.ok(validMesConfig(config.mes));
  config.mes.lines[0].stationCollectionMode = 'all';
  assert.equal(validMesConfig(config.mes), false);
  config.mes.lines[0].stationCollectionMode = 'output';
  for (const invalid of ['x', [1], ['a', 'a'], null]) {
    config.mes.lines[0].outputGroupIds = invalid;
    assert.equal(validMesConfig(config.mes), false, JSON.stringify(invalid));
  }
});

test('every active station is collected; output stations follow explicit or legacy sources', () => {
  const config = fixture();
  const line = config.mes.lines[0];
  assert.deepEqual(
    collectionGroups(config, line).map((group) => group.name),
    ['Pack', 'Test'],
    'One GROUPRECORD read returns every station',
  );
  assert.deepEqual(
    outputStationGroups(config, line),
    [],
    'Do not guess Pack or the last station',
  );
  config.monitoring.unitOutputSources = { '["A","M"]': 1 };
  assert.deepEqual(
    outputStationGroups(config, line).map((group) => group.name),
    ['Pack'],
  );
  config.rows.push({ id: 20, line: 'A', station: 'Test', model: 'M2', active: true });
  config.monitoring.unitOutputSources['["A","M2"]'] = 20;
  assert.deepEqual(
    outputStationGroups(config, line).map((group) => group.name),
    ['Pack', 'Test'],
  );
  line.outputGroupIds = [];
  assert.deepEqual(outputStationGroups(config, line), [], 'Explicit empty overrides legacy');
  line.outputGroupIds = [line.groups[1].id];
  assert.deepEqual(
    outputStationGroups(config, line).map((group) => group.name),
    ['Test'],
  );
  line.groups[1].active = false;
  assert.deepEqual(outputStationGroups(config, line), []);
  assert.deepEqual(
    collectionGroups(config, line).map((group) => group.name),
    ['Pack'],
  );
});

test('output scope is per line and leaves full settings catalogs intact in every language', () => {
  const config = fixture();
  const line = config.mes.lines[0];
  assert.equal(setLineOutputStations(config, 'A', [line.groups[0].id]), true);
  assert.equal(setLineOutputStations(config, 'B', [config.mes.lines[1].groups[1].id]), true);
  config.mesCatalog = {
    stations: ['Pack', 'Test'],
    stationRoutes: [
      { line: 'A', station: 'Pack' },
      { line: 'A', station: 'Test' },
      { line: 'B', station: 'Test' },
    ],
  };
  const before = structuredClone(config);
  const projected = collectionConfig(config);
  assert.deepEqual(
    projected.rows.filter((row) => row.line === 'A').map((row) => row.station),
    ['Pack'],
  );
  assert.deepEqual(
    projected.rows.filter((row) => row.line === 'B').map((row) => row.station),
    ['Test'],
  );
  assert.equal(
    projected.mesCatalog.stationRoutes.some(
      (route) => route.line === 'A' && route.station === 'Test',
    ),
    false,
  );
  const everything = collectionConfig(config, 'collection');
  assert.deepEqual(
    everything.rows.filter((row) => row.line === 'A').map((row) => row.station),
    ['Pack', 'Test'],
  );
  assert.deepEqual(config, before);
  for (const language of ['en', 'zh', 'th']) {
    const html = lineConfigurationMarkup({
      draft: config,
      language,
      selectedLine: 'A',
      esc: String,
    });
    assert.doesNotMatch(html, /data-line-collection-mode|data-line-station-collect/);
    assert.match(html, /data-line-output-ids/);
    assert.match(html, /Test/, 'The configuration catalog must allow changing the source');
  }
  assert.deepEqual(config, before);
});

test('large historical mapping catalogs retain the exact selected station scope without changing stored rows', () => {
  const config = fixture();
  config.mes.lines[0].outputGroupIds = [config.mes.lines[0].groups[0].id];
  config.rows.push(
    ...Array.from({ length: 30000 }, (_, index) => ({
      id: index + 100,
      line: 'C',
      station: 'Test',
      model: 'OLD',
      active: false,
      deleted: true,
    })),
  );
  const result = collectionConfig(config);
  assert.deepEqual(
    result.rows.map((row) => row.id),
    [1],
  );
  assert.deepEqual(
    result.mes.lines.map((line) => line.groups.map((group) => group.name)),
    [['Pack'], [], []],
  );
  assert.equal(config.rows.length, 30006);
  assert.equal(result.lineAvailability.C.at(-1), 'lineOutputNotConfigured');
});

test('real scheduler reads every enabled line once per hour and deactivates disabled lines without losing snapshots', async (t) => {
  const key = 'station-collection-' + randomUUID();
  postgresTestEnv(key);
  const db = new TestDatabase(key);
  initializeDatabase(db);
  t.after(() => db.close());
  const config = fixture();
  config.mes.lines[0].outputGroupIds = [config.mes.lines[0].groups[0].id];
  config.mes.lines[1].outputGroupIds = [config.mes.lines[1].groups[0].id];
  config.mes.lines[2].outputGroupIds = [];
  const save = () =>
    db
      .prepare(
        'INSERT INTO site_settings(site_id,value) VALUES(1,?) ON CONFLICT(site_id) DO UPDATE SET value=excluded.value',
      )
      .run(JSON.stringify(config));
  save();
  const calls = [];
  const options = {
    options: db.options,
    headers: {},
    now: () => new Date('2026-11-25T10:30:00+07:00'),
    fetcher: async (input) => {
      const request = groupRecordRequest(input);
      calls.push(request);
      return Response.json({
        RESULT: 'OK',
        MESSAGE: ['Pack', 'Test'].map((group) => ({
          LINE_NAME: request.line,
          GROUP_NAME: group,
          MO_NUMBER: 'MO',
          MODEL_NAME: 'M',
          PASS_QTY: 1,
          FAIL_QTY: 0,
          REPASS_QTY: 0,
          REFAIL_QTY: 0,
          LASTDATE: request.start + ':10',
        })),
      });
    },
  };
  let scheduler = createMesSync(options);
  t.after(() => scheduler.stop());
  const current = () =>
    calls
      .filter((call) => call.start === '2026-11-25 10:00')
      .map((call) => call.line)
      .sort();
  await scheduler.tick();
  // A line without output stations is still read: its stations come from the API.
  assert.deepEqual(current(), ['A', 'B', 'C']);
  assert.deepEqual(
    mesStatus(db, config)
      .jobs.map((job) => [job.line, job.station])
      .sort(),
    [
      ['A', ''],
      ['B', ''],
      ['C', ''],
    ],
  );
  const snapshots = () =>
    db.prepare("SELECT count(*)::int AS n FROM mes_snapshots WHERE kind='station'").get().n;
  const count = snapshots();
  assert.equal(count, 6, 'One daily snapshot per line station');
  config.mes.lines[0].enabled = false;
  config.version++;
  save();
  await scheduler.stop();
  scheduler = createMesSync(options);
  calls.length = 0;
  db.exec(
    "UPDATE mes_sync_jobs SET next_due_at=now()-interval '2 minutes' WHERE kind='station'",
  );
  await scheduler.tick();
  assert.deepEqual(current(), ['B', 'C']);
  assert.equal(
    db.prepare('SELECT active FROM mes_sync_jobs WHERE identity=?').get(config.mes.lines[0].id)
      .active,
    false,
  );
  assert.equal(snapshots(), count, 'Disabling a line keeps its saved data');
});
