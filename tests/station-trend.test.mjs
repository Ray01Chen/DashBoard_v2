import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stationTrendSvg, stationTrendTable } from '../public/station-trend.js';

test('both chart modes connect elapsed hours, hide future actuals and retain full shared targets', () => {
  const states = ['missing', 'zero', 'partial', 'future'];
  const hours = states.map((state, hour) => ({
    hour,
    start: `${hour}:00`,
    calendarDate: '2026-12-03',
    startAt: hour,
    actual: hour === 2 ? 5 : 0,
    hourActual: hour === 2 ? 5 : 0,
    target: 10,
    state,
  }));
  const stations = ['Pack', 'Test'].map((group) => ({
    line: 'A',
    group,
    name: group,
    hours,
    cumulative: hours.map((hour, index) => ({
      ...hour,
      actual: index >= 2 ? 5 : 0,
      target: (index + 1) * 10,
    })),
  }));
  const options = {
    width: 900,
    height: 340,
    esc: (value) => String(value).replaceAll('<', '&lt;').replaceAll('"', '&quot;'),
    number: String,
    text: (key) => key,
  };
  for (const mode of ['hourly', 'cumulative']) {
    const svg = stationTrendSvg(stations, { ...options, mode });
    assert.equal((svg.match(/data-station-series=/g) || []).length, 2);
    assert.equal((svg.match(/data-station-target=/g) || []).length, 1);
    assert.equal((svg.match(/data-point-state=/g) || []).length, 6);
    for (const state of states.slice(0, 3))
      assert.ok(svg.includes(`data-point-state="${state}"`));
    assert.equal((svg.match(/class="station-actual"/g) || []).length, 2);
    assert.ok(svg.includes('station-point-missing'));
    assert.ok(svg.includes('station-point-zero'));
    assert.ok(!svg.includes('station-point-future'));
    const actualPaths = [...svg.matchAll(/class="station-actual"[^>]*d="([^"]+)"/g)];
    assert.ok(actualPaths.every(([, path]) => path.split(' ').length === 3));
    assert.ok(actualPaths.every(([, path]) => !path.includes('876,')));
    assert.match(svg, /class="station-target"[^>]*d="[^"]*L876,/);
    const futureOnly = stations.map((station) => ({
      ...station,
      hours: station.hours.map((hour) => ({ ...hour, state: 'future' })),
      cumulative: station.cumulative.map((hour) => ({ ...hour, state: 'future' })),
    }));
    const futureSvg = stationTrendSvg(futureOnly, { ...options, mode });
    assert.ok(!futureSvg.includes('station-actual'));
    assert.ok(!futureSvg.includes('data-point-state'));
    assert.equal((futureSvg.match(/data-station-target=/g) || []).length, 1);
  }
  const single = stationTrendSvg(stations.slice(0, 1), { ...options, mode: 'hourly' });
  assert.equal((single.match(/data-station-target=/g) || []).length, 1);
  assert.ok(stationTrendSvg([], { ...options, mode: 'hourly' }).includes('chooseStations'));
});

test('numeric chart table uses the selected station points in either mode without future rows or cross-station totals', () => {
  const start = Date.parse('2026-12-03T23:00:00+07:00');
  const states = ['received', 'missing', 'zero', 'partial', 'future'];
  const hours = states.map((state, index) => ({
    startAt: start + index * 3600000,
    calendarDate: index === 0 ? '2026-12-03' : '2026-12-04',
    start: ['23:00', '00:00', '01:00', '02:00', '03:00'][index],
    end: ['00:00', '01:00', '02:00', '03:00', '04:00'][index],
    actual: [7, 0, 0, 2, 0][index],
    hourActual: [7, 0, 0, 2, 0][index],
    target: 10,
    state,
    partial: state === 'partial',
  }));
  const stations = ['Pack', 'Test'].map((group) => ({
    line: 'A',
    group,
    name: group === 'Test' ? '<Test>' : group,
    hours,
    cumulative: hours.map((point, index) => ({
      ...point,
      actual: index < 3 ? 7 : 9,
      target: (index + 1) * 10,
    })),
  }));
  const before = structuredClone(stations);
  const options = {
    esc: (value) => String(value).replaceAll('<', '&lt;').replaceAll('"', '&quot;'),
    number: (value) => (value == null ? '—' : String(value)),
    text: (key) => key,
  };
  for (const mode of ['hourly', 'cumulative']) {
    const table = stationTrendTable(stations, { ...options, mode });
    const points = mode === 'cumulative' ? stations[0].cumulative : hours;
    assert.equal((table.match(/data-station-period=/g) || []).length, 4);
    assert.equal((table.match(/data-table-target=/g) || []).length, 4);
    assert.equal((table.match(/data-station-value=/g) || []).length, 8);
    assert.ok(!table.includes('data-table-state="future"'));
    assert.ok(table.indexOf('23:00–00:00') < table.indexOf('00:00–01:00'));
    assert.ok(!table.includes('2026-12-0'), 'rows show the time slot only');
    assert.ok(table.includes('&lt;Test>'));
    assert.ok(table.includes(mode + 'Table'));
    for (const [index, match] of [
      ...table.matchAll(/<tr data-station-period="(\d+)">([\s\S]*?)<\/tr>/g),
    ].entries()) {
      assert.equal(Number(match[1]), points[index].startAt);
      const row = match[2];
      assert.match(
        row,
        new RegExp(`data-table-target="A" data-value="${points[index].target}"`),
      );
      for (const group of ['Pack', 'Test'])
        assert.match(
          row,
          new RegExp(
            `data-station-value="A/${group}" data-table-state="${points[index].state}" data-value="${points[index].state === 'missing' ? '' : points[index].actual}">${points[index].state === 'missing' ? 'N/A' : points[index].actual}<`,
          ),
        );
    }
    const single = stationTrendTable(stations.slice(0, 1), { ...options, mode });
    const issues = [
      {
        id: 'one',
        line: 'A',
        group_id: 'pack',
        group: 'Pack',
        startAt: hours[0].startAt,
        preset: { id: 'equipment', label: 'Equipment', active: true },
        description: 'Separate equipment note',
      },
      {
        id: 'two',
        line: 'A',
        group_id: 'pack',
        group: 'Pack',
        startAt: hours[0].startAt,
        preset: { id: 'material', label: 'Material', active: true },
        description: 'Separate material note',
      },
    ];
    // Issues are drawn on the chart point, never as table text.
    const annotated = stationTrendTable(stations, { ...options, mode, issues });
    assert.ok(!annotated.includes('Separate equipment note'));
    const svg = stationTrendSvg(stations, {
      ...options,
      mode,
      width: 900,
      height: 340,
      issues,
      issueText: (issue) => issue.preset.label + ' · ' + issue.description,
    });
    // Both issues of one slot become a single star replacing that point.
    const stars = [...svg.matchAll(/<g class="station-point [^"]*station-point-issue"[^>]*>/g)];
    assert.equal(stars.length, 1);
    assert.match(stars[0][0], /data-point-issue="one two"/);
    assert.match(stars[0][0], new RegExp(`data-point-at="${hours[0].startAt}"`));
    assert.match(
      stars[0][0],
      /data-trend-tip="[^"]*Equipment · Separate equipment note[^"]*Material · Separate material note/,
    );
    assert.equal((svg.match(/class="station-issue-star"/g) || []).length, 1);
    assert.ok(!svg.includes('foreignObject'), 'no icon is drawn above the point');
    const packPoints = svg
      .split('data-station-series="A/Pack"')[1]
      .split('data-station-series=')[0];
    assert.equal(
      (packPoints.match(/data-point-at="/g) || []).length,
      4,
      'the star replaces a point instead of adding one',
    );
    // A station that is not drawn falls back to its line.
    const lineOnly = stationTrendSvg(stations.slice(1), {
      ...options,
      mode,
      width: 900,
      height: 340,
      issues,
    });
    assert.match(lineOnly, /data-station-series="A\/Test"[\s\S]*data-point-issue="one two"/);
    // The total row: hourly sums (N/A excluded); cumulative keeps the last slot.
    const total = table.match(/<tr data-station-total-row>([\s\S]*?)<\/tr>/)[1];
    assert.match(total, /tableTotal/);
    const known = points.filter((point) => point.state !== 'future');
    const expectedActual =
      mode === 'cumulative'
        ? known.filter((point) => point.state !== 'missing').at(-1).actual
        : known
            .filter((point) => point.state !== 'missing')
            .reduce((sum, point) => sum + point.actual, 0);
    const expectedTarget =
      mode === 'cumulative'
        ? known.at(-1).target
        : known.reduce((sum, point) => sum + point.target, 0);
    assert.match(total, new RegExp(`data-total-target="A" data-value="${expectedTarget}"`));
    for (const group of ['Pack', 'Test'])
      assert.match(
        total,
        new RegExp(`data-total-station="A/${group}" data-value="${expectedActual}"`),
      );
    assert.equal((single.match(/data-station-value=/g) || []).length, 4);
    assert.ok(!single.includes('A/Test'));
    assert.ok(stationTrendTable([], { ...options, mode }).includes('chooseStations'));
    const future = stations.map((station) => ({
      ...station,
      hours: hours.filter((point) => point.state === 'future'),
      cumulative: station.cumulative.filter((point) => point.state === 'future'),
    }));
    assert.ok(stationTrendTable(future, { ...options, mode }).includes('noStartedHours'));
    const noTarget = [
      {
        ...stations[0],
        hours: hours.map((point) => ({ ...point, target: null })),
        cumulative: stations[0].cumulative.map((point) => ({ ...point, target: null })),
      },
    ];
    assert.match(
      stationTrendTable(noTarget, { ...options, mode }),
      /data-table-target="A" data-value="">—/,
    );
  }
  assert.deepEqual(stations, before);
});
