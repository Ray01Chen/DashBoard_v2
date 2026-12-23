import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { postgresTestEnv, TestDatabase } from './test-database.mjs';
import { initializeDatabase } from '../database.mjs';
import { createMesSync } from '../mes-sync.mjs';
import { queueMesRefresh, mesRefreshState } from '../mes-refresh.mjs';
import { normalizeMesConfig } from '../public/mes-config.js';
import { groupRecordRequest } from './group-record-mock.mjs';

test('GROUPRECORD refresh follows all configured lines, fills missing hours and coalesces clicks', async (t) => {
  const key = 'manual-refresh-' + randomUUID();
  postgresTestEnv(key);
  const db = new TestDatabase(key);
  initializeDatabase(db);
  t.after(() => db.close());
  const config = {
    version: 1,
    lines: ['B', 'A'],
    models: ['M'],
    stations: ['Pack'],
    jobs: [],
    rows: ['B', 'A'].map((line, index) => ({
      id: index + 1,
      line,
      model: 'M',
      station: 'Pack',
      active: true,
    })),
    productionUnits: ['B', 'A'].map((line) => ({ line, model: 'M', dailyTarget: null })),
    schedules: { day: [], night: [] },
    monitoring: {},
  };
  config.mes = normalizeMesConfig({ enabled: true }, config);
  for (const line of config.mes.lines) {
    line.stationCollectionMode = 'output';
    line.outputGroupIds = [line.groups[0].id];
  }
  db.prepare('INSERT INTO site_settings(site_id,value) VALUES(1,?)').run(
    JSON.stringify(config),
  );
  let phase = 0;
  const calls = [];
  const scheduler = createMesSync({
    options: db.options,
    headers: {},
    now: () => new Date('2026-12-01T10:00:00+07:00'),
    fetcher: async (input) => {
      const { line, start } = groupRecordRequest(input);
      if (phase === 2 && line === 'B' && !calls.length) {
        config.mes.intervals.station = 17;
        config.version++;
        db.prepare('UPDATE site_settings SET value=? WHERE site_id=1').run(
          JSON.stringify(config),
        );
      }
      calls.push({ line, start });
      // Hour 08 has output in the first phases, hour 09 only in the last one.
      const hour = phase < 2 ? '08' : '09';
      return Response.json({
        RESULT: 'OK',
        MESSAGE:
          start.slice(11, 13) === hour
            ? [
                {
                  LINE_NAME: line,
                  MODEL_NAME: 'M',
                  MO_NUMBER: 'MO_' + line,
                  GROUP_NAME: 'Pack',
                  PASS_QTY: phase < 2 ? 1 : 2,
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
  t.after(() => scheduler.stop());
  const initial = queueMesRefresh(db, config, '2026-12-01');
  assert.equal(
    initial.queued,
    2,
    'New configured lines must be queued before their first scheduler tick',
  );
  await scheduler.tick();
  assert.equal(mesRefreshState(db, initial.id).pending, 0);
  calls.length = 0;
  phase = 1;
  const first = queueMesRefresh(db, config, '2026-11-20');
  assert.equal(first.status, 'queued');
  assert.equal(queueMesRefresh(db, config, '2026-11-20').id, first.id);
  await scheduler.tick();
  const lineOrder = () => [...new Set(calls.map((call) => call.line))];
  const dayCalls = (line, day) =>
    calls.filter((call) => call.line === line && call.start.startsWith(day)).length;
  assert.deepEqual(lineOrder(), ['B', 'A']);
  // A refresh reads every hour of the date that was not yet read after it ended.
  assert.equal(dayCalls('B', '2026-11-20'), 24);
  assert.equal(dayCalls('A', '2026-11-20'), 24);
  assert.equal(mesRefreshState(db, first.id).pending, 0);
  assert.equal(mesRefreshState(db, first.id).failed, 0);
  calls.length = 0;
  phase = 2;
  // Settled hours are final; a refresh fills only the hours that were missed.
  db.exec("DELETE FROM mes_sync_attempts WHERE query_date='20261120 09:00'");
  const next = queueMesRefresh(db, config, '2026-11-20');
  assert.notEqual(next.id, first.id);
  await scheduler.tick();
  assert.deepEqual(lineOrder(), ['B', 'A']);
  assert.deepEqual(
    calls.filter((call) => call.start.startsWith('2026-11-20')),
    [
      { line: 'B', start: '2026-11-20 09:00' },
      { line: 'A', start: '2026-11-20 09:00' },
    ],
  );
  const sources = db
    .prepare(
      "SELECT normalized FROM mes_snapshots WHERE kind='station' AND query_date='20261120'",
    )
    .all();
  assert.equal(
    sources.length,
    2,
    JSON.stringify(db.prepare('SELECT kind,query_date FROM mes_snapshots').all()),
  );
  assert.ok(sources.every((source) => source.normalized.sections.length === 2));
  assert.ok(
    sources.every(
      (source) => source.normalized.sections.reduce((sum, row) => sum + row.quantity, 0) === 3,
    ),
  );
  assert.equal(mesRefreshState(db, next.id).pending, 0);
  const nextInterval = db
    .prepare(
      `SELECT extract(epoch FROM (next_due_at-last_success_at))::int AS seconds
    FROM mes_sync_jobs WHERE kind='station' AND request->>'lineName'='B'`,
    )
    .get().seconds;
  assert.equal(
    nextInterval,
    17,
    'An interval edited during a request governs the next execution',
  );
  assert.ok(db.prepare('SELECT count(*)::int AS n FROM mes_snapshots').get().n > 0);
  await scheduler.stop();
  let limitedCalls = 0;
  const limited = createMesSync({
    options: db.options,
    headers: {},
    fetcher: async () => {
      limitedCalls++;
      return new Response('', { status: 429, headers: { 'Retry-After': '60' } });
    },
  });
  t.after(() => limited.stop());
  const delayed = queueMesRefresh(db, config, '2026-11-20');
  await limited.tick();
  assert.equal(limitedCalls, 1);
  assert.ok(mesRefreshState(db, delayed.id).pending >= 2);
  assert.equal(queueMesRefresh(db, config, '2026-11-20').id, delayed.id);
  await limited.stop();
  const restarted = createMesSync({
    options: db.options,
    headers: {},
    fetcher: async () => {
      limitedCalls++;
      return Response.json({});
    },
  });
  t.after(() => restarted.stop());
  await restarted.tick();
  assert.equal(limitedCalls, 1, 'Restart must preserve a manual refresh gateway cooldown');
});
