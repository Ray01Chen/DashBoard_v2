import { Worker, MessageChannel, receiveMessageOnPort } from 'node:worker_threads';
import { existsSync, readFileSync } from 'node:fs';
import { randomUUID, scryptSync, randomBytes } from 'node:crypto';
import { applyDatabaseMigrations } from './database-migrations.mjs';
import { siteAdminPermissionCodes } from './site-access.mjs';

const envFile = new URL('./.env', import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

export function databaseOptions(overrides = {}) {
  const schema = overrides.schema || process.env.PGSCHEMA || 'temp';
  if (!/^[a-z][a-z0-9_]{0,62}$/.test(schema)) throw new Error('Invalid PGSCHEMA');
  return {
    host: process.env.PGHOST || '127.0.0.1',
    port: Number(process.env.PGPORT || 5432),
    database: process.env.PGDATABASE || 'postgres',
    user: process.env.PGUSER || 'postgres',
    password: process.env.PGPASSWORD,
    schema,
    ...overrides,
  };
}

/** Keep the existing synchronous, atomic business transactions intact while pg
 * performs network I/O in a worker. No SQLite engine or file is used. New async
 * services (MES) use their own pg Pool and never hold a transaction over HTTP.
 * This compatibility boundary serializes legacy DB calls on the HTTP thread.
 */
export class PostgresDatabase {
  kind = 'postgres';
  constructor(options = {}) {
    this.options = databaseOptions(options);
    const { port1, port2 } = new MessageChannel();
    this.port = port1;
    this.worker = new Worker(new URL('./database-worker.mjs', import.meta.url), {
      workerData: { options: this.options, port: port2 },
      transferList: [port2],
      execArgv: [],
    });
    this.worker.unref();
    this.port.unref();
    this.call('query', 'SELECT 1', []);
  }
  call(action, sql, params) {
    if (this.closed) throw new Error('Database connection is closed');
    const signal = new Int32Array(new SharedArrayBuffer(4));
    this.port.postMessage({ action, sql, params, signal });
    if (Atomics.wait(signal, 0, 0, 45000) === 'timed-out') {
      this.closed = true;
      this.worker.terminate();
      throw new Error('PostgreSQL worker timed out; restart required');
    }
    const message = receiveMessageOnPort(this.port)?.message;
    if (!message) throw new Error('PostgreSQL worker returned no result');
    if (message.error) throw Object.assign(new Error(message.error.message), message.error);
    return message.result;
  }
  exec(sql) {
    this.call('exec', sql, []);
  }
  prepare(sql) {
    const query = (...args) => {
      const named =
        args[0] && typeof args[0] === 'object' && !Array.isArray(args[0]) ? args.shift() : {};
      let position = 0;
      const params = [];
      // Match quoted literals first: question marks inside strings are data.
      const bound = sql.replace(
        /'(?:''|[^'])*'|"(?:""|[^"])*"|\?|(?<!:):([a-z_][a-z0-9_]*)/gi,
        (token, name) => {
          if (token !== '?' && !name) return token;
          params.push(name ? named[name] : args[position++]);
          return `$${params.length}`;
        },
      );
      return this.call('query', bound, params);
    };
    return {
      all: (...args) => query(...args).rows,
      get: (...args) => query(...args).rows[0],
      run: (...args) => ({ changes: query(...args).rowCount }),
    };
  }
  close() {
    if (this.closed) return;
    try {
      this.call('close', '', []);
    } finally {
      this.closed = true;
      this.port.close();
      this.worker.terminate();
    }
  }
}

export function initializeDatabase(
  db,
  plant = 'BP9',
  { seed = true, applyMigrations = true } = {},
) {
  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec(`CREATE SCHEMA IF NOT EXISTS ${db.options.schema}`);
    db.exec(readFileSync(new URL('./postgres-schema.sql', import.meta.url), 'utf8'));
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  if (applyMigrations) applyDatabaseMigrations(db);
  if (!seed) return;

  db.exec('BEGIN IMMEDIATE');
  try {
    const now = new Date().toISOString();
    if (!db.prepare('SELECT 1 FROM sites LIMIT 1').get()) {
      db.prepare(
        'INSERT INTO sites(id,site_code,site_name,created_at,updated_at) VALUES(1,?,?,?,?)',
      ).run(plant, plant, now, now);
      db.exec("SELECT setval(pg_get_serial_sequence('sites','id'),1)");
    }
    if (!db.prepare('SELECT 1 FROM users LIMIT 1').get()) {
      for (const username of ['manager', 'member']) {
        const salt = randomBytes(16).toString('hex');
        const password =
          process.env[username === 'manager' ? 'BP_MANAGER_PASSWORD' : 'BP_MEMBER_PASSWORD'] ||
          username;
        const id = randomUUID();
        db.prepare(
          `INSERT INTO users(username,salt,password_hash,id,system_role,display_name,last_site_id,created_at,updated_at)
          VALUES(?,?,?,?,?,?,?,?,?)`,
        ).run(
          username,
          salt,
          scryptSync(password, salt, 64).toString('hex'),
          id,
          username === 'manager' ? 'system_admin' : 'user',
          username,
          1,
          now,
          now,
        );
        if (username === 'manager') {
          db.prepare(
            'INSERT INTO system_site_grants(user_id,site_id,permissions) VALUES(?,?,?)',
          ).run(id, 1, JSON.stringify(siteAdminPermissionCodes));
          continue;
        }
        db.prepare('INSERT INTO user_sites VALUES(?,?,?,?,?,?)').run(
          id,
          1,
          'user',
          JSON.stringify(['production.read']),
          now,
          now,
        );
      }
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
