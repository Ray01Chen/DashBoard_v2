import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { detHpMapping, stationEvents } from '../mes-adapter.mjs';
import { projectMesOutput, mesProduction } from '../mes-output.mjs';
import { createMesSync } from '../mes-sync.mjs';
import { initializeDatabase } from '../database.mjs';
import { normalizeMesConfig } from '../public/mes-config.js';
import { TestDatabase, postgresTestEnv } from './test-database.mjs';
import { groupRecordRequest } from './group-record-mock.mjs';

const request = { factory: 'DET_HP', lineName: 'CD3-04', groupName: 'PACKING CDBU' };
const section = {
  LINE_NAME: request.lineName,
  GROUP_NAME: request.groupName,
  WORK_DATE: '20261125',
  MODEL_NAME: 'MODEL-A',
  MO_NUMBER: 'MO-1',
  SECTION: '08:00-09:00',
  PASS_QTY: 10,
  FAIL_QTY: 2,
  REPASS_QTY: 4,
  REFAIL_QTY: 1,
  LASTDATE: '2026-11-25 08:30:00',
};
const station = (rows) => stationEvents([rows], detHpMapping.station, '20261125', request);

test('DET_HP hourly quantities deduplicate composite identities and separate rework', () => {
  const result = station([section, section, { ...section, MO_NUMBER: 'MO-2', PASS_QTY: 3 }]);
  assert.equal(result.mode, 'section-quantity');
  assert.equal(result.sections.length, 2);
  assert.equal(
    result.sections.reduce((sum, item) => sum + item.quantity, 0),
    13,
  );
  assert.equal(result.sections[0].repassQuantity, 4);
  assert.equal(result.sections[0].end, '2026-11-25T02:00:00.000Z');
  for (const change of [
    { PASS_QTY: -1 },
    { PASS_QTY: '10' },
    { WORK_DATE: '20261124' },
    { LINE_NAME: 'wrong' },
    { GROUP_NAME: 'wrong' },
    { SECTION: '08:00-08:30' },
    { SECTION: '08:00-08:20' },
    { LASTDATE: '2026-11-25 9:01' },
    { LASTDATE: null },
  ])
    assert.throws(() => station([{ ...section, ...change }]), /Invalid|outside/);
  // LASTDATE is the latest update of the record and may lie outside its hour.
  for (const [LASTDATE, at] of [
    ['2026-11-25 09:01:00', '2026-11-25T02:00:00.000Z'],
    ['2026-11-24 08:00:00', '2026-11-25T01:00:00.000Z'],
  ])
    assert.equal(station([{ ...section, LASTDATE }]).sections[0].timestamp, at);
  assert.throws(() => station([section, { ...section, PASS_QTY: 11 }]), /Conflicting/);
  const last = station([
    { ...section, SECTION: '23:00-24:00', LASTDATE: '2026-11-26 00:00:00' },
  ]);
  assert.equal(last.sections[0].end, '2026-11-25T17:00:00.000Z');
  assert.deepEqual(station([]).sections, []);
});

test('hourly output stays inside its source hour, with explicit model aliases', () => {
  const config = {
    lines: ['Display line'],
    rows: [
      {
        id: 1,
        line: 'Display line',
        station: 'Pack',
        model: 'MODEL-A-description',
        active: true,
      },
    ],
    schedules: { day: [{ start: '08:00', end: '09:00', kind: 'production' }] },
  };
  config.mes = normalizeMesConfig(null, config);
  const line = config.mes.lines[0],
    group = line.groups[0];
  line.mesName = request.lineName;
  group.mesName = request.groupName;
  const normalized = station([section]);
  normalized.modelAliases = { 'MODEL-A-description': 'MODEL-A' };
  const source = {
    kind: 'station',
    identity: group.id,
    query_date: '20261125',
    payload: { request },
    normalized,
    synced_at: '2026-11-25T10:00:00+07:00',
  };
  const db = { prepare: () => ({ all: () => [source] }) };
  const project = (slots) =>
    projectMesOutput(
      db,
      config,
      '2026-11-25',
      'day',
      [],
      { 1: { slots } },
      Date.parse('2026-11-25T10:01:00+07:00'),
    )[0].slots;
  assert.equal(project([{ start: '08:00', end: '09:00' }])[0].actual, 10);
  const halves = project([
    { start: '08:00', end: '08:30' },
    { start: '08:30', end: '09:00' },
  ]);
  assert.ok(
    halves.every((slot) => slot.actual === null && slot.mesBoundaryMismatch),
    'An hourly quantity is never split across shorter slots',
  );
  assert.equal(project([{ start: '08:10', end: '09:00' }])[0].actual, null);
  assert.equal(project([{ start: '08:10', end: '09:00' }])[0].mesBoundaryMismatch, true);
  assert.equal(mesProduction(db, config, '2026-11-25').stations[0].passQty, 10);
});

test('one GROUPRECORD call per hour stores every observed MO without supplementary APIs', async (t) => {
  const key = 'det-hp-' + randomUUID();
  postgresTestEnv(key);
  const db = new TestDatabase(key);
  initializeDatabase(db);
  t.after(() => db.close());
  const config = {
    version: 1,
    lines: ['Line A'],
    stations: ['Pack'],
    rows: [{ id: 1, line: 'Line A', station: 'Pack', model: 'MODEL-A', active: true }],
    schedules: {
      day: [{ id: 'd', kind: 'production', start: '08:00', end: '09:00' }],
      night: [{ id: 'n', kind: 'production', start: '20:00', end: '21:00' }],
    },
  };
  config.mes = normalizeMesConfig(null, config);
  config.mes.enabled = true;
  config.mes.lines[0].outputGroupIds = [config.mes.lines[0].groups[0].id];
  config.mes.lines[0].mesName = request.lineName;
  config.mes.lines[0].groups[0].mesName = request.groupName;
  db.prepare('INSERT INTO site_settings(site_id,value) VALUES(1,?)').run(
    JSON.stringify(config),
  );
  const calls = [];
  const scheduler = createMesSync({
    options: db.options,
    headers: {},
    now: () => new Date('2026-11-25T10:00:00+07:00'),
    fetcher: async (input) => {
      const call = groupRecordRequest(input);
      calls.push(call);
      // GROUPRECORD rows carry no WORK_DATE or SECTION: the window defines them.
      const rows = [section, { ...section, MO_NUMBER: 'MO-2', PASS_QTY: 5 }].map((row) => {
        const copy = { ...row };
        delete copy.WORK_DATE;
        delete copy.SECTION;
        return copy;
      });
      return Response.json({
        RESULT: 'OK',
        MESSAGE: call.start === '2026-11-25 08:00' ? rows : [],
      });
    },
  });
  t.after(() => scheduler.stop());
  await scheduler.tick();
  await scheduler.tick();
  assert.deepEqual(
    calls.map((call) => call.start),
    ['10:00', '09:00', '08:00', '07:00', '06:00'].map((hour) => '2026-11-25 ' + hour),
    'Each hour is requested once; the second tick waits for the interval',
  );
  assert.ok(calls.every((call) => call.line === request.lineName && call.factory === 'DET_HP'));
  assert.equal(
    db.prepare("SELECT count(*) AS n FROM mes_sync_jobs WHERE status='success'").get().n,
    1,
  );
  const production = mesProduction(db, config, '2026-11-25');
  assert.deepEqual(
    production.stations[0].sections.map((item) => item.mo),
    ['MO-1', 'MO-2'],
  );
  assert.equal(Object.hasOwn(production, 'orders'), false);
  const before = calls.length;
  await scheduler.tick();
  assert.equal(calls.length, before);
});

test('configured station routing survives an empty GROUPRECORD response', async (t) => {
  const key = 'configured-routing-' + randomUUID();
  postgresTestEnv(key);
  const db = new TestDatabase(key);
  initializeDatabase(db);
  t.after(() => db.close());
  const config = {
    version: 1,
    lines: ['Line A'],
    stations: ['Pack'],
    rows: [{ id: 1, line: 'Line A', station: 'Pack', model: 'MODEL-A', active: true }],
    schedules: {
      day: [{ id: 'd', kind: 'production', start: '08:00', end: '09:00' }],
      night: [{ id: 'n', kind: 'production', start: '20:00', end: '21:00' }],
    },
  };
  config.mes = normalizeMesConfig(null, config);
  config.mes.enabled = true;
  config.mes.lines[0].outputGroupIds = [config.mes.lines[0].groups[0].id];
  config.mes.lines[0].groupsConfigured = true;
  const group = structuredClone(config.mes.lines[0].groups[0]);
  db.prepare('INSERT INTO site_settings(site_id,value) VALUES(1,?)').run(
    JSON.stringify(config),
  );
  const scheduler = createMesSync({
    options: db.options,
    headers: {},
    now: () => new Date('2026-11-25T10:00:00+07:00'),
    fetcher: async (input) => {
      groupRecordRequest(input);
      return Response.json({ RESULT: 'OK', MESSAGE: [] });
    },
  });
  t.after(() => scheduler.stop());
  await scheduler.tick();
  await scheduler.tick();
  const stored = JSON.parse(
    db.prepare('SELECT value FROM site_settings WHERE site_id=1').get().value,
  );
  assert.deepEqual(stored.mes.lines[0].groups, [group]);
  assert.equal(stored.mes.lines[0].groupsConfigured, true);
  assert.equal(
    db
      .prepare(
        "SELECT count(*) AS n FROM mes_sync_jobs WHERE kind='station' AND active=true AND status='success'",
      )
      .get().n,
    1,
  );
});
