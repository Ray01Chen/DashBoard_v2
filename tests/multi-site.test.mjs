import {
  postgresTestEnv,
  waitForServer,
  TestDatabase,
  insertHistoricalReport,
} from './test-database.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { request as streamRequest } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { scryptSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createAuth } from '../auth.mjs';
import { initializeDatabase } from '../database.mjs';
import {
  requireFinanceAccess,
  siteAdminPermissionCodes,
  pricingPermissions,
} from '../site-access.mjs';
import {
  migrateSites,
  backupBeforeSiteMigration,
  initializeLegacyAccounts,
} from '../site-migration.mjs';
import { emptySiteConfig } from '../site-management.mjs';

async function start(t, dbPath) {
  const folder = await mkdtemp(path.join(tmpdir(), 'bp9-sites-'));
  const socket = createServer().listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const port = socket.address().port;
  await new Promise((resolve) => socket.close(resolve));
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: new URL('..', import.meta.url),
    env: {
      ...process.env,
      PORT: String(port),
      ...postgresTestEnv(dbPath || path.join(folder, 'test.sqlite')),
      BP_MANAGER_PASSWORD: 'manager',
      BP_MEMBER_PASSWORD: 'member',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let errors = '';
  child.stderr.on('data', (data) => (errors += data));
  child.stdout.on('data', () => {});
  t.after(async () => {
    if (child.exitCode === null) {
      const done = once(child, 'exit');
      child.kill();
      await done;
    }
    await rm(folder, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${port}`;
  await waitForServer(
    child,
    async () => (await fetch(base)).ok,
    () => errors,
  );
  return { base, dbPath: dbPath || path.join(folder, 'test.sqlite') };
}
const request = (base, cookie, method, url, data, headers = {}) =>
  fetch(base + url, {
    method,
    headers: { Cookie: cookie || '', 'Content-Type': 'application/json', ...headers },
    ...(data === undefined ? {} : { body: JSON.stringify(data) }),
  });
async function result(response, status = 200) {
  assert.equal(response.status, status, await response.clone().text());
  return response.json();
}
async function login(base, username = 'manager', password = username, extra = {}) {
  const response = await request(base, '', 'POST', '/api/auth/login', {
    username,
    password,
    ...extra,
  });
  const data = await result(response);
  return {
    cookie: response.headers.get('set-cookie').split(';')[0],
    header: response.headers.get('set-cookie'),
    user: data.user,
  };
}
const grants = ['production.read', 'issues.write', 'data.export'];
async function addUser(base, admin, username, siteId, siteRole = 'user') {
  return (
    await result(
      await request(base, admin, 'POST', '/api/admin/users', {
        username,
        password: 'initial-password!',
        site_id: siteId,
        site_role: siteRole,
        permissions: siteRole === 'site_admin' ? siteAdminPermissionCodes : grants,
      }),
      201,
    )
  ).user;
}
async function grantSystemSite(base, actor, siteId, permissions = siteAdminPermissionCodes) {
  return result(
    await request(
      base,
      actor.cookie,
      'PUT',
      '/api/admin/users/' + actor.user.id + '/sites/' + siteId,
      { role: 'site_admin', permissions },
    ),
  );
}
async function configure(base, cookie, line) {
  const config = await result(await request(base, cookie, 'GET', '/api/config'));
  Object.assign(config, {
    lines: [line],
    models: ['Model'],
    jobs: ['PD'],
    personnel: [],
    productionUnits: [
      { line, model: 'Model', dailyTarget: 100, staffing: { day: [], night: [], owners: [] } },
    ],
    rows: [
      {
        id: 'new-site-station',
        line,
        model: 'Model',
        job: 'PD',
        // Stations are reported by the API; a new site may not have any yet.
        ...(config.stations[0] ? { station: config.stations[0] } : {}),
        active: true,
        hasOutput: true,
      },
    ],
    lineSchedules: {},
    scheduleTemplates: [],
    schedules: {
      day: [{ id: 'day-slot', kind: 'production', start: '08:00', end: '09:00' }],
      night: [{ id: 'night-slot', kind: 'production', start: '20:00', end: '21:00' }],
    },
  });
  config.monitoring.groups = [];
  config.monitoring.rules = [];
  config.monitoring.unitOutputSources = {};
  config.monitoring.outputSources = {};
  return result(await request(base, cookie, 'PUT', '/api/config', config));
}

test('multi-site RBAC enforces session ownership, per-site roles, feature grants and revocation', async (t) => {
  // Close the inspection connection before start() removes its SQLite files.
  // Windows keeps the WAL locked while this connection is open.
  let db;
  t.after(() => db?.close());
  const { base, dbPath } = await start(t),
    admin = await login(base);
  assert.equal(admin.user.systemRole, 'system_admin');
  assert.equal(admin.user.site.id, 1);
  assert.doesNotMatch(admin.header, /Max-Age=/);
  const siteB = (
    await result(
      await request(base, admin.cookie, 'POST', '/api/admin/sites', {
        site_code: 'factory_b',
        site_name: 'Factory B',
      }),
      201,
    )
  ).site;
  assert.equal(siteB.site_code, 'FACTORY_B');
  await result(
    await request(base, admin.cookie, 'PATCH', `/api/admin/sites/${siteB.id}`, {
      site_code: 'B2',
      site_name: 'Factory B revised',
    }),
  );
  await result(
    await request(base, admin.cookie, 'POST', '/api/admin/sites', {
      site_code: 'b2',
      site_name: 'Duplicate',
    }),
    409,
  );
  const localAdmin = await addUser(base, admin.cookie, 'local-admin', 1, 'site_admin');
  const userA = await addUser(base, admin.cookie, 'user-a', 1);
  await result(
    await request(
      base,
      admin.cookie,
      'PUT',
      `/api/admin/users/${localAdmin.id}/sites/${siteB.id}`,
      { role: 'user', permissions: grants },
    ),
  );
  const local = await login(base, 'local-admin', 'initial-password!');
  assert.equal(local.user.needsSiteSelection, true);
  let localUser = (
    await result(await request(base, local.cookie, 'POST', '/api/auth/site', { siteId: 1 }))
  ).user;
  assert.equal(localUser.siteRole, 'site_admin');
  for (const [method, url, data] of [
    ['POST', '/api/admin/sites', { site_code: 'EVIL', site_name: 'No' }],
    ['PATCH', `/api/admin/sites/${siteB.id}`, { is_active: false }],
    ['PATCH', `/api/admin/users/${userA.id}`, { system_role: 'system_admin' }],
    ['PUT', `/api/admin/users/${userA.id}/sites/${siteB.id}`, { role: 'site_admin' }],
    ['PUT', `/api/admin/users/${userA.id}/sites/1`, { role: 'site_admin' }],
  ])
    await result(await request(base, local.cookie, method, url, data), 403);
  await result(
    await request(base, local.cookie, 'PUT', '/api/admin/users/not-an-id/sites/999999', {
      role: 'user',
    }),
    403,
  );
  await result(
    await request(base, local.cookie, 'PUT', '/api/admin/users/not-an-id/sites/1', {
      role: 'user',
    }),
    403,
  );
  const created = await addUser(base, local.cookie, 'local-created', 1);
  assert.equal(created.system_role, 'user');
  await result(
    await request(base, local.cookie, 'POST', '/api/admin/users', {
      username: 'escalation',
      password: 'initial-password!',
      site_id: 1,
      system_role: 'system_admin',
    }),
    403,
  );
  const configA = await configure(base, local.cookie, 'LINE-A'),
    rowA = configA.rows.find((row) => row.active).id;
  db = new TestDatabase(dbPath);
  insertHistoricalReport(db, {
    row: configA.rows.find((row) => row.id === rowA),
    date: '2099-05-01',
    dailyTarget: 100,
    slots: [{ ...configA.schedules.day[0], target: 100, actual: 25, issue: 'A only' }],
  });
  // A different session selects B; neither selection can change the other's site.
  await grantSystemSite(base, admin, siteB.id);
  const adminB = await login(base);
  await result(
    await request(base, adminB.cookie, 'POST', '/api/auth/site', { siteId: siteB.id }),
  );
  const configB = await configure(base, adminB.cookie, 'LINE-B'),
    rowB = configB.rows.find((row) => row.active).id;
  assert.notEqual(rowA, rowB, 'legacy station IDs must be globally owned');
  insertHistoricalReport(db, {
    row: configB.rows.find((row) => row.id === rowB),
    siteId: siteB.id,
    date: '2099-05-01',
    dailyTarget: 100,
    slots: [{ ...configB.schedules.day[0], target: 100, actual: 70, issue: 'B only' }],
  });
  const a = await login(base, 'user-a', 'initial-password!', { rememberMe: true });
  assert.match(a.header, /Max-Age=2592000/);
  assert.equal(a.user.sites.length, 1);
  await result(await request(base, a.cookie, 'POST', '/api/production/issues', {}), 400);
  for (const url of [
    '/api/records?date=2099-05-01&shift=day&site_id=' + siteB.id,
    '/api/config?siteId=' + siteB.id,
    '/api/export?date=2099-05-01&shift=day&site_id=' + siteB.id,
  ])
    await result(await request(base, a.cookie, 'GET', url), 403);
  await result(
    await request(base, a.cookie, 'POST', '/api/production/issues', { site_id: siteB.id }),
    403,
  );
  for (const cookie of [admin.cookie, local.cookie, a.cookie]) {
    for (const [method, url] of [
      ['GET', '/entry'],
      ['GET', '/entry.js'],
      ['PUT', '/api/entry/complete'],
      ['PUT', '/api/entry/interval'],
      ['PUT', '/api/entry/interval/reset'],
      ['PUT', '/api/entry/records/' + rowA],
      ['GET', '/api/import/template'],
      ['POST', '/api/import/preview'],
      ['POST', '/api/import/apply'],
      ['PUT', '/api/records/' + rowA],
      ['DELETE', '/api/records/' + rowA],
    ]) {
      await result(
        await request(base, cookie, method, url, method === 'GET' ? undefined : {}),
        404,
      );
    }
  }
  await result(
    await request(base, a.cookie, 'POST', '/api/auth/site', { siteId: siteB.id }),
    403,
  );
  await result(await request(base, a.cookie, 'GET', '/api/admin/users'), 403);
  const reportA = await result(
    await request(base, a.cookie, 'GET', '/api/records?date=2099-05-01&shift=day'),
  );
  assert.equal(reportA.records.length, 1);
  assert.equal(reportA.records[0].slots[0].actual, 25);
  assert.doesNotMatch(JSON.stringify(reportA), /B only|LINE-B/);
  assert.equal(
    db
      .prepare(
        'SELECT conname FROM pg_constraint WHERE connamespace=current_schema()::regnamespace AND NOT convalidated',
      )
      .all().length,
    0,
  );
  // Same account is an admin in A and a normal user in B.
  localUser = (
    await result(
      await request(base, local.cookie, 'POST', '/api/auth/site', { siteId: siteB.id }),
    )
  ).user;
  assert.equal(localUser.siteRole, 'user');
  await result(await request(base, local.cookie, 'PUT', '/api/config', configB), 403);
  const reportB = await result(
    await request(base, local.cookie, 'GET', '/api/records?date=2099-05-01&shift=day'),
  );
  assert.equal(reportB.records[0].slots[0].actual, 70);
  assert.doesNotMatch(JSON.stringify(reportB), /A only|LINE-A/);
  await result(
    await request(base, local.cookie, 'GET', '/api/config', undefined, {
      'X-Site-ID': '1',
      'X-Site-Version': '0',
    }),
    409,
  );
  await result(await request(base, local.cookie, 'POST', '/api/auth/site', { siteId: 1 }));
  assert.equal(
    (
      await result(
        await request(base, adminB.cookie, 'GET', '/api/records?date=2099-05-01&shift=day'),
      )
    ).records[0].slots[0].actual,
    70,
  );
  const paired = await Promise.all(
    Array.from({ length: 10 }, async () => {
      const [a, b] = await Promise.all([
        request(base, admin.cookie, 'GET', '/api/config').then((response) => result(response)),
        request(base, adminB.cookie, 'GET', '/api/config').then((response) => result(response)),
      ]);
      assert.deepEqual(a.lines, ['LINE-A']);
      assert.deepEqual(b.lines, ['LINE-B']);
    }),
  );
  assert.equal(paired.length, 10);
  // Feature grants take effect immediately for the existing login.
  await result(
    await request(base, admin.cookie, 'PUT', `/api/admin/users/${userA.id}/sites/1`, {
      role: 'user',
      permissions: ['production.read'],
    }),
  );
  await result(await request(base, a.cookie, 'POST', '/api/production/issues', {}), 403);
  await result(
    await request(base, a.cookie, 'GET', '/api/export?date=2099-05-01&shift=day'),
    403,
  );
  await result(
    await request(base, admin.cookie, 'DELETE', `/api/admin/users/${userA.id}/sites/1`, {}),
  );
  await result(
    await request(base, a.cookie, 'GET', '/api/records?date=2099-05-01&shift=day'),
    403,
  );
  const before = db
    .prepare('SELECT count(*) AS n FROM production_records WHERE site_id=?')
    .get(siteB.id).n;
  await result(
    await request(base, local.cookie, 'POST', '/api/auth/site', { siteId: siteB.id }),
  );
  await result(
    await request(base, admin.cookie, 'PATCH', `/api/admin/sites/${siteB.id}`, {
      is_active: false,
    }),
  );
  await result(await request(base, local.cookie, 'GET', '/api/config'), 403);
  assert.equal(
    db.prepare('SELECT count(*) AS n FROM production_records WHERE site_id=?').get(siteB.id).n,
    before,
  );
  const relogin = await login(base, 'local-admin', 'initial-password!');
  assert.equal(relogin.user.site, null, 'an invalid last site must be explicitly reselected');
  assert.ok(relogin.user.sites.every((site) => site.id !== siteB.id));
  await result(
    await request(base, admin.cookie, 'PATCH', `/api/admin/users/${admin.user.id}`, {
      is_active: false,
    }),
    409,
  );
  await result(await request(base, a.cookie, 'POST', '/api/auth/logout', {}));
  await result(await request(base, a.cookie, 'GET', '/api/auth/me'), 401);
  assert.ok(db.prepare('SELECT count(*) AS n FROM security_audit').get().n > 0);
});

function legacyDatabase() {
  const db = new DatabaseSync(':memory:');
  initializeLegacyAccounts(db);
  db.exec('CREATE TABLE system_site_grants(user_id TEXT, site_id INTEGER, permissions TEXT)');
  db.exec(`CREATE TABLE production_records(date TEXT NOT NULL,shift TEXT NOT NULL,row_id INTEGER NOT NULL,slots TEXT,row_snapshot TEXT,PRIMARY KEY(date,shift,row_id));
    CREATE TABLE app_settings(id INTEGER PRIMARY KEY,value TEXT);
    CREATE TABLE record_revisions(date TEXT,shift TEXT,row_id INTEGER,version INTEGER,PRIMARY KEY(date,shift,row_id));
    CREATE TABLE audit_log(id INTEGER PRIMARY KEY,username TEXT);
    CREATE TABLE production_activity(date TEXT,shift TEXT,row_id INTEGER,total_actual INTEGER,PRIMARY KEY(date,shift,row_id));
    CREATE TABLE import_previews(token_hash TEXT PRIMARY KEY,username TEXT,expires_at INTEGER,payload TEXT);`);
  const template = JSON.parse(
    readFileSync(new URL('../data/template.json', import.meta.url), 'utf8'),
  );
  const config = emptySiteConfig({ site_name: 'Legacy' }, template);
  config.rows = [{ id: 77, line: 'Legacy line', model: 'Default' }];
  db.prepare('INSERT INTO app_settings VALUES(1,?)').run(JSON.stringify(config));
  db.prepare('INSERT INTO production_records VALUES(?,?,?,?,?)').run(
    '2026-11-03',
    'day',
    77,
    JSON.stringify([
      { id: 'original', target: 45, actual: 0 },
      { id: 'missing', actual: null },
    ]),
    JSON.stringify({ id: 77, owner: 'Historical owner' }),
  );
  db.prepare('INSERT INTO record_revisions VALUES(?,?,?,?)').run('2026-11-03', 'day', 77, 9);
  const salt = 'preserved-salt',
    hash = scryptSync('original-password!', salt, 64).toString('hex');
  db.prepare('UPDATE users SET salt=?,password_hash=? WHERE username=?').run(
    salt,
    hash,
    'manager',
  );
  db.prepare('UPDATE users SET salt=?,password_hash=? WHERE username=?').run(
    salt,
    scryptSync('member', salt, 64).toString('hex'),
    'member',
  );
  return db;
}
test('site migration preserves business bytes, account hashes, row counts and IDs; is idempotent', () => {
  const db = legacyDatabase();
  const records = db
      .prepare('SELECT * FROM production_records')
      .all()
      .map((row) => ({ ...row })),
    config = db.prepare('SELECT value FROM app_settings').get().value,
    hash = db
      .prepare("SELECT password_hash FROM users WHERE username='manager'")
      .get().password_hash;
  migrateSites(db);
  const migrated = db
    .prepare('SELECT * FROM production_records')
    .all()
    .map(({ site_id, ...row }) => {
      assert.equal(site_id, 1);
      return row;
    });
  assert.deepEqual(migrated, records);
  assert.equal(db.prepare('SELECT value FROM app_settings').get().value, config);
  assert.equal(
    db.prepare("SELECT password_hash FROM users WHERE username='manager'").get().password_hash,
    hash,
  );
  assert.equal(
    db.prepare("SELECT count(*) AS n FROM users WHERE system_role='system_admin'").get().n,
    1,
  );
  assert.equal(
    db
      .prepare(
        "SELECT m.role FROM user_sites m JOIN users u ON u.id=m.user_id WHERE u.username='member'",
      )
      .get().role,
    'user',
  );
  assert.equal(db.prepare('PRAGMA foreign_key_check').all().length, 0);
  for (const table of [
    'production_records',
    'app_settings',
    'record_revisions',
    'production_activity',
    'audit_log',
    'import_previews',
  ])
    assert.equal(
      db
        .prepare(`PRAGMA table_info(${table})`)
        .all()
        .find((column) => column.name === 'site_id').notnull,
      1,
    );
  const snapshot = db.prepare('SELECT * FROM users').all();
  migrateSites(db);
  assert.deepEqual(db.prepare('SELECT * FROM users').all(), snapshot);
  assert.throws(() =>
    db
      .prepare('INSERT INTO production_records VALUES(?,?,?,?,?,?)')
      .run('2026-11-04', 'day', 77, '[]', '{}', 999),
  );
  const auth = createAuth(db),
    req = { socket: { remoteAddress: 'test' }, headers: {} };
  assert.equal(
    auth.login(req, 'manager', 'original-password!').user.systemRole,
    'system_admin',
  );
  db.close();
});
test('failed site migration rolls back schema and data before enforcement', () => {
  const db = legacyDatabase(),
    before = db.prepare('SELECT * FROM production_records').all();
  db.prepare("UPDATE users SET role='operator' WHERE username='manager'").run();
  assert.throws(() => migrateSites(db), /BP_SYSTEM_ADMIN_USERNAME/);
  assert.deepEqual(db.prepare('SELECT * FROM production_records').all(), before);
  assert.equal(
    db.prepare("SELECT name FROM sqlite_master WHERE name='sites'").get(),
    undefined,
  );
  assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
  db.close();
});
test('online pre-migration backup contains committed WAL data and can be opened independently', async () => {
  const folder = await mkdtemp(path.join(tmpdir(), 'bp9-backup-')),
    filename = path.join(folder, 'production.sqlite');
  const db = new DatabaseSync(filename);
  try {
    db.exec(
      "PRAGMA journal_mode=WAL; CREATE TABLE production_records(value TEXT); INSERT INTO production_records VALUES('committed WAL data');",
    );
    const destination = await backupBeforeSiteMigration(db, filename),
      copy = new DatabaseSync(destination, { readOnly: true });
    assert.equal(
      copy.prepare('SELECT value FROM production_records').get().value,
      'committed WAL data',
    );
    copy.close();
  } finally {
    db.close();
    await rm(folder, { recursive: true, force: true });
  }
});

test('session cookies are transient by default, persistent only when requested and Secure under TLS', () => {
  const db = legacyDatabase();
  migrateSites(db);
  const auth = createAuth(db);
  const plain = { socket: { remoteAddress: '127.0.0.1' }, headers: {} },
    tls = { socket: { remoteAddress: '127.0.0.1', encrypted: true }, headers: {} };
  assert.doesNotMatch(auth.cookie(plain, 'token'), /Max-Age|Secure/);
  assert.match(auth.cookie(tls, 'token'), /HttpOnly; SameSite=Strict; Secure/);
  assert.match(auth.cookie(tls, 'token', true), /Max-Age=2592000; Secure/);
  assert.match(auth.cookie(tls, ''), /Max-Age=0; Secure/);
  const login = auth.login(plain, 'manager', 'original-password!');
  const tokenHash = db.prepare('SELECT token_hash FROM sessions').get().token_hash;
  assert.notEqual(tokenHash, login.token);
  assert.equal(db.prepare('SELECT remember_me FROM sessions').get().remember_me, 0);
  db.close();
});

test('offline restore refuses an implicit overwrite and rescues the destination before rollback', async () => {
  const folder = await mkdtemp(path.join(tmpdir(), 'bp9-restore-')),
    source = path.join(folder, 'before.sqlite'),
    destination = path.join(folder, 'production.sqlite');
  try {
    const before = new DatabaseSync(source);
    before.exec('CREATE TABLE sample(value INTEGER); INSERT INTO sample VALUES(45)');
    before.close();
    const current = new DatabaseSync(destination);
    current.exec('CREATE TABLE sample(value INTEGER); INSERT INTO sample VALUES(75)');
    current.close();
    const cli = fileURLToPath(
      new URL('../scripts/legacy-sqlite-maintenance.mjs', import.meta.url),
    );
    assert.equal(
      spawnSync(process.execPath, [cli, 'restore', source, destination], { encoding: 'utf8' })
        .status,
      1,
    );
    const restored = spawnSync(
      process.execPath,
      [cli, 'restore', source, destination, '--offline'],
      { encoding: 'utf8' },
    );
    assert.equal(restored.status, 0, restored.stderr);
    const report = JSON.parse(restored.stdout),
      result = new DatabaseSync(destination, { readOnly: true });
    assert.equal(result.prepare('SELECT value FROM sample').get().value, 45);
    result.close();
    const rescue = new DatabaseSync(report.rescuedPreviousDatabase, { readOnly: true });
    assert.equal(rescue.prepare('SELECT value FROM sample').get().value, 75);
    rescue.close();
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test('older admin/operator account names keep their passwords and receive only the planned roles', () => {
  const db = legacyDatabase();
  db.prepare("UPDATE users SET username='admin' WHERE username='manager'").run();
  db.prepare("UPDATE users SET username='operator' WHERE username='member'").run();
  migrateSites(db);
  const auth = createAuth(db),
    req = { socket: { remoteAddress: 'test' }, headers: {} };
  assert.equal(auth.login(req, 'admin', 'original-password!').user.systemRole, 'system_admin');
  assert.equal(auth.login(req, 'operator', 'member').user.systemRole, 'user');
  assert.equal(
    db.prepare("SELECT count(*) AS n FROM users WHERE username IN('manager','member')").get().n,
    0,
  );
  db.close();
});

test('global user lifecycle and newly created System Admin access do not depend on legacy roles', async (t) => {
  const { base } = await start(t),
    root = await login(base),
    member = await login(base, 'member');
  await result(
    await request(base, root.cookie, 'POST', '/api/admin/sites', {
      site_code: 'EXTRA',
      site_name: 'Extra factory',
    }),
    201,
  );
  const second = (
    await result(
      await request(base, root.cookie, 'POST', '/api/admin/users', {
        username: 'new-system-admin',
        password: 'new-admin-password!',
        system_role: 'system_admin',
      }),
      201,
    )
  ).user;
  const sys = await login(base, 'new-system-admin', 'new-admin-password!');
  assert.equal(sys.user.systemRole, 'system_admin');
  assert.equal(sys.user.sites.length, 2);
  assert.equal(
    (await result(await request(base, sys.cookie, 'GET', '/api/admin/sites'))).sites.length,
    2,
  );
  const roster = (await result(await request(base, root.cookie, 'GET', '/api/admin/users')))
    .users;
  const memberId = roster.find((user) => user.username === 'member').id;
  await result(
    await request(base, root.cookie, 'PATCH', `/api/admin/users/${memberId}`, {
      display_name: 'Updated name',
      password: ' spaced password! ',
    }),
  );
  await result(await request(base, member.cookie, 'GET', '/api/auth/me'), 401);
  await result(
    await request(base, '', 'POST', '/api/auth/login', {
      username: 'member',
      password: 'member',
    }),
    401,
  );
  const reset = await login(base, 'member', ' spaced password! ');
  assert.equal(reset.user.displayName, 'Updated name');
  await result(
    await request(base, root.cookie, 'PATCH', `/api/admin/users/${memberId}`, {
      is_active: false,
    }),
  );
  await result(await request(base, reset.cookie, 'GET', '/api/config'), 401);
  await result(
    await request(base, '', 'POST', '/api/auth/login', {
      username: 'member',
      password: ' spaced password! ',
    }),
    401,
  );
  await result(
    await request(base, root.cookie, 'PATCH', `/api/admin/users/${memberId}`, {
      is_active: true,
    }),
  );
  assert.equal((await login(base, 'member', ' spaced password! ')).user.site.id, 1);
  const normal = (
    await result(
      await request(base, root.cookie, 'POST', '/api/admin/users', {
        username: 'view-only',
        password: 'initial-password!',
        site_id: 1,
      }),
      201,
    )
  ).user;
  const normalLogin = await login(base, normal.username, 'initial-password!');
  assert.deepEqual(normalLogin.user.permissions, ['production.read']);
  const beforeDelete = (
    await result(await request(base, root.cookie, 'GET', '/api/admin/users'))
  ).users.find((user) => user.id === normal.id);
  const deactivated = await result(
    await request(base, root.cookie, 'DELETE', `/api/admin/users/${normal.id}`),
  );
  assert.equal(Boolean(deactivated.user.is_active), false);
  const afterDelete = (
    await result(await request(base, root.cookie, 'GET', '/api/admin/users'))
  ).users.find((user) => user.id === normal.id);
  assert.deepEqual(afterDelete.memberships, beforeDelete.memberships);
  await result(await request(base, normalLogin.cookie, 'GET', '/api/auth/me'), 401);
  await result(
    await request(base, '', 'POST', '/api/auth/login', {
      username: normal.username,
      password: 'initial-password!',
    }),
    401,
  );
  assert.equal(Boolean(afterDelete.is_active), false);
  await result(
    await request(base, root.cookie, 'PATCH', `/api/admin/users/${second.id}`, {
      system_role: 'user',
    }),
  );
  await result(await request(base, sys.cookie, 'GET', '/api/admin/sites'), 401);
  await result(
    await request(base, root.cookie, 'PATCH', `/api/admin/users/${root.user.id}`, {
      system_role: 'user',
    }),
    409,
  );
  await result(
    await request(base, root.cookie, 'DELETE', `/api/admin/users/${root.user.id}`),
    409,
  );
});

test('malformed site selectors and feature grants fail closed without coercion or internal errors', async (t) => {
  const { base } = await start(t),
    root = await login(base);
  for (const siteId of [true, 0, -1, 1.5, [1], { toString: null }, '01', '1x']) {
    await result(await request(base, root.cookie, 'POST', '/api/auth/site', { siteId }), 403);
    await result(
      await request(base, '', 'POST', '/api/auth/login', {
        username: 'manager',
        password: 'manager',
        siteId,
      }),
      403,
    );
    await result(
      await request(base, root.cookie, 'PUT', '/api/config', { site_id: siteId }),
      403,
    );
  }
  const member = (
    await result(await request(base, root.cookie, 'GET', '/api/admin/users'))
  ).users.find((user) => user.username === 'member');
  await result(
    await request(base, root.cookie, 'PUT', `/api/admin/users/${member.id}/sites/1`, {
      role: 'user',
      permissions: ['production.read', 'unknown.admin'],
    }),
    400,
  );
  await result(
    await request(base, root.cookie, 'POST', '/api/admin/users', {
      username: 'bad-site',
      password: 'initial-password!',
      site_id: [1],
    }),
    400,
  );
  assert.equal(
    (await result(await request(base, root.cookie, 'GET', '/api/auth/me'))).user.site.id,
    1,
  );
});

test('revocation while an authorized request body is streaming prevents the eventual settings write', async (t) => {
  const { base } = await start(t),
    root = await login(base),
    person = await addUser(base, root.cookie, 'stream-admin', 1, 'site_admin');
  const actor = await login(base, person.username, 'initial-password!');
  const config = await result(await request(base, actor.cookie, 'GET', '/api/config'));
  const payload = JSON.stringify({ ...config, theme: 'rose' }),
    middle = Math.floor(payload.length / 2);
  const req = streamRequest(base + '/api/config', {
    method: 'PUT',
    headers: { Cookie: actor.cookie, 'Content-Type': 'application/json' },
  });
  const response = new Promise((resolve, reject) => {
    req.on('error', reject);
    req.on('response', (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
  });
  // Ensure cleanup never waits on an unfinished body, even when an assertion fails.
  response.catch(() => {});
  try {
    req.write(payload.slice(0, middle));
    await new Promise((resolve) => setTimeout(resolve, 40));
    await result(
      await request(base, root.cookie, 'PUT', `/api/admin/users/${person.id}/sites/1`, {
        role: 'user',
        permissions: ['production.read'],
      }),
    );
    req.end(payload.slice(middle));
    assert.ok([403, 409].includes(await response));
    const after = await result(await request(base, root.cookie, 'GET', '/api/config'));
    assert.equal(after.version, config.version);
    assert.equal(after.theme, config.theme);
  } finally {
    req.destroy();
  }
});

test('a header-free streaming write cannot be retargeted when its session switches sites', async (t) => {
  const { base } = await start(t),
    actor = await login(base);
  const site = (
    await result(
      await request(base, actor.cookie, 'POST', '/api/admin/sites', {
        site_code: 'STREAM-B',
        site_name: 'Stream factory B',
      }),
      201,
    )
  ).site;
  await result(
    await request(base, actor.cookie, 'POST', '/api/auth/site', { siteId: site.id }),
  );
  const config = await result(await request(base, actor.cookie, 'GET', '/api/config'));
  await result(await request(base, actor.cookie, 'POST', '/api/auth/site', { siteId: 1 }));
  const { siteId, ...data } = config;
  assert.equal(siteId, site.id);
  const payload = JSON.stringify({ ...data, theme: 'rose' }),
    middle = Math.floor(payload.length / 2);
  const req = streamRequest(base + '/api/config', {
    method: 'PUT',
    headers: { Cookie: actor.cookie, 'Content-Type': 'application/json' },
  });
  const response = new Promise((resolve, reject) => {
    req.on('error', reject);
    req.on('response', (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
  });
  response.catch(() => {});
  try {
    req.write(payload.slice(0, middle));
    await new Promise((resolve) => setTimeout(resolve, 40));
    await result(
      await request(base, actor.cookie, 'POST', '/api/auth/site', { siteId: site.id }),
    );
    req.end(payload.slice(middle));
    assert.equal(await response, 409);
    const after = await result(await request(base, actor.cookie, 'GET', '/api/config'));
    assert.equal(after.version, config.version);
    assert.equal(after.theme, config.theme);
  } finally {
    req.destroy();
  }
});
test('PostgreSQL upgrade removes retired role and grants without changing identity or stored data', async (t) => {
  const file = path.join(tmpdir(), 'bp9-role-upgrade-' + Date.now() + '.sqlite');
  postgresTestEnv(file);
  const db = new TestDatabase(file);
  t.after(() => db.close());
  initializeDatabase(db, 'UPGRADE', { applyMigrations: false });
  const identity = db
    .prepare("SELECT id, salt, password_hash, system_role FROM users WHERE username='member'")
    .get();
  db.exec("ALTER TABLE users ADD COLUMN role text NOT NULL DEFAULT 'operator'");
  db.exec("UPDATE users SET role='admin' WHERE username='manager'");
  db.exec(
    "INSERT INTO sites(id,site_code,site_name,created_at,updated_at) VALUES (2,'OLD','Existing site','now','now')",
  );
  db.prepare(
    "INSERT INTO user_sites VALUES (?,2,'site_admin','[\"production.read\"]','now','now')",
  ).run(identity.id);
  db.prepare('UPDATE user_sites SET permissions=? WHERE user_id=?').run(
    '["production.read","production.write","data.import","data.export"]',
    identity.id,
  );
  db.exec(
    'CREATE TABLE app_settings (id integer PRIMARY KEY, value text NOT NULL, site_id integer NOT NULL)',
  );
  db.exec('CREATE TABLE import_previews (token_hash text PRIMARY KEY, payload text NOT NULL)');
  db.prepare('INSERT INTO app_settings VALUES(?,?,?)').run(
    1,
    '{"version":7,"preserved":true}',
    1,
  );
  db.prepare('INSERT INTO import_previews VALUES(?,?)').run('retired-preview', '{"keep":true}');
  const auth = createAuth(db);
  const login = auth.login(
    { headers: {}, socket: {} },
    'member',
    process.env.BP_MEMBER_PASSWORD || 'member',
  );
  assert.ok(login.token);
  const req = { headers: { cookie: 'bp_session=' + login.token } };
  initializeDatabase(db);
  initializeDatabase(db);
  const current = auth.current(req);
  assert.equal(current.siteRole, 'user');
  assert.equal(Object.hasOwn(current, 'role'), false);
  assert.deepEqual(current.permissions, ['production.read', 'issues.write', 'data.export']);
  assert.deepEqual(
    current.sites.find((site) => site.id === 2).permissions,
    siteAdminPermissionCodes,
  );
  const global = db
    .prepare(
      "SELECT g.permissions FROM system_site_grants g JOIN users u ON u.id=g.user_id WHERE u.username='manager' AND g.site_id=2",
    )
    .get();
  assert.deepEqual(JSON.parse(global.permissions), siteAdminPermissionCodes);
  assert.deepEqual(
    db
      .prepare("SELECT id, salt, password_hash, system_role FROM users WHERE username='member'")
      .get(),
    identity,
  );
  assert.equal(
    db.prepare("SELECT to_regclass('app_settings')::text AS table_name").get().table_name,
    null,
  );
  assert.equal(
    db.prepare('SELECT value FROM site_settings WHERE site_id=1').get().value,
    '{"version":7,"preserved":true}',
  );
  for (const table of ['archived_app_settings', 'archived_import_previews'])
    assert.equal(
      db.prepare('SELECT to_regclass(?)::text AS table_name').get(table).table_name,
      null,
    );
});

test('site grants are independent of global roles and local delegation cannot exceed its scope', async (t) => {
  const { base } = await start(t);
  const root = await login(base);
  const read = ['production.read'];
  const localAccount = (
    await result(
      await request(base, root.cookie, 'POST', '/api/admin/users', {
        username: 'local-delegator',
        password: 'initial-password!',
        site_id: 1,
        site_role: 'site_admin',
        permissions: [...read, 'users.manage'],
      }),
      201,
    )
  ).user;
  const local = await login(base, localAccount.username, 'initial-password!');
  const member = await addUser(base, root.cookie, 'local-target', 1);
  const config = await result(await request(base, root.cookie, 'GET', '/api/config'));
  await result(await request(base, local.cookie, 'GET', '/api/admin/users'), 200);
  await result(await request(base, local.cookie, 'PUT', '/api/config', config), 403);
  await result(
    await request(base, local.cookie, 'GET', '/api/export?date=2099-01-01&shift=day'),
    403,
  );
  await result(await request(base, local.cookie, 'POST', '/api/production/issues', {}), 403);
  await result(
    await request(base, local.cookie, 'POST', '/api/admin/users?scope=site', {
      username: 'forbidden-grant',
      password: 'initial-password!',
      site_id: 1,
      permissions: [...read, 'data.export'],
    }),
    403,
  );
  const url = '/api/admin/users/' + member.id + '/sites/1';
  await result(
    await request(base, local.cookie, 'PUT', url, { role: 'user', permissions: read }),
    403,
  );
  await result(
    await request(base, root.cookie, 'PUT', url, { role: 'user', permissions: read }),
  );
  await result(
    await request(base, local.cookie, 'PUT', url, {
      role: 'user',
      permissions: [...read, 'data.export'],
    }),
    403,
  );
  await result(
    await request(base, root.cookie, 'PUT', url, {
      role: 'user',
      permissions: [...read, 'users.manage'],
    }),
  );
  const delegatedLogin = await login(base, 'local-target', 'initial-password!');
  const delegated = delegatedLogin.user;
  assert.deepEqual(delegated.permissions, [...read, 'users.manage']);
  await result(await request(base, delegatedLogin.cookie, 'GET', '/api/admin/users'));
  await result(
    await request(base, delegatedLogin.cookie, 'DELETE', `/api/admin/users/${member.id}`),
    403,
  );

  await grantSystemSite(base, root, 1, read);
  await result(await request(base, root.cookie, 'GET', '/api/admin/sites'));
  await result(await request(base, root.cookie, 'GET', '/api/admin/users'));
  await result(await request(base, root.cookie, 'GET', '/api/admin/users?scope=site'), 403);
  await result(await request(base, root.cookie, 'PUT', '/api/config', config), 403);
  await result(await request(base, root.cookie, 'POST', '/api/production/issues', {}), 403);
  const restricted = (await result(await request(base, root.cookie, 'GET', '/api/auth/me')))
    .user;
  assert.deepEqual(restricted.permissions, read);
  await grantSystemSite(base, root, 1, [...read, 'settings.manage']);
  await result(await request(base, root.cookie, 'PUT', '/api/config', config));
  await result(await request(base, root.cookie, 'GET', '/api/admin/users?scope=site'), 403);
});

test('amount settings use one grant, offer GROUPRECORD models, accept typed models and stay per site', async (t) => {
  const { base, dbPath } = await start(t);
  const snapshotDb = new TestDatabase(dbPath);
  t.after(() => snapshotDb.close());
  const seed = (siteId, models) =>
    snapshotDb
      .prepare(
        "INSERT INTO mes_snapshots(site_id,kind,identity,query_date,payload,normalized,source_hash) VALUES(?,'station',?,'20261210','{}',?,'amount-fixture')",
      )
      .run(
        siteId,
        'amount-' + siteId,
        JSON.stringify({ sections: models.map((model) => ({ model })) }),
      );
  seed(1, ['ECD-API', '5581207188']);
  // Retired MES kinds are rejected by the schema.
  assert.throws(() =>
    snapshotDb
      .prepare(
        "INSERT INTO mes_snapshots(site_id,kind,identity,query_date,payload,source_hash) VALUES(1,'mo','x','','{}','x')",
      )
      .run(),
  );
  const root = await login(base);
  const manager = await addUser(base, root.cookie, 'price-manager', 1, 'site_admin');
  await result(
    await request(base, root.cookie, 'PUT', `/api/admin/users/${manager.id}/sites/1`, {
      role: 'site_admin',
      permissions: [...siteAdminPermissionCodes, ...pricingPermissions],
    }),
  );
  const local = await login(base, manager.username, 'initial-password!');
  const createSiteUser = async (username, grants = [], siteRole = 'site_user') => {
    const response = await request(base, local.cookie, 'POST', '/api/admin/users?scope=site', {
      username,
      password: 'initial-password!',
      site_id: 1,
      site_role: siteRole,
      permissions: ['production.read', ...grants],
    });
    const { user } = await result(response, 201);
    return { ...(await login(base, username, 'initial-password!')), id: user.id };
  };
  const unassigned = await createSiteUser('price-unassigned');
  const editor = await createSiteUser('price-editor', ['pricing.manage'], 'user');
  const prices = '/api/settings/model-prices';
  const rates = '/api/production/price-rates';

  await configure(base, local.cookie, 'PRICE LINE');
  assert.deepEqual(pricingPermissions, ['pricing.manage']);
  assert.deepEqual(editor.user.permissions, ['production.read', 'pricing.manage']);
  const initial = await result(await request(base, local.cookie, 'GET', prices));
  assert.deepEqual(initial.prices, []);
  // Only GROUPRECORD models: the configured line model is not from the API.
  assert.deepEqual(initial.models, ['5581207188', 'ECD-API']);
  await result(
    await request(base, editor.cookie, 'PUT', prices, { model: 'Model', usd: '1.23' }),
  );
  const typed = await result(
    await request(base, editor.cookie, 'PUT', prices, { model: ' Typed-1 ', usd: '3' }),
  );
  assert.deepEqual(
    typed.prices.find(({ model }) => model === 'Typed-1'),
    {
      model: 'Typed-1',
      cents: 300,
    },
  );
  for (const invalid of [
    { model: 'Model', usd: '-1' },
    { model: '  ', usd: '3' },
    { model: 'x'.repeat(101), usd: '3' },
  ])
    await result(await request(base, local.cookie, 'PUT', prices, invalid), 400);
  // One grant both edits and views overview amounts.
  assert.deepEqual((await result(await request(base, editor.cookie, 'GET', rates))).rates, {
    Model: 123,
    'Typed-1': 300,
  });
  for (const account of [unassigned, root]) {
    await result(await request(base, account.cookie, 'GET', prices), 403);
    await result(await request(base, account.cookie, 'GET', rates), 403);
  }
  const editorGrant = '/api/admin/users/' + editor.id + '/sites/1';
  await result(
    await request(base, local.cookie, 'PUT', editorGrant, {
      role: 'user',
      permissions: ['production.read'],
    }),
  );
  await result(await request(base, editor.cookie, 'GET', prices), 403);
  await result(await request(base, editor.cookie, 'GET', rates), 403);

  const { site } = await result(
    await request(base, root.cookie, 'POST', '/api/admin/sites', {
      site_code: 'PRICE2',
      site_name: 'Second factory',
    }),
    201,
  );
  const otherAccount = await addUser(
    base,
    root.cookie,
    'other-price-manager',
    site.id,
    'site_admin',
  );
  await result(
    await request(
      base,
      root.cookie,
      'PUT',
      `/api/admin/users/${otherAccount.id}/sites/${site.id}`,
      {
        role: 'site_admin',
        permissions: [...siteAdminPermissionCodes, ...pricingPermissions],
      },
    ),
  );
  const other = await login(base, otherAccount.username, 'initial-password!');
  await configure(base, other.cookie, 'OTHER PRICE LINE');
  assert.deepEqual((await result(await request(base, other.cookie, 'GET', rates))).rates, {});
  await result(await request(base, other.cookie, 'PUT', prices, { model: 'Model', usd: '0' }));
  assert.deepEqual((await result(await request(base, other.cookie, 'GET', rates))).rates, {
    Model: 0,
  });
  await result(
    await request(base, local.cookie, 'PUT', prices, { model: 'Typed-1', usd: null }),
  );
  assert.deepEqual((await result(await request(base, local.cookie, 'GET', rates))).rates, {
    Model: 123,
  });
});

test('account creation and reset accept nonempty short passwords and preserve authorization', async (t) => {
  const { base } = await start(t);
  const root = await login(base);
  const payload = { username: 'short-password', site_id: 1 };
  const empty = await result(
    await request(base, root.cookie, 'POST', '/api/admin/users', {
      ...payload,
      password: '',
    }),
    400,
  );
  assert.equal(empty.code, 'errManagementPassword');
  const { user } = await result(
    await request(base, root.cookie, 'POST', '/api/admin/users', {
      ...payload,
      password: 'x',
    }),
    201,
  );
  assert.equal(Object.hasOwn(user, 'password_hash'), false);
  const local = await login(base, payload.username, 'x');
  const path = '/api/admin/users/' + user.id;
  await result(await request(base, local.cookie, 'PATCH', path, { password: 'y' }), 403);
  await result(await request(base, root.cookie, 'PATCH', path, { password: '' }), 400);
  await result(await request(base, root.cookie, 'PATCH', path, { password: 'ก' }));
  await result(await request(base, local.cookie, 'GET', '/api/auth/me'), 401);
  assert.equal((await login(base, payload.username, 'ก')).user.siteRole, 'user');
});

test('finance provisioning is offline, revokes sessions and protects account identity', async (t) => {
  const { base, dbPath } = await start(t);
  const root = await login(base);
  const password = 'dedicated-finance-test!';
  const account = (
    await result(
      await request(base, root.cookie, 'POST', '/api/admin/users', {
        username: 'finance-test',
        password,
        system_role: 'system_admin',
      }),
      201,
    )
  ).user;
  assert.throws(() => requireFinanceAccess(root.user), { status: 403 });
  await result(
    await request(base, root.cookie, 'PATCH', '/api/admin/users/' + account.id, {
      finance_access: 1,
    }),
    403,
  );
  const previous = await login(base, account.username, password);
  assert.equal(previous.user.financeAccess, false);
  const env = postgresTestEnv(dbPath);
  // Asynchronous: a blocked event loop would reuse keep-alive sockets the server closed.
  const provision = async (action, username = account.username) => {
    const child = spawn(
      process.execPath,
      ['scripts/set-finance-access.mjs', action, username, '--schema', env.PGSCHEMA],
      { env: { ...process.env, ...env } },
    );
    let stderr = '';
    child.stderr.on('data', (data) => (stderr += data));
    const [status] = await once(child, 'exit');
    return { status, stderr };
  };
  assert.notEqual((await provision('grant', 'manager')).status, 0);
  assert.notEqual((await provision('grant', 'member')).status, 0);
  const granted = await provision('grant');
  assert.equal(granted.status, 0, granted.stderr);
  await result(await request(base, previous.cookie, 'GET', '/api/auth/me'), 401);
  const protectedLogin = await login(base, account.username, password);
  assert.equal(protectedLogin.user.financeAccess, true);
  requireFinanceAccess(protectedLogin.user);
  for (const changes of [
    { password: 'ordinary-reset!' },
    { system_role: 'user' },
    { is_active: false },
  ])
    await result(
      await request(base, root.cookie, 'PATCH', '/api/admin/users/' + account.id, changes),
      403,
    );
  await result(
    await request(base, root.cookie, 'DELETE', '/api/admin/users/' + account.id),
    403,
  );
  await result(
    await request(base, root.cookie, 'PUT', '/api/admin/users/' + account.id + '/sites/1', {
      role: 'site_admin',
      permissions: siteAdminPermissionCodes,
    }),
    403,
  );
  await result(await request(base, protectedLogin.cookie, 'GET', '/api/finance'), 404);
  const revoked = await provision('revoke');
  assert.equal(revoked.status, 0, revoked.stderr);
  await result(await request(base, protectedLogin.cookie, 'GET', '/api/auth/me'), 401);
  assert.equal((await login(base, account.username, password)).user.financeAccess, false);
  const db = new TestDatabase(dbPath);
  try {
    assert.deepEqual(
      db
        .prepare("SELECT action FROM security_audit WHERE action LIKE 'finance.%' ORDER BY id")
        .all()
        .map(({ action }) => action),
      ['finance.grant', 'finance.revoke'],
    );
  } finally {
    db.close();
  }
});
