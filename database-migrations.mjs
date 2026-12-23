import { readdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

export function applyDatabaseMigrations(
  db,
  directory = new URL('./migrations/', import.meta.url),
) {
  const applied = [];
  for (const file of readdirSync(directory)
    .filter((name) => /^\d+_[a-z_]+\.sql$/.test(name))
    .sort()) {
    const sql = readFileSync(new URL(file, directory), 'utf8');
    const checksum = createHash('sha256').update(sql).digest('hex');
    db.exec('BEGIN IMMEDIATE');
    try {
      const existing = db
        .prepare('SELECT report_json FROM schema_migrations WHERE version=?')
        .get(file);
      if (existing) {
        if (JSON.parse(existing.report_json).checksum !== checksum)
          throw new Error('Applied migration checksum changed: ' + file);
      } else {
        db.exec(sql);
        db.prepare(
          'INSERT INTO schema_migrations(version,applied_at,report_json) VALUES(?,?,?)',
        ).run(file, new Date().toISOString(), JSON.stringify({ checksum }));
        applied.push(file);
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  return applied;
}
