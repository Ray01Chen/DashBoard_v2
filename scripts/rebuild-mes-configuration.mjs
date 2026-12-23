import { PostgresDatabase, initializeDatabase } from '../database.mjs';
import { deriveMesCatalog, catalogSourcesSql } from '../mes-catalog.mjs';

const siteId = Number(process.argv[2]);
if (!Number.isSafeInteger(siteId) || siteId < 1)
  throw new Error('Pass the explicit site ID. Stop the application before rebuilding.');
const db = new PostgresDatabase();
const tables = [
  'users',
  'sessions',
  'production_records',
  'production_activity',
  'mes_snapshots',
];
const digest = () =>
  Object.fromEntries(
    tables.map((table) => [
      table,
      db
        .prepare(
          `SELECT count(*) AS count,md5(COALESCE(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text)::text,'')) AS hash FROM ${table} t`,
        )
        .get(),
    ]),
  );
try {
  initializeDatabase(db, 'BP9', { seed: false });
  db.exec('BEGIN IMMEDIATE');
  try {
    const before = digest();
    const config = JSON.parse(
      db.prepare('SELECT value FROM site_settings WHERE site_id=?').get(siteId).value,
    );
    const sources = db.prepare(catalogSourcesSql.replace('$1', '?')).all(siteId);
    db.prepare(
      'INSERT INTO mes_configuration_backups(site_id,config,reason) VALUES(?,?,?)',
    ).run(
      siteId,
      JSON.stringify(config),
      'Explicit CLI rebuild; original business rows retained',
    );
    const rebuilt = deriveMesCatalog(
      config,
      sources,
      () =>
        db.prepare('INSERT INTO site_rows(site_id) VALUES(?) RETURNING row_id').get(siteId)
          .row_id,
      { resetJobs: true },
    );
    if (!rebuilt.models.length)
      throw new Error('No API models available; configuration rebuild cancelled');
    rebuilt.version++;
    db.prepare('UPDATE site_settings SET value=? WHERE site_id=?').run(
      JSON.stringify(rebuilt),
      siteId,
    );
    const after = digest();
    if (JSON.stringify(before) !== JSON.stringify(after))
      throw new Error('Business data changed; rebuild rolled back');
    db.exec('COMMIT');
    console.log(
      JSON.stringify(
        {
          siteId,
          models: rebuilt.models.length,
          stations: rebuilt.stations.length,
          activeMappings: rebuilt.rows.filter((row) => !row.deleted).length,
          archivedMappings: rebuilt.rows.filter((row) => row.deleted).length,
          businessDataVerified: after,
        },
        null,
        2,
      ),
    );
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
} finally {
  db.close();
}
