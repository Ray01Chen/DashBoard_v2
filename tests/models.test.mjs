import {
  postgresTestEnv,
  waitForServer,
  TestDatabase,
  insertHistoricalReport,
} from './test-database.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { createTestClient, testAuthEnv } from './test-auth.mjs';
import {
  upgradeProductionModels,
  productionKey,
  productionSelection,
  matchesProductionSelection,
  modelOf,
  productionIdentityMarkup,
  productionLabel,
} from '../public/production-models.js';

test('line-only detail selections never expand to another line or lose a missing model', () => {
  const key = productionKey({ line: 'A', lineOnly: true });
  assert.deepEqual(productionSelection(key), { line: 'A', model: null, lineOnly: true });
  assert.equal(matchesProductionSelection({ line: 'A', model: 'M1' }, key), true);
  assert.equal(matchesProductionSelection({ line: 'B', model: 'M1' }, key), false);
  const missing = productionKey({ line: 'A', model: 'Missing' });
  assert.equal(matchesProductionSelection({ line: 'A', model: 'M1' }, missing), false);
  assert.equal(matchesProductionSelection({ line: 'B', model: 'Missing' }, missing), false);
  assert.equal(matchesProductionSelection({ line: 'A' }, 'A'), true);
  assert.equal(productionSelection('{broken'), null);
});
import {
  renameCatalogItem,
  removeCatalogItem,
  catalogImpact,
} from '../public/catalog-settings.js';
import {} from '../public/workforce-settings.js';
import { buildProductionDefaults } from '../production-defaults.mjs';
import { buildLineMonitor } from '../public/monitor.js';

test('visible line/model identities preserve full escaped values separately from plain labels', () => {
  const row = {
    line: '<Line>',
    model: 'ECD16010094-ORV3-PSU-3KW-AutoLine & test',
  };
  const esc = (value) =>
    String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const html = productionIdentityMarkup(row, esc);
  assert.ok(html.includes('<span class="production-line">&lt;Line&gt;</span>'));
  assert.ok(html.includes('production-model-main">ECD16010094</span>'));
  assert.ok(html.includes('(ORV3-PSU-3KW-AutoLine &amp; test)</span>'));
  assert.ok(!html.includes('Model ·'));
  assert.ok(
    !productionIdentityMarkup({ line: 'A', model: 'NoHyphen' }, esc).includes(
      'production-model-suffix',
    ),
  );
  assert.equal(productionLabel(row), '<Line> · ECD16010094-ORV3-PSU-3KW-AutoLine & test');
  assert.ok(!html.includes('<Line>'));
});

function fixture() {
  return {
    plant: 'BP9',
    version: 1,
    lines: ['L'],
    models: ['A', 'B'],
    jobs: ['QA'],
    stations: ['Pack', 'Test'],
    personnel: [
      { id: 'a', name: 'Team A', job: 'QA', active: true },
      { id: 'b', name: 'Team B', job: 'QA', active: true },
    ],
    productionUnits: ['A', 'B'].map((model, index) => ({
      line: 'L',
      model,
      dailyTarget: 1000 * (index + 1),
      staffing: {
        day: [model.toLowerCase()],
        night: [],
        owners: [model.toLowerCase()],
      },
    })),
    rows: ['A', 'B'].flatMap((model, index) =>
      ['Pack', 'Test'].map((station, i) => ({
        id: index * 2 + i + 1,
        line: 'L',
        model,
        job: 'QA',
        station,
        active: true,
      })),
    ),
    schedules: {
      day: [{ id: 'd', start: '08:00', end: '09:00', kind: 'production' }],
      night: [{ id: 'n', start: '20:00', end: '21:00', kind: 'production' }],
    },
    monitoring: {
      outputSources: { L: 1 },
      groups: [{ id: 'all', name: 'All', lines: ['L'] }],
      rules: [],
    },
  };
}

test('model migration preserves preset zero/null, teams, old snapshots and is idempotent', () => {
  const cfg = {
    lines: ['L', 'N'],
    rows: [{ id: 1, line: 'L' }],
    lineTargets: { L: 0, N: null },
    lineStaffing: { L: { day: ['x'] } },
  };
  const oldSnapshot = structuredClone(cfg.rows[0]);
  assert.equal(upgradeProductionModels(cfg), true);
  assert.equal(modelOf(oldSnapshot), 'Default');
  assert.equal(cfg.productionUnits[0].dailyTarget, 0);
  assert.equal(cfg.productionUnits[1].dailyTarget, null);
  assert.deepEqual(cfg.productionUnits[0].staffing.day, ['x']);
  assert.equal(upgradeProductionModels(cfg), false);
  cfg.productionUnits[0].staffing.day.push('y');
  assert.deepEqual(cfg.lineStaffing.L.day, ['x']);
  assert.equal(productionKey({ line: 'L · A', model: 'B' }), JSON.stringify(['L · A', 'B']));
  assert.notEqual(
    productionKey({ line: 'L · A', model: 'B' }),
    productionKey({ line: 'L', model: 'A · B' }),
  );
});

test('catalog rename updates targets, teams and references; retirement is a single draft action', () => {
  const cfg = fixture(),
    history = structuredClone(cfg.rows);
  assert.equal(renameCatalogItem(cfg, 'models', 'A', 'Model A'), true);
  assert.equal(cfg.rows[0].model, 'Model A');
  assert.equal(cfg.productionUnits[0].dailyTarget, 1000);
  assert.deepEqual(cfg.productionUnits[0].staffing.day, ['a']);
  assert.equal(renameCatalogItem(cfg, 'models', 'Model A', 'b'), false);
  assert.deepEqual(catalogImpact(cfg, 'models', 'Model A'), {
    mappings: 2,
    people: 0,
    units: 1,
  });
  assert.equal(removeCatalogItem(cfg, 'models', 'Model A'), true);
  assert.equal(cfg.rows.filter((r) => r.active).length, 2);
  assert.deepEqual(cfg.models, ['B']);
  assert.deepEqual(
    history.map((r) => r.model),
    ['A', 'A', 'B', 'B'],
  );
  assert.equal(removeCatalogItem(cfg, 'jobs', 'QA'), true);
  assert.deepEqual(cfg.personnel, []);
  assert.ok(cfg.rows.every((r) => !r.active));
  assert.deepEqual(cfg.productionUnits[0].staffing.day, []);
  assert.equal(renameCatalogItem(cfg, 'lines', 'L', 'Renamed'), true);
  assert.deepEqual(cfg.monitoring.groups[0].lines, ['Renamed']);
  assert.equal(cfg.productionUnits[0].line, 'Renamed');
  assert.equal(removeCatalogItem(cfg, 'lines', 'Renamed'), true);
  assert.deepEqual(cfg.productionUnits, []);
});

test('monitor never aggregates recorded output across models', () => {
  const cfg = fixture(),
    defaults = buildProductionDefaults(cfg, 'day');
  const records = cfg.rows.map((row) => ({
    rowId: row.id,
    rowSnapshot: row,
    version: 1,
    slots: [
      {
        ...defaults[row.id].slots[0],
        actual: row.model === 'A' ? 12 : 23,
        lineShared: true,
      },
    ],
  }));
  cfg.monitoring.outputSources.L = 'all';
  const monitor = buildLineMonitor(cfg, records, '2026-11-06', 'day');
  assert.equal(monitor.length, 2);
  assert.deepEqual(
    monitor.map((m) => m.actual),
    [12, 23],
  );
  assert.deepEqual(
    monitor.map((m) => m.target),
    [500, 1000],
  );
});

test('output station settings belong to a model and follow catalog renames', () => {
  const cfg = fixture();
  cfg.monitoring.unitOutputSources = {
    [productionKey({ line: 'L', model: 'A' })]: 1,
    [productionKey({ line: 'L', model: 'B' })]: 4,
  };
  let result = buildLineMonitor(cfg, [], '2026-11-06', 'day');
  assert.deepEqual(
    result.map((value) => value.sourceRows),
    [[1], [4]],
  );
  renameCatalogItem(cfg, 'models', 'B', 'B renamed');
  assert.equal(cfg.monitoring.unitOutputSources[JSON.stringify(['L', 'B renamed'])], 4);
  result = buildLineMonitor(cfg, [], '2026-11-06', 'day');
  assert.equal(result.find((value) => value.model === 'B renamed').source, 4);
  removeCatalogItem(cfg, 'models', 'B renamed');
  assert.equal(Object.keys(cfg.monitoring.unitOutputSources).length, 1);
});

test('line/model settings preserve archived reports and historical identities', async (t) => {
  const folder = await mkdtemp(path.join(tmpdir(), 'bp9-models-'));
  const socket = createServer().listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const port = socket.address().port;
  await new Promise((resolve) => socket.close(resolve));
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: new URL('..', import.meta.url),
    env: {
      ...process.env,
      ...testAuthEnv,
      PORT: String(port),
      ...postgresTestEnv(path.join(folder, 'test.sqlite')),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const base = `http://127.0.0.1:${port}`,
    client = createTestClient(base);
  const put = (url, data) =>
    client(base + url, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  const date = '2026-11-06';
  const report = async () =>
    (await client(`${base}/api/records?date=${date}&shift=day`)).json();
  try {
    await waitForServer(child, async () => (await client(base + '/api/config')).ok);
    let cfg = await (await client(base + '/api/config')).json();
    // Use the existing server's numeric mapping IDs; helper fixtures start at 1.
    const ids = cfg.rows.slice(0, 4).map((row) => row.id);
    const modelIds = Object.fromEntries(ids.map((id, index) => [index + 1, id]));
    const f = fixture();
    // Stations come from the API; reuse the reported names instead of fixture ones.
    const apiNames = { Pack: cfg.stations[0], Test: cfg.stations[1] };
    for (const row of f.rows) row.station = apiNames[row.station];
    delete f.stations;
    cfg = {
      ...cfg,
      ...f,
      version: cfg.version,
      rows: cfg.rows.map((row) => ({ ...row, active: false })),
    };
    for (const row of f.rows)
      Object.assign(
        cfg.rows.find((r) => r.id === modelIds[row.id]),
        { ...row, id: modelIds[row.id] },
      );
    cfg.monitoring = {
      ...(await (await client(base + '/api/config')).json()).monitoring,
      ...f.monitoring,
    };
    let res = await put('/api/config', cfg);
    assert.equal(res.status, 200, await res.clone().text());
    cfg = await res.json();
    const db = new TestDatabase(path.join(folder, 'test.sqlite'));
    try {
      for (const row of cfg.rows.filter((row) => ids.includes(row.id))) {
        insertHistoricalReport(db, {
          row,
          date,
          slots: [
            {
              ...cfg.schedules.day[0],
              target: 100,
              actual: row.model === 'A' ? 30 : 12,
              issue: '',
            },
          ],
        });
      }
    } finally {
      db.close();
    }
    const snapshot = await report();
    await t.test('invalid model references and duplicate units are rejected', async () => {
      const invalid = structuredClone(cfg);
      invalid.productionUnits.push({ ...invalid.productionUnits[0] });
      assert.equal((await put('/api/config', invalid)).status, 400);
      invalid.productionUnits.pop();
      invalid.rows[0].model = 'Missing';
      assert.equal((await put('/api/config', invalid)).status, 400);
      invalid.rows[0].model = 'B';
      assert.equal((await put('/api/config', invalid)).status, 400);
      const orphan = structuredClone(cfg);
      orphan.personnel.push({
        id: 'obsolete',
        name: 'Removed job person',
        job: 'Removed job',
        active: false,
      });
      assert.equal(
        (await put('/api/config', orphan)).status,
        400,
        'Inactive entries cannot recreate a removed job',
      );
    });
    await t.test(
      'retiring a model saves without visiting mappings and keeps reports intact',
      async () => {
        removeCatalogItem(cfg, 'models', 'A');
        res = await put('/api/config', cfg);
        assert.equal(res.status, 200, await res.clone().text());
        cfg = await res.json();
        assert.deepEqual((await report()).records, snapshot.records);
        assert.ok(cfg.rows.filter((row) => row.model === 'A').every((row) => !row.active));
        const csv = await (
          await client(
            `${base}/api/export?date=${date}&shift=day&line=${encodeURIComponent(JSON.stringify(['L', 'A']))}`,
          )
        ).text();
        assert.ok(csv.includes('Model'));
        assert.ok(csv.includes(',"A"'));
      },
    );
    await t.test(
      'empty catalogs can be saved incrementally after dependent rows are archived',
      async () => {
        for (const name of ['lines', 'models', 'jobs', 'stations'])
          for (const value of [...cfg[name]]) removeCatalogItem(cfg, name, value);
        res = await put('/api/config', cfg);
        assert.equal(res.status, 200, await res.clone().text());
        assert.deepEqual((await res.json()).productionUnits, []);
        assert.deepEqual((await report()).records, snapshot.records);
      },
    );
  } finally {
    if (child.exitCode === null) {
      const exited = once(child, 'exit');
      child.kill();
      await exited;
    }
    const resolved = path.resolve(folder);
    assert.ok(
      resolved.startsWith(path.resolve(tmpdir()) + path.sep) &&
        path.basename(resolved).startsWith('bp9-models-'),
    );
    await rm(resolved, { recursive: true, force: true });
  }
});
