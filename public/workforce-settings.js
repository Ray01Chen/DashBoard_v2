import { listOrder } from './list-order.js';
/**
 * Manager-only settings renderers and pure draft helpers.
 * No API or production-record writes belong here. The host saves one versioned
 * configuration; saved records retain their own personnel/target snapshots.
 */
import {
  allocateDailyTarget,
  lineDailyTarget,
  plannedProduction,
} from './production-targets.js';
import { removePersonnel } from './catalog-settings.js';
import {
  modelOf,
  productionKey,
  productionUnits,
  unitFor,
  staffingFor,
  lineStaffingProfiles,
  editableLineStaffing,
  stationHasOutput,
} from './production-models.js';

export const workforceMessages = {
  en: {
    plannedUPH: 'Planned UPH',
    effectiveHours: 'Productive hours',
    hasOutput: 'Produces output',
    moveUp: 'Move up',
    moveDown: 'Move down',
    jobFilter: 'Filter by job',
    jobLinkHint:
      'The filter changes which people are shown. Change a person’s Job in their row; choices follow the current master job list. Removing a job deletes its directory people and clears their team/owner assignments when settings are saved. Historical reports keep their saved names.',
    lineModelsTitle: 'Assign models to lines',
    combinationExists: 'This line and model are already configured.',
    chooseJob: 'Choose job',
    choosePeople: 'Choose people',
    chooseJobFirst: 'Choose a job to see available people.',
    selectedPeopleCount: 'Select people · {count} selected',
    selectAllPeople: 'Select all',
    clearPeople: 'Clear selection',
    addStaffSelected: 'Add selected ({count})',
    noAssignedPeople: 'Unassigned',
    staffAddHint:
      'Choose a job, tick one or more people, then Add selected. The same job can have several people in each team. Save settings publishes assignments.',
    noMorePeople: 'All active people in this job are already assigned here.',
    noPeopleForJob: 'No people in this job yet. Create them in People by job.',
    noActivePeopleForJob: 'People in this job are inactive. Enable them in People by job.',
    manageJobPeople: 'Open people for this job',
    model: 'Model',
    allModels: 'All models',
    noUnits: 'Enable a line + model combination in step 1 first.',
    allJobs: 'All jobs',
    peopleTitle: 'People by job',
    peopleDescription:
      'Select a job to create and maintain people. Next, open step 4 to assign them to lines.',
    addPerson: 'Add person',
    personName: 'Person name',
    personJob: 'Job',
    activePerson: 'Active',
    inactivePerson: 'Inactive',
    removePerson: 'Remove person',
    noPeople: 'No people in this job yet.',
    noJobs: 'Create jobs in step 1 before adding people.',
    outputStation: 'Output station',
    staffingTitle: 'Assign people to lines',
    staffingDescription:
      'Choose a line, then assign people by job to the day team, night team and owners. Assignments also apply to future models on this line.',
    dayStaff: 'Day 5-Tigers team',
    nightStaff: 'Night 5-Tigers team',
    lineOwners: 'Owners',
    noLines: 'Create lines in step 1 first.',
    allLines: 'All lines',
    inactiveHint:
      'Previously selected inactive people remain visible for review, but are excluded from defaults for new records.',
    defaultSnapshotHint:
      'Saved production records keep their personnel, targets and mapping IDs. These settings provide defaults for new records.',
    noStation: 'No station',
    noJob: 'No job',
    removeMapping: 'Delete',
    none: 'None',
    actions: 'Actions',
    status: 'Status',
    line: 'Line',
    lineStaffingConflict:
      'Legacy assignments differ on this line. Select an existing profile to use for the whole line. Original profiles and saved reports are retained; save settings to publish.',
    useStaffingProfile: 'Use profile {count} for this line',
  },
  zh: {
    plannedUPH: '計畫 UPH',
    effectiveHours: '有效生產時數',
    hasOutput: '有產出',
    moveUp: '上移',
    moveDown: '下移',
    jobFilter: '職務篩選',
    jobLinkHint:
      '上方篩選只切換顯示人員。請在個人列修改「所屬職務」，選項與目前基礎職務清單同步。刪除職務時，儲存設定會一併刪除該職務人員及早晚班／OWNER 分配；歷史填報保留當時姓名。',
    lineModelsTitle: '設定各產線使用的 Model',
    combinationExists: '這組產線與 Model 已經配置。',
    chooseJob: '選擇職務',
    choosePeople: '選擇人員',
    chooseJobFirst: '先選職務，下方列出可加入的人員。',
    selectedPeopleCount: '選擇人員 · 已選 {count} 位',
    selectAllPeople: '全選',
    clearPeople: '清除勾選',
    addStaffSelected: '新增已選人員（{count}）',
    noAssignedPeople: '未分配',
    staffAddHint:
      '先選職務，勾選一位或多位人員，再按新增。同職務每班可分配多人；最後儲存設定才會發布。',
    noMorePeople: '此職務的啟用人員都已加入這個班組。',
    noPeopleForJob: '此職務尚未建立人員，請前往「依職務建立人員」新增。',
    noActivePeopleForJob: '此職務的人員目前均停用，請前往人員頁啟用。',
    manageJobPeople: '開啟此職務人員頁',
    model: 'Model',
    allModels: '全部 Model',
    noUnits: '請先在第 1 步勾選產線使用的 Model。',
    allJobs: '全部職務',
    peopleTitle: '依職務建立人員',
    peopleDescription: '先選職務，再建立與維護人員；建立後至第 4 步分配各線兩班與負責人。',
    addPerson: '新增人員',
    personName: '人員姓名',
    personJob: '所屬職務',
    activePerson: '啟用',
    inactivePerson: '已停用',
    removePerson: '移除人員',
    noPeople: '這個職務尚未建立人員。',
    noJobs: '請先在第 1 步建立職務，再新增人員。',
    outputStation: '產量來源站點',
    staffingTitle: '產線人員分配',
    staffingDescription:
      '選擇產線，再依職務分配早班、晚班及負責人。此配置也適用於該產線日後新增的機種。',
    dayStaff: '早班 5-Tigers 人員',
    nightStaff: '晚班 5-Tigers 人員',
    lineOwners: '負責人',
    noLines: '請先在第 1 步建立產線。',
    allLines: '全部產線',
    inactiveHint: '已選取的停用人員仍顯示供確認，但新紀錄的預設人員不會帶入停用人員。',
    defaultSnapshotHint:
      '已儲存的生產紀錄保留當時的人員、目標與配置識別碼；這些設定用於新紀錄的預設值。',
    noStation: '未指定站點',
    noJob: '未指定職務',
    removeMapping: '刪除',
    none: '無',
    actions: '操作',
    status: '狀態',
    line: '產線',
    lineStaffingConflict:
      '此產線的舊人員配置有差異。請明確選擇一組作為整條產線的配置；原配置與歷史報表仍保留，儲存設定後生效。',
    useStaffingProfile: '採用配置 {count} 作為產線人員',
  },
  th: {
    plannedUPH: 'UPH ตามแผน',
    effectiveHours: 'ชั่วโมงผลิต',
    hasOutput: 'มีผลผลิต',
    moveUp: 'เลื่อนขึ้น',
    moveDown: 'เลื่อนลง',
    jobFilter: 'กรองตามหน้าที่',
    jobLinkHint:
      'ตัวกรองเปลี่ยนเฉพาะคนที่แสดง เปลี่ยนหน้าที่ในแถวของแต่ละคนตามรายการปัจจุบัน เมื่อลบหน้าที่และบันทึก จะลบบุคลากรของหน้าที่นั้นพร้อมการมอบหมายทีมและผู้รับผิดชอบ รายงานเดิมเก็บชื่อเดิม',
    lineModelsTitle: 'จับคู่สายและ Model',
    combinationExists: 'คู่นี้มีการตั้งค่าแล้ว',
    chooseJob: 'เลือกหน้าที่',
    choosePeople: 'เลือกบุคลากร',
    chooseJobFirst: 'เลือกหน้าที่เพื่อแสดงคนที่เพิ่มได้',
    selectedPeopleCount: 'เลือกบุคลากร · เลือกแล้ว {count} คน',
    selectAllPeople: 'เลือกทั้งหมด',
    clearPeople: 'ล้างที่เลือก',
    addStaffSelected: 'เพิ่มที่เลือก ({count})',
    noAssignedPeople: 'ยังไม่ได้จัดสรร',
    staffAddHint:
      'เลือกหน้าที่ ติ๊กหนึ่งคนหรือหลายคน แล้วกดเพิ่มที่เลือก แต่ละกะมีหลายคนในหน้าที่เดียวกันได้ กดบันทึกการตั้งค่าเพื่อเผยแพร่',
    noMorePeople: 'บุคลากรที่เปิดใช้งานในหน้าที่นี้ถูกเพิ่มในทีมนี้ครบแล้ว',
    noPeopleForJob: 'ยังไม่มีคนในหน้าที่นี้ สร้างคนในหน้าบุคลากรตามหน้าที่',
    noActivePeopleForJob: 'คนในหน้าที่นี้ปิดใช้งานอยู่ เปิดใช้งานในหน้าบุคลากรตามหน้าที่',
    manageJobPeople: 'เปิดบุคลากรในหน้าที่นี้',
    model: 'Model',
    allModels: 'ทุก Model',
    noUnits: 'เปิดคู่สาย + Model ในขั้นตอน 1 ก่อน',
    allJobs: 'ทุกหน้าที่',
    peopleTitle: 'บุคลากรตามหน้าที่',
    peopleDescription:
      'เลือกหน้าที่เพื่อสร้างและดูแลบุคลากร แล้วไปขั้นตอนที่ 4 เพื่อมอบหมายให้สาย',
    addPerson: 'เพิ่มบุคลากร',
    personName: 'ชื่อบุคลากร',
    personJob: 'หน้าที่',
    activePerson: 'เปิดใช้งาน',
    inactivePerson: 'ปิดใช้งานแล้ว',
    removePerson: 'ลบบุคลากร',
    noPeople: 'ยังไม่มีบุคลากรในหน้าที่นี้',
    noJobs: 'สร้างหน้าที่ในขั้นตอนที่ 1 ก่อนเพิ่มบุคลากร',
    outputStation: 'สถานีแหล่งผลผลิต',
    staffingTitle: 'มอบหมายบุคลากรให้สาย',
    staffingDescription:
      'เลือกสายการผลิต แล้วจัดสรรทีมกะกลางวัน กะกลางคืน และผู้รับผิดชอบตามหน้าที่ การจัดสรรใช้กับรุ่นใหม่ในสายนี้ด้วย',
    dayStaff: 'ทีม 5-Tigers กะเช้า',
    nightStaff: 'ทีม 5-Tigers กะกลางคืน',
    lineOwners: 'ผู้รับผิดชอบ',
    noLines: 'สร้างสายการผลิตในขั้นตอนที่ 1 ก่อน',
    allLines: 'ทุกสายการผลิต',
    inactiveHint:
      'บุคลากรที่ปิดใช้งานแต่เลือกไว้แล้วยังแสดงให้ตรวจสอบ แต่จะไม่เป็นค่าเริ่มต้นของบันทึกใหม่',
    defaultSnapshotHint:
      'บันทึกเดิมเก็บบุคลากร เป้าหมาย และรหัสการจับคู่เดิม การตั้งค่านี้ใช้เป็นค่าเริ่มต้นของบันทึกใหม่',
    noStation: 'ไม่ระบุสถานี',
    noJob: 'ไม่ระบุหน้าที่',
    removeMapping: 'ลบ',
    none: 'ไม่มี',
    actions: 'จัดการ',
    status: 'สถานะ',
    line: 'สายการผลิต',
    lineStaffingConflict:
      'การจัดสรรเดิมของสายนี้แตกต่างกัน โปรดเลือกชุดที่ต้องการใช้ทั้งสาย ข้อมูลเดิมและรายงานเก่ายังคงอยู่ บันทึกการตั้งค่าเพื่อใช้งาน',
    useStaffingProfile: 'ใช้ชุด {count} สำหรับสายนี้',
  },
};

function resolveLanguage(language) {
  const value = language || globalThis.document?.documentElement.lang || 'en';
  return value.startsWith('zh') ? 'zh' : value.startsWith('th') ? 'th' : 'en';
}

function labels(language) {
  const dictionary = workforceMessages[resolveLanguage(language)];
  return (key, params = {}) =>
    dictionary[key].replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? ''));
}

/** IDs are draft identifiers, not secrets; HTTP LAN browsers may lack randomUUID. */
export function createSettingsId(prefix = 'new', cryptoProvider = globalThis.crypto) {
  const suffix =
    cryptoProvider?.randomUUID?.() ||
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${suffix}`;
}

export const setupSteps = [
  'structure',
  'personnel',
  'staffing',
  'workforce',
  'groups',
  'alerts',
  'appearance',
];
export const setupTitleKeys = {
  groups: 'groupSettings',
  alerts: 'alertSettings',
};

function validCatalog(values) {
  return (
    Array.isArray(values) &&
    values.length > 0 &&
    values.length <= 200 &&
    values.every((value) => typeof value === 'string' && value.trim() && value.length <= 60) &&
    new Set(values.map((value) => value.trim().toLocaleLowerCase())).size === values.length
  );
}

/** Readiness is guidance, never a replacement for server configuration validation. */
export function scheduleReadiness(schedules) {
  const ranges = [];
  const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
  const minutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  for (const shift of ['day', 'night']) {
    const slots = schedules?.[shift];
    if (
      !Array.isArray(slots) ||
      !slots.length ||
      slots.length > 48 ||
      !slots.some((slot) => slot?.kind === 'production')
    )
      return false;
    for (const slot of slots) {
      if (
        !slot ||
        !['production', 'break'].includes(slot.kind) ||
        !timePattern.test(slot.start) ||
        !timePattern.test(slot.end)
      )
        return false;
      const start = minutes(slot.start),
        end = minutes(slot.end);
      const duration = (end - start + 1440) % 1440;
      if (!duration || duration > 720) return false;
      if (end > start) ranges.push([start, end]);
      else ranges.push([start, 1440], [0, end]);
    }
  }
  ranges.sort((a, b) => a[0] - b[0]);
  return ranges.every((range, index) => index === 0 || range[0] >= ranges[index - 1][1]);
}

/** Add/remove one existing directory person without rebuilding any other team's
 * assignments. Inactive selections remain removable but cannot be added anew. */
export function changeStaffAssignment(draft, unit, field, personId, add = true) {
  if (!['day', 'night', 'owners'].includes(field)) return false;
  const lineOnly = !Object.hasOwn(unit, 'model');
  const configured = lineOnly ? null : unitFor(draft, unit);
  if (lineOnly ? !draft.lines.includes(unit.line) : !configured) return false;
  const person = (draft.personnel || []).find((person) => person.id === personId);
  if (add && (!person?.active || !draft.jobs.includes(person.job))) return false;
  const staffing = lineOnly
    ? editableLineStaffing(draft, unit.line)
    : configured.staffing || {};
  if (!staffing) return false;
  const selected = staffing[field] || [];
  if (add ? selected.includes(personId) : !selected.includes(personId)) return false;
  if (configured) configured.staffing = staffing;
  staffing[field] = add ? [...selected, personId] : selected.filter((id) => id !== personId);
  return true;
}

/** Candidates are limited to one job and exclude people already in this role. */
export function staffCandidates(draft, unit, field, job) {
  if (
    (Object.hasOwn(unit, 'model') ? !unitFor(draft, unit) : !draft.lines.includes(unit.line)) ||
    !['day', 'night', 'owners'].includes(field) ||
    !draft.jobs.includes(job)
  )
    return [];
  const selected = staffingFor(draft, unit)[field] || [];
  return (draft.personnel || []).filter(
    (person) => person.active && person.job === job && !selected.includes(person.id),
  );
}

/** Validate the entire checkbox batch before changing the draft. This prevents
 * a stale/invalid selection from adding only part of a team. Other jobs, roles
 * and line/model combinations retain their existing assignments. */
export function addStaffAssignments(draft, unit, field, job, personIds) {
  if (!Array.isArray(personIds) || !personIds.length) return false;
  const available = new Set(
    staffCandidates(draft, unit, field, job).map((person) => person.id),
  );
  const ids = [...new Set(personIds)];
  if (ids.some((id) => !available.has(id))) return false;
  const configured = unitFor(draft, unit);
  const staffing = Object.hasOwn(unit, 'model')
    ? (configured.staffing ||= {})
    : editableLineStaffing(draft, unit.line);
  if (!staffing) return false;
  staffing[field] = [...(staffing[field] || []), ...ids];
  return true;
}

/** Only show the chosen job's unassigned people in a bounded checkbox list.
 * Checkboxes work with touch and keyboard without modifier keys. Rendering
 * filters pending selections against current candidates without mutating data. */
export function staffPickerMarkup({ draft, unit, field, job, personIds = [], esc, language }) {
  const text = labels(language);
  const candidates = listOrder(staffCandidates(draft, unit, field, job));
  const selected = new Set(Array.isArray(personIds) ? personIds : []);
  const count = candidates.filter((person) => selected.has(person.id)).length;
  const jobPeople = (draft.personnel || []).filter((person) => person.job === job);
  const needsPeople = draft.jobs.includes(job) && !jobPeople.some((person) => person.active);
  const emptyMessage = !draft.jobs.includes(job)
    ? 'chooseJobFirst'
    : !jobPeople.length
      ? 'noPeopleForJob'
      : needsPeople
        ? 'noActivePeopleForJob'
        : 'noMorePeople';
  return `<div class="staff-picker-heading"><span data-staff-selection-count aria-live="polite">${esc(text('selectedPeopleCount', { count }))}</span></div>
    <div class="staff-picker-tools">
      <button type="button" class="button ghost" data-action="staff-select-all" ${count === candidates.length ? 'disabled' : ''}>${esc(text('selectAllPeople'))}</button>
      <button type="button" class="button ghost" data-action="staff-clear-selection" ${count ? '' : 'disabled'}>${esc(text('clearPeople'))}</button>
    </div>
    <div class="staff-candidates" role="group" aria-label="${esc(text('choosePeople'))}">${
      candidates
        .map(
          (person) =>
            `<label class="staff-candidate"><input type="checkbox" data-staff-person value="${esc(person.id)}" ${selected.has(person.id) ? 'checked' : ''}><span>${esc(person.name)}</span></label>`,
        )
        .join('') ||
      `<p class="settings-empty">${esc(text(emptyMessage))}</p>${needsPeople ? `<button type="button" class="button staff-manage-people" data-action="staff-manage-people">${esc(text('manageJobPeople'))}</button>` : ''}`
    }</div>`;
}

const mappingKey = (row) =>
  JSON.stringify([productionKey(row), row.job || null, row.station || null]);
function validMapping(draft, row) {
  return (
    draft.lines.includes(row.line) &&
    (!draft.models || (draft.models.includes(modelOf(row)) && !!unitFor(draft, row))) &&
    !!(row.job || row.station) &&
    (!row.job || draft.jobs.includes(row.job)) &&
    (!row.station || draft.stations.includes(row.station))
  );
}

export function setupReadiness(draft) {
  const structure =
    ['lines', 'jobs', 'stations'].every((key) => validCatalog(draft[key])) &&
    (!draft.productionUnits ||
      draft.productionUnits.every(
        (unit) => draft.lines.includes(unit.line) && draft.models.includes(unit.model),
      )) &&
    scheduleReadiness(draft.schedules) &&
    Object.values(draft.lineSchedules || {}).every(scheduleReadiness) &&
    (draft.scheduleTemplates || []).every((template) => scheduleReadiness(template.schedules));
  const people = draft.personnel || [];
  const validPeople =
    people.length > 0 &&
    people.every(
      (person) =>
        person.id &&
        typeof person.name === 'string' &&
        person.name.trim() &&
        person.name.length <= 200 &&
        (!person.active || draft.jobs.includes(person.job)),
    ) &&
    new Set(people.map((person) => person.id)).size === people.length;
  const activeIds = new Set(
    people.filter((person) => person.active).map((person) => person.id),
  );
  const staffing =
    validPeople &&
    draft.lines.length > 0 &&
    draft.lines.every((line) =>
      ['day', 'night', 'owners'].every((field) => {
        const assigned = staffingFor(draft, { line })[field] || [];
        return (
          assigned.some((id) => activeIds.has(id)) &&
          assigned.every((id) => people.some((person) => person.id === id))
        );
      }),
    );
  const rows = (draft.rows || []).filter((row) => row.active);
  const workforce =
    rows.length > 0 &&
    rows.every((row) => validMapping(draft, row)) &&
    new Set(rows.map(mappingKey)).size === rows.length &&
    productionUnits(draft).every((unit) =>
      rows.some((row) => productionKey(row) === productionKey(unit)),
    );
  const targets =
    productionUnits(draft).length > 0 &&
    productionUnits(draft).every((unit) => {
      const target = lineDailyTarget(draft, unit.line, unit.model);
      return Number.isSafeInteger(target) && target >= 0 && target <= 99999999;
    });
  return {
    structure,
    personnel: !!validPeople && people.some((person) => person.active),
    staffing,
    workforce,
    targets,
    groups: !!draft.monitoring?.groups?.length,
    alerts: !!draft.monitoring?.rules?.length,
    appearance: true,
  };
}

/** Navigation depends only on data a page actually needs, never all earlier
 * completion badges. In particular targets need no people or station mappings. */
export function setupAccess(draft) {
  const lines = validCatalog(draft.lines);
  const jobs = validCatalog(draft.jobs);
  const needed = {
    structure: [],
    targets:
      lines &&
      scheduleReadiness(draft.schedules) &&
      Object.values(draft.lineSchedules || {}).every(scheduleReadiness) &&
      (draft.scheduleTemplates || []).every((template) => scheduleReadiness(template.schedules))
        ? []
        : ['structure'],
    personnel: jobs ? [] : ['structure'],
    staffing: lines ? [] : ['structure'],
    workforce: lines ? [] : ['structure'],
    groups: [],
    alerts: [],
    appearance: [],
  };
  return Object.fromEntries(
    setupSteps.map((key) => [key, { enabled: needed[key].length === 0, missing: needed[key] }]),
  );
}

/** Change a mapping atomically; a failed edit leaves both the row and its ID intact. */
export function updateMapping(draft, index, patch) {
  const row = draft.rows[index];
  if (
    !row ||
    row.deleted ||
    !Object.keys(patch).every((key) =>
      ['model', 'job', 'station', 'active', 'hasOutput'].includes(key),
    ) ||
    (Object.hasOwn(patch, 'hasOutput') && typeof patch.hasOutput !== 'boolean')
  )
    return { ok: false, code: 'errMapping' };
  const next = { ...row, ...patch };
  if (next.active) {
    if (!validMapping(draft, next)) return { ok: false, code: 'errMapping' };
    if (
      draft.rows.some(
        (other, otherIndex) =>
          otherIndex !== index && other.active && mappingKey(other) === mappingKey(next),
      )
    )
      return { ok: false, code: 'errDuplicateMapping' };
  }
  if (patch.model && modelOf(row) !== patch.model) {
    // Preserve the old ID and opposite-shift snapshots when changing model.
    row.active = false;
    draft.rows.push({ ...next, id: createSettingsId(), model: patch.model });
  } else Object.assign(row, patch);
  if (
    (!row.active || !stationHasOutput(row)) &&
    draft.monitoring?.outputSources?.[row.line] === row.id
  )
    draft.monitoring.outputSources[row.line] = 'all';
  if (
    (!row.active || !stationHasOutput(row)) &&
    draft.monitoring?.unitOutputSources?.[productionKey(row)] === row.id
  )
    draft.monitoring.unitOutputSources[productionKey(row)] = 'all';
  return { ok: true };
}

/** Delete current configuration separately from temporarily disabling it.
 * Saved IDs remain internal tombstones so reports keep their original identity;
 * adding the same station later creates a new ID and fresh reporting defaults. */
export function removeMapping(draft, index) {
  if (!Number.isInteger(index) || index < 0) return { ok: false, code: 'errMapping' };
  const row = draft.rows[index];
  const result = updateMapping(draft, index, { active: false });
  if (!result.ok) return result;
  if (typeof row.id === 'string') draft.rows.splice(index, 1);
  else row.deleted = true;
  return { ok: true };
}

/** Both the directory and its filters use current job catalogs only. */
export function workforceSettingsMarkup({ draft, esc, icon, language, selectedJob = null }) {
  const text = labels(language);
  const people = draft.personnel || [];
  const jobs = listOrder(draft.jobs);
  const job = selectedJob === '' || jobs.includes(selectedJob) ? selectedJob : jobs[0] || '';
  const panels = jobs
    .filter((value) => !job || value === job)
    .map((job) => {
      const members = people
        .map((person, index) => ({ person, index }))
        .filter(({ person }) => person.job === job);
      const sortedMembers = listOrder(members);
      return `<section class="panel personnel-panel">
      <div class="panel-heading">
        <h3>${esc(job)}</h3>
        <button type="button" class="button" data-workforce-action="add-person" data-person-job="${esc(job)}">${icon('plus')}${esc(text('addPerson'))}</button>
      </div>
      <div class="personnel-list">${
        sortedMembers
          .map(
            ({ person, index }) => `<div class="personnel-row">
        <label><span>${esc(text('personName'))}</span><input id="person-name-${index}" data-person-field="name" data-person-index="${index}" value="${esc(person.name)}" maxlength="200" required></label>
        <label><span>${esc(text('personJob'))}</span><select data-person-field="job" data-person-index="${index}" aria-label="${esc(text('personJob') + ' · ' + person.name)}">${listOrder(
          draft.jobs,
        )
          .map(
            (value) =>
              `<option value="${esc(value)}" ${value === person.job ? 'selected' : ''}>${esc(value)}</option>`,
          )
          .join('')}</select></label>
        <label class="switch-label"><input type="checkbox" data-person-field="active" data-person-index="${index}" ${person.active ? 'checked' : ''}><span>${esc(text('activePerson'))}</span></label>
        <button type="button" class="icon-button" data-workforce-action="remove-person" data-person-index="${index}" aria-label="${esc(text('removePerson'))}: ${esc(person.name)}">${icon('trash')}</button>
      </div>`,
          )
          .join('') || `<p class="settings-empty">${esc(text('noPeople'))}</p>`
      }</div>
    </section>`;
    })
    .join('');
  return `<div class="settings-section-heading"><div><h2>${esc(text('peopleTitle'))}</h2><p>${esc(text('peopleDescription'))}</p></div></div>
    <div class="panel target-filter"><label for="person-job-filter">${esc(text('jobFilter'))}</label><select id="person-job-filter" data-person-job-filter><option value="" ${job === '' ? 'selected' : ''}>${esc(text('allJobs'))}</option>${listOrder(
      draft.jobs,
    )
      .map(
        (value) =>
          `<option value="${esc(value)}" ${value === job ? 'selected' : ''}>${esc(value)}</option>`,
      )
      .join('')}</select></div>
    <p class="form-hint">${esc(text('jobLinkHint'))}</p>
    ${panels || `<div class="calculation-note">${icon('info')}<span>${esc(text('noJobs'))}</span></div>`}
    <p class="form-hint">${esc(text('defaultSnapshotHint'))}</p>`;
}

/** Line/model filtering changes only visibility. Team edits are explicit adds
 * and removals; no unselected directory people are rendered as a long list. */
export function lineStaffingMarkup({
  draft,
  esc,
  icon,
  language,
  selectedLine = null,
  choices = {},
}) {
  const text = labels(language);
  const lines = listOrder(draft.lines);
  const line =
    selectedLine === '' || lines.includes(selectedLine) ? selectedLine : lines[0] || '';
  const units = lines.map((line) => ({ line }));
  const people = new Map((draft.personnel || []).map((person) => [person.id, person]));
  const fields = { day: 'dayStaff', night: 'nightStaff', owners: 'lineOwners' };
  const cards = units
    .filter((unit) => !line || unit.line === line)
    .map((unit) => {
      const key = JSON.stringify([unit.line]);
      const profiles = lineStaffingProfiles(draft, unit.line);
      const overridden = Object.hasOwn(draft.lineStaffingOverrides || {}, unit.line);
      if (!overridden && profiles.length > 1) {
        const describe = (profile) =>
          Object.entries(fields)
            .map(
              ([role, label]) =>
                `${text(label)}: ${(profile[role] || []).map((id) => people.get(id)?.name || id).join(', ') || text('none')}`,
            )
            .join(' / ');
        return `<section class="panel staff-line-panel"><h3>${esc(unit.line)}</h3><p role="status">${esc(text('lineStaffingConflict'))}</p>${profiles.map((profile, index) => `<div class="staff-profile-choice"><p>${esc(describe(profile))}</p><button type="button" class="button" data-action="resolve-line-staffing" data-staff-line="${esc(unit.line)}" data-staff-profile="${index}">${esc(text('useStaffingProfile', { count: index + 1 }))}</button></div>`).join('')}</section>`;
      }
      const staffing = staffingFor(draft, unit);
      const roles = Object.entries(fields)
        .map(([field, label]) => {
          const choice = choices[JSON.stringify([key, field])] || {};
          // Use the master list directly: a new/empty job must remain selectable
          // so managers can see why no names are available and open its roster.
          const jobs = listOrder(draft.jobs);
          const job = jobs.includes(choice.job) ? choice.job : '';
          const candidates = listOrder(staffCandidates(draft, unit, field, job));
          const allAssigned =
            job &&
            !candidates.length &&
            (draft.personnel || []).some((person) => person.job === job && person.active);
          const selectedIds = candidates
            .filter((person) => (choice.people || []).includes(person.id))
            .map((person) => person.id);
          return (
            '<fieldset class="staff-assignment" data-staff-unit="' +
            esc(key) +
            '" data-staff-role="' +
            field +
            '"><legend>' +
            esc(text(label)) +
            '</legend>' +
            '<div class="staff-add-controls"><label>' +
            esc(text('personJob')) +
            '<select data-staff-job><option value="">' +
            esc(text('chooseJob')) +
            '</option>' +
            jobs
              .map(
                (value) =>
                  '<option value="' +
                  esc(value) +
                  '" ' +
                  (value === job ? 'selected' : '') +
                  '>' +
                  esc(value) +
                  '</option>',
              )
              .join('') +
            '</select></label>' +
            '<div class="staff-person-picker">' +
            staffPickerMarkup({
              draft,
              unit,
              field,
              job,
              personIds: selectedIds,
              esc,
              language,
            }) +
            '</div>' +
            '<button type="button" class="button" data-action="add-staff-person" ' +
            (selectedIds.length ? '' : 'disabled') +
            '>' +
            icon('plus') +
            '<span data-staff-add-label>' +
            esc(text('addStaffSelected', { count: selectedIds.length })) +
            '</span>' +
            '</button></div>' +
            '<p class="staff-add-hint" data-staff-add-hint>' +
            esc(text(allAssigned ? 'noMorePeople' : 'staffAddHint')) +
            '</p>' +
            '<ul class="staff-assigned-list">' +
            (staffing[field] || [])
              .map((id) => {
                const person = people.get(id);
                return (
                  '<li><span><strong>' +
                  esc(person?.name || id) +
                  '</strong><small>' +
                  esc(person?.job || text('noJob')) +
                  (!person?.active ? ' · ' + esc(text('inactivePerson')) : '') +
                  '</small></span><button type="button" class="icon-button" data-action="remove-staff-person" data-person-id="' +
                  esc(id) +
                  '" aria-label="' +
                  esc(text('removePerson') + ' · ' + (person?.name || id)) +
                  '">' +
                  icon('close') +
                  '</button></li>'
                );
              })
              .join('') +
            '</ul>' +
            (!(staffing[field] || []).length
              ? '<p class="settings-empty">' + esc(text('noAssignedPeople')) + '</p>'
              : '') +
            '</fieldset>'
          );
        })
        .join('');
      return (
        '<section class="panel staff-line-panel" data-staffing-unit="' +
        esc(key) +
        '"><div class="panel-heading"><h3>' +
        esc(unit.line) +
        '</h3></div><div class="line-staffing-grid">' +
        roles +
        '</div>' +
        '</section>'
      );
    })
    .join('');
  return (
    '<div class="settings-section-heading"><div><h2>' +
    esc(text('staffingTitle')) +
    '</h2><p>' +
    esc(text('staffingDescription')) +
    '</p></div></div>' +
    '<div class="panel staffing-filters"><label>' +
    esc(text('line')) +
    '<select data-staffing-line-filter><option value="">' +
    esc(text('allLines')) +
    '</option>' +
    lines
      .map(
        (value) =>
          '<option value="' +
          esc(value) +
          '" ' +
          (value === line ? 'selected' : '') +
          '>' +
          esc(value) +
          '</option>',
      )
      .join('') +
    '</select></label></div>' +
    (cards ||
      '<div class="calculation-note">' +
        icon('info') +
        '<span>' +
        esc(text('noUnits')) +
        '</span></div>') +
    '<p class="form-hint">' +
    esc(text('inactiveHint')) +
    '</p>'
  );
}

const planNumber = (value) =>
  value == null || !Number.isFinite(value) ? '—' : String(Number(value.toFixed(2)));
function updatePlannedPreview(draft, element) {
  const { lineTarget, targetModel } = element.dataset;
  for (const output of element.closest?.('tr')?.querySelectorAll('[data-planned-scope]') ||
    []) {
    const plan = plannedProduction(
      draft,
      lineDailyTarget(draft, lineTarget, targetModel),
      lineTarget,
      output.dataset.plannedScope,
    );
    output.textContent = planNumber(plan[output.dataset.plannedField]);
  }
}

function shiftTarget(draft, line, shift, model) {
  const target = lineDailyTarget(draft, line, model);
  if (!Number.isInteger(target) || target < 0 || target > 99999999) return '—';
  return allocateDailyTarget(draft, target, line)
    .filter((slot) => slot.shift === shift)
    .reduce((sum, slot) => sum + slot.target, 0);
}

/** Numbers remain unrounded; invalid fractions must fail normal config validation. */
export function handleWorkforceChange(draft, element) {
  if (!element?.dataset) return false;
  const data = element.dataset;
  if (data.personField !== undefined) {
    const index = Number(data.personIndex);
    if (!Number.isInteger(index) || index < 0 || data.personIndex === '') return false;
    const person = draft.personnel?.[index];
    if (!person || !['name', 'job', 'active'].includes(data.personField)) return false;
    if (data.personField === 'job' && !draft.jobs.includes(element.value)) return false;
    if (data.personField === 'active' && element.checked && !draft.jobs.includes(person.job))
      return false;
    person[data.personField] =
      data.personField === 'active' ? element.checked : element.value.trim();
    return true;
  }
  if (data.lineTarget !== undefined) {
    if (!draft.lines.includes(data.lineTarget)) return false;
    if (data.targetModel !== undefined) {
      const unit = unitFor(draft, { line: data.lineTarget, model: data.targetModel });
      if (!unit) return false;
      unit.dailyTarget = element.value.trim() === '' ? null : Number(element.value);
      updatePlannedPreview(draft, element);
      for (const output of element.closest?.('tr')?.querySelectorAll('[data-target-preview]') ||
        [])
        output.textContent = shiftTarget(
          draft,
          data.lineTarget,
          output.dataset.targetPreview,
          data.targetModel,
        );
      return true;
    }
    draft.lineTargetOverrides ||= {};
    Object.defineProperty(draft.lineTargetOverrides, data.lineTarget, {
      value: element.value.trim() === '' ? null : Number(element.value),
      writable: true,
      enumerable: true,
      configurable: true,
    });
    updatePlannedPreview(draft, element);
    for (const output of element.closest?.('tr')?.querySelectorAll('[data-target-preview]') ||
      [])
      output.textContent = shiftTarget(draft, data.lineTarget, output.dataset.targetPreview);
    return true;
  }
  return false;
}

/** Removing a person clears current assignments, never saved production snapshots. */
export function handleWorkforceAction(draft, button) {
  const data = button?.dataset;
  if (!data?.workforceAction) return { handled: false };
  if (data.workforceAction === 'add-person') {
    const job = data.personJob || draft.jobs[0];
    if (!draft.jobs.includes(job)) return { handled: true, rerender: false };
    draft.personnel ||= [];
    const index = draft.personnel.length;
    draft.personnel.push({
      id: createSettingsId('person'),
      name: '',
      job,
      active: true,
    });
    return { handled: true, rerender: true, focusId: `person-name-${index}` };
  }
  if (data.workforceAction === 'remove-person') {
    const index = Number(data.personIndex);
    if (
      !Number.isInteger(index) ||
      index < 0 ||
      data.personIndex === '' ||
      index >= (draft.personnel?.length || 0)
    )
      return { handled: true, rerender: false };
    removePersonnel(draft, [draft.personnel[index].id]);
    return { handled: true, rerender: true };
  }
  return { handled: false };
}
