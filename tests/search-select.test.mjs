import { test } from 'node:test';
import assert from 'node:assert/strict';
import { searchSelectMarkup } from '../public/line-configuration.js';
const esc = (value) =>
  String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

test('populated searchable choices still render the complete themed list without a datalist', () => {
  const html = searchSelectMarkup({
    id: 'stations',
    attributes: 'station',
    value: 'A',
    options: ['A', 'B', '<C>'],
    label: 'Choose station',
    empty: 'No stations',
    noMatches: 'No matches',
    esc,
  });
  assert.equal((html.match(/role="option"/g) || []).length, 3);
  assert.match(html, /value="A" aria-selected="true"/);
  assert.ok(html.includes('&lt;C&gt;'));
  assert.ok(html.includes('role="combobox"'));
  assert.ok(html.includes('aria-controls="stations"'));
  assert.ok(!html.includes('datalist'));
});

test('empty data sources have an explanation distinct from no matching search results', () => {
  const html = searchSelectMarkup({
    id: 'jobs',
    attributes: 'job',
    options: [],
    label: 'Job',
    empty: 'Create jobs first',
    noMatches: 'No matches',
    esc,
  });
  assert.ok(html.includes('role="status">Create jobs first'));
  assert.ok(html.includes('data-no-matches="No matches"'));
  assert.ok(!html.includes('role="option"'));
});

test('non-searchable choices retain native values while displaying translated labels', () => {
  const html = searchSelectMarkup({
    id: 'source',
    attributes: 'mes-target-source="A"',
    value: 'manual',
    options: [
      { value: 'manual', label: 'Manual label' },
      { value: 'api', label: 'API label' },
    ],
    label: 'Source',
    empty: '',
    noMatches: '',
    esc,
    searchable: false,
  });
  assert.match(html, /select hidden[^>]+data-mes-target-source="A"/);
  assert.match(html, /readonly[^>]+value="Manual label"/);
  assert.match(html, /value="api" aria-selected="false">API label/);
});
