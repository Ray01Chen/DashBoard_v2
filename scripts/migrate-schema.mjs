import { PostgresDatabase, initializeDatabase } from '../database.mjs';
const db = new PostgresDatabase();
try {
  initializeDatabase(db, 'BP9', { seed: false });
  console.log(
    JSON.stringify({
      schema: db.options.schema,
      migrations: db
        .prepare('SELECT version,applied_at FROM schema_migrations ORDER BY version')
        .all(),
    }),
  );
} finally {
  db.close();
}
