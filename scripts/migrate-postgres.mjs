import { DatabaseSync, backup } from 'node:sqlite';
import { mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { PostgresDatabase, initializeDatabase } from '../database.mjs';
import { applyDatabaseMigrations } from '../database-migrations.mjs';
import { initializeLegacyAccounts, migrateSites } from '../site-migration.mjs';

const sourcePath = path.resolve(process.argv[2] || 'data/production.sqlite');
if (!existsSync(sourcePath)) throw new Error('SQLite migration source does not exist');
const db = new PostgresDatabase();
const version = `sqlite-postgres-v1:${createHash('sha256').update(sourcePath).digest('hex').slice(0, 20)}`;
let source;
try {
  initializeDatabase(db, 'BP9', { seed: false, applyMigrations: false });
  const previous = db
    .prepare('SELECT report_json FROM schema_migrations WHERE version=?')
    .get(version);
  if (previous) {
    console.log('Already migrated:', JSON.parse(previous.report_json));
  } else {
    const tables = [
      'sites',
      'site_rows',
      'users',
      'user_sites',
      'site_settings',
      'sessions',
      'login_attempts',
      'production_records',
      'production_activity',
      'audit_log',
      'security_audit',
      'schema_migrations',
    ];
    for (const table of tables) {
      if (db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n)
        throw new Error(`Target ${table} is not empty. Refusing to overwrite PostgreSQL data.`);
    }
    const directory = path.join(path.dirname(sourcePath), 'backups');
    mkdirSync(directory, { recursive: true });
    const backupPath = path.join(directory, `before-postgres-${Date.now()}.sqlite`);
    const live = new DatabaseSync(sourcePath, { readOnly: true });
    try {
      await backup(live, backupPath);
    } finally {
      live.close();
    }
    // Upgrade only a staging copy. The online backup and original stay intact.
    const stagingPath = path.join(directory, `postgres-staging-${Date.now()}.sqlite`);
    const saved = new DatabaseSync(backupPath, { readOnly: true });
    try {
      await backup(saved, stagingPath);
    } finally {
      saved.close();
    }
    source = new DatabaseSync(stagingPath);
    const columns = new Set(
      source
        .prepare('PRAGMA table_info(production_records)')
        .all()
        .map((c) => c.name),
    );
    for (const [name, type] of Object.entries({
      row_snapshot: 'TEXT',
      updated_by: "TEXT NOT NULL DEFAULT ''",
      defaults_snapshot: 'TEXT',
    }))
      if (!columns.has(name))
        source.exec(`ALTER TABLE production_records ADD COLUMN ${name} ${type}`);
    source.exec(`CREATE TABLE IF NOT EXISTS app_settings(id INTEGER PRIMARY KEY CHECK(id=1),value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS record_revisions(date TEXT,shift TEXT,row_id INTEGER,version INTEGER,PRIMARY KEY(date,shift,row_id));
      CREATE TABLE IF NOT EXISTS audit_log(id INTEGER PRIMARY KEY AUTOINCREMENT,username TEXT NOT NULL,action TEXT NOT NULL,date TEXT,shift TEXT,row_id INTEGER,version INTEGER NOT NULL,created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS production_activity(date TEXT,shift TEXT,row_id INTEGER,total_actual INTEGER,last_increase_at TEXT,PRIMARY KEY(date,shift,row_id));
      CREATE TABLE IF NOT EXISTS import_previews(token_hash TEXT PRIMARY KEY,username TEXT NOT NULL,expires_at INTEGER NOT NULL,payload TEXT NOT NULL);`);
    initializeLegacyAccounts(source);
    migrateSites(source);
    const available = new Set(
      source
        .prepare("SELECT name FROM sqlite_master WHERE type='table'")
        .all()
        .map((row) => row.name),
    );
    if (!available.has('site_settings'))
      throw new Error('Upgrade the legacy source to the multi-site schema before migration.');
    const report = {};
    const fingerprint = (rows) =>
      createHash('sha256')
        .update(
          JSON.stringify(
            rows
              .map((row) =>
                JSON.stringify(
                  Object.fromEntries(
                    Object.entries(row).sort(([a], [b]) => a.localeCompare(b)),
                  ),
                ),
              )
              .sort(),
          ),
        )
        .digest('hex');
    db.exec('BEGIN IMMEDIATE');
    try {
      // Recheck inside the writer lock: two import processes cannot both proceed.
      if (db.prepare('SELECT 1 FROM sites LIMIT 1').get())
        throw new Error('Target changed during migration');
      // A previously initialized but empty PostgreSQL schema may still predate
      // role retirement. Copy its required old field only if it has that column.
      const targetHasLegacyRole = db
        .prepare(
          "SELECT 1 FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='users' AND column_name='role'",
        )
        .get();
      for (const table of tables) {
        if (!available.has(table)) continue;
        const rows = source.prepare(`SELECT * FROM ${table}`).all();
        const columns = source
          .prepare(`PRAGMA table_info(${table})`)
          .all()
          .map((column) => column.name)
          .filter((column) => targetHasLegacyRole || table !== 'users' || column !== 'role');
        const statement = db.prepare(
          `INSERT INTO ${table}(${columns.map((c) => `"${c}"`).join(',')}) VALUES(${columns.map(() => '?').join(',')})`,
        );
        for (const row of rows) statement.run(...columns.map((column) => row[column]));
        const actual = db
          .prepare(`SELECT ${columns.map((c) => `"${c}"`).join(',')} FROM ${table}`)
          .all();
        if (
          actual.length !== rows.length ||
          fingerprint(actual) !==
            fingerprint(
              rows.map((row) =>
                Object.fromEntries(columns.map((column) => [column, row[column]])),
              ),
            )
        )
          throw new Error(`Migration verification failed: ${table}`);
        report[table] = rows.length;
      }
      for (const [table, column] of [
        ['sites', 'id'],
        ['site_rows', 'row_id'],
        ['audit_log', 'id'],
        ['security_audit', 'id'],
      ])
        db.exec(
          `SELECT setval(pg_get_serial_sequence('${table}','${column}'),GREATEST(COALESCE((SELECT max(${column}) FROM ${table}),0),1),EXISTS(SELECT 1 FROM ${table}))`,
        );
      db.prepare('INSERT INTO schema_migrations VALUES(?,?,?,?)').run(
        version,
        new Date().toISOString(),
        JSON.stringify(report),
        backupPath,
      );
      db.exec('COMMIT');
      console.log('PostgreSQL migration verified (row counts and SHA-256 contents):', report);
      console.log('Backup:', backupPath);
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  applyDatabaseMigrations(db);
} finally {
  source?.close();
  db.close();
}
