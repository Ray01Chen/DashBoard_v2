import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  setupAccess,
  setupReadiness,
  scheduleReadiness,
  updateMapping,
} from '../public/workforce-settings.js';
import { aggregateMonitorSeries } from '../public/dashboard.js';
import { showLineDetail } from '../public/line-detail.js';
import { orderedStationRows } from '../public/production-models.js';

function fixture() {
  return {
    plant: 'BP9',
    lines: ['A', 'B'],
    jobs: ['PD', 'QA'],
    stations: ['Pack', 'Test'],
    schedules: {
      day: [{ id: 'd', kind: 'production', start: '08:00', end: '09:00' }],
      night: [{ id: 'n', kind: 'production', start: '23:00', end: '01:00' }],
    },
    personnel: [
      { id: 'pd', name: 'PD person', job: 'PD', active: true },
      { id: 'qa', name: 'QA person', job: 'QA', active: true },
    ],
    lineStaffing: Object.fromEntries(
      ['A', 'B'].map((line) => [line, { day: ['pd'], night: ['pd'], owners: ['qa'] }]),
    ),
    rows: [
      { id: 1, line: 'A', job: 'PD', station: 'Pack', active: true, dailyTarget: 10 },
      { id: 2, line: 'B', job: 'PD', station: 'Pack', active: true, dailyTarget: 20 },
    ],
    monitoring: { groups: [], rules: [], outputSources: { A: 1, B: 2 } },
  };
}

test('saved station snapshots follow configured order while unknown history keeps relative order', () => {
  const rows = [{ id: 1, station: 'Old name' }, { id: 999 }, { id: 3 }, { id: 998 }];
  const before = structuredClone(rows);
  const ordered = orderedStationRows({ rows: [{ id: 3 }, { id: 1 }] }, rows);
  assert.deepEqual(
    ordered.map((row) => row.id),
    [3, 1, 999, 998],
  );
  assert.equal(ordered[1].station, 'Old name');
  assert.deepEqual(rows, before);
});

test('line targets and mappings depend on their own master data, never complete staffing', () => {
  const draft = fixture();
  draft.personnel = [];
  draft.lineStaffing = {};
  draft.rows = [];
  let access = setupAccess(draft);
  assert.equal(access.workforce.enabled, true);
  assert.equal(Object.hasOwn(access, 'targets'), false);
  assert.deepEqual(access.staffing.missing, []);
  assert.equal(
    access.staffing.enabled,
    true,
    'Empty assignments remain accessible without a roster',
  );
  assert.equal(access.personnel.enabled, true);
  draft.personnel = [{ id: 'one', job: 'PD', name: 'One person', active: true }];
  assert.equal(setupAccess(draft).staffing.enabled, true);
  assert.equal(setupReadiness(draft).staffing, false);
  draft.schedules.night.push({
    id: 'overlap',
    kind: 'production',
    start: '08:30',
    end: '09:30',
  });
  access = setupAccess(draft);
  assert.equal(access.personnel.enabled, true);
  assert.equal(access.workforce.enabled, true);
  assert.equal(
    access.workforce.enabled,
    true,
    'Line configuration remains accessible while schedule warnings are shown separately',
  );
  assert.equal(scheduleReadiness(draft.schedules), false);
  for (const key of ['groups', 'alerts', 'appearance']) assert.equal(access[key].enabled, true);
});

test('mapping edits preserve IDs, reject duplicates and retire output sources on deactivation', () => {
  const draft = fixture();
  draft.rows.push({ id: 3, line: 'A', job: 'QA', station: 'Test', active: true });
  const before = structuredClone(draft.rows[2]);
  assert.equal(updateMapping(draft, 2, { job: 'PD', station: 'Pack' }).ok, false);
  assert.deepEqual(draft.rows[2], before);
  assert.equal(updateMapping(draft, 0, { line: 'B' }).ok, false);
  assert.equal(updateMapping(draft, 0, { active: false }).ok, true);
  assert.equal(draft.rows[0].id, 1);
  assert.equal(draft.monitoring.outputSources.A, 'all');
  assert.equal(setupReadiness(draft).workforce, true);
  updateMapping(draft, 2, { active: false });
  assert.equal(setupReadiness(draft).workforce, false);
});

test('group charts aggregate stable interval IDs instead of combining unrelated historical positions', () => {
  const scheduled = [{ id: 'new', start: '08:00', end: '09:00' }];
  const lines = [
    {
      series: [
        { ...scheduled[0], target: 10, actual: null },
        { id: 'old', start: '07:40', end: '08:00', target: 4, actual: 0 },
      ],
    },
    {
      series: [
        { id: 'other', start: '09:00', end: '10:00', target: 8, actual: 7 },
        { ...scheduled[0], target: 20, actual: 15 },
      ],
    },
  ];
  assert.deepEqual(
    aggregateMonitorSeries(lines, scheduled).map((value) => [
      value.slot.id,
      value.target,
      value.actual,
    ]),
    [
      ['new', 30, 15],
      ['old', 4, 0],
      ['other', 8, 7],
    ],
  );
});

test('fullscreen line details retain historical interval labels, assigned staff and escaped issue text', (t) => {
  const config = fixture();
  const content = { innerHTML: '' },
    close = {},
    plot = { innerHTML: '', clientWidth: 840, clientHeight: 280, scrollLeft: 0 };
  const nativeStyle = globalThis.getComputedStyle,
    nativeObserver = globalThis.ResizeObserver;
  let disconnected = false;
  globalThis.getComputedStyle = () => ({
    paddingLeft: '0',
    paddingRight: '0',
    getPropertyValue: () => '280px',
  });
  globalThis.ResizeObserver = class {
    observe() {}
    disconnect() {
      disconnected = true;
    }
  };
  t.after(() => {
    if (nativeStyle) globalThis.getComputedStyle = nativeStyle;
    else delete globalThis.getComputedStyle;
    if (nativeObserver) globalThis.ResizeObserver = nativeObserver;
    else delete globalThis.ResizeObserver;
  });
  let onClose;
  const dialog = {
    open: false,
    querySelector: (selector) =>
      selector === '#line-detail-content'
        ? content
        : selector === '.line-modal-plot'
          ? plot
          : selector.startsWith('[data-detail-')
            ? null
            : close,
    addEventListener: (name, handler) => {
      if (name === 'close') onClose = handler;
    },
    showModal() {
      this.open = true;
    },
    close() {
      this.open = false;
      onClose?.();
    },
  };
  const esc = (value) =>
    String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  showLineDetail(dialog, {
    config,
    date: '2026-11-05',
    shift: 'day',
    line: 'A',
    records: [
      {
        rowId: 1,
        version: 1,
        rowSnapshot: config.rows[0],
        dayTeam: 'Saved person',
        owner: 'Saved owner',
        slots: [
          {
            id: 'retired',
            start: '07:40',
            end: '08:00',
            target: 20,
            actual: 0,
            issue: '<script>unsafe</script>',
          },
        ],
      },
    ],
    t: (key) => key,
    esc,
    number: (value) => value ?? '—',
    icon: () => '',
  });
  assert.equal(dialog.open, true);
  assert.ok(content.innerHTML.includes('07:40–08:00'));
  assert.ok(content.innerHTML.includes('Saved person'));
  assert.ok(content.innerHTML.includes('Saved owner'));
  assert.ok(content.innerHTML.includes('line-modal-personnel'));
  assert.ok(content.innerHTML.includes('<strong>day</strong>'));
  assert.ok(content.innerHTML.includes('<strong>owner</strong>'));
  assert.equal(
    content.innerHTML.split('Saved person').length - 1,
    2,
    'One visible name and its full tooltip',
  );
  assert.ok(plot.innerHTML.includes('viewBox="0 0 840 280"'));
  assert.ok(content.innerHTML.includes('&lt;script&gt;unsafe&lt;/script&gt;'));
  assert.ok(!content.innerHTML.includes('<script>'));
  close.onclick();
  assert.equal(dialog.open, false);
  assert.equal(disconnected, true);
});
