// Throwaway PostgreSQL schemas made by tests and browser checks. Only names
// that match these exact generated shapes are ever dropped: `temp`, `public`
// and any other schema are never touched.
import { pathToFileURL } from 'node:url';

export const temporarySchemaPrefixes = {
  bp_test_: '[a-f0-9]{24}',
  bp_browser_: '[a-f0-9]{32}',
  bp_browser_station_: '[a-f0-9]{32}',
  bp_shots_: '[a-f0-9]{32}',
};
export function isTemporarySchema(name, prefix) {
  return Object.entries(temporarySchemaPrefixes).some(
    ([candidate, suffix]) =>
      (!prefix || candidate === prefix) && new RegExp(`^${candidate}${suffix}$`).test(name),
  );
}
export function listTemporarySchemas(db, prefix) {
  return db
    .prepare('SELECT nspname AS name FROM pg_namespace ORDER BY nspname')
    .all()
    .map((row) => row.name)
    .filter((name) => isTemporarySchema(name, prefix));
}
/** Drops leftovers (for example from a run that was killed before its
 * `finally`). Pass a prefix to sweep only one tool's own schemas. */
export function dropTemporarySchemas(db, prefix) {
  const dropped = listTemporarySchemas(db, prefix);
  for (const name of dropped) db.exec(`DROP SCHEMA IF EXISTS ${name} CASCADE`);
  return dropped;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { PostgresDatabase } = await import('../database.mjs');
  const db = new PostgresDatabase();
  try {
    const dryRun = process.argv.includes('--dry-run');
    const names = dryRun ? listTemporarySchemas(db) : dropTemporarySchemas(db);
    console.log(`${dryRun ? 'Would drop' : 'Dropped'} ${names.length} temporary schema(s).`);
    for (const name of names) console.log('  ' + name);
  } finally {
    db.close();
  }
}
