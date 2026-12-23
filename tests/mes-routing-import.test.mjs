import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { initializeDatabase } from '../database.mjs';
import { TestDatabase, postgresTestEnv } from './test-database.mjs';
import { normalizeMesConfig } from '../public/mes-config.js';

test('routing CLI previews without writes, then backs up and audits one explicit site idempotently', (t) => {
  const key = 'routing-import-' + randomUUID();
  const env = { ...process.env, ...postgresTestEnv(key) };
  const db = new TestDatabase(key);
  initializeDatabase(db);
  t.after(() => db.close());
  const config = {
    version: 1,
    lines: [],
    stations: [],
    rows: [],
    models: [],
    productionUnits: [],
    mes: { enabled: false, factory: 'EXPLICIT-FACTORY' },
  };
  config.mes = normalizeMesConfig(config.mes, config);
  db.prepare('INSERT INTO site_settings(site_id,value) VALUES(1,?)').run(
    JSON.stringify(config),
  );
  const stored = () =>
    db.prepare('SELECT value FROM site_settings WHERE site_id=1').get().value;
  const before = stored();
  const invoke = (...flags) => {
    const result = spawnSync(
      process.execPath,
      [
        'scripts/import-mes-routing.mjs',
        '1',
        'data/mes-routing.csv',
        '--create-lines',
        ...flags,
      ],
      { cwd: new URL('..', import.meta.url), env, encoding: 'utf8' },
    );
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  const preview = invoke();
  assert.equal(preview.mode, 'preview');
  assert.equal(preview.pairs, 339);
  assert.equal(preview.addedLines.length, 17);
  assert.equal(stored(), before);
  assert.equal(db.prepare('SELECT count(*) AS n FROM mes_configuration_backups').get().n, 0);
  assert.equal(invoke('--apply').changed, true);
  const applied = stored();
  const next = JSON.parse(applied);
  assert.equal(next.lines.length, 17);
  assert.equal(
    next.mes.lines.reduce((sum, line) => sum + line.groups.length, 0),
    339,
  );
  assert.equal(next.version, 2);
  assert.deepEqual(next.rows, []);
  assert.deepEqual(next.productionUnits, []);
  assert.deepEqual(
    db.prepare('SELECT config FROM mes_configuration_backups WHERE site_id=1').get().config,
    JSON.parse(before),
  );
  assert.equal(
    db
      .prepare(
        "SELECT count(*) AS n FROM security_audit WHERE site_id=1 AND action='mes.routing.import'",
      )
      .get().n,
    1,
  );
  assert.equal(invoke('--apply').changed, false);
  assert.equal(stored(), applied);
  assert.equal(db.prepare('SELECT count(*) AS n FROM mes_configuration_backups').get().n, 1);
  assert.equal(db.prepare('SELECT count(*) AS n FROM production_records').get().n, 0);
});

test('catalog-only import includes all source stations and routes without changing configured lines or business rows', (t) => {
  const key = 'catalog-import-' + randomUUID();
  const env = { ...process.env, ...postgresTestEnv(key) };
  const db = new TestDatabase(key);
  initializeDatabase(db);
  t.after(() => db.close());
  const config = {
    version: 1,
    lines: ['CD3-04'],
    stations: ['Existing'],
    rows: [],
    productionUnits: [],
    mes: { enabled: false, factory: 'DET_HP', lines: [] },
  };
  config.mes = normalizeMesConfig(config.mes, config);
  db.prepare('INSERT INTO site_settings(site_id,value) VALUES(1,?)').run(
    JSON.stringify(config),
  );
  const invoke = (...flags) => {
    const result = spawnSync(
      process.execPath,
      [
        'scripts/import-mes-routing.mjs',
        '1',
        'data/mes-routing.csv',
        '--catalog-only',
        ...flags,
      ],
      { env, encoding: 'utf8' },
    );
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  assert.equal(invoke().catalogOnly, true);
  assert.equal(
    JSON.parse(db.prepare('SELECT value FROM site_settings WHERE site_id=1').get().value)
      .stations.length,
    1,
  );
  assert.equal(invoke('--apply').changed, true);
  const applied = JSON.parse(
    db.prepare('SELECT value FROM site_settings WHERE site_id=1').get().value,
  );
  assert.equal(applied.stations.length, 47);
  assert.equal(applied.mesCatalog.stationRoutes.length, 339);
  assert.equal(new Set(applied.mesCatalog.stationRoutes.map((route) => route.line)).size, 17);
  assert.deepEqual(applied.lines, config.lines);
  assert.deepEqual(applied.mes, config.mes);
  assert.deepEqual(applied.rows, config.rows);
  assert.deepEqual(applied.productionUnits, config.productionUnits);
  assert.equal(applied.version, 2);
  assert.equal(invoke('--apply').changed, false);
  assert.equal(db.prepare('SELECT count(*) AS n FROM mes_configuration_backups').get().n, 1);
  assert.equal(db.prepare('SELECT count(*) AS n FROM security_audit').get().n, 1);
});
