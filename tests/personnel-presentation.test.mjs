import { test } from 'node:test';
import assert from 'node:assert/strict';
import { productionPersonnel, personnelMarkup } from '../public/production-models.js';
import { achievementView, monitorCard } from '../public/monitor-ui.js';
import { translate, locales } from '../public/i18n.js';

const esc = (value) =>
  String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
const now = Date.parse('2026-12-01T23:30:00+07:00');
const config = {
  mesReporting: true,
  rows: [{ id: 1, line: 'A', model: 'M1' }],
  schedules: {
    day: [{ id: 'd', start: '08:00', end: '20:00', kind: 'production' }],
    night: [{ id: 'n', start: '20:00', end: '08:00', kind: 'production' }],
  },
  personnel: [
    { id: 'd1', name: 'Day Person', job: 'AE', active: true },
    { id: 'n1', name: 'Night Person', job: 'PD', active: true },
    { id: 'na', name: ' N/A ', job: 'AE', active: true },
    { id: 'blank', name: ' ', job: null, active: true },
    { id: 'owner', name: 'Owner Person', job: 'Manager', active: true },
  ],
  lineStaffingOverrides: {
    A: { day: ['d1', 'na', 'blank'], night: ['n1'], owners: ['owner'] },
  },
  monitoring: {},
};
const unit = { line: 'A', model: 'M1' };
const people = (role, records = [], date = '2026-12-01') =>
  productionPersonnel(config, unit, role, records, date, now);

test('current MES personnel use exact line and shift assignments, omit N/A and keep jobs', () => {
  assert.deepEqual(
    people('day').map((p) => [p.name, p.job]),
    [['Day Person', 'AE']],
  );
  assert.deepEqual(
    people('night').map((p) => p.name),
    ['Night Person'],
  );
  assert.deepEqual(
    people('owners').map((p) => p.name),
    ['Owner Person'],
  );
  assert.deepEqual(
    productionPersonnel(config, { line: 'B', model: 'M1' }, 'day', [], '2026-12-01', now),
    [],
  );
  const revoked = structuredClone(config);
  revoked.lineStaffingOverrides.A.night = [];
  assert.deepEqual(
    productionPersonnel(
      revoked,
      unit,
      'night',
      [{ rowId: 1, personnel: { night: [{ name: 'Old Person' }] } }],
      '2026-12-01',
      now,
    ),
    [],
  );
});

test('archived personnel preserve captured roles and names and do not borrow the current roster', () => {
  const records = [
    {
      rowId: 1,
      defaultsSnapshot: {
        personnel: {
          day: [{ name: 'Historical Person', job: 'Historical AE' }],
          night: [],
          owners: [],
        },
      },
    },
  ];
  assert.deepEqual(people('day', records, '2026-11-30'), [
    { name: 'Historical Person', job: 'Historical AE' },
  ]);
  assert.deepEqual(people('night', records, '2026-11-30'), []);
  assert.deepEqual(people('owners', [], '2026-11-30'), []);
  assert.doesNotMatch(
    personnelMarkup([{ name: '<script>', job: '<img>' }], String, esc),
    /<script>|<img>/,
  );
});

test('three achievement modes have distinct localized labels and preserve correct values', () => {
  const line = {
    ...unit,
    series: [{ startAt: now - 3600000, endAt: now + 3600000, start: '22:30', end: '00:30' }],
    currentSlot: { start: '22:30', end: '00:30' },
    currentActual: 80,
    currentTarget: 100,
    dailyActual: 100,
    dailyTarget: 400,
    cumulativeActual: 90,
    cumulativeTarget: 150,
  };
  for (const language of locales) {
    const ctx = {
      config,
      date: '2026-12-01',
      shift: 'all',
      now,
      language,
      t: (key, p) => translate(language, key, p),
      esc,
      number: String,
      icon: () => '',
    };
    for (const [metricScope, label, value] of [
      ['interval', 'achievementInterval', 80],
      ['day', 'achievementDaily', 25],
      ['cumulative', 'achievementCumulative', 60],
    ]) {
      const view = achievementView(line, { ...ctx, metricScope });
      assert.equal(view.label, label);
      assert.equal(view.value, value);
      assert.notEqual(ctx.t(view.label), label);
      assert.equal(Object.hasOwn(view, 'explanation'), false);
    }
    assert.equal(
      achievementView({ ...line, currentTarget: 0 }, { ...ctx, metricScope: 'interval' }).value,
      null,
    );
    assert.equal(
      achievementView({ ...line, currentActual: null }, { ...ctx, metricScope: 'interval' })
        .value,
      null,
    );
    assert.equal(
      achievementView({ ...line, currentActual: 0 }, { ...ctx, metricScope: 'interval' }).value,
      0,
    );
  }
});

test('whole-day cards select the actual night roster across midnight and hide alerts until expanded', () => {
  const line = {
    ...unit,
    key: 'A-M1',
    series: [],
    currentSlot: { start: '20:00', end: '08:00', shift: 'night' },
    unified: { severity: 'red', reasons: [], results: [] },
    status: 'red',
  };
  const html = monitorCard(
    line,
    {
      config,
      date: '2026-12-01',
      shift: 'all',
      now: now + 3600000,
      language: 'en',
      t: (key, p) => translate('en', key, p),
      esc,
      number: String,
      icon: () => '',
    },
    '',
  );
  assert.ok(html.includes('Night Person'));
  assert.ok(!html.includes('Day Person'));
  assert.doesNotMatch(html, /data-card-reason|data-reason-step|severity-badge/);
  assert.match(html, /card-expanded-details[^>]+hidden/);
  assert.doesNotMatch(
    html,
    /popover|achievement-help|signal-lamp|production-state|health-period|shift-people/,
  );
  assert.match(html, /Night Person<span class="personnel-job">\(PD\)<\/span>/);
  assert.ok(!html.includes('Night shift'));
});

test('personnel names precede parenthesized jobs with one visible separator between people', () => {
  for (const language of locales) {
    const t = (key) => translate(language, key);
    const markup = personnelMarkup(
      [
        { name: '王小明', job: 'AE' },
        { name: 'สมชาย', job: 'ME' },
        { name: 'Alex', job: null },
      ],
      t,
      esc,
    );
    assert.equal(markup.replace(/<[^>]*>/g, ''), `王小明(AE)、สมชาย(ME)、Alex(${t('noJob')})`);
    assert.doesNotMatch(markup, /<br|AE－|ME－/);
    assert.equal(personnelMarkup([], t, esc), '');
  }
});
