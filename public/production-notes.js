import {
  issuePresets,
  issueLabel,
  issueDescription,
  issueIconMarkup,
} from './issue-presets.js';

export const noteCopy = {
  zh: {
    issueTarget: '記錄對象（產線／工站／機種／工單）',
    period: '日期／時段',
    save: '儲存',
    issue: '新增異常',
    issues: '異常紀錄',
    description: '異常說明',
    select: '選擇異常（可多選）',
    chosen: '已選擇 {count} 項',
    issueHelp: '選擇對象、時段與異常後儲存；說明可在下方每筆紀錄中填寫。',
    lineStation: '產線／工站',
    modelMo: '機種／工單',
    operatorTime: '操作者／操作時間',
    status: '狀態',
    actions: '操作',
    active: '有效',
    issueName: '異常',
    void: '撤銷',
    voided: '已撤銷',
    by: '操作者',
    none: '尚無紀錄',
    saved: '已儲存',
    saving: '儲存中…',
    error: '無法儲存，請檢查欄位；輸入內容已保留。',
  },
  en: {
    issueTarget: 'Line / station / model / MO',
    period: 'Date / period',
    save: 'Save',
    issue: 'Add issues',
    issues: 'Issue history',
    description: 'Issue description',
    select: 'Select issues (multiple)',
    chosen: '{count} selected',
    issueHelp:
      'Choose a target, period and issues, then save. Enter descriptions in each record below.',
    lineStation: 'Line / station',
    modelMo: 'Model / MO',
    operatorTime: 'Operator / operation time',
    status: 'Status',
    actions: 'Actions',
    active: 'Active',
    issueName: 'Issue',
    void: 'Revoke',
    voided: 'Revoked',
    by: 'Operator',
    none: 'No entries',
    saved: 'Saved',
    saving: 'Saving…',
    error: 'Unable to save. Check the fields; your input has been kept.',
  },
  th: {
    issueTarget: 'ไลน์ / สถานี / รุ่น / ใบสั่งผลิต',
    period: 'วันที่ / ช่วงเวลา',
    save: 'บันทึก',
    issue: 'เพิ่มปัญหา',
    issues: 'ประวัติปัญหา',
    description: 'รายละเอียดปัญหา',
    select: 'เลือกหลายปัญหา',
    chosen: 'เลือกแล้ว {count} รายการ',
    issueHelp: 'เลือกไลน์ ช่วงเวลาและปัญหาแล้วบันทึก กรอกรายละเอียดในแต่ละรายการด้านล่าง',
    lineStation: 'ไลน์ / สถานี',
    modelMo: 'รุ่น / ใบสั่งผลิต',
    operatorTime: 'ผู้ดำเนินการ / เวลาดำเนินการ',
    status: 'สถานะ',
    actions: 'การดำเนินการ',
    active: 'มีผล',
    issueName: 'ปัญหา',
    void: 'ยกเลิก',
    voided: 'ยกเลิกแล้ว',
    by: 'ผู้ดำเนินการ',
    none: 'ไม่มีรายการ',
    saved: 'บันทึกแล้ว',
    saving: 'กำลังบันทึก…',
    error: 'บันทึกไม่ได้ โปรดตรวจสอบช่องกรอก ข้อมูลที่กรอกยังคงอยู่',
  },
};

/** Draft state survives saved-data polling and language changes. */
export function createProductionNotes({ container, api, esc, icon = () => '', onSaved }) {
  let data,
    context = {},
    scope = '',
    busy = false,
    message = '',
    draft = { issues: {}, edits: {}, editBases: {} };
  const copy = () => noteCopy[context.language] || noteCopy.en;
  const targetKey = (target) =>
    JSON.stringify([target.line, target.group, target.model ?? null, target.mo ?? null]);
  const label = (target) =>
    [target.line, target.group, target.model, target.mo].filter(Boolean).join(' · ');
  const time = (entry) =>
    new Date(entry.startAt).toLocaleString(
      context.language === 'zh'
        ? 'zh-TW'
        : context.language === 'th'
          ? 'th-TH-u-ca-gregory'
          : 'en-GB',
      { timeZone: 'Asia/Bangkok' },
    );
  const stamp = (value) => (value ? time({ startAt: Date.parse(value) }) : '—');
  const presetIcon = (preset) =>
    issueIconMarkup(
      context.notesConfig.issuePresets?.find((item) => item.id === preset.id) || preset,
      esc,
      icon,
    );
  function targets() {
    return data.stationSeries.map((station) => ({
      line: station.line,
      group: station.group,
      model: data.filters?.model || context.model || null,
      mo: data.filters?.mo || null,
    }));
  }
  function selected() {
    return (
      targets().find((target) => targetKey(target) === draft.issues.target) || targets()[0]
    );
  }
  function fields() {
    const t = copy(),
      target = selected();
    const periods =
      data.stationSeries
        .find((station) => station.line === target?.line && station.group === target?.group)
        ?.hours.filter((hour) => hour.state !== 'future') || [];
    const start = periods.some((hour) => String(hour.startAt) === draft.issues.startAt)
      ? draft.issues.startAt
      : String(periods.at(-1)?.startAt || '');
    return `<label>${esc(t.issueTarget)}<select data-note-field="target" data-note-kind="issues">${targets()
      .map(
        (item) =>
          `<option value="${esc(targetKey(item))}" ${item === target ? 'selected' : ''}>${esc(label(item))}</option>`,
      )
      .join(
        '',
      )}</select></label><label>${esc(t.period)}<select data-note-field="startAt" data-note-kind="issues">${periods.map((hour) => `<option value="${hour.startAt}" ${String(hour.startAt) === start ? 'selected' : ''}>${esc(hour.calendarDate + ' ' + hour.start + '–' + hour.end)}</option>`).join('')}</select></label>`;
  }
  function canSubmit() {
    if (!draft.issues.selected?.length) return false;
    const target = selected();
    return !!data.stationSeries
      .find((station) => station.line === target?.line && station.group === target?.group)
      ?.hours.some((hour) => hour.state !== 'future');
  }
  function selectionLabel() {
    return draft.issues.selected?.length
      ? copy().chosen.replace('{count}', draft.issues.selected.length)
      : copy().select;
  }
  function markup(next, nextContext) {
    data = next;
    context = nextContext;
    const nextScope = JSON.stringify([
      context.siteId,
      context.date,
      context.shift,
      context.line,
      context.model,
      data.filters?.model,
      data.filters?.mo,
      data.stationSeries.map((station) => [station.line, station.group]),
    ]);
    if (scope !== nextScope) {
      scope = nextScope;
      draft = { issues: {}, edits: {}, editBases: {} };
      message = '';
    }
    if (!context.notesConfig?.productionNotesSupported) return '';
    const t = copy(),
      enabled = context.canAnnotate;
    const issueForm = enabled
      ? `<div class="note-editor"><h4>${esc(t.issue)}</h4><form data-note-form="issues"><div class="note-fields">${fields()}<div class="note-issue-field"><span>${esc(t.select)}</span><details class="note-issue-picker" data-note-panel="picker"><summary data-note-selection>${esc(selectionLabel())}</summary><div class="note-issue-options"><div class="note-issue-choices">${issuePresets(
          context.notesConfig,
        )
          .filter((preset) => preset.active)
          .map(
            (preset) =>
              `<label data-note-choice-label title="${esc(issueLabel(preset, context.language))}"><input type="checkbox" data-note-choice="${esc(preset.id)}" ${draft.issues.selected?.includes(preset.id) ? 'checked' : ''}>${presetIcon(preset)}<span class="note-choice-name">${esc(issueLabel(preset, context.language))}</span></label>`,
          )
          .join(
            '',
          )}</div></div></details></div></div><div class="note-form-actions"><button class="button primary" ${busy || !canSubmit() ? 'disabled' : ''}>${esc(busy ? t.saving : t.save)}</button></div></form></div>`
      : '';
    return `<section class="production-note-section" aria-label="${esc(t.issues)}"><section class="production-note-block" data-note-block="issues"><header><h3>${esc(t.issues)}</h3><p>${esc(t.issueHelp)}</p></header>${issueForm}<p data-note-message="issues" role="status">${esc(message)}</p>${historyTable(data.issueHistory || data.issues || [], enabled)}</section></section>`;
  }

  function historyTable(entries, enabled) {
    const t = copy();
    const headings = [
      t.period,
      t.lineStation,
      t.modelMo,
      t.issueName,
      t.description,
      t.operatorTime,
      t.status,
      t.actions,
    ];
    const rows = entries
      .map((entry) => {
        const revoke =
          enabled && !entry.voided
            ? `<button type="button" class="button" data-note-void="${esc(entry.id)}" ${busy ? 'disabled' : ''}>${esc(t.void)}</button>`
            : '';
        const description =
          enabled && !entry.voided
            ? `<form class="note-edit" data-note-edit="${esc(entry.id)}"><input type="text" aria-label="${esc(t.description + ' · ' + issueLabel(entry.preset, context.language))}" maxlength="2000" data-note-edit-description="${esc(entry.id)}" value="${esc((draft.edits[entry.id] ?? entry.description ?? '').replace(/[\r\n]+/g, ' '))}"><button class="button" ${busy ? 'disabled' : ''}>${esc(t.save)}</button></form>`
            : esc(entry.description || issueDescription(entry.preset, context.language) || '—');
        const values = `<td><span class="note-issue-name">${presetIcon(entry.preset)}${esc(issueLabel(entry.preset, context.language))}</span></td><td class="note-description-cell">${description}</td>`;
        return `<tr data-note-entry="${esc(entry.id)}" class="${entry.voided ? 'is-voided' : ''}"><td>${esc(time(entry))}</td><td><strong>${esc(entry.line || '—')}</strong><small>${esc(entry.group || '—')}</small></td><td>${esc(entry.model || '—')}<small>${esc(entry.mo || '—')}</small></td>${values}<td class="note-operation">${esc(entry.created_by)}<time datetime="${esc(entry.created_at)}">${esc(stamp(entry.created_at))}</time></td><td><span class="note-status">${esc(entry.voided ? t.voided : t.active)}</span>${entry.voided ? `<small>${esc(t.by + ': ' + entry.voided_by)}</small><time datetime="${esc(entry.voided_at)}">${esc(stamp(entry.voided_at))}</time>` : ''}</td><td class="note-record-actions">${revoke || '—'}</td></tr>`;
      })
      .join('');
    return `<div class="note-record-table table-scroll" data-note-records="issues" tabindex="0" role="region" aria-label="${esc(t.issues)}"><table><caption>${esc(t.issues)}</caption><thead><tr>${headings.map((heading) => `<th scope="col">${esc(heading)}</th>`).join('')}</tr></thead><tbody>${rows || `<tr><td colspan="${headings.length}" class="note-empty">${esc(t.none)}</td></tr>`}</tbody></table></div>`;
  }
  function updateMessage() {
    for (const node of container.querySelectorAll('[data-note-message]'))
      node.textContent = message;
  }
  container.addEventListener('input', (event) => {
    const el = event.target;
    if (el.dataset.noteEditDescription) {
      const id = el.dataset.noteEditDescription;
      draft.editBases[id] ??= data.issues.find((entry) => entry.id === id)?.description || '';
      draft.edits[id] = el.value;
    }
    if (el.dataset.noteField) {
      draft.issues[el.dataset.noteField] = el.value;
      delete draft.issues.requestId;
    }
  });
  container.addEventListener('change', (event) => {
    const el = event.target;
    if (el.dataset.noteField === 'target') {
      draft.issues.target = el.value;
      const target = selected(),
        periods =
          data.stationSeries
            .find((station) => station.line === target?.line && station.group === target?.group)
            ?.hours.filter((hour) => hour.state !== 'future') || [];
      const field = el.closest('form').querySelector('[data-note-field="startAt"]');
      field.innerHTML = periods
        .map(
          (hour) =>
            `<option value="${hour.startAt}">${esc(hour.calendarDate + ' ' + hour.start + '–' + hour.end)}</option>`,
        )
        .join('');
      field.value = String(periods.at(-1)?.startAt || '');
      draft.issues.startAt = field.value;
      el.closest('form').querySelector('button').disabled = busy || !canSubmit();
    }
    if (event.target.dataset.noteChoice) {
      draft.issues.selected = [...container.querySelectorAll('[data-note-choice]:checked')].map(
        (el) => el.dataset.noteChoice,
      );
      delete draft.issues.requestId;
      container.querySelector('[data-note-selection]').textContent = selectionLabel();
      el.closest('form').querySelector('button').disabled = busy || !canSubmit();
    }
  });
  async function save(path, input, after) {
    if (busy || !context.canAnnotate) return;
    busy = true;
    message = copy().saving;
    updateMessage();
    for (const el of container.querySelectorAll(
      '[data-note-form] button,[data-note-edit] button,[data-note-void]',
    ))
      el.disabled = true;
    try {
      await api(path, {
        method: 'POST',
        headers: { 'X-Site-ID': String(context.siteId) },
        body: JSON.stringify(input),
      });
      after?.();
      message = copy().saved;
      await onSaved();
    } catch (error) {
      message = copy().error + ' ' + error.message;
    } finally {
      busy = false;
      updateMessage();
      for (const el of container.querySelectorAll(
        '[data-note-form] button,[data-note-edit] button,[data-note-void]',
      ))
        el.disabled = false;
      for (const form of container.querySelectorAll('[data-note-form]'))
        form.querySelector('button').disabled = !canSubmit();
    }
  }
  container.addEventListener('submit', (event) => {
    const form = event.target;
    if (!form.matches('[data-note-form],[data-note-edit]')) return;
    event.preventDefault();
    if (form.dataset.noteEdit) {
      const entry = data.issues.find((entry) => entry.id === form.dataset.noteEdit);
      if (!entry || entry.voided) return;
      void save(
        '/api/production/issues/' + entry.id + '/edit',
        {
          description: draft.edits[entry.id] ?? entry.description,
          expectedDescription: draft.editBases[entry.id] ?? entry.description,
        },
        () => {
          delete draft.edits[entry.id];
          delete draft.editBases[entry.id];
        },
      );
      return;
    }
    const target = selected();
    const line = context.notesConfig.mes.lines.find((line) => line.name === target?.line);
    const group = line?.groups.find((group) => group.mesName === target?.group);
    if (!line || !group) return;
    const values = Object.fromEntries(
      [...form.querySelectorAll('[data-note-field]')].map((el) => [
        el.dataset.noteField,
        el.value,
      ]),
    );
    draft.issues.requestId ||= crypto.randomUUID();
    const body = {
      date: context.date,
      lineId: line.id,
      groupId: group.id,
      model: target.model,
      mo: target.mo,
      startAt: Number(values.startAt),
      requestId: draft.issues.requestId,
      issues: (draft.issues.selected || []).map((issueId) => ({ issueId, description: '' })),
    };
    void save('/api/production/issues', body, () => {
      draft.issues = {};
    });
  });
  container.addEventListener('click', (event) => {
    const button = event.target.closest('[data-note-void]');
    if (button) void save('/api/production/issues/' + button.dataset.noteVoid + '/void', {});
  });
  container.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    const picker = event.target.closest('.note-issue-picker[open]');
    if (picker) {
      picker.open = false;
      picker.querySelector('summary').focus();
      event.stopPropagation();
    }
  });
  container.ownerDocument?.addEventListener('click', (event) => {
    const picker = container.querySelector('.note-issue-picker[open]');
    if (picker && !picker.contains(event.target)) picker.open = false;
  });
  return { markup };
}
