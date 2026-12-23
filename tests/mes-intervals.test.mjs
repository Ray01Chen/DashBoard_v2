import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { initializeDatabase } from '../database.mjs';
import { createMesSync } from '../mes-sync.mjs';
import { normalizeMesConfig } from '../public/mes-config.js';
import { postgresTestEnv, TestDatabase } from './test-database.mjs';
import { groupRecordRequest } from './group-record-mock.mjs';

test('real PostgreSQL and HTTP honor completion-based intervals, changes and worker restart', async (t) => {
  const key = 'mes-interval-' + randomUUID();
  postgresTestEnv(key);
  const db = new TestDatabase(key);
  initializeDatabase(db);
  t.after(() => db.close());
  const config = {
    version: 1,
    lines: ['A', 'B', 'Disabled', 'Unconfigured'],
    rows: ['A', 'B', 'Disabled', 'Unconfigured'].map((line, index) => ({
      id: index + 1,
      line,
      station: 'Pack',
      active: true,
    })),
  };
  config.mes = normalizeMesConfig(null, config);
  config.mes.enabled = true;
  config.mes.intervals.station = 300;
  for (const line of config.mes.lines) line.outputGroupIds = [line.groups[0].id];
  config.mes.lines[2].enabled = false;
  // Without an output station the line is still read: its stations come from the API.
  config.mes.lines[3].outputGroupIds = [];
  const save = () =>
    db.prepare('UPDATE site_settings SET value=? WHERE site_id=1').run(JSON.stringify(config));
  db.prepare('INSERT INTO site_settings(site_id,value) VALUES(1,?)').run(
    JSON.stringify(config),
  );
  const calls = [];
  const server = http
    .createServer((req, res) => {
      const request = groupRecordRequest('http://localhost' + req.url);
      calls.push({ ...request, at: Date.now() });
      setTimeout(
        () =>
          res
            .writeHead(200, { 'Content-Type': 'application/json' })
            .end('{"RESULT":"OK","MESSAGE":[]}'),
        150,
      );
    })
    .listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const options = {
    options: db.options,
    baseUrl: `http://127.0.0.1:${server.address().port}/api`,
    headers: {},
    minRequestIntervalMs: 0,
    now: () => new Date('2026-12-01T10:00:00+07:00'),
  };
  let scheduler = createMesSync(options);
  t.after(() => scheduler.stop());
  // Reads of the current hour; backfill reads of earlier hours follow them.
  const today = () => calls.filter((call) => call.start === '2026-12-01 10:00');
  const jobs = () =>
    db.prepare('SELECT * FROM mes_sync_jobs WHERE active=true ORDER BY identity').all();
  const assertInterval = (seconds) => {
    assert.equal(jobs().length, 3, 'Every enabled line is collected, one job per line');
    for (const job of jobs())
      assert.equal(
        Date.parse(job.next_due_at) - Date.parse(job.last_success_at),
        seconds * 1000,
      );
  };
  await scheduler.tick();
  assert.deepEqual(
    today()
      .map((call) => call.line)
      .sort(),
    ['A', 'B', 'Unconfigured'],
  );
  assertInterval(300);
  await scheduler.tick();
  assert.equal(
    today().length,
    3,
    'A scheduler tick must not pull the completion-based due time forward',
  );
  assertInterval(300);
  await scheduler.stop();
  scheduler = createMesSync(options);
  await scheduler.tick();
  assert.equal(today().length, 3, 'Restart must preserve the saved cadence');
  assertInterval(300);
  config.mes.intervals.station = 120;
  save();
  await scheduler.tick();
  assertInterval(120);
  assert.equal(
    today().length,
    3,
    'Shortening the interval must still wait until the new due time',
  );
  // Advance only the isolated database's schedule, without real-time sleeps or
  // any requests to the production MES gateway.
  db.exec(
    "UPDATE mes_sync_jobs SET last_success_at=now()-interval '3 minutes',last_attempt_at=now()-interval '4 minutes',next_due_at=now()-interval '1 minute' WHERE active=true",
  );
  await scheduler.tick();
  assert.equal(today().length, 6, 'Each due line reads the current hour exactly once');
  assertInterval(120);
  db.prepare(
    "UPDATE mes_sync_jobs SET next_due_at=now()-interval '1 second' WHERE identity=?",
  ).run(jobs()[0].identity);
  const started = once(server, 'request');
  const running = scheduler.tick();
  await started;
  config.mes.intervals.station = 60;
  save();
  await running;
  assert.equal(today().length, 7, 'Changing a running job must not duplicate its HTTP request');
  assertInterval(60);
});
