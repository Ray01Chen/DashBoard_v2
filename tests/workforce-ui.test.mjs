import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  handleWorkforceAction,
  handleWorkforceChange,
  changeStaffAssignment,
  addStaffAssignments,
  staffPickerMarkup,
  staffCandidates,
  workforceMessages,
  workforceSettingsMarkup,
  lineStaffingMarkup,
} from '../public/workforce-settings.js';
import { removeCatalogItem } from '../public/catalog-settings.js';
import { helpMarkup } from '../public/help.js';

const esc = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character],
  );
const icon = () => '';

function draftFixture() {
  return {
    jobs: ['Pack', 'Test'],
    lines: ['Line <1>'],
    stations: ['Packing', 'Testing'],
    schedules: {
      day: [{ id: 'day', kind: 'production', start: '08:00', end: '09:00' }],
      night: [{ id: 'night', kind: 'production', start: '20:00', end: '21:00' }],
    },
    personnel: [
      { id: 'person-a', name: 'Alex <Lead>', job: 'Pack', active: true },
      { id: 'person-b', name: 'Former colleague', job: 'Test', active: false },
    ],
    lineStaffing: {
      'Line <1>': { day: ['person-a'], night: ['person-b'], owners: ['person-a'] },
    },
    rows: [
      {
        id: 1,
        line: 'Line <1>',
        station: 'Packing',
        job: 'Pack',
        active: true,
        dailyTarget: 0,
      },
      {
        id: 2,
        line: 'Line <1>',
        station: 'Testing',
        job: 'Test',
        active: true,
        dailyTarget: null,
      },
      {
        id: 3,
        line: 'Line <1>',
        station: 'Old station',
        job: 'Pack',
        active: false,
        dailyTarget: 10,
      },
    ],
  };
}

test('personnel additions have stable IDs and removal clears only draft assignments', () => {
  const draft = draftFixture();
  const savedSnapshot = structuredClone(draft);
  const added = handleWorkforceAction(draft, {
    dataset: { workforceAction: 'add-person', personJob: 'Test' },
  });
  const person = draft.personnel.at(-1);
  assert.equal(added.handled, true);
  assert.equal(added.rerender, true);
  assert.match(person.id, /^person-[\da-f-]{36}$/i);
  assert.equal(person.job, 'Test');
  assert.equal(person.active, true);
  assert.equal(added.focusId, 'person-name-2');

  handleWorkforceAction(draft, {
    dataset: { workforceAction: 'remove-person', personIndex: '0' },
  });
  assert.deepEqual(draft.lineStaffing['Line <1>'], {
    day: [],
    night: ['person-b'],
    owners: [],
  });
  assert.equal(savedSnapshot.personnel[0].name, 'Alex <Lead>');
  assert.deepEqual(savedSnapshot.lineStaffing['Line <1>'].day, ['person-a']);
});

test('explicit staff additions reject duplicates, inactive people and unknown references', () => {
  const draft = draftFixture(),
    unit = { line: 'Line <1>', model: 'Default' };
  assert.equal(changeStaffAssignment(draft, unit, 'day', 'person-a'), false);
  assert.equal(changeStaffAssignment(draft, unit, 'day', 'person-b'), false);
  assert.equal(changeStaffAssignment(draft, unit, 'day', 'missing'), false);
  assert.equal(changeStaffAssignment(draft, { line: 'missing' }, 'day', 'person-a'), false);
  assert.equal(changeStaffAssignment(draft, unit, '__proto__', 'person-a'), false);
  assert.equal(changeStaffAssignment(draft, unit, 'day', 'person-a', false), true);
  assert.deepEqual(draft.lineStaffing['Line <1>'].day, []);
  assert.equal(changeStaffAssignment(draft, unit, 'day', 'person-a'), true);
  assert.deepEqual(draft.lineStaffing['Line <1>'].owners, ['person-a']);
});

test('invalid batch selections are rejected atomically without losing existing assignments', () => {
  const draft = draftFixture(),
    unit = { line: 'Line <1>' };
  draft.personnel.push({ id: 'person-c', name: 'Second packer', job: 'Pack', active: true });
  const before = structuredClone(draft);
  for (const ids of [
    [],
    null,
    ['person-c', 'missing'],
    ['person-c', 'person-b'],
    ['person-c', 'person-a'],
  ]) {
    assert.equal(addStaffAssignments(draft, unit, 'day', 'Pack', ids), false);
    assert.deepEqual(draft, before);
  }
  for (const [where, role, job] of [
    [unit, 'day', 'Test'],
    [unit, '__proto__', 'Pack'],
    [{ line: 'missing' }, 'day', 'Pack'],
  ]) {
    assert.equal(addStaffAssignments(draft, where, role, job, ['person-c']), false);
    assert.deepEqual(draft, before);
  }
  assert.equal(
    addStaffAssignments(draft, unit, 'night', 'Pack', ['person-a', 'person-c']),
    true,
  );
  assert.deepEqual(draft.lineStaffingOverrides['Line <1>'].night, [
    'person-b',
    'person-a',
    'person-c',
  ]);
  assert.deepEqual(draft.lineStaffing, before.lineStaffing);
});

test('checkbox picker retains valid multi-selections, escapes names and never mutates settings', () => {
  const draft = draftFixture(),
    unit = { line: 'Line <1>' };
  draft.personnel.push({ id: 'person-c', name: 'Second <packer>', job: 'Pack', active: true });
  const before = structuredClone(draft);
  const choices = {
    [JSON.stringify([JSON.stringify(['Line <1>']), 'night'])]: {
      job: 'Pack',
      people: ['person-a', 'person-c', 'missing', 'person-b'],
    },
  };
  const html = lineStaffingMarkup({ draft, esc, icon, language: 'en', choices });
  assert.equal((html.match(/data-staff-person value=/g) || []).length, 2);
  assert.equal((html.match(/ checked>/g) || []).length, 2);
  assert.ok(html.includes('Add selected (2)'));
  assert.ok(html.includes('Second &lt;packer&gt;'));
  assert.ok(!html.includes('data-staff-person-select'));
  for (const language of ['en', 'zh', 'th']) {
    const picker = staffPickerMarkup({
      draft,
      unit,
      field: 'night',
      job: 'Pack',
      personIds: ['person-a'],
      esc,
      language,
    });
    assert.equal((picker.match(/type="checkbox"/g) || []).length, 2);
    assert.ok(picker.includes('aria-live="polite"'));
    assert.ok(picker.includes('data-action="staff-select-all"'));
  }
  assert.deepEqual(draft, before);
});

test('daily-target controls distinguish zero, unknown and invalid fractional input', () => {
  const draft = draftFixture();
  for (const [input, expected] of [
    ['0', 0],
    ['', null],
    ['1000', 1000],
    ['1.5', 1.5],
  ]) {
    assert.equal(
      handleWorkforceChange(draft, { dataset: { lineTarget: 'Line <1>' }, value: input }),
      true,
    );
    assert.equal(draft.lineTargetOverrides['Line <1>'], expected);
  }
  assert.equal(
    handleWorkforceChange(draft, { dataset: { lineTarget: '99' }, value: '10' }),
    false,
  );
  assert.equal(
    handleWorkforceChange(draft, { dataset: { lineTarget: '' }, value: '10' }),
    false,
  );
  assert.equal(
    handleWorkforceChange(draft, { dataset: { lineTarget: '0.5' }, value: '10' }),
    false,
  );
});

test('job-filtered candidates exclude inactive and assigned people without changing saved choices', () => {
  const draft = draftFixture(),
    unit = { line: 'Line <1>' };
  draft.personnel.push({ id: 'person-c', name: 'Second packer', job: 'Pack', active: true });
  const before = structuredClone(draft);
  assert.deepEqual(
    staffCandidates(draft, unit, 'day', 'Pack').map((person) => person.id),
    ['person-c'],
  );
  assert.deepEqual(staffCandidates(draft, unit, 'day', 'Test'), []);
  assert.deepEqual(staffCandidates(draft, unit, 'day', 'Missing'), []);
  assert.deepEqual(staffCandidates(draft, unit, '__proto__', 'Pack'), []);
  assert.deepEqual(draft, before);
  assert.equal(changeStaffAssignment(draft, unit, 'night', 'person-b', false), true);
  assert.deepEqual(draft.lineStaffing['Line <1>'].day, ['person-a']);
});

test('assignment jobs follow the entire master list, including newly added jobs without people', () => {
  const draft = draftFixture();
  draft.jobs.push('New owner');
  const choiceKey = JSON.stringify([JSON.stringify(['Line <1>']), 'day']);
  const options = {
    draft,
    esc,
    icon,
    language: 'en',
    choices: { [choiceKey]: { job: 'New owner', people: [] } },
  };
  const before = structuredClone(draft);
  const html = lineStaffingMarkup(options);
  assert.equal((html.match(/value="New owner"/g) || []).length, 3);
  assert.ok(html.includes('No people in this job yet'));
  assert.ok(html.includes('data-action="staff-manage-people"'));
  assert.deepEqual(draft, before);
  draft.personnel.push(
    { id: 'new-a', name: 'New owner A', job: 'New owner', active: true },
    { id: 'new-b', name: 'New owner B', job: 'New owner', active: true },
  );
  const updated = lineStaffingMarkup(options);
  assert.equal((updated.match(/data-staff-person value=/g) || []).length, 2);
  assert.ok(!updated.includes('data-action="staff-manage-people"'));
});

test('empty candidate messages distinguish inactive people from an already complete team', () => {
  const draft = draftFixture(),
    unit = { line: 'Line <1>' };
  const picker = (job) =>
    staffPickerMarkup({ draft, unit, field: 'day', job, esc, language: 'en' });
  assert.ok(picker('Test').includes('People in this job are inactive'));
  assert.ok(picker('Test').includes('data-action="staff-manage-people"'));
  assert.ok(picker('Pack').includes('already assigned here'));
  assert.ok(!picker('Pack').includes('data-action="staff-manage-people"'));
  assert.ok(picker('').includes('Choose a job to see available people'));
});

test('personnel state changes retain inactive assignments for review', () => {
  const draft = draftFixture();
  handleWorkforceChange(draft, {
    dataset: { personField: 'active', personIndex: '0' },
    checked: false,
  });
  assert.equal(draft.personnel[0].active, false);
  assert.deepEqual(draft.lineStaffing['Line <1>'].day, ['person-a']);
  handleWorkforceChange(draft, {
    dataset: { personField: 'name', personIndex: '0' },
    value: '  Updated  ',
  });
  assert.equal(draft.personnel[0].name, 'Updated');
});

test('people can be filtered by job and assignments are a separate page', () => {
  const draft = draftFixture();
  const markup = workforceSettingsMarkup({
    draft,
    esc,
    icon,
    language: 'en',
    selectedJob: 'Test',
  });
  assert.ok(markup.includes('data-person-job-filter'));
  assert.ok(markup.includes('Former colleague'));
  assert.ok(!markup.includes('Alex &lt;Lead&gt;'));
  assert.ok(!markup.includes('staff-line-panel'));
  const assignment = lineStaffingMarkup({ draft, esc, icon, language: 'en' });
  assert.ok(assignment.includes('staff-line-panel'));
  assert.ok(!assignment.includes('personnel-panel'));
});

test('deleting a job deletes active and inactive people and their assignments without an archive view', () => {
  const draft = draftFixture();
  draft.personnel.push({ id: 'person-c', name: 'Another packer', job: 'Pack', active: false });
  draft.lineStaffing['Line <1>'].night.push('person-c');
  draft.models = ['A', 'B'];
  draft.productionUnits = draft.models.map((model) => ({
    line: 'Line <1>',
    model,
    dailyTarget: 100,
    staffing: {
      day: ['person-a'],
      night: ['person-b', 'person-c'],
      owners: ['person-a', 'person-b'],
    },
  }));
  const savedHistory = structuredClone(draft);
  assert.equal(removeCatalogItem(draft, 'jobs', 'Pack'), true);
  assert.deepEqual(
    draft.personnel.map((person) => person.id),
    ['person-b'],
  );
  assert.deepEqual(draft.lineStaffing['Line <1>'], {
    day: [],
    night: ['person-b'],
    owners: [],
  });
  for (const unit of draft.productionUnits) {
    assert.deepEqual(unit.staffing, { day: [], night: ['person-b'], owners: ['person-b'] });
    assert.equal(unit.dailyTarget, 100);
  }
  const markup = workforceSettingsMarkup({ draft, esc, icon, language: 'en', selectedJob: '' });
  assert.ok(!markup.includes('Archived'));
  assert.ok(!markup.includes('Previous job'));
  assert.ok(!markup.includes('<optgroup'));
  assert.ok(!markup.includes('Alex &lt;Lead&gt;'));
  assert.ok(!markup.includes('Another packer'));
  assert.ok(
    markup.includes('Former colleague'),
    'Inactive people in a current job remain configurable',
  );
  assert.equal(savedHistory.personnel.length, 3);
  assert.deepEqual(savedHistory.lineStaffing['Line <1>'].owners, ['person-a']);
});

test('workforce copy covers matching keys and placeholders in all three languages', () => {
  for (const language of ['en', 'zh', 'th']) {
    assert.deepEqual(
      Object.keys(workforceMessages[language]).sort(),
      Object.keys(workforceMessages.en).sort(),
    );
    for (const [key, value] of Object.entries(workforceMessages[language])) {
      assert.ok(typeof value === 'string' && value.trim(), `${language}.${key}`);
      assert.deepEqual(
        [...value.matchAll(/\{(\w+)\}/g)].map((match) => match[1]),
        [...workforceMessages.en[key].matchAll(/\{(\w+)\}/g)].map((match) => match[1]),
        `${language}.${key}`,
      );
    }
  }
});

test('role-specific help omits management and setup from ordinary users in all languages', () => {
  for (const language of ['en', 'zh', 'th']) {
    const member = helpMarkup({ language });
    const manager = helpMarkup({ language, canManage: true, systemRole: 'system_admin' });
    assert.match(member, /help-quick-start/);
    assert.doesNotMatch(member, /help-configuration|site-management.png/);
    assert.match(manager, /help-configuration/);
    assert.match(manager, /site-management.png/);
  }
});
