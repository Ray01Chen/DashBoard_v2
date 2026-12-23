import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { initializeDatabase } from '../database.mjs';
import { TestDatabase, postgresTestEnv } from './test-database.mjs';
import { staffingFor } from '../public/production-models.js';
import { deriveMesCatalog } from '../mes-catalog.mjs';

test('staffing reset previews, backs up, clears legacy fallbacks, preserves other sites and restores atomically', (t) => {
  const key = 'staff-reset-' + randomUUID();
  const env = { ...process.env, ...postgresTestEnv(key) };
  const db = new TestDatabase(key);
  initializeDatabase(db);
  t.after(() => db.close());
  db.prepare(
    'INSERT INTO sites(id,site_code,site_name,created_at,updated_at) VALUES(2,?,?,?,?)',
  ).run('OTHER', 'Other', 'now', 'now');
  const people = { day: ['p'], night: ['p'], owners: ['p'] };
  const config = {
    version: 4,
    lines: ['A'],
    models: ['API'],
    stations: [],
    jobs: ['QA'],
    rows: [],
    personnel: [{ id: 'p', name: 'Person', job: 'QA', active: true }],
    lineTargetOverrides: { A: 100 },
    lineStaffing: { A: people },
    lineStaffingOverrides: { A: people },
    productionUnits: [{ line: 'A', model: 'API', dailyTarget: 100, staffing: people }],
    mes: { enabled: false, lines: [] },
  };
  for (const id of [1, 2])
    db.prepare('INSERT INTO site_settings(site_id,value) VALUES(?,?)').run(
      id,
      JSON.stringify(config),
    );
  db.prepare('INSERT INTO site_rows(row_id,site_id) VALUES(1,1)').run();
  db.prepare(
    "INSERT INTO production_records(date,shift,row_id,day_team,night_team,daily_target,owner,slots,updated_at,defaults_snapshot) VALUES('2026-01-01','day',1,'Saved day','Saved night',100,'Saved owner','[]','now',?)",
  ).run(JSON.stringify({ personnel: { day: [{ id: 'p', name: 'Saved person' }] } }));
  const historical = db.prepare('SELECT * FROM production_records').all();
  const other = db.prepare('SELECT value FROM site_settings WHERE site_id=2').get().value;
  const stored = () =>
    JSON.parse(db.prepare('SELECT value FROM site_settings WHERE site_id=1').get().value);
  const invoke = (...flags) => {
    const result = spawnSync(
      process.execPath,
      ['scripts/reset-line-staffing.mjs', '1', ...flags],
      { cwd: new URL('..', import.meta.url), env, encoding: 'utf8' },
    );
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  assert.equal(invoke().changed, true);
  assert.deepEqual(stored(), config);
  assert.equal(db.prepare('SELECT count(*) AS n FROM mes_configuration_backups').get().n, 0);
  const result = invoke('--apply');
  const next = stored();
  assert.equal(next.version, 5);
  assert.equal(next.staffingResetVersion, 5);
  assert.deepEqual(next.personnel, config.personnel);
  assert.deepEqual(next.lineTargetOverrides, config.lineTargetOverrides);
  assert.equal(Object.hasOwn(next, 'lineStaffing'), false);
  assert.deepEqual(next.lineStaffingOverrides.A, { day: [], night: [], owners: [] });
  assert.deepEqual(next.productionUnits[0].staffing, { day: [], night: [], owners: [] });
  assert.deepEqual(staffingFor(next, { line: 'A', model: 'API' }), {
    day: [],
    night: [],
    owners: [],
  });
  const refreshed = deriveMesCatalog(next, []);
  assert.deepEqual(staffingFor(refreshed, { line: 'A' }), { day: [], night: [], owners: [] });
  assert.equal(invoke('--apply').changed, false);
  assert.equal(
    db.prepare('SELECT count(*) AS n FROM security_audit WHERE action=?').get('staffing.reset')
      .n,
    1,
  );
  assert.deepEqual(db.prepare('SELECT * FROM production_records').all(), historical);
  assert.equal(
    db.prepare('SELECT value FROM site_settings WHERE site_id=2').get().value,
    other,
  );
  const backup = db
    .prepare('SELECT config FROM mes_configuration_backups WHERE id=?')
    .get(result.backupId).config;
  assert.deepEqual(backup, config);
  invoke('--restore', String(result.backupId), '--apply');
  assert.deepEqual(stored().lineStaffingOverrides, config.lineStaffingOverrides);
  assert.equal(stored().version, 6);
  assert.deepEqual(db.prepare('SELECT * FROM production_records').all(), historical);
});
