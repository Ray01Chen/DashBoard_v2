import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { postgresTestEnv, waitForServer, TestDatabase } from './test-database.mjs';
import { createTestClient, testAuthEnv } from './test-auth.mjs';
import { stationEvents, detHpMapping, sourceHash } from '../mes-adapter.mjs';

test('production analysis and MES controls enforce auth, permissions, scope and safe rebuilds', async (t) => {
  const key = 'mes-analysis-api-' + randomUUID();
  const socket = createServer().listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const port = socket.address().port;
  await new Promise((resolve) => socket.close(resolve));
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: new URL('..', import.meta.url),
    env: { ...process.env, ...testAuthEnv, ...postgresTestEnv(key), PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  child.stdout.on('data', (data) => {
    logs += data;
  });
  child.stderr.on('data', (data) => {
    logs += data;
  });
  t.after(async () => {
    if (child.exitCode === null) {
      const exited = once(child, 'exit');
      child.kill();
      await exited;
    }
  });
  await waitForServer(
    child,
    async () => (await fetch(base)).ok,
    () => logs,
  );
  const admin = createTestClient(base),
    reader = createTestClient(base, 'member');
  const url = base + '/api/production/analysis?date=2026-11-25';
  assert.equal((await fetch(base + '/station-trend.js')).status, 200);
  assert.equal((await fetch(url)).status, 401);
  assert.equal((await reader(url)).status, 200);
  const post = (client, route, body) =>
    client(base + route, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  assert.equal((await post(reader, '/api/mes/sync', {})).status, 403);
  const notePermissions = new TestDatabase(key);
  const readerMembership = notePermissions
    .prepare(
      "SELECT user_id,permissions FROM user_sites WHERE site_id=1 AND user_id=(SELECT id FROM users WHERE username='member')",
    )
    .get();
  notePermissions
    .prepare('UPDATE user_sites SET permissions=? WHERE site_id=1 AND user_id=?')
    .run(JSON.stringify(['production.read']), readerMembership.user_id);
  try {
    for (const route of [
      '/api/production/issues',
      '/api/production/issues/00000000-0000-0000-0000-000000000000/void',
      '/api/production/issues/00000000-0000-0000-0000-000000000000/edit',
    ]) {
      assert.equal((await post(reader, route, {})).status, 403);
      assert.equal((await post(admin, route, {})).status >= 400, true);
      assert.equal((await post(admin, route, { siteId: 2 })).status, 403);
    }
  } finally {
    notePermissions
      .prepare('UPDATE user_sites SET permissions=? WHERE site_id=1 AND user_id=?')
      .run(readerMembership.permissions, readerMembership.user_id);
    notePermissions.close();
  }
  for (const route of [
    '/api/production/adjustments',
    '/api/production/adjustments/00000000-0000-0000-0000-000000000000/void',
    '/api/production/adjustments/00000000-0000-0000-0000-000000000000/edit',
  ])
    assert.equal((await post(admin, route, { delta: 5 })).status, 404);
  assert.equal(
    (await post(reader, '/api/mes/configuration/rebuild', { version: 1 })).status,
    403,
  );
  assert.equal((await post(admin, '/api/mes/sync', {})).status, 202);
  assert.equal((await post(admin, '/api/mes/sync', { date: 'invalid' })).status, 400);
  assert.equal((await post(reader, '/api/mes/sync', { date: '2026-11-25' })).status, 403);
  assert.equal((await reader(base + '/api/mes/refresh?id=invalid')).status, 400);
  assert.equal((await admin(url + '&hour=24')).status, 400);
  assert.equal((await admin(url + '&presentation=invalid')).status, 400);
  const business = await (await reader(url + '&presentation=production')).json();
  assert.ok(Array.isArray(business.stationSeries));
  for (const key of ['records', 'pagination', 'workOrders', 'models', 'stations'])
    assert.equal(Object.hasOwn(business, key), false, key);
  assert.equal(Object.hasOwn(business, 'traces'), false);
  assert.equal(Object.hasOwn(business, 'anomalies'), false);
  assert.ok(Array.isArray(business.issueHistory));
  for (const issues of [
    'null',
    '{}',
    '[1]',
    '["A","A"]',
    'invalid',
    JSON.stringify(Array(51).fill('A')),
  ])
    assert.equal(
      (await admin(url + '&presentation=production&issues=' + encodeURIComponent(issues)))
        .status,
      400,
    );
  assert.equal((await admin(url + '&issues=%5B%22equipment%22%5D')).status, 400);
  const issueFiltered = await (
    await reader(url + '&presentation=production&issues=%5B%22equipment%22%5D')
  ).json();
  assert.deepEqual(issueFiltered.stationSeries, []);
  for (const groups of [
    'null',
    '{}',
    '[1]',
    '["A","A"]',
    'invalid',
    JSON.stringify(Array(201).fill('A')),
  ])
    assert.equal(
      (await admin(url + '&presentation=production&groups=' + encodeURIComponent(groups)))
        .status,
      400,
    );
  assert.equal(
    (await admin(url + '&presentation=production&groups=%5B%22FOREIGN%22%5D')).status,
    400,
  );
  assert.equal((await admin(url + '&presentation=production&groups=[]&group=A')).status, 400);
  const none = await (await reader(url + '&presentation=production&groups=[]')).json();
  assert.deepEqual(none.stationSeries, []);
  assert.equal((await admin(url + '&shift=invalid')).status, 400);
  const night = await (await reader(url + '&shift=night')).json();
  assert.equal(night.shift, 'night');
  assert.equal(night.period.dateOwnership, 'shift_start_date');
  assert.equal((await admin(url + '&offset=-1')).status, 400);
  assert.equal((await admin(url + '&siteId=2')).status, 403);
  const config = await (await admin(base + '/api/config')).json();
  assert.equal(
    (
      await post(reader, '/api/mes/sync', {
        date: '2026-11-25',
        line: config.lines[0],
        shift: 'all',
      })
    ).status,
    403,
  );
  for (const input of [
    { line: 'FOREIGN', shift: 'day' },
    { line: ['A'], shift: 'all' },
    { line: '', shift: 'day' },
    { line: config.lines[0], shift: 'invalid' },
    { shift: 'night' },
    { line: config.lines[0], factory: 'FOREIGN' },
  ])
    assert.equal(
      (await post(admin, '/api/mes/sync', { date: '2026-11-25', ...input })).status,
      400,
    );
  assert.equal(
    (await admin(base + '/api/mes/refresh?id=' + randomUUID() + '&line=FOREIGN')).status,
    400,
  );
  const scopedIdle = await post(admin, '/api/mes/sync', {
    date: '2026-11-25',
    line: config.lines[0],
    shift: 'night',
  });
  assert.equal(scopedIdle.status, 202);
  assert.equal((await scopedIdle.json()).line, config.lines[0]);
  assert.equal(
    (await post(admin, '/api/mes/configuration/rebuild', { version: config.version - 1 }))
      .status,
    409,
  );
  assert.equal(
    (await post(admin, '/api/mes/configuration/rebuild', { version: config.version })).status,
    400,
  );
  const unchanged = await (await admin(base + '/api/config')).json();
  assert.deepEqual(unchanged, config);
  const db = new TestDatabase(key);
  try {
    await t.test(
      'read-only history is scoped, date bounded and safe while legacy admin sync stays rate limited',
      async () => {
        const request = JSON.stringify({ lineId: 'sync-test', lineName: 'Sync test line' });
        for (const identity of ['sync-test', 'untouched-test', 'running-test'])
          db.prepare(
            `INSERT INTO mes_sync_jobs(site_id,kind,identity,request,next_due_at,status,active)
          VALUES(1,'station',?,?,now()+interval '1 hour',?,false)`,
          ).run(identity, request, identity === 'running-test' ? 'running' : 'pending');
        for (let index = 0; index < 23; index++)
          db.prepare(
            `INSERT INTO mes_sync_attempts(site_id,kind,identity,request,status,error,payload,attempted_at)
          VALUES(1,'station','sync-test',?,'error',?,?,?)`,
          ).run(
            request,
            index === 22 ? 'Bearer private-token' : 'MES HTTP 400',
            JSON.stringify({ client_secret: 'private-secret' }),
            index === 22
              ? '2026-12-01T00:00:00Z'
              : index === 21
                ? '2026-11-29T17:00:00Z'
                : index === 20
                  ? '2026-11-30T16:59:59Z'
                  : '2026-11-29T16:59:59Z',
          );
        assert.equal(
          (await fetch(base + '/api/mes/history?kind=station&identity=sync-test')).status,
          401,
        );
        const historyUrl = base + '/api/mes/history?kind=station&identity=sync-test';
        const history = await (await reader(historyUrl)).json();
        assert.equal(history.total, 23);
        assert.equal(history.items.length, 20);
        assert.equal(history.items[0].error, 'request_failed');
        assert.doesNotMatch(
          JSON.stringify(history),
          /private-token|private-secret|client_secret|payload/,
        );
        assert.deepEqual(Object.keys(history.items[0]).sort(), [
          'attempted_at',
          'error',
          'query_date',
          'status',
        ]);
        assert.equal((await (await reader(historyUrl + '&offset=20')).json()).items.length, 3);
        assert.equal((await reader(historyUrl + '&offset=-1')).status, 400);
        assert.equal(
          (await (await reader(historyUrl + '&from=2026-11-30&to=2026-11-30')).json()).total,
          2,
        );
        assert.equal((await (await reader(historyUrl + '&to=2026-11-29')).json()).total, 20);
        assert.equal((await reader(historyUrl + '&from=invalid')).status, 400);
        assert.equal((await reader(historyUrl + '&from=2026-11-30&to=2026-11-29')).status, 400);
        assert.equal((await reader(historyUrl + '&siteId=2')).status, 403);
        assert.equal(
          (await reader(base + '/api/mes/history?kind=station&identity=unknown')).status,
          404,
        );
        assert.equal((await reader(base + '/api/mes/status?date=invalid')).status, 400);
        const status = await (await reader(base + '/api/mes/status?date=2026-11-30')).json();
        assert.ok(
          status.jobs.every(
            (job) => !['sync-test', 'untouched-test', 'running-test'].includes(job.identity),
          ),
          'Unconfigured historical jobs are not active routes',
        );
        assert.ok(status.production);
        const untouched = db
          .prepare("SELECT next_due_at FROM mes_sync_jobs WHERE identity='untouched-test'")
          .get().next_due_at;
        assert.equal(
          (await post(reader, '/api/mes/sync', { kind: 'line', identity: 'sync-test' })).status,
          403,
        );
        assert.equal((await post(admin, '/api/mes/sync', { kind: 'line' })).status, 400);
        assert.equal(
          (await post(admin, '/api/mes/sync', { kind: 'line', identity: 'unknown' })).status,
          400,
        );
        assert.equal(
          (await post(admin, '/api/mes/sync', { kind: 'line', identity: 'sync-test' })).status,
          400,
        );
        assert.deepEqual(
          db
            .prepare("SELECT next_due_at FROM mes_sync_jobs WHERE identity='untouched-test'")
            .get().next_due_at,
          untouched,
        );
        assert.equal(
          (await (await post(admin, '/api/mes/sync', {})).json()).queued,
          0,
          'Unconfigured routes must not be reactivated by a manual refresh',
        );
        assert.equal(
          db
            .prepare('SELECT count(*)::int AS n FROM mes_sync_jobs WHERE refresh_pending=true')
            .get().n,
          0,
        );
        assert.ok(
          db
            .prepare("SELECT next_due_at FROM mes_sync_jobs WHERE identity='running-test'")
            .get().next_due_at > new Date(),
        );
        const due = db
          .prepare("SELECT next_due_at FROM mes_sync_jobs WHERE identity='untouched-test'")
          .get().next_due_at;
        assert.ok(
          db.prepare("SELECT count(*) AS n FROM audit_log WHERE action='mes_sync'").get().n >=
            2,
        );
        // A running scheduler correctly retires the unconfigured history rows.
        // Test cooldown against a real configured route, published atomically,
        // rather than racing reconciliation with a synthetic active job.
        const cooldownConfig = structuredClone(config);
        cooldownConfig.mes.enabled = true;
        const cooldownLine = cooldownConfig.mes.lines[0];
        const cooldownGroup = cooldownLine.groups[0];
        Object.assign(cooldownLine, { enabled: true, outputGroupIds: [cooldownGroup.id] });
        Object.assign(cooldownGroup, { enabled: true, active: true });
        // One GROUPRECORD job per line.
        const cooldownRequest = JSON.stringify({
          factory: cooldownConfig.mes.factory,
          lineId: cooldownLine.id,
          lineName: cooldownLine.mesName,
          mappingVersion: sourceHash(detHpMapping),
        });
        db.exec('BEGIN IMMEDIATE');
        try {
          db.prepare('UPDATE site_settings SET value=? WHERE site_id=1').run(
            JSON.stringify(cooldownConfig),
          );
          db.prepare(
            `INSERT INTO mes_sync_jobs(site_id,kind,identity,request,status,error,next_due_at)
            VALUES(1,'station',?,?,'error','MES HTTP 429',now()+interval '10 minutes')`,
          ).run(cooldownLine.id, cooldownRequest);
          db.exec('COMMIT');
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
        try {
          const cooldown = await (await post(admin, '/api/mes/sync', {})).json();
          assert.equal(cooldown.status, 'cooldown');
          assert.equal(cooldown.queued, 0);
          const activeStatus = await (await reader(base + '/api/mes/status')).json();
          assert.equal(
            activeStatus.jobs.find((job) => job.identity === cooldownLine.id).line,
            cooldownLine.name,
          );
          assert.deepEqual(
            db
              .prepare("SELECT next_due_at FROM mes_sync_jobs WHERE identity='untouched-test'")
              .get().next_due_at,
            due,
          );
        } finally {
          db.exec('BEGIN IMMEDIATE');
          try {
            db.prepare('UPDATE site_settings SET value=? WHERE site_id=1').run(
              JSON.stringify(config),
            );
            db.prepare("DELETE FROM mes_sync_jobs WHERE kind='station' AND identity=?").run(
              cooldownLine.id,
            );
            db.exec('COMMIT');
          } catch (error) {
            db.exec('ROLLBACK');
            throw error;
          }
        }
        db.exec(
          "DELETE FROM mes_sync_attempts WHERE identity='sync-test'; DELETE FROM mes_sync_jobs WHERE identity IN('sync-test','untouched-test','running-test')",
        );
      },
    );
    assert.equal(db.prepare('SELECT count(*) AS n FROM mes_configuration_backups').get().n, 0);
    const line = config.mes.lines[0];
    db.prepare(
      "INSERT INTO mes_snapshots(site_id,kind,identity,query_date,payload,normalized,source_hash) VALUES(1,'station',?,'20261125',?,?,'station-fixture')",
    ).run(
      line.groups[0].id,
      JSON.stringify({
        request: {
          factory: config.mes.factory,
          lineId: line.id,
          lineName: line.mesName,
          groupName: line.groups[0].mesName,
        },
        pages: [[]],
      }),
      JSON.stringify({ mode: 'section-quantity', sections: [{ model: 'API-MODEL' }] }),
    );
    const before = db.prepare('SELECT count(*) AS n FROM production_records').get().n;
    const result = await post(admin, '/api/mes/configuration/rebuild', {
      version: config.version,
    });
    assert.equal(result.status, 200, await result.clone().text());
    const rebuilt = await result.json();
    // Only GROUPRECORD models survive a rebuild; legacy catalog entries are dropped.
    assert.deepEqual(rebuilt.models, ['API-MODEL']);
    assert.ok(rebuilt.stations.includes(line.groups[0].name));
    assert.equal(rebuilt.rows.find((row) => row.active).job, null);
    assert.equal(db.prepare('SELECT count(*) AS n FROM production_records').get().n, before);
    assert.equal(db.prepare('SELECT count(*) AS n FROM mes_configuration_backups').get().n, 1);
    const forged = structuredClone(rebuilt);
    forged.models.push('Manual fake model');
    assert.equal(
      (
        await admin(base + '/api/config', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(forged),
        })
      ).status,
      400,
    );
    // The API reports a second station; stations are never added through settings.
    const stored = JSON.parse(
      db.prepare('SELECT value FROM site_settings WHERE site_id=1').get().value,
    );
    stored.mes.lines[0].groupsConfigured = true;
    stored.mes.lines[0].groups.push({
      ...stored.mes.lines[0].groups[0],
      id: 'api-qa-station',
      name: 'API QA station',
      mesName: 'API QA station',
      hasOutput: true,
    });
    db.prepare('UPDATE site_settings SET value=? WHERE site_id=1').run(JSON.stringify(stored));
    const editable = await (await admin(base + '/api/config')).json();
    const selectedLine = editable.mes.lines[0];
    const outputGroup = selectedLine.groups.find((group) => group.id === 'api-qa-station');
    assert.ok(outputGroup);
    selectedLine.outputGroupIds = [outputGroup.id];
    editable.lineTargetOverrides = { [selectedLine.name]: 0 };
    const put = (client, data) =>
      client(base + '/api/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
    assert.equal((await put(reader, editable)).status, 403);
    const configured = await put(admin, editable);
    assert.equal(configured.status, 200, await configured.clone().text());
    const published = await configured.json();
    assert.ok(published.stations.includes(outputGroup.name));
    assert.equal(published.lineTargetOverrides[selectedLine.name], 0);
    const stationRow = published.rows.find((row) => row.station === outputGroup.name);
    assert.ok(Number.isSafeInteger(stationRow.id));
    for (const row of rebuilt.rows)
      assert.ok(published.rows.some((item) => item.id === row.id));
    assert.equal(db.prepare('SELECT count(*) AS n FROM production_records').get().n, before);
    const invalidScope = structuredClone(published);
    invalidScope.lineTargetOverrides.FOREIGN_LINE = 1;
    assert.equal((await put(admin, invalidScope)).status, 400);
    const invalidTarget = structuredClone(published);
    invalidTarget.lineTargetOverrides[selectedLine.name] = 1.5;
    assert.equal((await put(admin, invalidTarget)).status, 400);
    const forgedGroup = structuredClone(published);
    forgedGroup.mes.lines[0].groups.push({ ...outputGroup, id: 'forged', name: 'Forged' });
    const ignored = await put(admin, forgedGroup);
    assert.equal(ignored.status, 200, 'Submitted groups are ignored');
    assert.ok(
      !(await ignored.json()).mes.lines[0].groups.some((group) => group.id === 'forged'),
    );
    const reloaded = await (await admin(base + '/api/config')).json();
    assert.deepEqual(reloaded.mes.lines[0].outputGroupIds, [outputGroup.id]);
    assert.equal(
      reloaded.rows.find((row) => row.station === outputGroup.name).id,
      stationRow.id,
    );
    await t.test(
      'collection setting is authorized, validated and applied to all business responses and exports',
      async () => {
        assert.equal((await reader(base + '/mes-config.js')).status, 200);
        const csvUrl = base + '/api/export?date=2026-11-25&shift=day';
        assert.equal((await reader(csvUrl)).status, 403, 'Fresh readers cannot export');
        db.prepare('UPDATE user_sites SET permissions=? WHERE user_id=? AND site_id=1').run(
          '["production.read","data.export"]',
          readerMembership.user_id,
        );
        const scoped = structuredClone(reloaded);
        for (const invalidValue of [outputGroup.id, ['missing'], [1]]) {
          const invalidOutput = structuredClone(reloaded);
          invalidOutput.mes.lines[0].outputGroupIds = invalidValue;
          assert.equal((await put(admin, invalidOutput)).status, 400);
        }
        // Enabled MES lines collect by output station.
        scoped.mes.enabled = true;
        assert.equal((await put(reader, scoped)).status, 403);
        const saveResponse = await put(admin, scoped);
        assert.equal(saveResponse.status, 200, await saveResponse.clone().text());
        const saved = await saveResponse.json();
        const savedLine = saved.mes.lines[0];
        assert.equal(savedLine.stationCollectionMode, 'output');
        assert.deepEqual(savedLine.outputGroupIds, [outputGroup.id]);
        assert.ok(
          savedLine.groups.some((group) => group.name === line.groups[0].name),
          'Settings retain all stations',
        );
        for (const group of savedLine.groups) {
          const request = {
            factory: saved.mes.factory,
            lineId: savedLine.id,
            lineName: savedLine.mesName,
            groupName: group.mesName,
          };
          const rows = [
            {
              LINE_NAME: savedLine.mesName,
              GROUP_NAME: group.mesName,
              MO_NUMBER: 'API-MO',
              MODEL_NAME: 'API-MODEL',
              WORK_DATE: '20261125',
              SECTION: '08:00-09:00',
              PASS_QTY: savedLine.outputGroupIds.includes(group.id) ? 10 : 900,
              FAIL_QTY: 0,
              REPASS_QTY: 0,
              REFAIL_QTY: 0,
              LASTDATE: '2026-11-25 08:29:00',
            },
          ];
          const normalized = stationEvents([rows], detHpMapping.station, '20261125', request);
          normalized.context = {
            lineId: savedLine.id,
            line: savedLine.name,
            station: group.name,
            anchor: '00:00',
            rows: saved.rows.filter(
              (row) =>
                !row.deleted && row.line === savedLine.name && row.station === group.name,
            ),
            defaults: { day: {}, night: {} },
          };
          db.prepare(
            `INSERT INTO mes_snapshots(site_id,kind,identity,query_date,payload,normalized,source_hash,synced_at) VALUES(1,'station',?,'20261125',?,?,?,'2026-11-25T18:00:00+07:00') ON CONFLICT(site_id,kind,identity,query_date) DO UPDATE SET payload=excluded.payload,normalized=excluded.normalized,source_hash=excluded.source_hash,synced_at=excluded.synced_at`,
          ).run(
            group.id,
            JSON.stringify({ request, pages: [rows] }),
            JSON.stringify(normalized),
            group.id,
          );
        }
        const names = savedLine.groups.map((group) => group.name).sort();
        const query =
          base +
          '/api/production/analysis?date=2026-11-25&line=' +
          encodeURIComponent(savedLine.name);
        for (const client of [admin, reader]) {
          // Every GROUP_NAME station is listed; the line total adds only output stations.
          const analysis = await (await client(query)).json();
          assert.deepEqual(analysis.available.groups.sort(), names);
          assert.equal(analysis.pagination.total, names.length);
          assert.equal(analysis.hours.find((hour) => hour.hour === 8).actual, 10);
        }
        const count = db
          .prepare("SELECT count(*) AS n FROM mes_snapshots WHERE kind='station'")
          .get().n;
        const hourly = structuredClone(saved);
        hourly.mes.hourly = true;
        const hourlyResponse = await put(admin, hourly);
        assert.equal(hourlyResponse.status, 200);
        const hourlySaved = await hourlyResponse.json();
        for (const client of [admin, reader]) {
          const report = await (
            await client(base + '/api/records?date=2026-11-25&shift=day')
          ).json();
          const lineRecords = report.records.filter(
            (record) => record.rowSnapshot.line === savedLine.name,
          );
          assert.deepEqual(
            [...new Set(lineRecords.map((record) => record.rowSnapshot.station))].sort(),
            names,
          );
          const output = lineRecords.find(
            (record) => record.rowSnapshot.station === outputGroup.name,
          );
          assert.equal(output.slots.find((slot) => slot.hour === 8).actual, 10);
          assert.equal(
            report.reportConfig.monitoring.outputSources[savedLine.name],
            output.rowSnapshot.id,
          );
          const exported = await (
            await client(base + '/api/export?date=2026-11-25&shift=day')
          ).text();
          // Exports keep line totals: only the output stations are rows.
          assert.ok(exported.includes(outputGroup.name));
          assert.ok(!exported.includes(line.groups[0].name));
        }
        const unconfigured = structuredClone(hourlySaved);
        unconfigured.mes.lines[0].outputGroupIds = [];
        const emptySave = await put(admin, unconfigured);
        assert.equal(emptySave.status, 200);
        const empty = await (
          await reader(base + '/api/records?date=2026-11-25&shift=day')
        ).json();
        assert.ok(
          empty.reportConfig.lineAvailability[savedLine.name].includes(
            'lineOutputNotConfigured',
          ),
        );
        assert.equal(empty.reportConfig.monitoring.outputSources[savedLine.name], null);
        assert.equal(
          (await (await reader(query)).json()).pagination.total,
          names.length,
          'Stations stay visible in details without an output source',
        );
        const collectedGroup = outputGroup.mesName;
        const additionalStation = await reader(
          query +
            '&presentation=production&groups=' +
            encodeURIComponent(JSON.stringify([collectedGroup])),
        );
        assert.equal(additionalStation.status, 200);
        const stationAnalysis = await additionalStation.json();
        assert.equal(stationAnalysis.stationSeries[0].group, collectedGroup);
        assert.equal(stationAnalysis.stationSeries[0].actual, 10);
        assert.equal(
          db.prepare("SELECT count(*) AS n FROM mes_snapshots WHERE kind='station'").get().n,
          count,
        );
        assert.ok(
          db.prepare("SELECT count(*) AS n FROM audit_log WHERE action='settings'").get().n >=
            3,
        );
      },
    );
  } finally {
    db.close();
  }
});
