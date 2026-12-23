import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeMesConfig,
  validMesConfig,
  keywordGroups,
  applySourceKeywords,
  sourceKeywordsDue,
  productionDay,
  apiStations,
} from '../public/mes-config.js';
import {
  lineConfigurationMarkup,
  lineTargetPreview,
  lineTargetState,
  setLineOutputStations,
  outputSourceState,
  projectLineStations,
  lineConfigurationMessages,
} from '../public/line-configuration.js';
import { modelDailyTarget, lineDailyTarget } from '../public/production-targets.js';
import { outputSourceFor } from '../public/production-models.js';
import { deriveMesCatalog, pruneLineChoices } from '../mes-catalog.mjs';
import { schedulePreview } from '../public/schedule-preview.js';
import { resolvePage } from '../public/pages.js';
import { configurationSavePayload } from '../public/catalog-settings.js';
import {
  stationListMarkup,
  sourceKeywordsMarkup,
  addSourceKeyword,
  removeSourceKeyword,
  sourceKeywordMessages,
} from '../public/source-keywords.js';

const esc = (value) =>
  String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
const icon = () => '';

// Stations come only from the API (GROUP_NAME): tests add discovered groups directly.
function addStation(config, line, name, id) {
  const mes = normalizeMesConfig(config.mes, config);
  const target = mes.lines.find((item) => item.name === line);
  target.groups.push({
    id,
    name,
    mesName: name,
    active: true,
    enabled: true,
    hasOutput: true,
    discovered: true,
  });
  target.groupsConfigured = true;
  config.mes = mes;
}

function fixture() {
  const config = {
    plant: 'SITE',
    lines: ['A', 'B'],
    models: ['API-1', 'API-2'],
    jobs: ['QA', 'Pack'],
    stations: ['Test', 'Pack'],
    schedules: {
      day: [{ id: 'd', kind: 'production', start: '08:00', end: '09:00' }],
      night: [{ id: 'n', kind: 'production', start: '20:00', end: '21:00' }],
    },
    personnel: [
      { id: 'qa', name: 'QA <Person>', job: 'QA', active: true },
      { id: 'pack', name: 'Pack Person', job: 'Pack', active: true },
    ],
    lineStaffingOverrides: { A: { day: ['qa', 'pack'], night: ['qa'], owners: ['pack'] } },
    productionUnits: ['API-1', 'API-2'].map((model, i) => ({
      line: 'A',
      model,
      dailyTarget: 100 + i,
      staffing: {},
    })),
    rows: ['API-1', 'API-2'].flatMap((model, i) =>
      ['Test', 'Pack'].map((station, j) => ({
        id: i * 2 + j + 1,
        line: 'A',
        model,
        station,
        job: 'QA',
        active: true,
        hasOutput: true,
      })),
    ),
    monitoring: { groups: [], unitOutputSources: {} },
  };
  config.mes = normalizeMesConfig({ enabled: true }, config);
  return config;
}

test('save payload omits removed and unfinished editor rows without changing the draft', () => {
  const draft = fixture();
  draft.rows.push({ id: 999, deleted: true, active: false });
  draft.pendingLineStations = { B: [{ id: 'pending', station: '', job: null }] };
  const before = structuredClone(draft);
  const payload = configurationSavePayload(draft);
  assert.deepEqual(
    payload.rows.map((row) => row.id),
    [1, 2, 3, 4],
  );
  assert.equal(Object.hasOwn(payload, 'pendingLineStations'), false);
  assert.deepEqual(draft, before);
});

test('line configuration shows line, target, output stations, people and a read-only station list', () => {
  const draft = fixture();
  addStation(draft, 'A', 'Zeta <station>', 'zeta');
  for (const language of ['en', 'zh', 'th']) {
    const text = lineConfigurationMessages[language];
    assert.deepEqual(
      Object.keys(text).sort(),
      Object.keys(lineConfigurationMessages.en).sort(),
    );
    const html = lineConfigurationMarkup({
      draft,
      esc,
      language,
      selectedLine: 'A',
      draftDirty: true,
    });
    assert.ok(html.includes('data-draft="true"'));
    for (const attr of [
      'mapping-line-filter',
      'line-daily-target',
      'line-output-ids',
      'line-output-summary',
      'line-output-state',
      'line-target-preview',
    ])
      assert.ok(html.includes('data-' + attr), attr);
    // No ordering, job assignment or station editing is left.
    for (const old of [
      '<table',
      'line-station-drag',
      'line-station-position',
      'line-station-jobs',
      'line-station-up',
      'sort-line-stations',
      'line-jobs-all',
    ])
      assert.ok(!html.includes(old), old);
    for (const key of ['stationsHint', 'target', 'people', 'stations'])
      assert.ok(html.includes(esc(text[key])), key);
    assert.ok(html.includes('QA &lt;Person&gt;'));
    assert.ok(html.includes('data-action="configuration-people"'));
    // Stations are listed by name, once each.
    const list = html.slice(html.indexOf('line-group-list'));
    assert.ok(list.indexOf('Pack') < list.indexOf('Test'));
    assert.ok(list.indexOf('Test') < list.indexOf('Zeta &lt;station&gt;'));
  }
  const empty = lineConfigurationMarkup({ draft, esc, language: 'en', selectedLine: 'B' });
  assert.ok(empty.includes(esc(lineConfigurationMessages.en.empty)));
});

test('line output stations are a multi-select summed per line; none selected is unconfigured', () => {
  const draft = fixture();
  const original = structuredClone(draft);
  const [first, second] = draft.mes.lines[0].groups;
  const otherLine = structuredClone(draft.mes.lines[1]);
  assert.equal(setLineOutputStations(draft, 'B', [first.id]), false);
  assert.equal(setLineOutputStations(draft, 'A', ['missing']), false);
  assert.equal(setLineOutputStations(draft, 'A', first.id), false);
  assert.deepEqual(draft, original);
  // Stored in station order, not click order, without duplicates.
  assert.equal(setLineOutputStations(draft, 'A', [second.id, first.id, second.id]), true);
  assert.deepEqual(draft.mes.lines[0].outputGroupIds, [first.id, second.id]);
  assert.equal(Object.hasOwn(draft.mes.lines[0], 'outputGroupId'), false);
  assert.deepEqual(draft.mes.lines[1], otherLine);
  const html = lineConfigurationMarkup({ draft, esc, language: 'zh', selectedLine: 'A' });
  assert.equal((html.match(/data-line-output-ids value="[^"]+" checked/g) || []).length, 2);
  assert.ok(html.includes('<span data-line-output-summary>2 個站點</span>'));
  assert.ok(html.includes(lineConfigurationMessages.zh.outputManual));
  assert.equal((html.match(/line-group-badge output/g) || []).length, 2);
  for (const unit of draft.productionUnits) {
    const source = draft.rows.find((row) => row.id === outputSourceFor(draft, unit));
    assert.equal(source.station, first.name);
    assert.equal(source.model, unit.model);
  }
  assert.equal(setLineOutputStations(draft, 'A', []), true);
  assert.deepEqual(draft.mes.lines[0].outputGroupIds, []);
  assert.ok(draft.productionUnits.every((unit) => outputSourceFor(draft, unit) === null));
  assert.ok(
    lineConfigurationMarkup({ draft, esc, language: 'en', selectedLine: 'A' }).includes(
      `<span data-line-output-summary>${lineConfigurationMessages.en.outputUnconfigured}</span>`,
    ),
  );
  draft.mes.lines[0].groups[0].hasOutput = false;
  assert.equal(setLineOutputStations(draft, 'A', [first.id]), false);
});

test('a manual output choice replaces a keyword default', () => {
  const draft = fixture();
  const [first, second] = draft.mes.lines[0].groups;
  Object.assign(draft.mes.lines[0], { outputGroupIds: [first.id], outputPreset: ['tes'] });
  assert.equal(outputSourceState(draft.mes.lines[0], 'zh'), '已預設：tes');
  assert.equal(outputSourceState(draft.mes.lines[1], 'en'), 'Not configured');
  assert.equal(setLineOutputStations(draft, 'A', [second.id]), true);
  assert.equal(Object.hasOwn(draft.mes.lines[0], 'outputPreset'), false);
  assert.equal(outputSourceState(draft.mes.lines[0], 'en'), 'Set manually');
});

test('a legacy single output station reads as a one-item list', () => {
  const config = fixture();
  const group = config.mes.lines[0].groups[1];
  config.mes.lines[0].outputGroupId = group.id;
  const normalized = normalizeMesConfig(config.mes, config);
  assert.deepEqual(normalized.lines[0].outputGroupIds, [group.id]);
  assert.equal(Object.hasOwn(normalized.lines[0], 'outputGroupId'), false);
  config.mes.lines[0].outputGroupId = null;
  assert.deepEqual(normalizeMesConfig(config.mes, config).lines[0].outputGroupIds, []);
});

test('normalizing drops retired per-station jobs', () => {
  const config = fixture();
  Object.assign(config.mes.lines[0].groups[0], { job: 'QA', jobs: ['QA', 'Pack'] });
  const group = normalizeMesConfig(config.mes, config).lines[0].groups[0];
  assert.equal(Object.hasOwn(group, 'job'), false);
  assert.equal(Object.hasOwn(group, 'jobs'), false);
});

test('people and owners are read-only projections of the selected line assignments', () => {
  const draft = fixture();
  addStation(draft, 'B', 'Test', 'line-b-test');
  const before = structuredClone(draft);
  const lineA = lineConfigurationMarkup({ draft, esc, language: 'en', selectedLine: 'A' });
  const lineB = lineConfigurationMarkup({ draft, esc, language: 'en', selectedLine: 'B' });
  assert.ok(lineA.includes('QA &lt;Person&gt;'));
  assert.ok(lineA.includes('Pack Person'));
  assert.ok(!lineB.includes('QA &lt;Person&gt;'));
  assert.ok(!lineB.includes('Pack Person'));
  for (const html of [lineA, lineB]) {
    assert.ok(!html.includes('data-staff-person'));
    assert.ok(html.includes('data-action="configuration-people"'));
  }
  assert.deepEqual(draft, before);
  draft.lineStaffingOverrides.A = { day: [], night: [], owners: [] };
  const cleared = lineConfigurationMarkup({ draft, esc, language: 'en', selectedLine: 'A' });
  assert.ok(!cleared.includes('QA &lt;Person&gt;'));
  assert.ok(cleared.includes(lineConfigurationMessages.en.unassigned));
});

test('projecting stations creates rows only for API models and never reallocates IDs', () => {
  const draft = fixture();
  addStation(draft, 'A', 'New <station>', 'station-new');
  addStation(draft, 'B', 'Only B', 'station-b');
  let id = 50;
  projectLineStations(draft, () => id++);
  assert.equal(draft.rows.filter((row) => row.station === 'New <station>').length, 2);
  assert.ok(!draft.rows.some((row) => row.line === 'B'), 'No API model: no row on line B');
  const ids = draft.rows.map((row) => row.id);
  projectLineStations(draft, () => {
    throw new Error('Repeated projection must not allocate IDs');
  });
  assert.deepEqual(
    draft.rows.map((row) => row.id),
    ids,
  );
});

test('manual line targets apply independently to each model without changing legacy values', () => {
  const config = fixture();
  assert.equal(lineTargetState(config, 'A').mixed, true);
  assert.deepEqual(lineTargetState(config, 'A').values, [100, 101]);
  config.lineTargetOverrides = { A: 0 };
  assert.equal(lineDailyTarget(config, 'A', 'API-1'), 0);
  assert.equal(modelDailyTarget(config, 'A', 'API-1'), 0);
  assert.equal(modelDailyTarget(config, 'A', 'API-2'), 0);
  assert.deepEqual(
    config.productionUnits.map((unit) => unit.dailyTarget),
    [100, 101],
  );
  config.productionUnits.pop();
  assert.equal(modelDailyTarget(config, 'A', 'API-1'), 0);
  config.lineTargetOverrides.A = null;
  assert.equal(lineTargetState(config, 'A').value, null);
});

test('schedule preview and former target route use lines without exposing model options', () => {
  const config = fixture();
  const html = schedulePreview(config, config.schedules, '', { esc, t: (key) => key });
  assert.ok(!html.includes('API-1'));
  assert.deepEqual(resolvePage('/settings/daily-targets'), {
    view: 'settings',
    tab: 'workforce',
  });
});

test('line target preview retains whole-day and shift UPH and productive hours', () => {
  const config = fixture();
  config.lineTargetOverrides = { A: 400 };
  const html = lineTargetPreview(config, 'A', 'en', esc);
  assert.ok(html.includes('Whole day'));
  assert.equal((html.match(/Planned UPH/g) || []).length, 3);
  assert.equal((html.match(/Productive hours/g) || []).length, 3);
  assert.ok(html.includes('<output>400</output>'));
  assert.ok(html.includes('<output>200</output>'));
});

test('API refresh preserves displayed station aliases, external routes and existing row IDs', () => {
  const config = fixture();
  const line = config.mes.lines[0];
  line.groupsConfigured = true;
  line.groups[0].mesName = 'EXTERNAL-TEST';
  const sources = [
    {
      kind: 'station',
      payload: { request: { factory: config.mes.factory, lineId: line.id } },
      normalized: { models: config.productionUnits.map((unit) => unit.model) },
    },
  ];
  const next = deriveMesCatalog(config, sources, () => {
    throw new Error('Existing aliased station identities must not be recreated');
  });
  assert.equal(next.rows.length, config.rows.length);
  for (const row of config.rows)
    assert.ok(next.rows.some((item) => item.id === row.id && item.station === row.station));
  assert.equal(next.mes.lines[0].groups[0].mesName, 'EXTERNAL-TEST');
  assert.ok(!next.rows.some((row) => row.deleted), 'Removed mappings are dropped');
});

test('keywords match GROUP_NAME partially, ignoring case, width and separators', () => {
  const groups = ['PACKING CDBU', 'ICT_CDBU', 'FVI CDBU', 'AOI-SOLDER'].map((name) => ({
    id: name,
    name,
    mesName: name,
  }));
  const match = (keywords) => keywordGroups(groups, keywords).groups.map((group) => group.id);
  assert.deepEqual(match(['pack']), ['PACKING CDBU']);
  assert.deepEqual(match(['ict cdbu']), ['ICT_CDBU']);
  assert.deepEqual(match(['ＡＯＩsolder']), ['AOI-SOLDER']);
  assert.deepEqual(match(['nothing']), []);
  // Not a scattered-letter match: "pc" is not in "PACKING".
  assert.deepEqual(match(['pcd']), []);
  assert.deepEqual(keywordGroups(groups, ['pack', 'zzz', 'fvi']).keywords, ['pack', 'fvi']);
});

test('keyword defaults: unconfigured lines get matches, configured lines stay, detail follows keywords', () => {
  const config = fixture();
  addStation(config, 'B', 'PACKING B', 'pack-b');
  addStation(config, 'B', 'ICT B', 'ict-b');
  const mes = normalizeMesConfig(config.mes, config);
  const [lineA, lineB] = mes.lines;
  lineA.outputGroupIds = [lineA.groups[0].id];
  mes.sourceKeywords = { output: ['pack'], detail: ['ict', 'test'] };
  const at = new Date('2026-12-22T01:30:00Z'); // 08:30 Thai
  assert.equal(sourceKeywordsDue(mes, at), true);
  applySourceKeywords(mes, at);
  // Line A was configured manually: its output is unchanged.
  assert.deepEqual(lineA.outputGroupIds, [lineA.groups[0].id]);
  assert.equal(Object.hasOwn(lineA, 'outputPreset'), false);
  // Line B had no output: the matched station becomes its default.
  assert.deepEqual(lineB.outputGroupIds, ['pack-b']);
  assert.deepEqual(lineB.outputPreset, ['pack']);
  assert.deepEqual(lineA.detailGroupIds, [lineA.groups.find((g) => g.name === 'Test').id]);
  assert.deepEqual(lineA.detailPreset, ['test']);
  assert.deepEqual(lineB.detailGroupIds, ['ict-b']);
  assert.equal(validMesConfig(mes), true);
  // Applied once per production day, and again after the keywords change.
  assert.equal(sourceKeywordsDue(mes, new Date('2026-12-22T23:59:00Z')), false);
  assert.equal(sourceKeywordsDue(mes, new Date('2026-12-23T01:00:00Z')), true);
  // A station reported later the same day is matched without waiting for tomorrow.
  lineB.groups.push({ ...lineB.groups[0], id: 'test-b', name: 'TEST B', mesName: 'TEST B' });
  assert.equal(sourceKeywordsDue(mes, at), true);
  applySourceKeywords(mes, at);
  assert.deepEqual(lineB.detailGroupIds, ['ict-b', 'test-b']);
  mes.sourceKeywords.detail = [];
  assert.equal(sourceKeywordsDue(mes, at), true);
  applySourceKeywords(mes, at);
  assert.equal(Object.hasOwn(lineA, 'detailGroupIds'), false);
  assert.deepEqual(lineB.outputGroupIds, ['pack-b'], 'An earlier default stays configured');
  // Nothing to apply: no keywords and no detail defaults left.
  mes.sourceKeywords.output = [];
  assert.equal(sourceKeywordsDue(mes, new Date('2026-12-30T02:00:00Z')), false);
  mes.enabled = false;
  mes.sourceKeywords.output = ['pack'];
  assert.equal(sourceKeywordsDue(mes, new Date('2026-12-30T02:00:00Z')), false);
});

test('the production day starts at 08:00 Thai time', () => {
  assert.equal(productionDay(new Date('2026-12-22T00:59:59Z')), '2026-12-21');
  assert.equal(productionDay(new Date('2026-12-22T01:00:00Z')), '2026-12-22');
});

test('pruning stations also prunes output and detail choices', () => {
  const line = {
    groups: [{ id: 'a' }],
    outputGroupIds: ['b'],
    outputPreset: ['x'],
    detailGroupIds: ['a', 'b'],
    detailPreset: ['y'],
  };
  pruneLineChoices(line);
  assert.deepEqual(line.outputGroupIds, []);
  assert.equal(Object.hasOwn(line, 'outputPreset'), false);
  assert.deepEqual(line.detailGroupIds, ['a']);
  line.groups = [];
  pruneLineChoices(line);
  assert.equal(Object.hasOwn(line, 'detailGroupIds'), false);
  assert.equal(Object.hasOwn(line, 'detailPreset'), false);
});

test('invalid keyword lists are rejected', () => {
  const config = fixture();
  const mes = normalizeMesConfig(config.mes, config);
  for (const output of [['PACK', 'pack'], [''], ['x'.repeat(61)], [1]]) {
    mes.sourceKeywords = { output, detail: [] };
    assert.equal(validMesConfig(mes), false, JSON.stringify(output));
  }
});

test('master data lists every API station once, sortable, with keyword lists to add to', () => {
  const config = fixture();
  addStation(config, 'B', 'Test', 'b-test');
  addStation(config, 'B', 'Alpha', 'b-alpha');
  assert.deepEqual(apiStations(config), ['Test', 'Pack', 'Alpha']);
  for (const language of ['en', 'zh', 'th']) {
    assert.deepEqual(
      Object.keys(sourceKeywordMessages[language]).sort(),
      Object.keys(sourceKeywordMessages.en).sort(),
    );
    const asc = stationListMarkup(config, { language, esc });
    assert.ok(asc.indexOf('Alpha') < asc.indexOf('Pack'));
    assert.ok(asc.indexOf('Pack') < asc.indexOf('Test'));
    assert.equal((asc.match(/<li>/g) || []).length, 3);
    assert.ok(!asc.includes('<input'), 'Stations are read-only');
    const desc = stationListMarkup(config, { language, esc, order: 'desc' });
    assert.ok(desc.indexOf('Test') < desc.indexOf('Alpha'));
  }
  assert.equal(addSourceKeyword(config, 'output', '  pack '), null);
  assert.equal(addSourceKeyword(config, 'output', 'PACK'), 'duplicate');
  assert.equal(addSourceKeyword(config, 'output', ' '), 'empty');
  assert.equal(addSourceKeyword(config, 'detail', 'Test'), null);
  assert.deepEqual(config.mes.sourceKeywords, { output: ['pack'], detail: ['Test'] });
  const html = sourceKeywordsMarkup(config, 'detail', { language: 'en', esc, icon });
  assert.ok(html.includes('id="new-keyword-detail"'));
  assert.ok(html.includes('Matches 2 lines'));
  assert.ok(html.indexOf('new-keyword-detail') < html.indexOf('source-keyword-name'));
  assert.equal(removeSourceKeyword(config, 'detail', 0), true);
  assert.equal(removeSourceKeyword(config, 'detail', 0), false);
  assert.ok(
    sourceKeywordsMarkup(config, 'detail', { language: 'zh', esc, icon }).includes(
      sourceKeywordMessages.zh.empty,
    ),
  );
});
