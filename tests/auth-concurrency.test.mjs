import { postgresTestEnv, waitForServer, TestDatabase } from './test-database.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { testPasswords, testAuthEnv } from './test-auth.mjs';

test('authenticated roles and concurrent writes across two server processes', async (t) => {
  const folder = await mkdtemp(path.join(tmpdir(), 'bp9-concurrency-')),
    dbPath = path.join(folder, 'test.sqlite');
  const children = [];
  async function start() {
    const socket = createServer();
    socket.listen(0, '127.0.0.1');
    await once(socket, 'listening');
    const port = socket.address().port;
    await new Promise((r) => socket.close(r));
    const base = `http://127.0.0.1:${port}`;
    const child = spawn(process.execPath, ['server.mjs'], {
      cwd: new URL('..', import.meta.url),
      env: { ...process.env, ...testAuthEnv, PORT: String(port), ...postgresTestEnv(dbPath) },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    children.push(child);
    let errors = '';
    child.stderr.on('data', (d) => (errors += d));
    child.stdout.on('data', () => {});
    await waitForServer(
      child,
      async () => (await fetch(base)).ok,
      () => errors,
    );
    return base;
  }
  async function login(base, username, password = testPasswords[username]) {
    const res = await fetch(base + '/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    assert.equal(res.status, 200);
    const cookie = res.headers.get('set-cookie');
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Strict/);
    return cookie.split(';')[0];
  }
  const request = (base, cookie, method, url, data, extra = {}) =>
    fetch(base + url, {
      method,
      headers: { Cookie: cookie, 'Content-Type': 'application/json', ...extra },
      ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
    });
  const get = async (base, cookie, url) => (await request(base, cookie, 'GET', url)).json();
  let config;
  try {
    const [a, b] = await Promise.all([start(), start()]);
    let adminA, adminB, opA, opB;
    await t.test('requires authentication for every data API', async () => {
      for (const url of [
        '/api/config',
        '/api/records?date=2099-01-01&shift=day',
        '/api/export?date=2099-01-01&shift=day',
        '/api/auth/me',
      ])
        assert.equal((await fetch(a + url)).status, 401);
      assert.equal((await request(a, '', 'PUT', '/api/config', {})).status, 401);
    });
    await t.test(
      'creates exactly two hashed accounts and independent cookie sessions',
      async () => {
        adminA = await login(a, 'manager');
        adminB = await login(b, 'manager');
        opA = await login(a, 'member');
        opB = await login(b, 'member');
        assert.notEqual(opA, opB);
        assert.equal((await get(a, opA, '/api/auth/me')).user.siteRole, 'user');
        assert.equal((await get(b, adminB, '/api/auth/me')).user.systemRole, 'system_admin');
        const db = new TestDatabase(dbPath, { readOnly: true }),
          users = db.prepare('SELECT * FROM users').all();
        assert.equal(users.length, 2);
        for (const user of users) {
          assert.match(user.password_hash, /^[a-f0-9]{128}$/);
          assert.notEqual(user.password_hash, testPasswords[user.username]);
        }
        assert.notEqual(users[0].salt, users[1].salt);
        db.close();
        config = await get(a, adminA, '/api/config');
      },
    );
    await t.test(
      'regular users can read production metadata but cannot manage settings',
      async () => {
        const operatorConfig = await get(a, opA, '/api/config');
        assert.ok(operatorConfig.rows.length);
        assert.ok(!Object.hasOwn(operatorConfig, 'jobs'));
        assert.equal((await request(a, opA, 'PUT', '/api/config', config)).status, 403);
        assert.equal(
          (await request(a, opA, 'PUT', '/api/config', config, { 'X-Role': 'admin' })).status,
          403,
        );
      },
    );
    await t.test('rejects forged sessions and cross-origin writes', async () => {
      assert.equal(
        (await request(a, 'bp_session=' + 'f'.repeat(64), 'GET', '/api/config')).status,
        401,
      );
      assert.equal(
        (
          await request(a, adminA, 'PUT', '/api/config', config, {
            Origin: 'http://untrusted.example',
          })
        ).status,
        403,
      );
    });
    await t.test(
      'concurrent settings writes check the latest database version across workers',
      async () => {
        const responses = await Promise.all([
          request(a, adminA, 'PUT', '/api/config', { ...config, theme: 'green' }),
          request(b, adminB, 'PUT', '/api/config', { ...config, theme: 'indigo' }),
        ]);
        assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409]);
        config = await get(a, adminA, '/api/config');
        const other = await get(b, adminB, '/api/config');
        assert.equal(config.version, 2);
        assert.equal(other.version, 2);
        assert.equal(other.theme, config.theme);
      },
    );
    await t.test(
      'logout invalidates one session without logging out another browser',
      async () => {
        assert.equal((await request(a, opA, 'POST', '/api/auth/logout', {})).status, 200);
        assert.equal((await request(a, opA, 'GET', '/api/auth/me')).status, 401);
        assert.equal((await request(b, opB, 'GET', '/api/auth/me')).status, 200);
      },
    );
    await t.test('expired cookies cannot access or write data', async () => {
      const db = new TestDatabase(dbPath);
      db.prepare("UPDATE sessions SET expires_at=0 WHERE username='member'").run();
      db.close();
      assert.equal((await request(b, opB, 'GET', '/api/config')).status, 401);
      assert.equal((await request(b, opB, 'POST', '/api/production/issues', {})).status, 401);
    });
    await t.test(
      'rate limits repeated failed logins without exposing account existence',
      async () => {
        for (let i = 0; i < 8; i++) {
          const response = await request(a, '', 'POST', '/api/auth/login', {
            username: 'not-a-user',
            password: 'wrong',
          });
          assert.equal(response.status, 401);
        }
        const response = await request(a, '', 'POST', '/api/auth/login', {
          username: 'not-a-user',
          password: 'wrong',
        });
        assert.equal(response.status, 429);
      },
    );
    await t.test(
      'failed login counters are atomic across workers and old counters expire',
      async () => {
        const responses = await Promise.all(
          Array.from({ length: 8 }, (_, i) =>
            request(i % 2 ? a : b, '', 'POST', '/api/auth/login', {
              username: 'parallel-missing-user',
              password: 'wrong',
            }),
          ),
        );
        assert.ok(responses.every((response) => response.status === 401));
        const db = new TestDatabase(dbPath);
        assert.equal(
          db
            .prepare('SELECT attempts FROM login_attempts WHERE key LIKE ?')
            .get('%|parallel-missing-user').attempts,
          8,
        );
        assert.equal(
          (
            await request(a, '', 'POST', '/api/auth/login', {
              username: 'parallel-missing-user',
              password: 'wrong',
            })
          ).status,
          429,
        );
        db.prepare('UPDATE login_attempts SET started_at=? WHERE key LIKE ?').run(
          Date.now() - 16 * 60 * 1000,
          '%|parallel-missing-user',
        );
        db.close();
        assert.equal(
          (
            await request(b, '', 'POST', '/api/auth/login', {
              username: 'parallel-missing-user',
              password: 'wrong',
            })
          ).status,
          401,
        );
      },
    );
  } finally {
    await Promise.all(
      children.map(async (child) => {
        if (child.exitCode === null) {
          const closed = once(child, 'exit');
          child.kill();
          await closed;
        }
      }),
    );
    await rm(folder, { recursive: true, force: true });
  }
});
