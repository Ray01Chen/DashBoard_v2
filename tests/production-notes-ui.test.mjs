import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createProductionNotes, noteCopy } from '../public/production-notes.js';

const esc = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
const startAt = Date.parse('2026-12-04T08:00:00+07:00');
const entry = {
  id: 'entry-1',
  line: 'A',
  group: 'PACK',
  model: 'M1',
  mo: 'MO1',
  startAt,
  created_by: 'operator',
  created_at: '2026-12-04T01:30:00Z',
  voided: true,
  voided_by: 'reviewer',
  voided_at: '2026-12-04T02:00:00Z',
};
const data = {
  filters: {},
  stationSeries: [
    {
      line: 'A',
      group: 'PACK',
      hours: [
        {
          startAt,
          state: 'received',
          calendarDate: '2026-12-04',
          start: '08:00',
          end: '09:00',
        },
      ],
    },
  ],
  adjustments: [{ ...entry, delta: 5, raw_at_creation: 23, result_at_creation: 28 }],
  issues: [],
  issueHistory: [
    {
      ...entry,
      id: 'issue-1',
      issue_id: 'equipment',
      preset: { id: 'equipment', label: 'Equipment' },
      description: '<script>do not execute</script>',
    },
  ],
};
const context = {
  siteId: 1,
  date: '2026-12-04',
  shift: 'all',
  language: 'en',
  canAnnotate: true,
  notesConfig: { productionNotesSupported: true, mes: { lines: [] } },
};
function render(overrides = {}) {
  return createProductionNotes({
    container: { addEventListener() {} },
    api: () => assert.fail('Rendering must not write'),
    esc,
    onSaved() {},
  }).markup(data, { ...context, ...overrides });
}

test('issue history retains revoked descriptions, actors and times while ignoring retired adjustments', () => {
  const html = render();
  assert.doesNotMatch(
    html,
    /data-note-block="adjust"|data-note-form="adjust"|data-note-records="adjustments"/,
  );
  assert.match(html, /data-note-block="issues"/);

  assert.match(html, /data-note-form="issues"/);
  assert.equal((html.match(/<table>/g) || []).length, 1);
  assert.doesNotMatch(html, /data-note-panel="(?:adjust|issues|events|history)"/);
  assert.match(html, /data-note-entry="issue-1" class="is-voided"/);
  assert.doesNotMatch(html, /raw_at_creation|result_at_creation|\+5/);
  assert.match(html, /reviewer/);
  assert.match(html, /2026-12-04T02:00:00Z/);
  assert.match(html, /&lt;script&gt;do not execute&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script>/);
  assert.doesNotMatch(html, /data-note-void="(?:entry-1|issue-1)"/);
});

test('read-only users retain issue history without any write controls in every language', () => {
  for (const language of ['zh', 'en', 'th']) {
    const html = render({ language, canAnnotate: false });
    assert.equal((html.match(/<table>/g) || []).length, 1);
    assert.doesNotMatch(html, /data-note-form|data-note-void|data-note-edit|<button/);
    assert.match(html, new RegExp(noteCopy[language].issues));
    assert.deepEqual(Object.keys(noteCopy[language]).sort(), Object.keys(noteCopy.en).sort());
  }
});

test('new issue selection shares the target and period row, with descriptions only in saved records', () => {
  const handlers = {},
    container = {
      addEventListener(type, handler) {
        handlers[type] = handler;
      },
    };
  const controller = createProductionNotes({ container, api() {}, esc, onSaved() {} });
  const active = { ...data.issueHistory[0], voided: false, description: 'Saved description' };
  const html = controller.markup(
    { ...data, issues: [active], issueHistory: [active] },
    context,
  );
  const form = html.match(/<form data-note-form="issues">(.*?)<\/form>/s)[1];
  assert.match(
    form,
    /class="note-fields".*data-note-field="target".*data-note-field="startAt".*class="note-issue-field"/s,
  );
  assert.doesNotMatch(form, /<textarea|data-note-description=/);
  assert.match(html, /class="note-description-cell"><form class="note-edit"/);
  assert.match(html, /data-note-edit-description="issue-1" value="Saved description"/);
  assert.match(html, /<input type="text"[^>]*data-note-edit-description/);
  assert.doesNotMatch(html, /<textarea|data-note-search|type="search"/);
  assert.match(
    form,
    /data-note-choice-label[^>]*><input type="checkbox".*class="issue-icon".*class="note-choice-name"/s,
  );
});

test('an unsaved description retains its original conflict baseline across polling', async () => {
  const handlers = {},
    calls = [];
  const container = {
    addEventListener(type, handler) {
      handlers[type] = handler;
    },
    querySelectorAll() {
      return [];
    },
  };
  const controller = createProductionNotes({
    container,
    api: async (path, options) => {
      calls.push({ path, body: JSON.parse(options.body) });
    },
    esc,
    onSaved() {},
  });
  const active = { ...data.issueHistory[0], voided: false, description: '' };
  controller.markup({ ...data, issues: [active], issueHistory: [active] }, context);
  handlers.input({
    target: {
      dataset: { noteEditDescription: active.id },
      value: 'My draft',
      matches() {
        return false;
      },
    },
  });
  const changed = { ...active, description: 'Another operator edit' };
  const html = controller.markup(
    { ...data, issues: [changed], issueHistory: [changed] },
    context,
  );
  assert.match(html, /data-note-edit-description="issue-1" value="My draft"/);
  handlers.submit({
    target: {
      dataset: { noteEdit: active.id },
      matches() {
        return true;
      },
    },
    preventDefault() {},
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(calls[0], {
    path: '/api/production/issues/issue-1/edit',
    body: { description: 'My draft', expectedDescription: '' },
  });
});

test('a rejected description update retains the draft and never reports a saved result', async () => {
  const handlers = {};
  const container = {
    addEventListener(type, handler) {
      handlers[type] = handler;
    },
    querySelectorAll() {
      return [];
    },
  };
  const controller = createProductionNotes({
    container,
    api: async () => {
      throw new Error('Conflict');
    },
    esc,
    onSaved: () => assert.fail('A rejected update cannot refresh as saved'),
  });
  const active = { ...data.issueHistory[0], voided: false, description: '' };
  const current = { ...data, issues: [active], issueHistory: [active] };
  controller.markup(current, context);
  handlers.input({
    target: {
      dataset: { noteEditDescription: active.id },
      value: 'Keep this draft',
      matches() {
        return false;
      },
    },
  });
  handlers.submit({
    target: {
      dataset: { noteEdit: active.id },
      matches() {
        return true;
      },
    },
    preventDefault() {},
  });
  await new Promise((resolve) => setImmediate(resolve));
  const html = controller.markup(current, context);
  assert.match(html, /data-note-edit-description="issue-1" value="Keep this draft"/);
  assert.match(html, /data-note-message="issues" role="status">Unable to save/);
  assert.doesNotMatch(html, /role="status">Saved/);
});
