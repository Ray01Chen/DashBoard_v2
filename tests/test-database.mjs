import { after } from 'node:test';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { PostgresDatabase } from '../database.mjs';

const schemas = new Set();
let cleanup;
const schemaFor = (file) =>
  'bp_test_' + createHash('sha256').update(String(file)).digest('hex').slice(0, 24);
export function postgresTestEnv(file) {
  const schema = schemaFor(file);
  if (!schemas.has(schema)) {
    cleanup ||= new PostgresDatabase();
    schemas.add(schema);
    if (existsSync(file)) {
      const result = spawnSync(process.execPath, ['scripts/migrate-postgres.mjs', file], {
        env: { ...process.env, PGSCHEMA: schema },
        encoding: 'utf8',
      });
      if (result.status !== 0) throw new Error(result.stderr);
    }
  }
  return { PGSCHEMA: schema, MES_HEADERS_JSON: '{}' };
}
export async function waitForServer(child, probe, logs = () => '', timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(logs());
    try {
      if (await probe()) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('Server startup timed out: ' + logs());
}
export class TestDatabase extends PostgresDatabase {
  constructor(file) {
    super({ schema: schemaFor(file) });
  }
}
export function insertHistoricalReport(
  db,
  {
    row,
    date,
    shift = 'day',
    siteId = 1,
    dayTeam = '',
    nightTeam = '',
    owner = '',
    dailyTarget = null,
    slots,
    version = 1,
  },
) {
  db.prepare(
    'INSERT INTO production_records(date,shift,row_id,day_team,night_team,daily_target,owner,slots,version,updated_at,row_snapshot,site_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
  ).run(
    date,
    shift,
    row.id,
    dayTeam,
    nightTeam,
    dailyTarget,
    owner,
    JSON.stringify(slots),
    version,
    new Date().toISOString(),
    JSON.stringify(row),
    siteId,
  );
}

after(() => {
  for (const schema of schemas) {
    if (!/^bp_test_[a-f0-9]{24}$/.test(schema)) throw new Error('Unsafe test cleanup schema');
    cleanup.exec(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  }
  cleanup?.close();
});
