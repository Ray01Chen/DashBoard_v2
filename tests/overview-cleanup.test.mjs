import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { setMonitorNumber, fitMonitorNumbers, cardUnitText } from '../public/monitor-ui.js';
import { translate } from '../public/i18n.js';
import { initializeDatabase, PostgresDatabase } from '../database.mjs';
import { TestDatabase, postgresTestEnv } from './test-database.mjs';
import {
  isTemporarySchema,
  dropTemporarySchemas,
  listTemporarySchemas,
} from '../scripts/temporary-schemas.mjs';

const root = new URL('../', import.meta.url);
const read = (file) => readFileSync(new URL(file, root), 'utf8');
const droppedTables = [
  'archived_app_settings',
  'archived_import_previews',
  'mes_line_orders',
  'mes_station_orders',
  'production_adjustments',
  'record_revisions',
];
// Dropped later by 013_lean_settings.sql.
const leanTables = ['mes_snapshot_history'];

test('overview numbers are always full plain numbers; only the font shrinks to fit', (t) => {
  // A fake node whose text width is proportional to characters × font size.
  const node = (available) => {
    const el = {
      style: { fontSize: '' },
      textContent: '',
      title: '',
      parentElement: { clientWidth: available },
      get clientWidth() {
        return available;
      },
      get scrollWidth() {
        return Math.ceil(this.textContent.length * 0.6 * parseFloat(this.style.fontSize || 22));
      },
    };
    return el;
  };
  const previous = {
    document: globalThis.document,
    getComputedStyle: globalThis.getComputedStyle,
  };
  globalThis.document = { body: { dataset: {} } };
  globalThis.getComputedStyle = (el) => ({
    fontSize: el.style?.fontSize || '22px',
    columnGap: '0px',
    minWidth: '0px',
  });
  t.after(() => Object.assign(globalThis, previous));
  const ctx = {
    language: 'en',
    number: (v) => (v == null ? '—' : new Intl.NumberFormat('en-US').format(v)),
  };
  const nodes = [node(200), node(60), node(60)];
  const values = [12345, 99999, 1234567.89];
  nodes.forEach((el, i) => setMonitorNumber(el, values[i], ctx));
  fitMonitorNumbers({ querySelectorAll: () => nodes });
  nodes.forEach((el, i) => {
    assert.equal(el.textContent, ctx.number(values[i]));
    assert.doesNotMatch(el.textContent, /[EKMB]/i);
  });
  assert.equal(nodes[0].style.fontSize, '', 'a value that fits keeps the normal size');
  assert.ok(parseFloat(nodes[1].style.fontSize) < 22, 'an overflowing value shrinks');
  assert.ok(nodes[1].scrollWidth <= nodes[1].clientWidth);
  const source = read('public/monitor-ui.js');
  assert.doesNotMatch(source, /notation:\s*'(?:scientific|compact|engineering)'/);
});

test('personnel row shows issue icons first, never clips them and spans the card width', () => {
  const css = read('public/design-system.css');
  const monitor = read('public/monitor-ui.js');
  assert.ok(
    monitor.indexOf('overview-issue-icons') < monitor.indexOf('overview-personnel-names'),
  );
  assert.match(
    css,
    /\.line-card-personnel > \.overview-issue-icons \{\s*flex: none;\s*order: -1;/,
  );
  assert.match(css, /\.line-card-personnel \{\s*display: flex;[^}]*overflow: hidden;/);
  assert.match(css, /'identity metrics expand' 'identity trend expand' 'reason reason expand'/);
});

test('unused tables are dropped by migration and never recreated by the base schema', (t) => {
  const migration = read('migrations/011_drop_unused_tables.sql');
  const schema = read('postgres-schema.sql');
  for (const table of droppedTables) {
    assert.match(migration, new RegExp(`DROP TABLE IF EXISTS ${table};`));
    assert.doesNotMatch(schema, new RegExp(`CREATE TABLE IF NOT EXISTS ${table}\\b`));
  }
  const key = 'overview-cleanup-' + randomUUID();
  postgresTestEnv(key);
  const db = new TestDatabase(key);
  t.after(() => db.close());
  initializeDatabase(db);
  for (const table of [...droppedTables, ...leanTables])
    assert.equal(
      db.prepare('SELECT to_regclass(?)::text AS name').get(table).name,
      null,
      table,
    );
  for (const table of ['mes_snapshots', 'mes_sync_attempts', 'mes_sync_jobs'])
    assert.equal(db.prepare('SELECT to_regclass(?)::text AS name').get(table).name, table);
});

test('temporary schema cleanup only drops generated throwaway schemas', (t) => {
  for (const name of ['temp', 'public', 'bp_shots_x', 'bp_test_' + 'a'.repeat(23), 'other'])
    assert.equal(isTemporarySchema(name), false, name);
  assert.equal(isTemporarySchema('bp_shots_' + 'a'.repeat(32)), true);
  assert.equal(isTemporarySchema('bp_browser_station_' + 'b'.repeat(32)), true);
  assert.equal(isTemporarySchema('bp_browser_station_' + 'b'.repeat(32), 'bp_browser_'), false);
  const db = new PostgresDatabase();
  t.after(() => db.close());
  const leftover = 'bp_shots_' + randomUUID().replaceAll('-', '');
  db.exec(`CREATE SCHEMA ${leftover}`);
  assert.ok(listTemporarySchemas(db, 'bp_shots_').includes(leftover));
  assert.ok(dropTemporarySchemas(db, 'bp_shots_').includes(leftover));
  assert.equal(listTemporarySchemas(db, 'bp_shots_').includes(leftover), false);
  assert.ok(
    db.prepare("SELECT 1 AS ok FROM pg_namespace WHERE nspname='temp'").get(),
    'the application schema is never touched',
  );
  for (const [file, prefix] of [['scripts/group-record-browser.mjs', 'bp_browser_']]) {
    const text = read(file);
    assert.ok(text.includes(`dropTemporarySchemas(sweeper, '${prefix}')`), file);
    assert.match(text, /finally \{[\s\S]*DROP SCHEMA IF EXISTS/, file);
  }
});

test('cards show source and unit on separate lines; trends plot quantities in both modes', () => {
  const zh = (key, vars) => translate('zh', key, vars);
  assert.equal(zh('sourceLabel', { name: 'Pack' }), '來源：Pack');
  assert.equal(cardUnitText(zh, false), '單位：個');
  assert.equal(cardUnitText(zh, true), '單位：USD');
  assert.equal(cardUnitText(zh, true, true), '單位：USD · ' + zh('priceMissing'));
  for (const language of ['en', 'th'])
    assert.notEqual(translate(language, 'unitPieces'), 'unitPieces', language);
  const monitor = read('public/monitor-ui.js');
  assert.match(
    monitor,
    /class="line-source"[^`]*<\/span><span class="line-unit" data-line-unit/,
  );
  const dashboard = read('public/dashboard.js');
  assert.match(dashboard, /const quantityTrend = \{ \.\.\.ctx, priceMode: false \};/);
  assert.match(
    dashboard,
    /for \(const \[index, line\] of cardLines\.entries\(\)\) \{\s*const plot/,
  );
  assert.match(
    dashboard,
    /aggregateMonitorSeries\(lines, production\), \{ \.\.\.ctx, priceMode: false \}/,
  );
  const css = read('public/design-system.css');
  assert.match(css, /\.overview-personnel-names \{[^}]*overflow-x: auto;/);
});
