import {
  postgresTestEnv,
  waitForServer,
  TestDatabase,
  insertHistoricalReport,
} from './test-database.mjs';
import { createTestClient, testAuthEnv } from './test-auth.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { readSpreadsheet } from '../spreadsheet.mjs';

test('production API and PostgreSQL persistence', async (t) => {
  const folder = await mkdtemp(path.join(tmpdir(), 'bp9-api-test-'));
  const socket = createServer();
  socket.listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const port = socket.address().port;
  await new Promise((resolve) => socket.close(resolve));
  const base = `http://127.0.0.1:${port}`;
  let child;
  const client = createTestClient(base);
  async function start() {
    child = spawn(process.execPath, ['server.mjs'], {
      cwd: new URL('..', import.meta.url),
      env: {
        ...process.env,
        ...testAuthEnv,
        PORT: String(port),
        ...postgresTestEnv(path.join(folder, 'test.sqlite')),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let logs = '';
    child.stderr.on('data', (d) => (logs += d));
    child.stdout.on('data', (d) => (logs += d));
    await waitForServer(
      child,
      async () => (await client(`${base}/api/config`)).ok,
      () => logs,
    );
  }
  async function stop() {
    if (child && child.exitCode === null) {
      const closed = once(child, 'exit');
      child.kill();
      await closed;
    }
  }
  const request = (method, url, data) =>
    client(base + url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
    });
  const get = async (date) =>
    (await client(`${base}/api/records?date=${date || '2026-11-04'}&shift=day`)).json();
  let record = {
    date: '2026-11-04',
    shift: 'day',
    version: 0,
    dayTeam: '陳小明',
    nightTeam: '王小華',
    owner: '=SUM(1,2)',
    dailyTarget: 500,
    slots: Array.from({ length: 5 }, () => ({ target: null, actual: null, issue: '' })),
  };
  record.slots[0] = { target: 100, actual: 0, issue: '停線測試，含逗號\n第二行' };
  try {
    await start();
    await t.test('workbook metadata and static content', async () => {
      const config = await (await client(base + '/api/config')).json();
      assert.equal(config.rows.length, 77);
      assert.equal(Object.hasOwn(config, 'lineTargets'), false);
      assert.equal(Object.hasOwn(config, 'lineStaffing'), false);
      assert.equal(Object.hasOwn(config.monitoring, 'pageRotateSeconds'), false);
      assert.equal(new Set(config.rows.map((r) => r.line)).size, 12);
      assert.equal(config.schedules.day.filter((slot) => slot.kind === 'production').length, 5);
      assert.equal(
        config.rows.find((r) => r.line === 'CDS301' && r.job === 'AE').station,
        null,
      );
      assert.match(
        await (await client(base)).text(),
        /<title>BP9 - Production Center<\/title>/,
      );
    });
    await t.test('historical reports preserve explicit zero and blanks', async () => {
      const config = await (await client(base + '/api/config')).json();
      const db = new TestDatabase(path.join(folder, 'test.sqlite'));
      try {
        const savedSlots = config.schedules.day
          .filter((slot) => slot.kind === 'production')
          .map((slot, index) => ({ ...slot, ...record.slots[index] }));
        insertHistoricalReport(db, {
          ...record,
          version: 2,
          row: config.rows.find((row) => row.id === 3),
          slots: savedSlots.map((slot, index) => (index ? slot : { ...slot, actual: 90 })),
        });
        insertHistoricalReport(db, {
          date: '2026-11-06',
          row: config.rows.find((row) => row.id === 4),
          slots: [{ ...savedSlots[0], target: null, actual: 0, issue: '' }],
        });
      } finally {
        db.close();
      }
      assert.equal((await get('2026-11-06')).records[0].slots[0].actual, 0);
      assert.equal((await get()).records[0].slots[1].actual, null);
    });
    await t.test('date and shift isolation', async () => {
      assert.equal((await get('2026-11-05')).records.length, 0);
      assert.equal(
        (await (await client(base + '/api/records?date=2026-11-04&shift=night')).json()).records
          .length,
        0,
      );
    });
    await t.test('CSV includes all slots, escaped text and formula protection', async () => {
      const res = await client(base + '/api/export?date=2026-11-04&shift=day&line=CD303');
      const csv = await res.text();
      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-type'), /text\/csv/);
      assert.match(csv, /07:40-08:00/);
      assert.match(csv, /11:00-12:00/);
      assert.match(csv, /"'\=SUM\(1,2\)"/);
      assert.match(csv, /"停線測試，含逗號\n第二行"/);
      assert.ok(!csv.includes('CD304'));
      assert.match(csv, /"100","90","'-10"/);
    });
    await t.test('CSV follows the selected group and line intersection', async () => {
      const config = await (await client(base + '/api/config')).json(),
        group = config.monitoring.groups.find((g) => g.lines.includes('CD303'));
      const response = await client(
        base + '/api/export?date=2026-11-04&shift=day&group=' + group.id,
      );
      assert.equal(response.status, 200);
      const csv = await response.text();
      assert.ok(csv.includes('CD303'));
      assert.ok(!csv.includes('CDS301'));
      const empty = await (
        await client(
          base + '/api/export?date=2026-11-04&shift=day&group=' + group.id + '&line=CDS301',
        )
      ).text();
      assert.ok(!empty.includes('CDS301'));
      assert.equal(empty.trim().split('\r\n').length, 1);
      assert.equal(
        (await client(base + '/api/export?date=2026-11-04&shift=day&group=missing')).status,
        400,
      );
    });
    await t.test(
      'unified thresholds persist and retired manual capacity settings are discarded',
      async () => {
        const config = await (await client(base + '/api/config')).json();
        const key = JSON.stringify([
          config.productionUnits[0].line,
          config.productionUnits[0].model,
        ]);
        config.monitoring.unified = {
          performance: { enabled: true, green: 96, red: 86 },
          completion: { enabled: true, green: 100, red: 112 },
          reporting: { enabled: true, graceMinutes: 12, redMinutes: 25 },
        };
        config.monitoring.capacity = { [key]: { standardUPH: 123, deadline: '01:30' } };
        const invalid = structuredClone(config);
        invalid.monitoring.unified.performance.red = 97;
        assert.equal((await request('PUT', '/api/config', invalid)).status, 400);
        assert.equal(
          (await (await client(base + '/api/config')).json()).version,
          config.version,
        );
        invalid.monitoring.unified.performance.red = 86;
        const response = await request('PUT', '/api/config', config);
        assert.equal(response.status, 200);
        const saved = await response.json();
        assert.equal(saved.monitoring.unified.reporting.graceMinutes, 12);
        assert.equal(saved.monitoring.unified.reporting.redAfterMinutes, 37);
        assert.equal(Object.hasOwn(saved.monitoring.unified.reporting, 'redMinutes'), false);
        assert.equal(Object.hasOwn(saved.monitoring, 'capacity'), false);
      },
    );
    await t.test(
      'absolute reporting thresholds and GROUPRECORD interval validate and persist',
      async () => {
        const config = await (await client(base + '/api/config')).json();
        config.monitoring.unified.reporting = {
          enabled: true,
          graceMinutes: 30,
          redAfterMinutes: 45,
        };
        for (const seconds of [0, 0.5, 86401, '180']) {
          const invalid = structuredClone(config);
          invalid.mes.intervals.station = seconds;
          assert.equal((await request('PUT', '/api/config', invalid)).status, 400);
        }
        for (const unit of [undefined, 'minutes']) {
          const invalid = structuredClone(config);
          invalid.mes.intervalUnit = unit;
          assert.equal((await request('PUT', '/api/config', invalid)).status, 400);
        }
        const invalid = structuredClone(config);
        invalid.monitoring.unified.reporting.redAfterMinutes = 29;
        assert.equal((await request('PUT', '/api/config', invalid)).status, 400);
        assert.equal(
          (await (await client(base + '/api/config')).json()).version,
          config.version,
        );
        config.mes.intervals.station = 17;
        const response = await request('PUT', '/api/config', config);
        assert.equal(response.status, 200);
        const saved = await response.json();
        assert.equal(saved.monitoring.unified.reporting.redAfterMinutes, 45);
        assert.equal(saved.mes.intervals.station, 17);
        assert.equal(saved.mes.intervalUnit, 'seconds');
      },
    );
    await t.test(
      'JSONB key ordering does not create a new settings version on restart',
      async () => {
        const before = await (await client(base + '/api/config')).json();
        await stop();
        const database = new TestDatabase(path.join(folder, 'test.sqlite'));
        try {
          database.exec('UPDATE site_settings SET value=(value::jsonb)::text');
        } finally {
          database.close();
        }
        await start();
        const after = await (await client(base + '/api/config')).json();
        assert.equal(after.version, before.version);
        assert.equal(after.mes.intervalUnit, 'seconds');
        assert.equal(after.mes.intervals.station, 17);
        assert.equal(after.monitoring.refreshSeconds, before.monitoring.refreshSeconds);
      },
    );
    await t.test(
      'persists after server restart and safely retires old manual capacity',
      async () => {
        await stop();
        const database = new TestDatabase(path.join(folder, 'test.sqlite'));
        const prior = JSON.parse(
          database.prepare('SELECT value FROM site_settings WHERE site_id=1').get().value,
        );
        prior.monitoring.capacity = { obsolete: { standardUPH: 123, deadline: '01:30' } };
        prior.mes.intervals = { station: 17, mo: 60, line: 60 };
        prior.mes.apiGroups = true;
        prior.mesTargetSources = { [prior.lines[0]]: 'api' };
        database
          .prepare('UPDATE site_settings SET value=? WHERE site_id=1')
          .run(JSON.stringify(prior));
        database.close();
        await start();
        const saved = (await get()).records[0];
        assert.equal(saved.version, 2);
        assert.equal(saved.slots[0].actual, 90);
        assert.equal(saved.dayTeam, '陳小明');
        const config = await (await client(base + '/api/config')).json();
        assert.equal(config.monitoring.unified.performance.green, 96);
        assert.equal(config.monitoring.unified.reporting.redAfterMinutes, 45);
        assert.equal(config.mes.intervals.station, 17);
        assert.equal(Object.hasOwn(config.monitoring, 'capacity'), false);
        assert.deepEqual(config.mes.intervals, { station: 17 });
        assert.equal(Object.hasOwn(config, 'mesTargetSources'), false);
        assert.equal(Object.hasOwn(config.mes, 'apiGroups'), false);
        assert.deepEqual(config.lineTargetOverrides, prior.lineTargetOverrides);
        const verified = new TestDatabase(path.join(folder, 'test.sqlite'));
        try {
          assert.equal(
            verified
              .prepare(
                "SELECT count(*) AS n FROM audit_log WHERE action='mes_station_only_configuration' AND username='system'",
              )
              .get().n,
            1,
          );
        } finally {
          verified.close();
        }
      },
    );
    await t.test(
      'request body limit counts UTF-8 bytes rather than decoded characters',
      async () => {
        const response = await fetch(base + '/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: '中'.repeat(400000), password: 'wrong' }),
        });
        assert.equal(response.status, 413);
        assert.equal((await response.json()).code, 'errSize');
      },
    );
    await t.test(
      'empty CSV records use server defaults while saved snapshots and missing actuals win',
      async () => {
        let config = await (await client(base + '/api/config')).json();
        config.personnel = [{ id: 'person', name: 'Default Team', job: 'PD', active: true }];
        config.lineStaffingOverrides = {
          ...config.lineStaffingOverrides,
          CD303: { day: ['person'], night: ['person'], owners: ['person'] },
        };
        config.lineTargetOverrides = { ...config.lineTargetOverrides, CD303: 120, CD304: 0 };
        const changed = await request('PUT', '/api/config', config);
        assert.equal(changed.status, 200);
        config = await changed.json();
        const pendingDate = '2099-06-01',
          before = await get(pendingDate),
          csv = await (
            await client(base + `/api/export?date=${pendingDate}&shift=day&line=CD303&lang=en`)
          ).text(),
          matrix = readSpreadsheet('export.csv', Buffer.from(csv).toString('base64')).map(
            (row) => row.map((cell) => cell.value),
          );
        for (const id of [3, 4]) {
          const row = config.rows.find((row) => row.id === id),
            defaults = before.defaults[id],
            exported = matrix.filter(
              (cells) =>
                cells[3] === row.line &&
                cells[4] === (row.job || '') &&
                cells[5] === (row.station || ''),
            );
          assert.equal(exported.length, defaults.slots.length);
          for (const [index, cells] of exported.entries()) {
            assert.equal(cells[6], defaults.dayTeam);
            assert.equal(cells[7], defaults.nightTeam);
            assert.equal(cells[8], String(defaults.dailyTarget));
            assert.equal(cells[11], defaults.owner);
            assert.equal(cells[13], String(defaults.slots[index].target));
            for (const column of [9, 10, 14, 15]) assert.equal(cells[column], '');
          }
        }
        const after = await get(pendingDate);
        assert.deepEqual(after.records, before.records);
        assert.deepEqual(after.activity, before.activity);
        assert.deepEqual(after.defaults, before.defaults);
        const savedCsv = await (
            await client(base + '/api/export?date=2026-11-06&shift=day&line=CD303&lang=en')
          ).text(),
          savedRows = readSpreadsheet(
            'export.csv',
            Buffer.from(savedCsv).toString('base64'),
          ).map((row) => row.map((cell) => cell.value)),
          savedRow = config.rows.find((row) => row.id === 4),
          exported = savedRows.find(
            (cells) => cells[4] === savedRow.job && cells[5] === savedRow.station,
          );
        assert.equal(exported[6], '');
        assert.equal(exported[11], '');
        assert.equal(exported[8], '');
        assert.equal(exported[13], '');
        assert.equal(exported[14], '0');
      },
    );
  } finally {
    await stop();
    await rm(folder, { recursive: true, force: true });
  }
});
