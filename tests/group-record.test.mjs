import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import {
  requestUrl,
  hourWindow,
  dayWindows,
  groupRecordRows,
  stationEvents,
  detHpMapping,
  mergeStationData,
} from '../mes-adapter.mjs';
import { randomUUID } from 'node:crypto';
import { lineWindows } from '../mes-sync.mjs';
import { initializeDatabase } from '../database.mjs';
import { applyDatabaseMigrations } from '../database-migrations.mjs';
import { postgresTestEnv, TestDatabase } from './test-database.mjs';
import { deriveMesCatalog, discoverLineGroups } from '../mes-catalog.mjs';
import {
  normalizeMesConfig,
  outputStationGroups,
  collectionGroups,
  validMesConfig,
} from '../public/mes-config.js';
import {
  setLineOutputStations,
  lineConfigurationMarkup,
  lineConfigurationMessages,
} from '../public/line-configuration.js';
import { monitorRecomputeDue } from '../public/monitor.js';

const root = new URL('../', import.meta.url);
const read = (file) => readFileSync(new URL(file, root), 'utf8');
const at = (text) => Date.parse(text + '+07:00');
const sample = JSON.parse(read('tests/fixtures-group-record.json'));
const request = { factory: 'DET_HP', lineId: 'line-1', lineName: 'CDS3-01' };

test('GROUPRECORD URL carries factory, line and the encoded Thai hour window', () => {
  const window = hourWindow(at('2026-12-21T08:20:00'));
  const url = requestUrl(
    'https://mfg-apim-gateway-th.deltaww.com/DETMFGAPI/BP3_AE/v1/api',
    request,
    window,
  );
  assert.equal(
    url.href,
    'https://mfg-apim-gateway-th.deltaww.com/DETMFGAPI/BP3_AE/v1/api/DET_HP/GROUPRECORD/LINE_NAME/CDS3-01/START_TIME/2026-12-21%2008%3A00/END_TIME/2026-12-21%2009%3A00',
  );
  assert.equal(url.search, '', 'no group_name or other query parameters');
});

test('hour windows follow Thai time, including the hour that ends at midnight', () => {
  const morning = hourWindow(at('2026-12-21T08:20:00'));
  assert.deepEqual(
    [morning.key, morning.section, morning.startText, morning.endText, morning.date],
    ['20261221 08:00', '08:00-09:00', '2026-12-21 08:00', '2026-12-21 09:00', '20261221'],
  );
  const late = hourWindow(at('2026-12-21T23:59:59'));
  assert.deepEqual(
    [late.section, late.startText, late.endText, late.date],
    ['23:00-24:00', '2026-12-21 23:00', '2026-12-22 00:00', '20261221'],
  );
  const after = hourWindow(at('2026-12-22T00:00:00'));
  assert.equal(after.key, '20261222 00:00');
  assert.equal(dayWindows('20261221').length, 24);
  assert.equal(dayWindows('20261221')[0].startText, '2026-12-21 00:00');
});

test('every line is read for the current hour; the previous hour again near the boundary', () => {
  const plain = lineWindows(at('2026-12-21T08:20:00'));
  assert.deepEqual(
    plain.map((window) => window.key),
    [
      '20261221 08:00',
      ...['07', '06', '05', '04', '03', '02', '01', '00'].map((hour) => `20261221 ${hour}:00`),
      '20261220 23:00',
      '20261220 22:00',
      '20261220 21:00',
    ],
    'every unread hour of today is filled at once; at most three older hours per run',
  );
  const boundary = lineWindows(at('2026-12-21T09:05:00'), {
    completed: new Map(
      Array.from({ length: 24 }, (_, hour) => {
        const window = hourWindow(at('2026-12-21T08:00:00') - hour * 3600000);
        return [window.key, window.end + 11 * 60000];
      }),
    ),
  });
  assert.deepEqual(
    boundary.map((window) => window.key),
    ['20261221 09:00', '20261221 08:00'],
    'output recorded just before 09:00 is re-read until 09:10',
  );
  const settled = lineWindows(at('2026-12-21T09:15:00'), {
    completed: new Map([
      ...Array.from({ length: 24 }, (_, hour) => {
        const window = hourWindow(at('2026-12-21T08:00:00') - hour * 3600000);
        return [window.key, window.end + 11 * 60000];
      }),
    ]),
  });
  assert.deepEqual(
    settled.map((window) => window.key),
    ['20261221 09:00'],
  );
  const refresh = lineWindows(at('2026-12-21T03:30:00'), { refreshDates: ['20261221'] });
  assert.deepEqual(
    refresh.slice(0, 5).map((window) => window.key),
    ['20261221 03:00', '20261221 00:00', '20261221 01:00', '20261221 02:00', '20261220 23:00'],
  );
});

test('a GROUPRECORD response splits into stored rows per GROUP_NAME', () => {
  const window = hourWindow(at('2026-12-21T08:20:00'));
  const groups = groupRecordRows(sample, window, request);
  assert.deepEqual(
    [...groups.keys()],
    [...new Set(sample.MESSAGE.map((row) => row.GROUP_NAME))],
  );
  const packing = groups.get('PACKING CDBU');
  assert.equal(packing[0].WORK_DATE, '20261221');
  assert.equal(packing[0].SECTION, '08:00-09:00');
  const parsed = stationEvents([packing], detHpMapping.station, window.date, {
    ...request,
    groupName: 'PACKING CDBU',
  });
  assert.equal(parsed.sections.length, 1);
  assert.equal(parsed.sections[0].quantity, packing[0].PASS_QTY);
  assert.equal(parsed.sections[0].start, new Date(window.start).toISOString());
  assert.equal(parsed.sections[0].end, new Date(window.end).toISOString());
  assert.throws(() => groupRecordRows({ RESULT: 'NG', MESSAGE: [] }, window, request));
  assert.throws(() =>
    groupRecordRows(
      { RESULT: 'OK', MESSAGE: [{ ...sample.MESSAGE[0], LINE_NAME: 'OTHER' }] },
      window,
      request,
    ),
  );
  assert.equal(groupRecordRows({ RESULT: 'OK', MESSAGE: [] }, window, request).size, 0);
  // Real gateway: an hour without production answers FAIL with a null MESSAGE.
  assert.equal(groupRecordRows({ RESULT: 'FAIL', MESSAGE: null }, window, request).size, 0);
  assert.throws(() => groupRecordRows({ RESULT: 'FAIL', MESSAGE: 'error' }, window, request));
  // LASTDATE is the record's latest update and can be after the hour it belongs to.
  const late = groupRecordRows(
    {
      RESULT: 'OK',
      MESSAGE: [{ ...packing[0], WORK_DATE: undefined, LASTDATE: '2026-12-21 10:29:23' }],
    },
    window,
    request,
  ).get('PACKING CDBU');
  const lateParsed = stationEvents([late], detHpMapping.station, window.date, {
    ...request,
    groupName: 'PACKING CDBU',
  });
  assert.equal(lateParsed.sections[0].quantity, packing[0].PASS_QTY);
  assert.equal(lateParsed.sections[0].timestamp, new Date(window.end).toISOString());
});

test('re-reading an hour replaces only that hour and keeps when other hours were seen', () => {
  const groupRequest = { ...request, groupName: 'PACKING CDBU' };
  const row = (section, quantity, stamp) => ({
    ...sample.MESSAGE.find((item) => item.GROUP_NAME === 'PACKING CDBU'),
    WORK_DATE: '20261221',
    SECTION: section,
    PASS_QTY: quantity,
    LASTDATE: stamp,
  });
  const first = [
    row('08:00-09:00', 4, '2026-12-21 08:30:00'),
    row('09:00-10:00', 2, '2026-12-21 09:05:00'),
  ];
  const parsed = stationEvents([first], detHpMapping.station, '20261221', groupRequest);
  const initial = mergeStationData(
    null,
    [first],
    parsed,
    groupRequest,
    '2026-12-21T02:06:00.000Z',
  );
  const previous = {
    payload: { request: groupRequest, pages: [first], effectivePages: initial.effectivePages },
    normalized: initial.normalized,
    synced_at: '2026-12-21T02:06:00.000Z',
  };
  // 09:00 re-read: the row disappeared (correction); 08:00 stays untouched.
  const day = [first[0]];
  const next = mergeStationData(
    previous,
    [day],
    stationEvents([day], detHpMapping.station, '20261221', groupRequest),
    groupRequest,
    '2026-12-21T02:20:00.000Z',
    { replace: true, fresh: (item) => item.start === '2026-12-21T02:00:00.000Z' },
  );
  assert.equal(next.normalized.sections.length, 1);
  assert.equal(next.normalized.sections[0].quantity, 4);
  assert.equal(next.normalized.sections[0].fetchedAt, '2026-12-21T02:06:00.000Z');
});

test('stations come only from API GROUP_NAME values and output stations add up', () => {
  const config = {
    plant: 'SITE',
    version: 1,
    lines: ['CDS3-01', 'NO-DATA'],
    models: [],
    jobs: [],
    stations: ['Manual'],
    rows: [],
    productionUnits: [],
    mes: {
      enabled: true,
      managedCatalogs: true,
      factory: 'DET_HP',
      lines: [
        {
          id: 'line-1',
          name: 'CDS3-01',
          mesName: 'CDS3-01',
          outputGroupId: 'old-pack',
          groups: [
            { id: 'old-pack', name: 'PACKING CDBU', mesName: 'PACKING CDBU', enabled: true },
            { id: 'manual', name: 'Manual', mesName: 'Manual', enabled: true },
          ],
        },
        {
          id: 'line-2',
          name: 'NO-DATA',
          mesName: 'NO-DATA',
          groups: [{ id: 'keep', name: 'Manual', mesName: 'Manual', enabled: true }],
        },
      ],
    },
  };
  config.mes = normalizeMesConfig(config.mes, config);
  assert.deepEqual(config.mes.lines[0].outputGroupIds, ['old-pack'], 'legacy single source');
  let next = 0;
  const ids = discoverLineGroups(
    config.mes,
    'line-1',
    ['PACKING CDBU', 'ATS2 CDBU'],
    () => 'new-' + ++next,
  );
  assert.deepEqual(
    [...ids],
    [
      ['PACKING CDBU', 'old-pack'],
      ['ATS2 CDBU', 'new-1'],
    ],
  );
  assert.deepEqual(
    collectionGroups(config, config.mes.lines[0]).map((group) => group.id),
    ['old-pack', 'new-1'],
    'a station the API never reported is removed; a matching name keeps its id',
  );
  assert.deepEqual(config.mes.lines[0].outputGroupIds, ['old-pack']);
  discoverLineGroups(config.mes, 'line-1', ['ATS2 CDBU']);
  assert.deepEqual(
    config.mes.lines[0].groups.map((group) => group.id),
    ['old-pack', 'new-1'],
    'a station reported earlier stays when one hour lacks it',
  );
  discoverLineGroups(config.mes, 'line-2', []);
  assert.deepEqual(
    config.mes.lines[1].groups.map((group) => group.id),
    ['keep'],
    'a line without API data keeps its list',
  );
  const sources = ['PACKING CDBU', 'ATS2 CDBU'].map((groupName) => ({
    kind: 'station',
    payload: { request: { factory: 'DET_HP', lineId: 'line-1', groupName } },
    normalized: { models: ['ECD68000047'] },
  }));
  const rebuilt = deriveMesCatalog(config, sources, () => 'row-' + ++next);
  const line = rebuilt.mes.lines[0];
  assert.deepEqual(
    line.groups.map((group) => group.name),
    ['PACKING CDBU', 'ATS2 CDBU'],
  );
  assert.deepEqual(
    rebuilt.mes.lines[1].groups.map((group) => group.id),
    ['keep'],
  );
  assert.ok(!rebuilt.stations.includes('Manual') || rebuilt.mes.lines[1].groups.length);
  assert.ok(setLineOutputStations(rebuilt, 'CDS3-01', ['new-1', 'old-pack']));
  const saved = rebuilt.mes.lines.find((item) => item.name === 'CDS3-01');
  assert.deepEqual(
    saved.outputGroupIds,
    ['old-pack', 'new-1'],
    'station order, not click order',
  );
  assert.deepEqual(
    outputStationGroups(rebuilt, saved).map((group) => group.name),
    ['PACKING CDBU', 'ATS2 CDBU'],
  );
  assert.ok(validMesConfig(normalizeMesConfig(rebuilt.mes, rebuilt)));
  assert.equal(setLineOutputStations(rebuilt, 'CDS3-01', ['missing']), false);
  assert.ok(setLineOutputStations(rebuilt, 'CDS3-01', []));
  assert.equal(outputStationGroups(rebuilt, rebuilt.mes.lines[0]).length, 0);
});

test('line configuration offers a multi-select of output stations and no manual stations', () => {
  const config = {
    lines: ['L'],
    jobs: ['Op'],
    stations: ['A', 'B'],
    rows: [],
    personnel: [],
    productionUnits: [],
    mes: {
      enabled: true,
      managedCatalogs: true,
      factory: 'DET_HP',
      lines: [
        {
          id: 'l',
          name: 'L',
          mesName: 'L',
          outputGroupIds: ['a', 'b'],
          groups: [
            { id: 'a', name: 'A', mesName: 'A', enabled: true },
            { id: 'b', name: 'B', mesName: 'B', enabled: true },
          ],
        },
      ],
    },
  };
  config.mes = normalizeMesConfig(config.mes, config);
  const html = lineConfigurationMarkup({
    draft: config,
    esc: (value) => String(value),
    language: 'zh',
    selectedLine: 'L',
  });
  assert.equal((html.match(/data-line-output-ids/g) || []).length, 2);
  assert.match(html, /data-line-output-summary>2 個站點</);
  for (const removed of [
    'add-line-station-row',
    'remove-line-station',
    'copy-line-stations',
    'data-line-station-collect',
    'line-station-field',
  ])
    assert.ok(!html.includes(removed), removed);
  for (const language of ['en', 'zh', 'th'])
    assert.ok(lineConfigurationMessages[language].outputSelected.includes('{count}'));
});

test('only GROUPRECORD remains as an external MES endpoint and old data is removed', () => {
  const sources = [
    ...readdirSync(root).filter((name) => name.endsWith('.mjs')),
    ...readdirSync(new URL('public/', root))
      .filter((name) => name.endsWith('.js'))
      .map((name) => 'public/' + name),
  ];
  for (const file of sources) {
    const text = read(file);
    assert.ok(!text.includes('StationRecord'), file);
    assert.ok(
      !/startDate|endDate|groupName: request\.groupName/.test(text) ||
        file !== 'mes-adapter.mjs',
      file,
    );
  }
  assert.match(read('mes-adapter.mjs'), /\/GROUPRECORD\/LINE_NAME\//);
});

test('migration 012 removes StationRecord data and moves every site to five-minute reads', (t) => {
  const key = 'group-record-migration-' + randomUUID();
  postgresTestEnv(key);
  const db = new TestDatabase(key);
  initializeDatabase(db, 'BP9', { applyMigrations: false });
  t.after(() => db.close());
  db.prepare('INSERT INTO site_settings(site_id,value) VALUES(1,?)').run(
    JSON.stringify({
      version: 7,
      mes: { intervalUnit: 'seconds', intervals: { station: 150 } },
      lines: ['A'],
    }),
  );
  db.prepare(
    'INSERT INTO sites(id,site_code,site_name,created_at,updated_at) VALUES(2,?,?,?,?)',
  ).run('TEST2', 'Test 2', new Date().toISOString(), new Date().toISOString());
  db.prepare('INSERT INTO site_settings(site_id,value) VALUES(2,?)').run(
    JSON.stringify({ version: 3, lines: [] }),
  );
  db.prepare(
    "INSERT INTO mes_sync_jobs(site_id,kind,identity,request,next_due_at,status) VALUES(1,'station','old-group','{}',now(),'pending')",
  ).run();
  db.prepare(
    "INSERT INTO mes_snapshots(site_id,kind,identity,query_date,payload,source_hash) VALUES(1,'station','old-group','20261125','{}','old')",
  ).run();
  assert.ok(applyDatabaseMigrations(db).includes('012_group_record.sql'));
  const [first, second] = db
    .prepare('SELECT value FROM site_settings ORDER BY site_id')
    .all()
    .map((row) => JSON.parse(row.value));
  assert.equal(first.mes.intervals.station, 300);
  assert.equal(first.version, 8, 'Open settings pages must reload, not save 150 back');
  assert.deepEqual(second, { version: 3, lines: [] }, 'Sites without MES are untouched');
  for (const table of ['mes_sync_jobs', 'mes_snapshots', 'mes_sync_attempts'])
    assert.equal(db.prepare(`SELECT count(*)::int AS n FROM ${table}`).get().n, 0, table);
});

test('countdown ticks do not recompute monitoring until the view changes or five seconds pass', () => {
  const clock = { at: 0, view: '' };
  assert.equal(monitorRecomputeDue(clock, 'overview', 10_000), true);
  assert.equal(monitorRecomputeDue(clock, 'overview', 11_000), false);
  assert.equal(monitorRecomputeDue(clock, 'details', 15_000), true);
  assert.deepEqual(clock, { at: 15_000, view: 'details' });
});
