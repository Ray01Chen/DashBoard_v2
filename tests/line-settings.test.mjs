import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readSpreadsheet } from '../spreadsheet.mjs';
import { routingPairs, applyLineRouting } from '../mes-routing.mjs';
import { normalizeMesConfig, validMesConfig } from '../public/mes-config.js';
import {
  staffingFor,
  editableLineStaffing,
  lineStaffingProfiles,
} from '../public/production-models.js';
import {
  changeStaffAssignment,
  addStaffAssignments,
  lineStaffingMarkup,
} from '../public/workforce-settings.js';
import { validateProductionDefaults } from '../production-defaults.mjs';
import {
  renameCatalogItem,
  removeCatalogItem,
  moveCatalogItem,
  removePersonnel,
} from '../public/catalog-settings.js';

const esc = (value) =>
  String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
const icon = () => '';
const team = (people = []) => ({ day: [...people], night: [], owners: [] });
function fixture() {
  return {
    lines: ['A', 'B'],
    models: ['M1', 'M2'],
    jobs: ['QA'],
    stations: ['Pack'],
    rows: [],
    personnel: [
      { id: 'p1', name: '<Person>', job: 'QA', active: true },
      { id: 'p2', name: 'Person 2', job: 'QA', active: true },
    ],
    productionUnits: [
      { line: 'A', model: 'M1', staffing: team(['p1']) },
      { line: 'A', model: 'M2', staffing: team(['p1']) },
    ],
    mes: { factory: 'EXTERNAL', managedCatalogs: true },
    monitoring: { groups: [] },
  };
}

test('staffing lists lines without model data and edits one line without rewriting legacy profiles', () => {
  const draft = fixture();
  const legacy = structuredClone(draft.productionUnits);
  const html = lineStaffingMarkup({ draft, esc, icon, language: 'en', selectedLine: '' });
  assert.equal((html.match(/data-staffing-unit=/g) || []).length, 2);
  assert.ok(!html.includes('data-staffing-model-filter'));
  assert.ok(html.includes('value="B"'));
  assert.equal(addStaffAssignments(draft, { line: 'B' }, 'day', 'QA', ['p2']), true);
  assert.deepEqual(staffingFor(draft, { line: 'B', model: 'NEW' }).day, ['p2']);
  assert.deepEqual(draft.productionUnits, legacy);
  assert.equal(changeStaffAssignment(draft, { line: 'A' }, 'day', 'p2'), true);
  assert.deepEqual(staffingFor(draft, { line: 'A', model: 'M1' }).day, ['p1', 'p2']);
  assert.deepEqual(staffingFor(draft, { line: 'A', model: 'M2' }).day, ['p1', 'p2']);
  assert.deepEqual(staffingFor(draft, { line: 'A', model: 'FUTURE' }).day, ['p1', 'p2']);
  assert.deepEqual(draft.productionUnits, legacy);
});

test('conflicting legacy assignments require explicit selection and cannot be silently merged', () => {
  const draft = fixture();
  draft.productionUnits[1].staffing = team(['p2']);
  const before = structuredClone(draft);
  assert.equal(lineStaffingProfiles(draft, 'A').length, 2);
  assert.equal(editableLineStaffing(draft, 'A'), null);
  assert.equal(changeStaffAssignment(draft, { line: 'A' }, 'day', 'p2'), false);
  const html = lineStaffingMarkup({ draft, esc, icon, language: 'en', selectedLine: 'A' });
  assert.equal((html.match(/data-action="resolve-line-staffing"/g) || []).length, 2);
  assert.ok(!html.includes('data-staff-person'));
  assert.deepEqual(draft, before);
});

test('line assignments validate references and survive rename while removed people are unlinked', () => {
  const draft = fixture();
  draft.lineStaffingOverrides = { A: team(['p1']) };
  const fail = (_status, code) => {
    throw new Error(code);
  };
  for (const overrides of [{ FOREIGN: team() }, { A: team(['missing']) }, { A: { admin: [] } }])
    assert.throws(
      () =>
        validateProductionDefaults(
          { ...draft, lineStaffingOverrides: overrides },
          structuredClone(draft),
          draft,
          fail,
        ),
      /errStaffing/,
    );
  const next = structuredClone(draft);
  validateProductionDefaults(draft, next, draft, fail);
  assert.deepEqual(next.lineStaffingOverrides.A, team(['p1']));
  assert.equal(renameCatalogItem(next, 'lines', 'A', 'Renamed'), true);
  assert.ok(!Object.hasOwn(next.lineStaffingOverrides, 'A'));
  assert.deepEqual(staffingFor(next, { line: 'Renamed', model: 'NEW' }).day, ['p1']);
  removePersonnel(next, ['p1']);
  assert.deepEqual(next.lineStaffingOverrides.Renamed.day, []);
  removeCatalogItem(next, 'lines', 'Renamed');
  assert.deepEqual(Object.keys(next.lineStaffingOverrides), []);
});

const readPairs = () =>
  routingPairs(
    readSpreadsheet(
      'routing.csv',
      readFileSync(new URL('../data/mes-routing.csv', import.meta.url)).toString('base64'),
    ),
  );
test('portable routing matches all 339 workbook pairs and preserves exact names', () => {
  const pairs = readPairs();
  assert.equal(pairs.length, 339);
  assert.equal(new Set(pairs.map(JSON.stringify)).size, 339);
  assert.equal(new Set(pairs.map(([line]) => line)).size, 17);
  assert.equal(new Set(pairs.map(([, station]) => station)).size, 46);
  assert.ok(pairs.some(([line, station]) => line === 'CD3-01' && station === 'ATS3_CDBU'));
  const config = fixture();
  const before = structuredClone(config);
  assert.throws(() => applyLineRouting(config, pairs), /Unmapped lines/);
  const next = applyLineRouting(config, pairs, { createLines: true });
  for (const [name, station] of pairs) {
    const line = next.mes.lines.find((line) => line.mesName === name);
    assert.ok(line.groupsConfigured);
    assert.ok(line.groups.some((group) => group.mesName === station && group.active));
  }
  assert.ok(validMesConfig(normalizeMesConfig(next.mes, next)));
  assert.deepEqual(applyLineRouting(next, pairs), next);
  assert.deepEqual(config, before);
});

test('routing rejects duplicate pairs, missing headers, formulas and whitespace changes', () => {
  const rows = (values) => values.map((row) => row.map((value) => ({ value })));
  const header = ['LINE_NAME', 'MES_GROUP'];
  for (const values of [
    [header, ['A', 'Pack'], ['A', 'Pack']],
    [header, [' A', 'Pack']],
    [
      ['LINE', 'GROUP'],
      ['A', 'Pack'],
    ],
    [header, ['A', '']],
  ])
    assert.throws(() => routingPairs(rows(values)));
  const formula = rows([header, ['A', 'Pack']]);
  formula[1][1].formula = true;
  assert.throws(() => routingPairs(formula));
});

test('dragging a master data entry moves it in the site-wide catalog order', () => {
  const lines = ['CD1', 'CD2', 'CD3', 'CD4'];
  moveCatalogItem(lines, 'CD4', 'CD2');
  assert.deepEqual(lines, ['CD1', 'CD4', 'CD2', 'CD3']);
  moveCatalogItem(lines, 'CD1', 'CD3');
  assert.deepEqual(lines, ['CD4', 'CD2', 'CD3', 'CD1']);
  moveCatalogItem(lines, 'CD9', 'CD2');
  moveCatalogItem(lines, 'CD2', 'CD2');
  assert.deepEqual(lines, ['CD4', 'CD2', 'CD3', 'CD1']);
});
