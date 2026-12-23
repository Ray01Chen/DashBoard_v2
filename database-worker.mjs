import pg from 'pg';
import { workerData } from 'node:worker_threads';

pg.types.setTypeParser(20, (value) => {
  const number = Number(value);
  if (!Number.isSafeInteger(number)) throw new Error('PostgreSQL bigint exceeds safe integer');
  return number;
});
const { options, port } = workerData;
const pool = new pg.Pool({
  ...options,
  options: `-c search_path=${options.schema},pg_catalog`,
  max: 4,
  connectionTimeoutMillis: 5000,
  statement_timeout: 30000,
  idle_in_transaction_session_timeout: 30000,
});
pool.on('error', (error) => console.error('PostgreSQL pool:', error.code));
let client;
let queue = Promise.resolve();
async function execute({ action, sql, params, signal }) {
  let message;
  try {
    if (action === 'close') {
      if (client) {
        await client.query('ROLLBACK');
        client.release();
        client = null;
      }
      await pool.end();
    } else if (/^BEGIN(?: IMMEDIATE| DEFERRED)?$/i.test(sql.trim())) {
      if (client) throw new Error('Nested transaction');
      client = await pool.connect();
      try {
        await client.query(
          sql.includes('DEFERRED') ? 'BEGIN ISOLATION LEVEL REPEATABLE READ' : 'BEGIN',
        );
        if (!sql.includes('DEFERRED'))
          await client.query('SELECT pg_advisory_xact_lock(hashtext($1), 1)', [options.schema]);
      } catch (error) {
        client.release(true);
        client = null;
        throw error;
      }
    } else if (/^(COMMIT|ROLLBACK)$/i.test(sql.trim())) {
      if (!client) throw new Error('No active transaction');
      try {
        await client.query(sql);
      } finally {
        client.release();
        client = null;
      }
    } else {
      const result = await (client || pool).query(sql, params.length ? params : undefined);
      if (action === 'query')
        message = { result: { rows: result.rows, rowCount: result.rowCount } };
    }
    port.postMessage(message || { result: null });
  } catch (error) {
    port.postMessage({
      error: { message: error.message, code: error.code, detail: error.detail },
    });
  } finally {
    Atomics.store(signal, 0, 1);
    Atomics.notify(signal, 0);
  }
}
port.on('message', (request) => {
  queue = queue.then(() => execute(request));
});
