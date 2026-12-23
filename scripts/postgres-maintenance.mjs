import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { PostgresDatabase, databaseOptions } from '../database.mjs';

const options = databaseOptions();
const [command, file, confirmation] = process.argv.slice(2);
const backupDir = path.resolve('data/backups');
function executable(name) {
  if (process.env.PG_BIN)
    return path.join(process.env.PG_BIN, name + (process.platform === 'win32' ? '.exe' : ''));
  const root = 'C:/Program Files/PostgreSQL';
  if (process.platform === 'win32' && existsSync(root)) {
    for (const version of readdirSync(root)
      .filter((value) => /^\d+$/.test(value))
      .sort((a, b) => Number(b) - Number(a))) {
      const candidate = path.join(root, version, 'bin', name + '.exe');
      if (existsSync(candidate)) return candidate;
    }
  }
  return name;
}
function run(name, args) {
  const result = spawnSync(
    executable(name),
    [
      '--host',
      options.host,
      '--port',
      String(options.port),
      '--username',
      options.user,
      '--dbname',
      options.database,
      ...args,
    ],
    {
      env: { ...process.env, PGPASSWORD: options.password },
      encoding: 'utf8',
      windowsHide: true,
    },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr.trim() || `${name} failed`);
}
function snapshot(destination) {
  if (existsSync(destination)) throw new Error('Backup already exists; refusing to overwrite');
  mkdirSync(path.dirname(destination), { recursive: true });
  run('pg_dump', [
    '--format=custom',
    '--schema',
    options.schema,
    '--no-owner',
    '--file',
    destination,
  ]);
}
try {
  if (command === 'verify') {
    const db = new PostgresDatabase();
    try {
      const invalid = db
        .prepare(
          'SELECT conname FROM pg_constraint WHERE connamespace=current_schema()::regnamespace AND NOT convalidated',
        )
        .all();
      if (invalid.length) throw new Error('Unvalidated PostgreSQL constraints');
      const tables = db
        .prepare(
          'SELECT tablename FROM pg_tables WHERE schemaname=current_schema() ORDER BY tablename',
        )
        .all();
      console.log(
        JSON.stringify({
          database: options.database,
          schema: options.schema,
          unvalidatedConstraints: 0,
          tables: Object.fromEntries(
            tables.map(({ tablename }) => [
              tablename,
              db.prepare(`SELECT count(*) AS n FROM "${tablename.replaceAll('"', '""')}"`).get()
                .n,
            ]),
          ),
        }),
      );
    } finally {
      db.close();
    }
  } else if (command === 'backup') {
    const destination = path.resolve(
      file || path.join(backupDir, `postgres-${options.schema}-${Date.now()}.dump`),
    );
    snapshot(destination);
    console.log(destination);
  } else if (command === 'restore') {
    if (!file || confirmation !== '--offline')
      throw new Error('Stop all application workers, then restore <backup.dump> --offline');
    const source = path.resolve(file);
    if (!existsSync(source)) throw new Error('Backup does not exist');
    const rescue = path.join(backupDir, `before-restore-${options.schema}-${Date.now()}.dump`);
    snapshot(rescue);
    run('pg_restore', [
      '--single-transaction',
      '--clean',
      '--if-exists',
      '--no-owner',
      '--schema',
      options.schema,
      source,
    ]);
    console.log(
      JSON.stringify({ restoredSchema: options.schema, rescuedPreviousDatabase: rescue }),
    );
  } else
    throw new Error(
      'Usage: postgres-maintenance.mjs verify | backup [destination.dump] | restore <backup.dump> --offline',
    );
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
