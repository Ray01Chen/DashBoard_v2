import { test } from 'node:test';
import assert from 'node:assert/strict';
import { selectSyncJobs, syncJobState, syncMessages } from '../public/mes-sync-page.js';
import { publicMesError } from '../mes-output.mjs';
import { pagePath, resolvePage } from '../public/pages.js';

const now = Date.parse('2026-11-30T05:00:00Z');
const jobs = [
  {
    kind: 'station',
    identity: '10',
    label: 'Line 10',
    line: 'Line 10',
    status: 'pending',
    last_success_at: null,
    stale: true,
  },
  {
    kind: 'station',
    identity: '2',
    label: 'Line 2 / Packing',
    line: 'Line 2',
    station: 'Packing',
    status: 'error',
    error: 'MES HTTP 429',
    next_due_at: '2026-11-30T05:30:00Z',
    last_success_at: '2026-11-30T03:00:00Z',
    stale: true,
  },
  {
    kind: 'station',
    identity: '3',
    label: 'MO-3',
    line: 'Line 3',
    mo: 'MO-3',
    status: 'success',
    last_success_at: '2026-11-30T04:55:00Z',
    stale: false,
  },
];

test('synchronization filters include never-updated waiting items, multiple lines and gateway cooldowns', () => {
  assert.equal(syncJobState(jobs[0], now), 'never');
  assert.equal(syncJobState(jobs[1], now), 'cooldown');
  assert.equal(syncJobState(jobs[1], now + 3600000), 'error');
  assert.equal(syncJobState({ ...jobs[0], status: 'running' }, now), 'running');
  assert.deepEqual(selectSyncJobs(jobs, { state: 'pending' }, 'en', now), [jobs[0]]);
  assert.deepEqual(selectSyncJobs(jobs, { state: 'error' }, 'en', now), [jobs[1]]);
  assert.equal(selectSyncJobs(jobs, { state: 'stale' }, 'en', now).length, 2);
  assert.equal(selectSyncJobs(jobs, { lines: ['Line 2', 'Line 10'] }, 'en', now).length, 2);
  assert.deepEqual(selectSyncJobs(jobs, { query: 'PACKING', kind: 'station' }, 'en', now), [
    jobs[1],
  ]);
  assert.deepEqual(selectSyncJobs(jobs, { query: 'MO-3' }, 'en', now), [jobs[2]]);
  assert.equal(selectSyncJobs(jobs, { lines: ['Foreign line'] }, 'en', now).length, 0);
});

test('synchronization sorting is natural, deterministic and does not mutate source data', () => {
  const input = [jobs[0], { ...jobs[0], identity: '2', label: 'Line 2' }];
  assert.equal(selectSyncJobs(input, { sort: 'name' })[0].identity, '2');
  assert.equal(selectSyncJobs(input, { sort: 'nameDesc' })[0].identity, '10');
  const attempted = [
    { ...jobs[0], last_attempt_at: '2026-11-29T00:00:00Z' },
    { ...jobs[1], last_attempt_at: '2026-11-30T00:00:00Z' },
  ];
  assert.equal(selectSyncJobs(attempted, { sort: 'attemptRecent' })[0].identity, '2');
  assert.equal(selectSyncJobs(attempted, { sort: 'attemptOldest' })[0].identity, '10');
  assert.equal(input[0].identity, '10');
  assert.equal(selectSyncJobs(jobs, { sort: 'recent' })[0].identity, '3');
  assert.equal(selectSyncJobs(jobs, { sort: 'oldest' })[0].identity, '10');
});

test('read-only synchronization records have one route and complete translated labels', () => {
  assert.equal(pagePath('mesSync'), '/settings/mes-sync');
  assert.deepEqual(resolvePage('/settings/mes-sync/'), { view: 'mesSync' });
  const expected = Object.keys(syncMessages.en).sort();
  for (const locale of ['zh', 'th']) {
    assert.deepEqual(Object.keys(syncMessages[locale]).sort(), expected);
    assert.ok(Object.values(syncMessages[locale]).every((value) => value.trim()));
  }
});

test('public synchronization diagnostics never return arbitrary retained error text', () => {
  assert.equal(publicMesError('MES HTTP 429'), 'MES HTTP 429');
  assert.equal(publicMesError('MES OAuth token HTTP 401'), 'MES OAuth token HTTP 401');
  for (const message of [
    'Bearer private-token',
    'request https://host?client_secret=private',
    'MES HTTP 400\nsecret',
  ])
    assert.equal(publicMesError(message), 'request_failed');
  assert.equal(publicMesError(null), null);
});
