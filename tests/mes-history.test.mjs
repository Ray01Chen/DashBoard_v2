import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { initializeDatabase } from '../database.mjs';
import { createMesSync } from '../mes-sync.mjs';
import {
  detHpMapping,
  stationEvents,
  mergeStationData,
  stationFactKey,
  stationFactOwners,
} from '../mes-adapter.mjs';
import { hourlyMesReport } from '../mes-hourly.mjs';
import { mesProduction } from '../mes-output.mjs';
import { normalizeMesConfig } from '../public/mes-config.js';
import { selectMesProduction, mesProductionMarkup } from '../public/mes-settings.js';
import { TestDatabase, postgresTestEnv } from './test-database.mjs';
import { groupRecordRequest } from './group-record-mock.mjs';

const fact = (date, section = '08:00-09:00', mo = 'MO-1', model = 'MODEL-1', pass = 10) => ({
  LINE_NAME: 'CD3-07',
  GROUP_NAME: 'PACKING CDBU',
  WORK_DATE: date,
  MO_NUMBER: mo,
  MODEL_NAME: model,
  SECTION: section,
  PASS_QTY: pass,
  FAIL_QTY: 0,
  REPASS_QTY: 0,
  REFAIL_QTY: 0,
  LASTDATE:
    date.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3') + ' ' + section.slice(0, 5) + ':01',
});
const request = {
  factory: 'DET_HP',
  lineId: 'line-a',
  lineName: 'CD3-07',
  groupName: 'PACKING CDBU',
  mappingVersion: 'v1',
};

test('fact ownership keeps different line identities separate and retains genuine timestamp conflicts', () => {
  const a = {
    query_date: '20261130',
    request,
    synced_at: '2026-12-01T01:00:00Z',
    normalized: { sections: [{ id: 'fact', quantity: 1 }] },
  };
  const b = {
    ...a,
    request: { ...request, lineId: 'different-line' },
    normalized: { sections: [{ id: 'fact', quantity: 2 }] },
  };
  assert.equal(stationFactOwners([a, b]).size, 2, 'Do not infer ownership from display names');
  b.request = request;
  const conflicts = stationFactOwners([a, b]);
  assert.equal(conflicts.get(stationFactKey(a, 'fact')).ambiguous, true);
  b.synced_at = '2026-12-01T02:00:00Z';
  const owners = stationFactOwners([a, b]);
  assert.equal(owners.get(stationFactKey(a, 'fact')).source, b);
  assert.equal(owners.get(stationFactKey(a, 'fact')).ambiguous, false);
});

test('period upserts retain earlier facts, correct a key, preserve observation time and exact raw response', () => {
  const first = [fact('20261130'), fact('20261130', '20:00-21:00', 'MO-2', 'MODEL-2', 4)];
  const initial = mergeStationData(
    null,
    [first],
    stationEvents([first], detHpMapping.station, '20261130', request),
    request,
    '2026-11-30T16:00:00Z',
  );
  const previous = {
    payload: { request, pages: initial.pages, effectivePages: initial.effectivePages },
    normalized: initial.normalized,
  };
  const corrected = [fact('20261130', '08:00-09:00', 'MO-1', 'MODEL-1', 12)];
  const next = mergeStationData(
    previous,
    [corrected],
    stationEvents([corrected], detHpMapping.station, '20261130', request),
    request,
    '2026-12-01T03:00:00Z',
  );
  assert.equal(next.normalized.sections.length, 2);
  assert.equal(
    next.normalized.sections.reduce((sum, row) => sum + row.quantity, 0),
    16,
  );
  assert.deepEqual(next.pages, [corrected]);
  assert.equal(next.effectivePages[0].length, 2);
  assert.equal(
    next.normalized.sections.find((row) => row.mo === 'MO-2').fetchedAt,
    '2026-11-30T16:00:00Z',
  );
  assert.equal(
    next.normalized.sections.find((row) => row.mo === 'MO-1').fetchedAt,
    '2026-12-01T03:00:00Z',
  );
  const repeated = mergeStationData(
    { payload: { request, ...next }, normalized: next.normalized },
    [corrected],
    stationEvents([corrected], detHpMapping.station, '20261130', request),
    request,
    '2026-12-01T04:00:00Z',
  );
  assert.equal(
    repeated.normalized.sections.reduce((sum, row) => sum + row.quantity, 0),
    16,
  );
  const moved = mergeStationData(
    previous,
    [corrected],
    stationEvents([corrected], detHpMapping.station, '20261130', request),
    { ...request, factory: 'OTHER' },
    '2026-12-01T04:00:00Z',
  );
  assert.equal(moved.normalized.sections.length, 1, 'Never merge another MES route');
});

test('real PostgreSQL GROUPRECORD collection reads hours, backfills ended hours and keeps earlier hours', async (t) => {
  const key = 'mes-history-' + randomUUID();
  postgresTestEnv(key);
  const db = new TestDatabase(key);
  initializeDatabase(db);
  t.after(() => db.close());
  const config = {
    version: 1,
    plant: 'BP9',
    lines: ['Missing first', 'CD3-07', 'Missing last'],
    models: [],
    stations: [],
    jobs: [],
    rows: [],
    productionUnits: [],
    schedules: {
      day: [{ id: 'd', kind: 'production', start: '00:00', end: '12:00' }],
      night: [{ id: 'n', kind: 'production', start: '12:00', end: '00:00' }],
    },
    monitoring: { groups: [], outputSources: {}, unitOutputSources: {} },
  };
  config.mes = normalizeMesConfig(
    { enabled: true, hourly: true, managedCatalogs: true },
    config,
  );
  const line = config.mes.lines[1];
  for (const item of config.mes.lines) item.enabled = item === line;
  db.prepare('INSERT INTO site_settings(site_id,value) VALUES(1,?)').run(
    JSON.stringify(config),
  );
  // Rows per Thai hour; each GROUPRECORD row is one MO/model/station of that hour.
  const hours = {
    8: [['PACKING CDBU', 'MO-1', 'MODEL-1', 10]],
    9: [['PACKING CDBU', 'MO-2', 'MODEL-2', 4]],
  };
  const calls = [];
  let clock = Date.parse('2026-12-01T12:05:00+07:00');
  let limited = false;
  const options = {
    options: db.options,
    headers: {},
    now: () => new Date(clock),
    fetcher: async (input) => {
      const request = groupRecordRequest(input);
      calls.push(request);
      if (limited)
        return new Response('{}', { status: 429, headers: { 'Retry-After': '120' } });
      const hour = Number(request.start.slice(11, 13));
      return Response.json({
        RESULT: 'OK',
        MESSAGE: (hours[hour] || []).map(([group, mo, model, pass]) => ({
          LINE_NAME: request.line,
          MO_NUMBER: mo,
          MODEL_NAME: model,
          GROUP_NAME: group,
          PASS_QTY: pass,
          FAIL_QTY: 0,
          REPASS_QTY: 0,
          REFAIL_QTY: 0,
          LASTDATE: request.start + ':30',
        })),
      });
    },
  };
  let sync = createMesSync(options);
  t.after(() => sync.stop());
  await sync.tick();
  // Current hour, the previous hour (first 10 minutes), then 3 backfilled ended hours.
  assert.deepEqual(
    calls.map((call) => call.start),
    [
      '2026-12-01 12:00',
      '2026-12-01 11:00',
      '2026-12-01 10:00',
      '2026-12-01 09:00',
      '2026-12-01 08:00',
    ],
  );
  assert.ok(calls.every((call) => call.factory === 'DET_HP' && call.line === 'CD3-07'));
  assert.equal(calls[0].end, '2026-12-01 13:00');
  const savedConfig = () =>
    JSON.parse(db.prepare('SELECT value FROM site_settings WHERE site_id=1').get().value);
  const saved = savedConfig();
  assert.deepEqual(
    saved.mes.lines[1].groups.map((group) => group.name),
    ['PACKING CDBU'],
    'Stations come from GROUP_NAME',
  );
  assert.ok(saved.models.includes('MODEL-1') && saved.models.includes('MODEL-2'));
  const report = (date, shift = 'all') =>
    hourlyMesReport(db, savedConfig(), date, shift, clock);
  const quantity = (value) =>
    value.records
      .flatMap((row) => row.slots)
      .reduce((sum, slot) => sum + (slot.actual ?? 0), 0);
  assert.equal(quantity(report('2026-12-01')), 14);
  assert.equal(
    mesProduction(db, savedConfig(), '2026-12-01').stations.reduce(
      (sum, row) => sum + row.passQty,
      0,
    ),
    14,
  );
  assert.deepEqual(report('2026-12-01').reportConfig.lines, config.lines);
  const before = calls.length;
  await sync.stop();
  sync = createMesSync(options);
  await sync.tick();
  assert.equal(calls.length, before, 'Restart does not repeat requests before they are due');
  // 20 minutes later: the current hour, 11:00 once more (read before it settled at
  // 12:10), then the backfill continues with older hours never read.
  clock += 20 * 60000;
  hours[12] = [['PACKING CDBU', 'MO-1', 'MODEL-1', 2]];
  db.exec("UPDATE mes_sync_jobs SET next_due_at=now()-interval '1 minute'");
  await sync.tick();
  assert.deepEqual(
    calls.slice(before).map((call) => call.start),
    ['2026-12-01 12:00', '2026-12-01 11:00', '2026-12-01 07:00', '2026-12-01 06:00'],
  );
  assert.equal(quantity(report('2026-12-01')), 16);
  // Re-reading an hour replaces that hour only; an empty answer clears it.
  hours[12] = [['PACKING CDBU', 'MO-1', 'MODEL-1', 5]];
  db.exec("UPDATE mes_sync_jobs SET next_due_at=now()-interval '1 minute'");
  await sync.tick();
  assert.equal(quantity(report('2026-12-01')), 19, 'Correction replaces one hour');
  hours[12] = [];
  db.exec("UPDATE mes_sync_jobs SET next_due_at=now()-interval '1 minute'");
  await sync.tick();
  assert.equal(quantity(report('2026-12-01')), 14, 'Earlier hours survive an empty hour');
  assert.equal(
    db
      .prepare('SELECT count(*)::int AS n FROM mes_sync_jobs WHERE lease_token IS NOT NULL')
      .get().n,
    0,
  );
  // Concurrent workers cannot both claim the line; a 429 cools the job down.
  limited = true;
  db.exec("UPDATE mes_sync_jobs SET next_due_at=now()-interval '1 minute'");
  const concurrent = createMesSync(options);
  t.after(() => concurrent.stop());
  const beforeLimit = calls.length;
  await Promise.all([sync.tick(), concurrent.tick()]);
  assert.equal(calls.length, beforeLimit + 1, 'Independent workers cannot double claim a line');
  assert.equal(
    db
      .prepare("SELECT count(*)::int AS n FROM mes_sync_attempts WHERE error='MES HTTP 429'")
      .get().n,
    1,
  );
  assert.equal(quantity(report('2026-12-01')), 14, 'A failed request keeps stored facts');
  await sync.stop();
  sync = createMesSync(options);
  await sync.tick();
  assert.equal(calls.length, beforeLimit + 1, 'The cooldown survives a worker restart');
});

test('GROUPRECORD source table supports query, scope, numeric sorting and bounded pages in every language', () => {
  const production = {
    date: '2026-11-30',
    orders: [{ lineName: 'A', moNumber: 'MO-1', model: 'M' }],
    lines: [{ line: 'A', model: 'M', fields: { DL_COUNT: 56 } }],
    stations: [
      {
        line: 'A',
        station: 'PACK',
        sections: Array.from({ length: 32 }, (_, index) => ({
          mo: 'MO-' + index,
          model: 'M',
          quantity: index,
          start: '2026-11-30T01:00:00Z',
          end: '2026-11-30T01:30:00Z',
        })),
      },
    ],
  };
  assert.equal(
    selectMesProduction(production, { sort: 'quantity', direction: 'desc' })[0].quantity,
    31,
  );
  assert.equal(selectMesProduction(production, { query: 'MO-31' }).length, 1);
  assert.equal(selectMesProduction(production, { lines: ['B'] }).length, 0);
  for (const language of ['en', 'zh', 'th']) {
    for (const view of ['facts']) {
      const html = mesProductionMarkup(production, language, String, { view });
      assert.match(html, /data-source-sort/);
      assert.match(html, /data-source-query/);
      assert.doesNotMatch(html, /data-action="mes-sync-now"|undefined/);
    }
    const html = mesProductionMarkup(production, language, String);
    assert.equal(
      (html.match(/<tr>/g) || []).length,
      26,
      'Only 25 source records plus the heading are rendered',
    );
    assert.match(html, /1 \/ 2/);
  }
});
