import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  filterOverviewLines,
  lineIssues,
  lineAlertColor,
  overviewFilterCopy,
} from '../public/overview-filters.js';
test('issue and color multi-selection use OR within each category and AND across groups while retaining line order', () => {
  const lines = [
    { line: 'A', model: 'M1', status: 'red' },
    { line: 'A', model: 'M2', status: 'green' },
    { line: 'B', model: 'M1', status: 'yellow' },
    { line: 'C', status: 'neutral', productionState: 'notStarted' },
  ];
  const config = {
    productionIssues: [
      { id: 'b', line: 'A', model: 'M1', issue_id: 'equipment', startAt: 2 },
      { id: 'a', line: 'A', model: 'M1', issue_id: 'material', startAt: 1 },
      { id: 'c', line: 'B', issue_id: 'quality', startAt: 3 },
    ],
  };
  assert.deepEqual(filterOverviewLines(lines, config), lines);
  assert.deepEqual(
    filterOverviewLines(lines, config, ['equipment']).map((line) => line.model),
    ['M1', 'M2'],
  );
  assert.deepEqual(
    filterOverviewLines(lines, config, ['equipment', 'quality'], ['yellow']).map(
      (line) => line.line,
    ),
    ['B'],
  );
  assert.deepEqual(filterOverviewLines(lines.slice(0, 2), config, ['quality']), []);
  assert.deepEqual(
    filterOverviewLines(lines, config, [], ['white']).map((line) => line.line),
    ['C'],
  );
  assert.deepEqual(
    lineIssues(config, lines[0]).map((issue) => issue.id),
    ['a', 'b'],
  );
  assert.equal(lineAlertColor({ status: 'red', productionState: 'productionUnknown' }), 'red');
  for (const language of ['en', 'zh', 'th'])
    for (const label of ['issues', 'alerts', 'white'])
      assert.ok(overviewFilterCopy[language][label]);
});

test('green includes active production without alert rules but excludes unknown, stale and unstarted lines', () => {
  assert.equal(lineAlertColor({ status: 'neutral', active: true, hasProduced: true }), 'green');
  assert.equal(lineAlertColor({ status: 'green', active: true, hasProduced: true }), 'green');
  assert.equal(
    lineAlertColor({ status: 'neutral', active: true, hasProduced: false }),
    'neutral',
  );
  assert.equal(lineAlertColor({ status: 'neutral', productionState: 'notStarted' }), 'white');
  assert.equal(
    lineAlertColor({ status: 'green', productionState: 'productionUnknown' }),
    'neutral',
  );
  assert.equal(lineAlertColor({ status: 'green', availability: ['lineApiFailed'] }), 'neutral');
  assert.equal(lineAlertColor({ status: 'green', availability: ['lineApiStale'] }), 'neutral');
  assert.equal(lineAlertColor({ status: 'red', active: true, hasProduced: true }), 'red');
});
