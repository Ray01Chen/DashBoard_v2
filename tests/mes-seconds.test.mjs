import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { initializeDatabase } from '../database.mjs';
import { applyDatabaseMigrations } from '../database-migrations.mjs';
import { createMesSync } from '../mes-sync.mjs';
import { normalizeMesConfig, validMesConfig } from '../public/mes-config.js';
import { postgresTestEnv, TestDatabase } from './test-database.mjs';
import { groupRecordBody } from './group-record-mock.mjs';
import { mkdtempSync, copyFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// Migrations up to 003 only: later ones (012 moves every site to 300 seconds)
// would hide what 003 itself converted.
function migrationsThrough(t, last) {
  const dir = mkdtempSync(path.join(tmpdir(), 'bp-migrations-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const name of ['001_mes_traceability.sql', '002_mes_manual_refresh.sql', last])
    copyFileSync(new URL('../migrations/' + name, import.meta.url), path.join(dir, name));
  return pathToFileURL(dir + path.sep);
}

test('MES intervals require explicit seconds and integral bounds independently of screen refresh', () => {
  const config = { lines: [], monitoring: { refreshSeconds: 180 } };
  const mes = normalizeMesConfig(null, config);
  assert.equal(mes.intervalUnit, 'seconds');
  assert.equal(mes.intervals.station, 300, 'GROUPRECORD reads every line every five minutes');
  for (const seconds of [1, 17, 180, 86400])
    assert.equal(validMesConfig({ ...mes, intervals: { station: seconds } }), true);
  for (const seconds of [0, -1, 1.5, 86401, '180', null])
    assert.equal(validMesConfig({ ...mes, intervals: { station: seconds } }), false);
  for (const unit of [undefined, 'minutes', 'milliseconds'])
    assert.equal(validMesConfig({ ...mes, intervalUnit: unit }), false);
  assert.equal(config.monitoring.refreshSeconds, 180);
});

test('PostgreSQL migration converts legacy minutes once with audit and preserves existing seconds', (t) => {
  const key = 'mes-seconds-migration-' + randomUUID();
  postgresTestEnv(key);
  const db = new TestDatabase(key);
  initializeDatabase(db, 'BP9', { applyMigrations: false });
  t.after(() => db.close());
  const configs = [
    {
      version: 4,
      mes: { factory: 'DET_HP', intervals: { station: 3 } },
      monitoring: { refreshSeconds: 180 },
      lineTargetOverrides: { A: 400 },
    },
    { version: 2, mes: { enabled: false } },
    { version: 9, mes: { intervalUnit: 'seconds', intervals: { station: 17 } } },
    { version: 1, mes: { intervalUnit: 'minutes', intervals: { station: 1 } } },
    { version: 7, lines: ['A'] },
  ];
  for (const [index, config] of configs.entries()) {
    const id = index + 1;
    if (id > 1)
      db.prepare(
        'INSERT INTO sites(id,site_code,site_name,created_at,updated_at) VALUES(?,?,?,?,?)',
      ).run(id, `TEST${id}`, `Test ${id}`, new Date().toISOString(), new Date().toISOString());
    db.prepare('INSERT INTO site_settings(site_id,value) VALUES(?,?)').run(
      id,
      JSON.stringify(config),
    );
  }
  db.prepare(
    "INSERT INTO mes_sync_jobs(site_id,kind,identity,request,next_due_at,status) VALUES(1,'station','preserved','{}',now()+interval '3 minutes','pending')",
  ).run();
  const due = db.prepare('SELECT next_due_at FROM mes_sync_jobs').get().next_due_at;
  const users = db.prepare('SELECT * FROM users ORDER BY id').all();
  const migrations = migrationsThrough(t, '003_mes_interval_seconds.sql');
  assert.ok(applyDatabaseMigrations(db, migrations).includes('003_mes_interval_seconds.sql'));
  const settings = () =>
    db
      .prepare('SELECT site_id,value FROM site_settings ORDER BY site_id')
      .all()
      .map((row) => JSON.parse(row.value));
  const saved = settings();
  assert.deepEqual(saved[0], {
    ...configs[0],
    version: 5,
    mes: { ...configs[0].mes, intervalUnit: 'seconds', intervals: { station: 180 } },
  });
  assert.equal(saved[1].mes.intervals.station, 600);
  assert.deepEqual(saved[2], configs[2]);
  assert.equal(saved[3].mes.intervals.station, 60);
  assert.deepEqual(saved[4], configs[4]);
  assert.equal(
    db
      .prepare(
        "SELECT count(*) AS n FROM audit_log WHERE action='mes_interval_seconds_migration'",
      )
      .get().n,
    3,
  );
  assert.deepEqual(db.prepare('SELECT next_due_at FROM mes_sync_jobs').get().next_due_at, due);
  initializeDatabase(db, 'BP9', { applyMigrations: false });
  assert.deepEqual(applyDatabaseMigrations(db, migrations), []);
  assert.deepEqual(settings(), saved, 'Restart cannot multiply seconds again');
  assert.deepEqual(db.prepare('SELECT * FROM users ORDER BY id').all(), users);
  assert.equal(
    db
      .prepare(
        "SELECT count(*) AS n FROM audit_log WHERE action='mes_interval_seconds_migration'",
      )
      .get().n,
    3,
  );
});

test('a failed seconds conversion rolls back settings, audit and its migration record', (t) => {
  const key = 'mes-seconds-rollback-' + randomUUID();
  postgresTestEnv(key);
  const db = new TestDatabase(key);
  initializeDatabase(db, 'BP9', { applyMigrations: false });
  t.after(() => db.close());
  const config = { version: 4, mes: { intervals: { station: 'invalid' } } };
  db.prepare('INSERT INTO site_settings(site_id,value) VALUES(1,?)').run(
    JSON.stringify(config),
  );
  assert.throws(() => applyDatabaseMigrations(db), /invalid input syntax/);
  assert.deepEqual(
    JSON.parse(db.prepare('SELECT value FROM site_settings').get().value),
    config,
  );
  assert.equal(
    db
      .prepare(
        "SELECT count(*) AS n FROM schema_migrations WHERE version='003_mes_interval_seconds.sql'",
      )
      .get().n,
    0,
  );
  assert.equal(
    db
      .prepare(
        "SELECT count(*) AS n FROM audit_log WHERE action='mes_interval_seconds_migration'",
      )
      .get().n,
    0,
  );
});

test('real timed HTTP collection uses seconds, survives restart and scales observation validity', async (t) => {
  const key = 'mes-seconds-timer-' + randomUUID();
  postgresTestEnv(key);
  const db = new TestDatabase(key);
  initializeDatabase(db);
  t.after(() => db.close());
  const config = {
    version: 1,
    lines: ['A'],
    rows: [{ id: 1, line: 'A', station: 'Pack', active: true }],
  };
  config.mes = normalizeMesConfig({ enabled: true, intervals: { station: 2 } }, config);
  config.mes.lines[0].outputGroupIds = [config.mes.lines[0].groups[0].id];
  db.prepare('INSERT INTO site_settings(site_id,value) VALUES(1,?)').run(
    JSON.stringify(config),
  );
  const calls = [];
  const server = http
    .createServer((req, res) => {
      const url = 'http://localhost' + req.url;
      const body = groupRecordBody(url, { Pack: 1 }, 'M');
      const call = {
        start: body.MESSAGE[0].LASTDATE.slice(0, 16),
        at: Date.now(),
        completedAt: null,
      };
      calls.push(call);
      setTimeout(() => {
        call.completedAt = Date.now();
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
      }, 80);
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
  // One read of the current hour per run (backfill reads follow it).
  const today = () => calls.filter((call) => call.start === '2026-12-01 10:05');
  const waitForSaved = async (count) => {
    const deadline = Date.now() + 12000;
    while (Date.now() < deadline) {
      if (
        db
          .prepare(
            "SELECT count(*) AS n FROM mes_sync_attempts WHERE query_date='20261201 10:00' AND status='success'",
          )
          .get().n >= count
      )
        return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.fail('Second-based timer did not complete the expected actual HTTP requests');
  };
  scheduler.start();
  await waitForSaved(3);
  await scheduler.stop();
  scheduler = createMesSync(options);
  scheduler.start();
  await waitForSaved(4);
  await scheduler.stop();
  const samples = today();
  assert.ok(samples.length >= 4);
  for (let index = 1; index < 4; index++) {
    const gap = samples[index].at - samples[index - 1].completedAt;
    assert.ok(
      gap >= 1900 && gap < 5000,
      `Saved 2 seconds must govern actual calls, including restart; observed ${gap} ms`,
    );
  }
  const job = db.prepare("SELECT * FROM mes_sync_jobs WHERE kind='station'").get();
  // Stopping may interrupt a run: it is released without an error, keeping the
  // cadence set when it was claimed.
  assert.notEqual(job.status, 'error');
  assert.equal(
    Date.parse(job.next_due_at) -
      Date.parse(job.status === 'success' ? job.last_success_at : job.last_attempt_at),
    2000,
  );
  const snapshot = db
    .prepare("SELECT normalized FROM mes_snapshots WHERE query_date='20261201'")
    .get();
  const observation = snapshot.normalized.observations[0];
  assert.equal(
    Date.parse(observation.expiresAt) - Date.parse(observation.observedAt),
    24000,
    'Two polling intervals plus the existing 20-second tolerance',
  );
});
