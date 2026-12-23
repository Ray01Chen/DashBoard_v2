import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { postgresTestEnv, TestDatabase } from './test-database.mjs';
import { initializeDatabase } from '../database.mjs';
import { normalizeMesConfig } from '../public/mes-config.js';
import { createMesSync } from '../mes-sync.mjs';
import { groupRecordResponse } from './group-record-mock.mjs';

test('GROUPRECORD uses OAuth tokens, refresh once on 401 and preserve DB snapshots on auth failure', async (t) => {
  const key = 'oauth-' + randomUUID();
  postgresTestEnv(key);
  const db = new TestDatabase(key);
  initializeDatabase(db);
  t.after(() => db.close());
  const config = {
    version: 1,
    lines: ['Line'],
    rows: [{ id: 1, line: 'Line', model: 'Default', station: 'Pack', active: true }],
    schedules: {
      day: [{ id: 'd', kind: 'production', start: '08:00', end: '09:00' }],
      night: [{ id: 'n', kind: 'production', start: '20:00', end: '21:00' }],
    },
  };
  config.mes = normalizeMesConfig(null, config);
  config.mes.enabled = true;
  config.mes.lines[0].outputGroupIds = [config.mes.lines[0].groups[0].id];
  db.prepare('INSERT INTO site_settings(site_id,value) VALUES(1,?)').run(
    JSON.stringify(config),
  );
  const env = {
    MES_OAUTH_TOKEN_URL: 'https://oauth.example.test/token',
    MES_OAUTH_CLIENT_ID: 'integration-client',
    MES_OAUTH_CLIENT_SECRET: 'oauth-integration-secret',
  };
  let tokens = 0,
    mode = 'success';
  const api = [];
  const fetcher = async (input, init) => {
    const url = new URL(input);
    if (url.href === env.MES_OAUTH_TOKEN_URL) {
      tokens++;
      assert.equal(init.method, 'POST');
      assert.equal(new URLSearchParams(init.body).get('grant_type'), 'client_credentials');
      if (mode === 'reject_endpoint')
        return Response.json({ description: 'oauth-integration-secret' }, { status: 401 });
      return Response.json({
        access_token: 'integration-token-' + tokens,
        token_type: 'Bearer',
        expires_in: 3600,
      });
    }
    const authorization = new Headers(init.headers).get('Authorization');
    api.push({ path: url.pathname, authorization });
    if (mode === 'reject_api' || authorization === 'Bearer integration-token-1')
      return Response.json({}, { status: 401 });
    return groupRecordResponse(input, { Pack: 1 });
  };
  const options = {
    options: db.options,
    authEnv: env,
    fetcher,
    now: () => new Date('2026-12-01T10:30:00+07:00'),
    headers: { Accept: 'application/json' },
  };
  let scheduler = createMesSync(options);
  t.after(() => scheduler.stop());
  await scheduler.tick();
  assert.equal(tokens, 2);
  // One rejected read, then the current hour and three backfilled ended hours.
  assert.equal(api.length, 5);
  assert.equal(api[0].authorization, 'Bearer integration-token-1');
  assert.ok(
    api.slice(1).every((request) => request.authorization === 'Bearer integration-token-2'),
  );
  assert.ok(api.every((request) => request.path.includes('/GROUPRECORD/LINE_NAME/Line/')));
  const snapshots = db.prepare('SELECT source_hash FROM mes_snapshots ORDER BY kind').all();
  assert.equal(snapshots.length, 1);
  const persisted =
    JSON.stringify(db.prepare('SELECT request FROM mes_sync_jobs').all()) +
    JSON.stringify(db.prepare('SELECT payload FROM mes_snapshots').all());
  assert.ok(!persisted.includes('oauth-integration-secret'));
  assert.ok(!persisted.includes('integration-token-'));
  mode = 'reject_api';
  db.exec(
    "UPDATE mes_sync_jobs SET next_due_at=now()-interval '1 minute' WHERE kind='station'",
  );
  const apiBefore = api.length;
  await scheduler.tick();
  assert.equal(tokens, 3);
  assert.equal(
    api.length,
    apiBefore + 2,
    'a renewed token rejected by the gateway is not retried again',
  );
  assert.equal(
    db.prepare("SELECT error FROM mes_sync_jobs WHERE kind='station'").get().error,
    'MES HTTP 401',
  );
  assert.deepEqual(
    db.prepare('SELECT source_hash FROM mes_snapshots ORDER BY kind').all(),
    snapshots,
  );
  await scheduler.stop();
  mode = 'reject_endpoint';
  scheduler = createMesSync(options);
  db.exec("UPDATE mes_sync_jobs SET next_due_at=now()-interval '1 minute'");
  const tokenBefore = tokens,
    failedBefore = api.length;
  await scheduler.tick();
  assert.equal(tokens, tokenBefore + 1, 'one failed token request is shared across all jobs');
  assert.equal(
    api.length,
    failedBefore,
    'no API request is sent after token acquisition fails',
  );
  assert.ok(
    db
      .prepare('SELECT error FROM mes_sync_jobs')
      .all()
      .every((row) => row.error === 'MES OAuth token HTTP 401'),
  );
  assert.deepEqual(
    db.prepare('SELECT source_hash FROM mes_snapshots ORDER BY kind').all(),
    snapshots,
  );
});
