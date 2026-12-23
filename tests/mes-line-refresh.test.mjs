import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { TestDatabase, postgresTestEnv } from './test-database.mjs';
import { initializeDatabase } from '../database.mjs';
import { normalizeMesConfig } from '../public/mes-config.js';
import { queueMesRefresh, mesRefreshState } from '../mes-refresh.mjs';
import { createMesSync } from '../mes-sync.mjs';
import { groupRecordRequest } from './group-record-mock.mjs';

const hours = (day, from, to) =>
  Array.from(
    { length: to - from + 1 },
    (_, index) => `${day} ${String(from + index).padStart(2, '0')}:00`,
  );

function fixture(t) {
  const key = 'line-refresh-' + randomUUID();
  postgresTestEnv(key);
  const db = new TestDatabase(key);
  initializeDatabase(db);
  t.after(() => db.close());
  const config = {
    version: 1,
    lines: ['B', 'A'],
    models: ['M1', 'M2'],
    stations: ['Pack', 'Test'],
    jobs: [],
    rows: ['B', 'A'].flatMap((line, index) =>
      ['Pack', 'Test'].map((station, offset) => ({
        id: index * 2 + offset + 1,
        line,
        model: 'M1',
        station,
        active: true,
      })),
    ),
    productionUnits: ['B', 'A'].flatMap((line) =>
      ['M1', 'M2'].map((model) => ({ line, model, dailyTarget: null })),
    ),
    schedules: {
      day: [{ id: 'day', kind: 'production', start: '07:00', end: '19:00' }],
      night: [{ id: 'night', kind: 'production', start: '19:00', end: '07:00' }],
    },
    monitoring: {},
  };
  config.mes = normalizeMesConfig({ enabled: true }, config);
  for (const line of config.mes.lines) line.outputGroupIds = [line.groups[0].id];
  db.prepare('INSERT INTO site_settings(site_id,value) VALUES(1,?)').run(
    JSON.stringify(config),
  );
  const now = () => new Date('2026-11-21T10:00:00+07:00');
  const selected = (date = '2026-11-20', shift = 'all') =>
    queueMesRefresh(db, config, date, { line: 'B', shift, now: now().getTime() });
  // Every station of the line answers; output exists at 08:00 (1) or 09:00 (2).
  const response = (input, quantity = 1) => {
    const { line, start } = groupRecordRequest(input);
    const hour = quantity === 1 ? '08' : '09';
    return Response.json({
      RESULT: 'OK',
      MESSAGE:
        start.slice(11, 13) === hour
          ? ['Pack', 'Test'].map((group) => ({
              LINE_NAME: line,
              GROUP_NAME: group,
              MODEL_NAME: 'M1',
              MO_NUMBER: 'MO1',
              PASS_QTY: quantity,
              FAIL_QTY: 0,
              REPASS_QTY: 0,
              REFAIL_QTY: 0,
              LASTDATE: start + ':29',
            }))
          : [],
    });
  };
  const scheduler = (fetcher) =>
    createMesSync({ options: db.options, headers: {}, now, fetcher });
  return { db, config, now, selected, response, scheduler };
}

test('line refresh queues one job per line, coalesces clicks and preserves different line/date scopes', (t) => {
  const f = fixture(t);
  const first = f.selected();
  assert.equal(first.queued, 1);
  assert.equal(first.line, 'B');
  const jobs = f.db.prepare('SELECT * FROM mes_sync_jobs ORDER BY refresh_order').all();
  assert.deepEqual(
    jobs.map((job) => [job.request.lineName, job.request.groupName, job.refresh_dates]),
    [['B', undefined, ['20261120', '20261121']]],
  );
  assert.equal(f.selected().id, first.id);
  assert.throws(() => f.selected('2026-11-19'), { status: 409, code: 'errMesRefreshBusy' });
  const other = queueMesRefresh(f.db, f.config, '2026-11-20', {
    line: 'A',
    shift: 'day',
    now: f.now().getTime(),
  });
  assert.notEqual(other.id, first.id);
  assert.equal(other.queued, 1);
  assert.equal(mesRefreshState(f.db, first.id, f.config.mes.lines[1]).total, 0);
  assert.equal(mesRefreshState(f.db, first.id, f.config.mes.lines[0]).pending, 1);
  assert.throws(() => queueMesRefresh(f.db, f.config, '2026-11-20', { line: 'FOREIGN' }), {
    status: 400,
  });
});

test('production-date refresh reads the unread hours of both overnight dates once per line', async (t) => {
  const f = fixture(t);
  const calls = [];
  let quantity = 1;
  const scheduler = f.scheduler(async (input) => {
    const { line, start } = groupRecordRequest(input);
    calls.push([line, start]);
    return f.response(input, quantity);
  });
  t.after(() => scheduler.stop());
  // A routine run: current hour, previous hour (first 10 minutes), three ended hours.
  await scheduler.tick();
  assert.deepEqual(
    calls.filter(([line]) => line === 'B').map(([, start]) => start),
    [
      '2026-11-21 10:00',
      '2026-11-21 09:00',
      '2026-11-21 08:00',
      '2026-11-21 07:00',
      '2026-11-21 06:00',
    ],
  );
  calls.length = 0;
  const first = f.selected();
  await scheduler.tick();
  // Settled hours (read at least 10 minutes after they ended) are not read again.
  assert.deepEqual(
    calls.map(([line, start]) => line + ' ' + start),
    [
      '2026-11-21 10:00',
      '2026-11-21 09:00',
      ...hours('2026-11-20', 0, 23),
      ...hours('2026-11-21', 0, 5),
    ].map((start) => 'B ' + start),
  );
  assert.equal(mesRefreshState(f.db, first.id).pending, 0);
  assert.equal(mesRefreshState(f.db, first.id).failed, 0);
  quantity = 2;
  calls.length = 0;
  const next = f.selected();
  await scheduler.tick();
  assert.deepEqual(
    calls.map(([, start]) => start),
    ['2026-11-21 10:00', '2026-11-21 09:00'],
    'Only hours not yet settled are read again',
  );
  const sources = (date) =>
    f.db
      .prepare(
        "SELECT normalized FROM mes_snapshots WHERE payload->'request'->>'lineName'='B' AND query_date=?",
      )
      .all(date);
  // One snapshot per station and date; each hour is replaced on its own.
  assert.equal(sources('20261120').length, 2);
  assert.ok(sources('20261120').every((source) => source.normalized.sections.length === 1));
  assert.equal(sources('20261121').length, 2);
  for (const source of sources('20261121')) {
    assert.equal(source.normalized.sections.length, 2);
    assert.equal(
      source.normalized.sections.reduce((sum, item) => sum + item.quantity, 0),
      3,
    );
  }
  assert.equal(mesRefreshState(f.db, next.id).pending, 0);
  assert.equal(
    f.db
      .prepare(
        'SELECT extract(epoch FROM(next_due_at-last_success_at))::int AS seconds FROM mes_sync_jobs WHERE refresh_id=? LIMIT 1',
      )
      .get(next.id).seconds,
    300,
  );
});

test('a global refresh can share covered line work while progress stays scoped and empty selections write nothing', (t) => {
  const f = fixture(t);
  const first = f.selected('2026-11-20', 'day');
  const global = queueMesRefresh(f.db, f.config, '2026-11-20');
  assert.equal(global.id, first.id);
  assert.equal(global.queued, 1);
  assert.equal(mesRefreshState(f.db, first.id, f.config.mes.lines[0]).total, 1);
  assert.equal(mesRefreshState(f.db, first.id, f.config.mes.lines[1]).total, 1);
  assert.equal(f.selected('2026-11-20', 'day').id, first.id);
  const before = f.db.prepare('SELECT * FROM mes_sync_jobs ORDER BY identity').all();
  assert.equal(f.selected('2099-01-01').queued, 0);
  f.config.mes.enabled = false;
  assert.equal(f.selected().status, 'idle');
  assert.deepEqual(f.db.prepare('SELECT * FROM mes_sync_jobs ORDER BY identity').all(), before);
});

test('restart resumes the refresh without reading the completed hours again', async (t) => {
  const f = fixture(t);
  f.config.mes.lines[1].enabled = false;
  f.db
    .prepare('UPDATE site_settings SET value=? WHERE site_id=1')
    .run(JSON.stringify(f.config));
  let announce;
  const interrupted = new Promise((resolve) => {
    announce = resolve;
  });
  const scheduler = f.scheduler(async (input, options) => {
    if (groupRecordRequest(input).start === '2026-11-20 12:00') {
      announce();
      return new Promise((resolve, reject) =>
        options.signal.addEventListener('abort', () => reject(new Error('Stopped')), {
          once: true,
        }),
      );
    }
    return f.response(input);
  });
  t.after(() => scheduler.stop());
  const round = f.selected();
  const running = scheduler.tick();
  await interrupted;
  await scheduler.stop();
  await running;
  const job = f.db
    .prepare('SELECT status,refresh_pending FROM mes_sync_jobs WHERE refresh_id=?')
    .get(round.id);
  assert.equal(job.refresh_pending, true);
  assert.notEqual(job.status, 'error', 'A shutdown is not an API failure');
  const resumed = [];
  const restarted = f.scheduler(async (input) => {
    resumed.push(groupRecordRequest(input).start);
    return f.response(input);
  });
  t.after(() => restarted.stop());
  await restarted.tick();
  assert.deepEqual(
    resumed.filter((start) => start.startsWith('2026-11-20')),
    hours('2026-11-20', 12, 23),
  );
  assert.equal(mesRefreshState(f.db, round.id).pending, 0);
});

test('a failed hour keeps saved data, marks the refresh failed and is read by the next refresh', async (t) => {
  const f = fixture(t);
  let fail = true;
  const calls = [];
  const scheduler = f.scheduler(async (input) => {
    const { line, start } = groupRecordRequest(input);
    calls.push(line + ' ' + start);
    if (fail && line === 'B' && start === '2026-11-20 20:00')
      return new Response('', { status: 400 });
    return f.response(input);
  });
  t.after(() => scheduler.stop());
  const round = f.selected();
  await scheduler.tick();
  assert.equal(mesRefreshState(f.db, round.id).pending, 0);
  assert.equal(mesRefreshState(f.db, round.id).failed, 1);
  const packing = f.config.mes.lines[0].groups[0].id;
  const saved = () =>
    f.db
      .prepare(
        "SELECT normalized FROM mes_snapshots WHERE identity=? AND query_date='20261120'",
      )
      .get(packing).normalized.sections;
  assert.equal(saved().length, 1, 'Hours read before the failure are kept');
  assert.equal(
    f.db
      .prepare('SELECT status FROM mes_sync_jobs WHERE identity=?')
      .get(f.config.mes.lines[0].id).status,
    'error',
  );
  fail = false;
  calls.length = 0;
  const retry = f.selected();
  await scheduler.tick();
  assert.equal(mesRefreshState(f.db, retry.id).failed, 0);
  assert.ok(calls.includes('B 2026-11-20 20:00'));
  assert.ok(!calls.includes('B 2026-11-20 08:00'), 'Settled hours are not read again');
  assert.equal(saved().length, 1);
});
