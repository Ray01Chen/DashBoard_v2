import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { initializeLegacyAccounts } from '../site-migration.mjs';
import {
  outputShares,
  sum,
  trendSvg,
  hourlyLabelLayout,
  aggregateMonitorSeries,
  priceOverview,
} from '../public/dashboard.js';
import { locales, translate } from '../public/i18n.js';
import {
  linesForGroup,
  currentScheduleInterval,
  monitoringPeriodState,
  defaultMonitoring,
  migrateRuleControls,
} from '../public/monitor.js';

test('overview values multiply each model separately and never total an unpriced quantity', () => {
  const series = [{ id: 'slot', target: 10, actual: 10 }];
  const lines = [
    { line: 'A', model: 'One', currentTarget: 10, currentActual: 10, currentGap: 0, series },
    { line: 'A', model: 'Two', currentTarget: 5, currentActual: 7, currentGap: 2, series: [] },
  ];
  const keys = ['currentTarget', 'currentActual', 'currentGap'];
  assert.deepEqual(priceOverview(lines, keys, { One: 125, Two: 200 }).totals, {
    currentTarget: 2250n,
    currentActual: 2650n,
    currentGap: 400n,
  });
  const partial = priceOverview(lines, keys, { Two: 0 });
  assert.equal(partial.notice, 'pricePartial');
  assert.equal(partial.lines[1].currentActual, 0n);
  assert.deepEqual(partial.totals, {
    currentTarget: null,
    currentActual: null,
    currentGap: null,
  });
  assert.equal(aggregateMonitorSeries(partial.lines, [])[0].actual, null);
  assert.equal(priceOverview(lines, keys, {}).notice, 'priceMissing');
  assert.equal(
    priceOverview([{ ...lines[0], currentActual: 99999999 }], keys, { One: 99999999999 }).totals
      .currentActual,
    9999999899900000001n,
  );
  for (const language of locales)
    for (const key of [
      'overviewMeasure',
      'overviewQuantity',
      'overviewPrice',
      'pricing',
      'pricingDesc',
      'modelPriceUsd',
      'pricePartial',
      'priceMissing',
      'priceEmpty',
      'errModelPrice',
      'modelPriceModel',
      'modelPriceCustom',
      'modelPriceDeleteConfirm',
      'modelPriceOverwrite',
      'role_site_user',
      'permission_pricing_manage',
    ])
      assert.notEqual(translate(language, key), key);
});

test('monitoring labels distinguish history, future shifts, breaks and active overnight work', () => {
  const c = {
    schedules: {
      night: [
        { start: '23:00', end: '00:00', kind: 'production' },
        { start: '00:00', end: '00:10', kind: 'break' },
        { start: '00:10', end: '01:00', kind: 'production' },
      ],
    },
  };
  const state = (date, time) =>
    monitoringPeriodState(c, date, 'night', Date.parse(time + '+07:00'));
  assert.equal(state('2026-11-03', '2026-11-04T18:00:00'), 'historicalShift');
  assert.equal(state('2026-11-05', '2026-11-04T18:00:00'), 'futureShift');
  assert.equal(state('2026-11-04', '2026-11-04T18:00:00'), 'futureShift');
  assert.equal(state('2026-11-04', '2026-11-05T00:05:00'), 'breakMonitoring');
  assert.equal(state('2026-11-04', '2026-11-05T00:15:00'), 'activeMonitoring');
});
test('hour labels use short times and rotation instead of skipping intervals', () => {
  assert.deepEqual(hourlyLabelLayout(326, 12), {
    compact: true,
    angle: -55,
    bottom: 76,
    height: 258,
  });
  assert.equal(hourlyLabelLayout(1061, 12).compact, true);
  assert.equal(hourlyLabelLayout(1200, 5).compact, false);
  assert.equal(hourlyLabelLayout(700, 1).angle, 0);
});

test('legacy alert type switches migrate to individual enabled checkboxes once', () => {
  const monitoring = defaultMonitoring({ lines: [], rows: [] });
  delete monitoring.ruleControlsVersion;
  monitoring.alertMode = 'idle';
  assert.equal(migrateRuleControls(monitoring), true);
  assert.equal(monitoring.alertMode, 'all');
  assert.ok(monitoring.rules.filter((r) => r.type === 'gap').every((r) => !r.enabled));
  assert.ok(monitoring.rules.filter((r) => r.type === 'idle').every((r) => r.enabled));
  monitoring.rules[0].enabled = true;
  assert.equal(migrateRuleControls(monitoring), false);
  assert.equal(monitoring.rules[0].enabled, true);
});

test('group filters include all, selected groups and empty groups without dropping ungrouped lines', () => {
  const config = {
    lines: ['A', 'B', 'C'],
    monitoring: {
      groups: [
        { id: 'g', lines: ['A', 'B'] },
        { id: 'empty', lines: [] },
      ],
    },
  };
  assert.deepEqual(linesForGroup(config, ''), ['A', 'B', 'C']);
  assert.deepEqual(linesForGroup(config, 'g', ['Historical']), ['A', 'B']);
  assert.deepEqual(linesForGroup(config, '', ['Historical']), ['A', 'B', 'C', 'Historical']);
  assert.deepEqual(linesForGroup(config, 'empty'), []);
});

test('current interval handles breaks, boundaries, cross-midnight shifts and historical reports', () => {
  const config = {
    schedules: {
      night: [
        { id: 'n1', start: '23:00', end: '00:00', kind: 'production' },
        { id: 'b1', start: '00:00', end: '00:10', kind: 'break' },
        { id: 'n2', start: '00:10', end: '01:00', kind: 'production' },
      ],
    },
  };
  const current = (time) =>
    currentScheduleInterval(config, '2026-11-04', 'night', Date.parse(time + '+07:00'));
  assert.equal(current('2026-11-04T23:59:59').id, 'n1');
  assert.equal(current('2026-11-05T00:00:00').kind, 'break');
  assert.equal(current('2026-11-05T00:10:00').id, 'n2');
  assert.equal(current('2026-11-05T01:00:00'), null);
  assert.equal(current('2026-11-06T00:15:00'), null);
});

test('compact hourly trends omit axes and expose every interval including blanks to hover', () => {
  const ctx = {
    t: (key, p) => translate('en', key, p),
    esc: (v) =>
      String(v).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;'),
    number: (v) => (v == null ? '—' : String(v)),
  };
  const values = [
    { slot: { start: '08:00', end: '09:00' }, target: 100, actual: 90 },
    { slot: { start: '09:00', end: '10:00' }, target: 100, actual: null },
  ];
  const small = trendSvg(values, ctx, true);
  assert.doesNotMatch(small, /<text|chart-grid/);
  assert.equal([...small.matchAll(/data-trend-tip=/g)].length, 2);
  assert.match(small, /08:00 - 09:00\nTarget: 100\nActual: 90\nBelow target/);
  assert.match(
    small,
    /09:00 - 10:00\nTarget: 100\nActual: 0\nNo data received \(counted as 0\)/,
  );
  assert.match(small, /data-point-state="missing"/);
  assert.match(small, /class="trend-actual"[^>]*d="M[^L]+L[^L]+"/);
  assert.equal(values[1].actual, null, 'Presentation zeros never change source evidence');
  assert.match(small, /point-below/);
  const detailed = trendSvg(values, ctx);
  assert.match(detailed, /<text/);
  assert.match(detailed, /chart-grid/);
  assert.doesNotMatch(
    trendSvg(
      [{ slot: { start: '<unsafe>', end: '10:00' }, target: null, actual: null }],
      ctx,
      true,
    ),
    /<unsafe>/,
  );
});

test('overview trends never plot or label future actuals, including pre-entered quantities', () => {
  const ctx = {
    t: (key) => key,
    esc: String,
    number: String,
    now: 100,
  };
  const values = [
    { slot: { start: '08:00', end: '09:00', startAt: 0 }, target: 100, actual: 20 },
    { slot: { start: '09:00', end: '10:00', startAt: 100 }, target: 100, actual: 0 },
    { slot: { start: '10:00', end: '11:00', startAt: 200 }, target: 100, actual: 9999 },
  ];
  for (const mini of [true, false]) {
    const svg = trendSvg(values, ctx, mini);
    assert.equal((svg.match(/data-trend-tip=/g) || []).length, 2);
    assert.equal((svg.match(/class="trend-point /g) || []).length, 2);
    assert.match(svg, /class="trend-actual"[^>]*d="M[^L]+L[^L]+"/);
    assert.match(svg, /class="trend-target"[^>]*d="M[^L]+L[^L]+L[^L]+"/);
    assert.ok(!svg.includes('9999'));
  }
  assert.equal(values[2].actual, 9999, 'Chart display does not change saved quantities');
});

test('overview series connect past missing, reported zero and current output across midnight in every size', () => {
  const base = Date.parse('2026-12-03T23:00:00+07:00');
  const values = [12, null, 0, 3, 999].map((actual, index) => ({
    slot: {
      startAt: base + index * 3600000,
      start: ['23:00', '00:00', '01:00', '02:00', '03:00'][index],
      end: '',
    },
    actual,
    target: 20,
  }));
  const before = structuredClone(values);
  for (const language of ['zh', 'en', 'th']) {
    for (const mini of [true, false]) {
      for (const width of [280, 700, 1920]) {
        const svg = trendSvg(
          values,
          {
            t: (key) => translate(language, key),
            esc: String,
            number: String,
            now: base + 3.5 * 3600000,
            trendSize: { width, height: mini ? 82 : 230 },
          },
          mini,
        );
        const actual = svg.match(/class="trend-actual"[^>]*d="([^"]*)"/)[1];
        const target = svg.match(/class="trend-target"[^>]*d="([^"]*)"/)[1];
        assert.equal((actual.match(/M/g) || []).length, 1);
        assert.equal((actual.match(/L/g) || []).length, 3);
        assert.equal((target.match(/L/g) || []).length, 4);
        assert.equal((svg.match(/data-point-state=/g) || []).length, 4);
        assert.match(svg, /point-missing/);
        assert.match(svg, /point-zero/);
        assert.ok(svg.includes(translate(language, 'trendMissing')));
        assert.ok(svg.includes(translate(language, 'trendZero')));
        assert.ok(!svg.includes('999'));
      }
    }
  }
  assert.deepEqual(values, before);
});

test('fullscreen trends use their container geometry and retain readable interval labels', () => {
  const ctx = { t: (key) => key, esc: String, number: (value) => String(value ?? '—') };
  const values = Array.from({ length: 12 }, (_, index) => ({
    slot: {
      start: `${String(index + 7).padStart(2, '0')}:00`,
      end: `${String(index + 8).padStart(2, '0')}:00`,
    },
    target: 100,
    actual: index === 3 ? null : 90,
  }));
  const wide = trendSvg(values, { ...ctx, trendSize: { width: 1320, height: 130 } });
  assert.match(wide, /viewBox="0 0 1320 130"/);
  assert.match(wide, /x="1296"/);
  assert.equal((wide.match(/data-trend-tip=/g) || []).length, 12);
  const narrow = trendSvg(values, { ...ctx, trendSize: { width: 340, height: 95 } });
  assert.match(narrow, /viewBox="0 0 600 95"/);
  assert.match(narrow, /width="600"/);
  assert.equal((narrow.match(/class="trend-time-label"/g) || []).length, 12);
  for (const value of values) assert.ok(narrow.includes(value.slot.start));
  assert.match(
    trendSvg(values, { ...ctx, trendSize: { width: 1320, height: 130 } }, true),
    /viewBox="0 0 1320 130"/,
  );
});

test('dense whole-day trends retain every time label and hit area without compressing the axis', () => {
  const ctx = { t: (key) => key, esc: String, number: (value) => String(value ?? '—') };
  const values = Array.from({ length: 72 }, (_, index) => ({
    slot: {
      start: `${String(Math.floor(index / 3)).padStart(2, '0')}:${String((index % 3) * 20).padStart(2, '0')}`,
    },
    target: 10,
    actual: index % 2 ? null : 0,
  }));
  for (const width of [280, 600, 1320]) {
    const svg = trendSvg(values, { ...ctx, trendSize: { width, height: 230 } });
    assert.match(svg, /viewBox="0 0 3480 230"/);
    assert.match(svg, /width="3480"/);
    const positions = [...svg.matchAll(/class="trend-time-label" x="([\d.]+)"/g)].map((match) =>
      Number(match[1]),
    );
    assert.equal(positions.length, values.length);
    for (let index = 1; index < positions.length; index++)
      assert.ok(positions[index] - positions[index - 1] >= 48);
    assert.equal((svg.match(/data-trend-tip=/g) || []).length, values.length);
  }
  assert.match(trendSvg([], ctx), /emptyChart/);
  assert.equal((trendSvg([values[0]], ctx).match(/class="trend-time-label"/g) || []).length, 1);
});

test('output shares use actual output of the selected lines and preserve missing values', () => {
  const lines = [
    { line: 'A', actual: 30 },
    { line: 'B', actual: 70 },
    { line: 'C', actual: null },
  ];
  assert.deepEqual(
    outputShares(lines).map((l) => l.percent),
    [30, 70, 0],
  );
  assert.equal(outputShares(lines)[2].actual, null);
  assert.deepEqual(
    outputShares(lines.slice(0, 1)).map((l) => l.percent),
    [100],
  );
  assert.deepEqual(
    outputShares([{ line: 'A', actual: 0 }]).map((l) => l.percent),
    [0],
  );
  assert.equal(sum([null, undefined]), null);
  assert.equal(sum([null, 0]), 0);
  assert.equal(sum([30, 70, null]), 100);
});

test('authentication initialization preserves existing account names, hashes, roles and sessions', () => {
  const db = new DatabaseSync(':memory:');
  initializeLegacyAccounts(db);
  db.prepare("UPDATE users SET username='admin' WHERE username='manager'").run();
  db.prepare("UPDATE users SET username='operator' WHERE username='member'").run();
  db.prepare("INSERT INTO sessions VALUES('old-token','admin',?)").run(Date.now() + 100000);
  const accounts = db.prepare('SELECT * FROM users ORDER BY username').all(),
    sessions = db.prepare('SELECT * FROM sessions').all();
  initializeLegacyAccounts(db);
  initializeLegacyAccounts(db);
  assert.deepEqual(db.prepare('SELECT * FROM users ORDER BY username').all(), accounts);
  assert.deepEqual(db.prepare('SELECT * FROM sessions').all(), sessions);
  db.close();
});

test('group trends interleave custom line intervals and preserve captured overnight order', () => {
  const series = [
    {
      id: 'late',
      start: '23:30',
      end: '00:00',
      startAt: 100,
      endAt: 120,
      target: 10,
      actual: 8,
    },
    {
      id: 'early',
      start: '00:00',
      end: '00:30',
      startAt: 120,
      endAt: 140,
      target: 10,
      actual: 9,
    },
  ];
  const custom = {
    id: 'custom',
    start: '23:45',
    end: '00:15',
    startAt: 110,
    endAt: 130,
    target: 5,
    actual: 3,
  };
  const grouped = aggregateMonitorSeries(
    [{ series }, { series: [custom] }],
    [series[0], series[1], custom],
  );
  assert.deepEqual(
    grouped.map((value) => value.slot.id),
    ['late', 'custom', 'early'],
  );
  assert.deepEqual(
    grouped.map((value) => value.actual),
    [8, 3, 9],
  );
});
