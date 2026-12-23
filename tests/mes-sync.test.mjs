import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { postgresTestEnv, TestDatabase } from './test-database.mjs';
import { initializeDatabase } from '../database.mjs';
import { createMesSync } from '../mes-sync.mjs';
import {
  bangkokDate,
  stationEvents,
  requestUrl,
  hourWindow,
  detHpMapping,
} from '../mes-adapter.mjs';
import { normalizeMesConfig, validMesConfig } from '../public/mes-config.js';
import { renameCatalogItem } from '../public/catalog-settings.js';
import { projectMesOutput } from '../mes-output.mjs';
import { groupRecordRequest, groupRecordResponse } from './group-record-mock.mjs';

// Fixed worker clock: every run reads 10:00 first, then backfills older hours.
const clock = () => new Date('2026-11-25T10:30:00+07:00');
const current = '2026-11-25 10:00';

test('Thai current-hour query, explicit section semantics, duplicates and zero', () => {
  assert.equal(bangkokDate(new Date('2026-11-24T17:00:00Z')), '20261125');
  const url = requestUrl(
    'https://example.com/api',
    { factory: 'DET_HP', lineName: 'CD3-04' },
    hourWindow(Date.parse('2026-11-25T08:20:00+07:00')),
  );
  assert.equal(
    url.pathname,
    '/api/DET_HP/GROUPRECORD/LINE_NAME/CD3-04/START_TIME/2026-11-25%2008%3A00/END_TIME/2026-11-25%2009%3A00',
  );
  assert.equal(url.search, '', 'No group: one read returns every station');
  const request = { factory: 'DET_HP', lineName: 'CD3-04', groupName: 'PACKING CDBU' };
  const row = {
    LINE_NAME: 'CD3-04',
    GROUP_NAME: 'PACKING CDBU',
    WORK_DATE: '20261125',
    SECTION: '08:00-09:00',
    MO_NUMBER: 'MO-1',
    MODEL_NAME: 'M1',
    PASS_QTY: 0,
    FAIL_QTY: 0,
    REPASS_QTY: 0,
    REFAIL_QTY: 0,
    LASTDATE: '2026-11-25 08:05:00',
  };
  const read = (rows, mapping = detHpMapping.station) =>
    stationEvents([rows], mapping, '20261125', request);
  assert.equal(read([row, row]).sections.length, 1);
  assert.equal(read([row]).sections[0].quantity, 0);
  assert.equal(read([row], {}), null);
  assert.throws(() => read([row, { ...row, PASS_QTY: 2 }]), /Conflicting/);
  assert.throws(() => read([{ ...row, WORK_DATE: '20261124' }]), /outside/);
  assert.throws(() => read([{ ...row, PASS_QTY: null }]), /Invalid/);
});

test('deactivating and reactivating station mappings retains MES identities', () => {
  const config = { lines: ['A'], rows: [{ line: 'A', station: 'Pack', active: true }] };
  config.mes = normalizeMesConfig(null, config);
  const id = config.mes.lines[0].groups[0].id;
  config.rows[0].active = false;
  config.mes = normalizeMesConfig(config.mes, config);
  assert.equal(config.mes.lines[0].groups[0].id, id);
  assert.equal(config.mes.lines[0].groups[0].active, false);
  config.rows[0].active = true;
  config.mes = normalizeMesConfig(config.mes, config);
  assert.equal(config.mes.lines[0].groups[0].id, id);
  assert.equal(config.mes.lines[0].groups[0].active, true);
});

test('never-successful jobs precede due failures and routine refreshes without bypassing retry delays', async (t) => {
  const key = 'mes-priority-' + randomUUID();
  postgresTestEnv(key);
  const db = new TestDatabase(key);
  initializeDatabase(db);
  t.after(() => db.close());
  const lines = ['A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6'];
  const config = {
    version: 1,
    lines: [...lines, 'B'],
    rows: [...lines, 'B'].map((line, index) => ({
      id: index + 1,
      line,
      station: 'Pack',
      active: true,
    })),
  };
  config.mes = normalizeMesConfig(null, config);
  config.mes.enabled = true;
  for (const line of config.mes.lines) line.outputGroupIds = [line.groups[0].id];
  db.prepare('INSERT INTO site_settings(site_id,value) VALUES(1,?)').run(
    JSON.stringify(config),
  );
  // One entry per job: the first read of every run is the current hour.
  const calls = [];
  let failLine = null;
  const scheduler = createMesSync({
    options: db.options,
    headers: {},
    now: clock,
    fetcher: async (input) => {
      const { line, start } = groupRecordRequest(input);
      if (start === current) calls.push(line);
      return line === failLine
        ? new Response('{}', { status: 400 })
        : groupRecordResponse(input, { Pack: 1 });
    },
  });
  t.after(() => scheduler.stop());
  await scheduler.tick();
  db.exec(
    "UPDATE mes_sync_jobs SET next_due_at=now()-interval '2 minutes',last_attempt_at=now()-interval '2 minutes'",
  );
  db.exec(`UPDATE mes_sync_jobs SET status='error',error='MES HTTP 400'
    WHERE request->>'lineName' IN ('A0','A1','A2','A3','A4')`);
  db.exec(`UPDATE mes_sync_jobs SET status='pending',last_success_at=NULL
    WHERE request->>'lineName'='B'`);
  db.exec(`UPDATE mes_sync_jobs SET status='error',error='MES HTTP 400',
    last_attempt_at=now(),next_due_at=now()+interval '5 minutes'
    WHERE request->>'lineName'='A5'`);
  const original = db.prepare('SELECT * FROM mes_sync_jobs').all();
  const failures = original.filter(
    (job) => job.status === 'error' && Date.parse(job.next_due_at) <= Date.now(),
  );
  assert.equal(failures.length, 5);
  calls.length = 0;
  failLine = 'A4';
  await scheduler.tick();
  assert.equal(calls[0], 'B', 'Never-successful jobs precede routine refreshes');
  assert.deepEqual(
    new Set(calls.slice(1, 6)),
    new Set(failures.map((job) => job.request.lineName)),
  );
  assert.equal(calls.length, original.length - 1, 'Every eligible job is attempted once');
  assert.equal(calls.includes('A5'), false, 'A failed job in cooldown stays deferred');
  const retried = db
    .prepare("SELECT * FROM mes_sync_jobs WHERE request->>'lineName'='A4'")
    .get();
  assert.equal(retried.status, 'error');
  assert.ok(Date.parse(retried.next_due_at) > Date.now());
  assert.equal(
    db.prepare("SELECT status FROM mes_sync_jobs WHERE request->>'lineName'='B'").get().status,
    'success',
  );
  const count = calls.length;
  await scheduler.tick();
  assert.equal(
    calls.length,
    count,
    'Recovered and still-failing jobs retain their next due time',
  );
});

test('gateway cooldown leaves untouched jobs pending, survives restart and resumes missing routes first', async (t) => {
  const key = 'mes-cooldown-' + randomUUID();
  postgresTestEnv(key);
  const db = new TestDatabase(key);
  initializeDatabase(db);
  t.after(() => db.close());
  const config = {
    version: 1,
    lines: Array.from({ length: 12 }, (_, index) => `Line-${index}`),
    rows: Array.from({ length: 12 }, (_, index) => ({
      id: index + 1,
      line: `Line-${index}`,
      station: 'Pack',
      active: true,
    })),
  };
  config.mes = normalizeMesConfig(null, config);
  config.mes.enabled = true;
  for (const line of config.mes.lines) line.outputGroupIds = [line.groups[0].id];
  config.mes.intervals.station = 60;
  db.prepare('INSERT INTO site_settings(site_id,value) VALUES(1,?)').run(
    JSON.stringify(config),
  );
  const calls = [];
  let limited = true;
  const options = {
    options: db.options,
    headers: {},
    minRequestIntervalMs: 20,
    now: clock,
    fetcher: async (input) => {
      const { line, start } = groupRecordRequest(input);
      if (start === current) calls.push(line);
      return limited
        ? new Response('{}', { status: 429, headers: { 'Retry-After': '120' } })
        : groupRecordResponse(input, { Pack: 1 });
    },
  };
  let scheduler = createMesSync(options);
  t.after(() => scheduler.stop());
  await scheduler.tick();
  assert.equal(calls.length, 1, 'Only a real HTTP failure is counted');
  let jobs = db.prepare('SELECT * FROM mes_sync_jobs').all();
  assert.equal(jobs.filter((job) => job.status === 'error').length, 1);
  assert.equal(
    jobs.filter((job) => job.status === 'pending' && job.last_attempt_at === null).length,
    11,
  );
  assert.equal(db.prepare('SELECT count(*)::int AS n FROM mes_sync_attempts').get().n, 1);
  assert.ok(
    Date.parse(jobs.find((job) => job.status === 'error').next_due_at) > Date.now() + 115000,
  );
  await scheduler.tick();
  assert.equal(calls.length, 1);
  await scheduler.stop();
  scheduler = createMesSync(options);
  await scheduler.tick();
  assert.equal(calls.length, 1, 'Restart honors the persisted shared gateway cooldown');
  await scheduler.stop();
  db.exec("UPDATE mes_sync_jobs SET next_due_at=now()-interval '1 minute'");
  limited = false;
  scheduler = createMesSync(options);
  await scheduler.tick();
  assert.equal(calls.length, 13);
  assert.equal(
    calls.at(-1),
    calls[0],
    'Untouched routes precede the previously attempted failure',
  );
  jobs = db.prepare('SELECT * FROM mes_sync_jobs').all();
  assert.ok(jobs.every((job) => job.status === 'success' && job.last_success_at));
  assert.equal(db.prepare('SELECT count(*)::int AS n FROM mes_snapshots').get().n, 12);
  // A long-overdue successful line joins the high-priority tier, so a permanently
  // broken route cannot freeze already-working data forever.
  const [broken, overdue, busy] = config.mes.lines
    .slice(0, 3)
    .map((line) => ({ id: line.id, name: line.name }));
  db.prepare(
    `UPDATE mes_sync_jobs SET status='running',error='MES HTTP 429',
    lease_token='old-worker',lease_until=now()+interval '5 minutes',next_due_at=now()+interval '1 hour'
    WHERE identity=?`,
  ).run(busy.id);
  db.prepare(
    `UPDATE mes_sync_jobs SET status='error',last_success_at=NULL,
    last_attempt_at=now(),next_due_at=now()-interval '1 second' WHERE identity=?`,
  ).run(broken.id);
  db.prepare(
    `UPDATE mes_sync_jobs SET last_attempt_at=now()-interval '2 hours',
    next_due_at=now()-interval '2 hours' WHERE identity=?`,
  ).run(overdue.id);
  const count = calls.length;
  await scheduler.tick();
  assert.deepEqual(calls.slice(count), [overdue.name, broken.name]);
  db.prepare(
    "UPDATE mes_sync_jobs SET lease_until=now()-interval '1 minute' WHERE identity=?",
  ).run(busy.id);
  await scheduler.tick();
  assert.equal(
    calls.at(-1),
    busy.name,
    'Expired leases recover promptly without treating an old running error as gateway cooldown',
  );
  assert.equal(
    db.prepare('SELECT error FROM mes_sync_jobs WHERE identity=?').get(busy.id).error,
    null,
  );
});

test('PostgreSQL GROUPRECORD scheduler stores every station, locks concurrent claims and recovers', async (t) => {
  const key = 'mes-' + randomUUID();
  postgresTestEnv(key);
  const db = new TestDatabase(key);
  initializeDatabase(db);
  t.after(() => db.close());
  const config = {
    version: 1,
    lines: ['Line A', 'Line B'],
    stations: ['Pack', 'Test'],
    rows: [
      { id: 1, line: 'Line A', station: 'Pack', model: 'M', active: true },
      { id: 2, line: 'Line A', station: 'Test', model: 'M', active: true },
      { id: 3, line: 'Line B', station: 'Pack', model: 'M', active: true },
    ],
    schedules: {
      day: [{ id: 'd', kind: 'production', start: '08:00', end: '09:00' }],
      night: [{ id: 'n', kind: 'production', start: '20:00', end: '21:00' }],
    },
  };
  config.mes = normalizeMesConfig(null, config);
  config.mes.enabled = true;
  for (const line of config.mes.lines) line.outputGroupIds = [line.groups[0].id];
  config.mes.lines[0].mesName = 'CD3-04';
  config.mes.lines[1].mesName = 'CD3-05';
  for (const line of config.mes.lines)
    for (const group of line.groups) group.mesName = group.name + ' CDBU';
  assert.ok(validMesConfig(config.mes));
  const save = () =>
    db
      .prepare(
        'INSERT INTO site_settings(site_id,value) VALUES(1,?) ON CONFLICT(site_id) DO UPDATE SET value=excluded.value',
      )
      .run(JSON.stringify(config));
  save();
  const calls = [];
  let fail = false;
  let day = '2026-11-25';
  let delayed;
  const credentials = { Authorization: 'Bearer scheduler-request-test-token' };
  // Output at 08:00 only: Line A reports both stations, Line B its packing station.
  const fetcher = async (input, init) => {
    assert.equal(new Headers(init.headers).get('Authorization'), credentials.Authorization);
    const request = groupRecordRequest(input);
    calls.push(request);
    if (delayed) await delayed;
    if (fail) return new Response('{}', { status: 401 });
    const stations =
      request.start.slice(11) !== '08:00'
        ? {}
        : request.line === 'CD3-04'
          ? { 'Pack CDBU': 3, 'Test CDBU': 4 }
          : { 'Pack CDBU': 5 };
    return groupRecordResponse(input, stations, 'M');
  };
  const create = () =>
    createMesSync({
      options: db.options,
      fetcher,
      headers: credentials,
      now: () => new Date(day + 'T10:30:00+07:00'),
    });
  let scheduler = create();
  t.after(() => scheduler.stop());
  await scheduler.tick();
  const reads = (from = 0) =>
    calls.slice(from).map((call) => `${call.line} ${call.start.slice(11)}`);
  // Per line: the current hour, then three ended hours (newest first).
  for (const line of ['CD3-04', 'CD3-05'])
    assert.deepEqual(
      reads().filter((read) => read.startsWith(line)),
      ['10:00', '09:00', '08:00', '07:00'].map((hour) => line + ' ' + hour),
    );
  assert.equal(calls.length, 8);
  assert.ok(calls.every((call) => call.start.startsWith('2026-11-25')));
  assert.equal(db.prepare('SELECT count(*)::int AS n FROM mes_snapshots').get().n, 3);
  const count = calls.length;
  await scheduler.tick();
  assert.equal(calls.length, count, 'normal ticks do not reschedule early');
  await scheduler.stop();
  scheduler = create();
  await scheduler.tick();
  assert.equal(calls.length, count, 'restart retains due times');
  const identity = config.mes.lines[0].groups[0].id;
  const defaults = {
    1: { slots: [{ id: 'd', start: '08:00', end: '09:00', actual: null, target: 10 }] },
  };
  const projected = projectMesOutput(
    db,
    config,
    day,
    'day',
    [],
    defaults,
    Date.parse(day + 'T10:31:00+07:00'),
  );
  assert.equal(projected[0].slots[0].actual, 3);
  const original = db
    .prepare('SELECT source_hash FROM mes_snapshots WHERE identity=?')
    .get(identity).source_hash;
  fail = true;
  db.exec("UPDATE mes_sync_jobs SET next_due_at=now()-interval '1 minute'");
  await scheduler.tick();
  assert.equal(
    db.prepare("SELECT count(*)::int AS n FROM mes_sync_jobs WHERE status='error'").get().n,
    2,
  );
  assert.equal(
    db.prepare('SELECT source_hash FROM mes_snapshots WHERE identity=?').get(identity)
      .source_hash,
    original,
  );
  assert.equal(calls.length, count + 2, '401 is not retried');
  // Rename display labels while keeping upstream names and stable IDs.
  renameCatalogItem(config, 'lines', 'Line A', 'Renamed A');
  renameCatalogItem(config, 'stations', 'Pack', 'Packing display');
  assert.equal(
    config.mes.lines[0].id,
    db.prepare("SELECT identity FROM mes_sync_jobs WHERE request->>'lineName'='CD3-04'").get()
      .identity,
  );
  assert.equal(config.mes.lines[0].groups[0].id, identity);
  assert.equal(config.mes.lines[0].groups[0].mesName, 'Pack CDBU');
  save();
  fail = false;
  day = '2026-11-26';
  db.exec("UPDATE mes_sync_jobs SET next_due_at=now()-interval '1 minute'");
  await scheduler.tick();
  assert.equal(
    db.prepare("SELECT count(*)::int AS n FROM mes_snapshots WHERE query_date='20261126'").get()
      .n,
    3,
    'a new Thai day is read with the same stations',
  );
  // Two independent schedulers claim each due line exactly once.
  db.exec("UPDATE mes_sync_jobs SET next_due_at=now()-interval '1 minute'");
  const second = create();
  let release;
  delayed = new Promise((resolve) => {
    release = resolve;
  });
  const before = calls.length;
  const firstTick = scheduler.tick(),
    secondTick = second.tick();
  await new Promise((resolve) => setTimeout(resolve, 75));
  release();
  await Promise.all([firstTick, secondTick]);
  await second.stop();
  delayed = null;
  const current = reads(before).filter((read) => read.endsWith('10:00'));
  assert.deepEqual(current.sort(), ['CD3-04 10:00', 'CD3-05 10:00']);
  config.mes.enabled = false;
  save();
  const disabledCount = calls.length;
  await scheduler.tick();
  assert.equal(calls.length, disabledCount);
  const deleted = { ...config, lines: [], rows: [], mes: { ...config.mes, lines: [] } };
  const archived = projectMesOutput(
    db,
    deleted,
    '2026-11-25',
    'day',
    [],
    {},
    Date.parse('2026-11-27T10:00:00+07:00'),
  );
  assert.ok(archived.length >= 2, 'saved MES history survives disabling sync and mappings');
  assert.equal(archived.find((row) => row.rowId === 1).slots[0].actual, 3);
  assert.equal(archived.find((row) => row.rowId === 1).rowSnapshot.line, 'Line A');
  const manual = { rowId: 1, slots: [{ id: 'old', actual: 42 }] };
  assert.deepEqual(projectMesOutput(db, deleted, '2020-01-01', 'day', [manual], {}), [manual]);
});
