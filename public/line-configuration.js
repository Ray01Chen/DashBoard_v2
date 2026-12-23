import { normalizeMesConfig, outputStationGroups, outputChoices } from './mes-config.js';
import { bulkChoiceMarkup } from './choice-bulk.js';
import { productionUnits, staffingFor } from './production-models.js';
import { plannedProduction } from './production-targets.js';
import { listOrder, sortByName } from './list-order.js';

export const lineConfigurationMessages = {
  en: {
    title: 'Line configuration',
    line: 'Line',
    target: 'Daily target',
    outputStation: 'Output source stations',
    outputHint:
      'Line output is the sum of the checked stations. None checked means not configured.',
    outputUnconfigured: 'Not configured',
    outputManual: 'Set manually',
    outputPreset: 'Default: {keywords}',
    people: 'People',
    owners: 'Owners',
    configurePeople: 'Line personnel assignments',
    noMatches: 'No matching options.',
    noStations: 'No stations with output from the API yet.',
    unassigned: 'Unassigned',
    stations: 'Stations on this line (GROUP_NAME)',
    countsOutput: 'Counts toward output',
    detailDefault: 'Detail default',
    empty: 'No stations reported by the API for this line yet.',
    noLines: 'Create a line in master data first.',
    searchLine: 'Search or choose a line',
    invalidChoice: 'Choose an item from the list.',
    all: 'Whole day',
    day: 'Day',
    night: 'Night',
    plannedUPH: 'Planned UPH',
    effectiveHours: 'Productive hours',
    targetHint: 'Blank means not configured; zero is a valid target.',
    mixedTarget: 'Legacy targets differ. Enter the intended line target.',
    editorSaved: 'Showing saved configuration',
    editorDraft: 'Unsaved changes',
    outputSelected: '{count} stations',
    stationsHint: 'Stations come from the API (GROUP_NAME) and update automatically.',
  },
  zh: {
    title: '產線配置',
    line: '產線',
    target: '每日目標',
    outputStation: '產量來源站點',
    outputHint: '產線產量是勾選站點的加總；都不勾選代表未配置。',
    outputUnconfigured: '未配置',
    outputManual: '手動設定',
    outputPreset: '已預設：{keywords}',
    people: '人員',
    owners: '負責人',
    configurePeople: '產線人員配置',
    noMatches: '沒有符合的選項。',
    noStations: 'API 尚未回傳可計入產量的站點。',
    unassigned: '未分配',
    stations: '本線站點（GROUP_NAME）',
    countsOutput: '計入產量',
    detailDefault: '細節預設',
    empty: 'API 尚未回傳這條產線的站點。',
    noLines: '請先在基礎資料建立產線。',
    searchLine: '輸入搜尋或選擇產線',
    invalidChoice: '請從清單選擇有效項目。',
    all: '全日',
    day: '早班',
    night: '晚班',
    plannedUPH: '計畫 UPH',
    effectiveHours: '有效工時',
    targetHint: '空白代表未配置，0 為有效目標。',
    mixedTarget: '既有目標不同，請輸入這條線的每日目標。',
    editorSaved: '目前顯示已儲存配置',
    editorDraft: '尚有未儲存變更',
    outputSelected: '{count} 個站點',
    stationsHint: '站點來自 API 回傳的 GROUP_NAME，會自動更新。',
  },
  th: {
    title: 'ตั้งค่าสายการผลิต',
    line: 'สายการผลิต',
    target: 'เป้าหมายรายวัน',
    outputStation: 'สถานีต้นทางผลผลิต',
    outputHint: 'ผลผลิตของสายคือผลรวมของสถานีที่เลือก ไม่เลือกเลยหมายถึงยังไม่ได้กำหนด',
    outputUnconfigured: 'ยังไม่กำหนด',
    outputManual: 'กำหนดเอง',
    outputPreset: 'ค่าเริ่มต้น: {keywords}',
    people: 'บุคลากร',
    owners: 'ผู้รับผิดชอบ',
    configurePeople: 'มอบหมายบุคลากรให้สาย',
    noMatches: 'ไม่พบรายการที่ตรงกัน',
    noStations: 'API ยังไม่ส่งสถานีที่นับผลผลิตได้',
    unassigned: 'ยังไม่จัดสรร',
    stations: 'สถานีของสายนี้ (GROUP_NAME)',
    countsOutput: 'นับเป็นผลผลิต',
    detailDefault: 'ค่าเริ่มต้นรายละเอียด',
    empty: 'API ยังไม่ส่งสถานีของสายนี้',
    noLines: 'สร้างสายการผลิตในข้อมูลหลักก่อน',
    searchLine: 'ค้นหาหรือเลือกสาย',
    invalidChoice: 'โปรดเลือกค่าจากรายการ',
    all: 'ทั้งวัน',
    day: 'กะเช้า',
    night: 'กะกลางคืน',
    plannedUPH: 'UPH ตามแผน',
    effectiveHours: 'ชั่วโมงผลิต',
    targetHint: 'เว้นว่างคือยังไม่กำหนด ศูนย์เป็นเป้าหมายที่ใช้ได้',
    mixedTarget: 'เป้าหมายเดิมต่างกัน โปรดระบุเป้าหมายรายวันของสายนี้',
    editorSaved: 'แสดงการตั้งค่าที่บันทึกแล้ว',
    editorDraft: 'มีการเปลี่ยนแปลงที่ยังไม่บันทึก',
    outputSelected: '{count} สถานี',
    stationsHint: 'สถานีมาจาก API (GROUP_NAME) และอัปเดตอัตโนมัติ',
  },
};

export function lineTargetState(config, line) {
  if (Object.hasOwn(config.lineTargetOverrides || {}, line))
    return { value: config.lineTargetOverrides[line], values: [], mixed: false };
  const units = productionUnits(config).filter((unit) => unit.line === line);
  const values = [
    ...new Set(
      units.length
        ? units.map((unit) => unit.dailyTarget ?? null)
        : [config.lineTargets?.[line] ?? null],
    ),
  ];
  return { value: values.length === 1 ? values[0] : null, values, mixed: values.length > 1 };
}

export function lineTargetPreview(draft, line, language, esc) {
  const t = lineConfigurationMessages[language] || lineConfigurationMessages.en;
  const state = lineTargetState(draft, line);
  const target = state.mixed ? null : state.value;
  const number = (value) =>
    value == null || !Number.isFinite(value) ? '—' : String(Number(value.toFixed(2)));
  return ['all', 'day', 'night']
    .map((shift) => {
      const plan = plannedProduction(draft, target, line, shift);
      return `<div><b>${esc(t[shift])}</b><span>${esc(t.target)}: <output>${number(plan.target)}</output></span><span>${esc(t.plannedUPH)}: <output>${number(plan.uph)}</output></span><span>${esc(t.effectiveHours)}: <output>${number(plan.hours)}</output></span></div>`;
    })
    .join('');
}

/** The line's MES settings, read without changing the draft. */
const mesLine = (config, name) =>
  normalizeMesConfig(config.mes, config).lines.find((line) => line.name === name);

/** Output stations of a line (summed); an empty list leaves it unconfigured. A
 * manual choice replaces a keyword default. */
export function setLineOutputStations(config, name, ids) {
  if (!config.lines.includes(name) || !Array.isArray(ids)) return false;
  const normalized = normalizeMesConfig(config.mes, config);
  const line = normalized.lines.find((item) => item.name === name);
  const choices = outputChoices(line);
  const unique = [...new Set(ids)];
  if (unique.some((id) => !choices.some((group) => group.id === id))) return false;
  // Keep the station order of the line, not the click order.
  line.outputGroupIds = choices.map((group) => group.id).filter((id) => unique.includes(id));
  delete line.outputGroupId;
  delete line.outputPreset;
  config.mes = {
    ...normalized,
    lines: normalized.lines.map((item) =>
      item.name === name
        ? line
        : config.mes?.lines?.find((previous) => previous.name === item.name) || item,
    ),
  };
  return true;
}

/** How a line's output source was set, for display. */
export function outputSourceState(line, language) {
  const t = lineConfigurationMessages[language] || lineConfigurationMessages.en;
  if (!(line?.outputGroupIds || []).length) return t.outputUnconfigured;
  return line.outputPreset?.length
    ? t.outputPreset.replace('{keywords}', line.outputPreset.join(', '))
    : t.outputManual;
}

export function lineConfigurationMarkup({
  draft,
  esc,
  language,
  selectedLine,
  draftDirty = false,
}) {
  const t = lineConfigurationMessages[language] || lineConfigurationMessages.en;
  const name = draft.lines.includes(selectedLine) ? selectedLine : draft.lines[0];
  if (!name) return `<h2>${esc(t.title)}</h2><p>${esc(t.noLines)}</p>`;
  const line = mesLine(draft, name);
  const groups = line?.groups || [];
  const outputIds = new Set(outputStationGroups(draft, line).map((group) => group.id));
  const detailIds = new Set(line?.detailGroupIds || []);
  const target = lineTargetState(draft, name);
  const lineSelect = searchSelectMarkup({
    id: 'line-options-1',
    attributes: 'mapping-line-filter',
    value: name,
    options: listOrder(draft.lines),
    label: t.searchLine,
    required: true,
    esc,
    noMatches: t.noMatches,
    empty: t.noLines,
  });
  const people = new Map(
    (draft.personnel || [])
      .filter((person) => person.active)
      .map((person) => [person.id, person]),
  );
  const staffing = staffingFor(draft, { line: name });
  const peopleMarkup = ['day', 'night', 'owners']
    .map(
      (role) =>
        `<span><b>${esc(t[role])}：</b>${
          (staffing[role] || [])
            .map((id) => people.get(id)?.name)
            .filter(Boolean)
            .map(esc)
            .join(', ') || esc(t.unassigned)
        }</span>`,
    )
    .join('');
  const choices = outputChoices(line);
  const chosen = choices.filter((group) => outputIds.has(group.id));
  const outputSummary = !chosen.length
    ? t.outputUnconfigured
    : chosen.length === 1
      ? chosen[0].name
      : t.outputSelected.replace('{count}', chosen.length);
  const outputPicker = choices.length
    ? `<div class="line-job-picker line-output-picker" data-line-job-picker><button type="button" class="line-job-trigger" popovertarget="line-output-menu" aria-haspopup="listbox" aria-label="${esc(t.outputStation)}"><span data-line-output-summary>${esc(outputSummary)}</span><span aria-hidden="true">⌄</span></button><div id="line-output-menu" class="line-job-menu" popover data-line-job-menu data-line-output-menu data-choice-bulk-once>${bulkChoiceMarkup(language, esc)}${sortByName(
        choices,
        language,
        'asc',
        (group) => group.name,
      )
        .map(
          (group) =>
            `<label><input type="checkbox" data-line-output-ids value="${esc(group.id)}" ${outputIds.has(group.id) ? 'checked' : ''}><span>${esc(group.name)}</span></label>`,
        )
        .join('')}</div></div>`
    : `<small class="form-hint">${esc(t.noStations)}</small>`;
  const groupList = groups.length
    ? `<ul class="line-group-list">${sortByName(groups, language, 'asc', (group) => group.name)
        .map(
          (group) =>
            `<li><span>${esc(group.name)}</span>${outputIds.has(group.id) ? `<small class="line-group-badge output">${esc(t.countsOutput)}</small>` : ''}${detailIds.has(group.id) ? `<small class="line-group-badge">${esc(t.detailDefault)}</small>` : ''}</li>`,
        )
        .join('')}</ul>`
    : `<p class="form-hint">${esc(t.empty)}</p>`;
  return `<div class="settings-section-heading"><h2>${esc(t.title)}</h2><span class="line-editor-state" data-line-editor-state data-draft="${draftDirty}">${esc(draftDirty ? t.editorDraft : t.editorSaved)}</span></div>
    <section class="line-configuration line-configuration-simple" data-config-line="${esc(name)}">
    <section class="line-config-section"><div class="line-setup-fields"><label>${esc(t.line)}${lineSelect}</label><label>${esc(t.target)}<input type="number" min="0" max="99999999" step="1" data-line-daily-target="${esc(name)}" value="${esc(target.value ?? '')}"></label><div class="line-output-setting" data-line-output-setting><span>${esc(t.outputStation)}</span>${outputPicker}<small class="line-output-state" data-line-output-state>${esc(outputSourceState(line, language))}</small></div></div>
    <p class="form-hint">${esc(target.mixed ? t.mixedTarget : t.targetHint)} ${esc(t.outputHint)}</p><div class="line-target-preview" data-line-target-preview>${lineTargetPreview(draft, name, language, esc)}</div></section>
    <section class="line-config-section line-people-section"><div class="line-section-heading"><h3>${esc(t.people)}</h3><button type="button" class="button" data-action="configuration-people">${esc(t.configurePeople)}</button></div><div class="line-people-summary">${peopleMarkup}</div></section>
    <section class="line-config-section line-group-section"><div class="line-section-heading"><h3>${esc(t.stations)}</h3><span class="count-badge">${groups.length}</span></div><p class="form-hint">${esc(t.stationsHint)}</p>${groupList}</section></section>`;
}

/** Project configured stations onto real API production identities only. The same
 * helper is used when saving settings and when future API models are discovered. */
export function projectLineStations(config, allocate) {
  for (const line of config.mes?.lines || []) {
    if (!line.groupsConfigured) continue;
    const groups = new Map(line.groups.map((group) => [group.name, group]));
    const rows = config.rows.filter((row) => row.line === line.name && !row.deleted);
    for (const row of rows) {
      const group = groups.get(row.station);
      if (!group) continue;
      if (Object.hasOwn(group, 'hasOutput')) row.hasOutput = group.hasOutput;
      row.active = group.enabled && group.active !== false;
      row.mesUnavailable = !row.active;
    }
    const existing = new Set(rows.map((row) => JSON.stringify([row.model, row.station])));
    for (const unit of config.productionUnits || []) {
      if (unit.line !== line.name) continue;
      for (const group of line.groups) {
        const key = JSON.stringify([unit.model, group.name]);
        if (existing.has(key)) continue;
        existing.add(key);
        config.rows.push({
          id: allocate(),
          plant: config.plant,
          line: line.name,
          model: unit.model,
          station: group.name,
          job: null,
          active: group.enabled && group.active !== false,
          hasOutput: group.hasOutput !== false,
          dailyTarget: null,
          mesManaged: true,
          mesUnavailable: !group.enabled || group.active === false,
        });
      }
    }
  }
  return config;
}

/** Case-, width- and separator-insensitive subsequence match ("bp3a" finds "BP-3 A"). */
export function fuzzyMatch(text, query) {
  const fold = (value) =>
    String(value)
      .normalize('NFKC')
      .toLocaleLowerCase()
      .replace(/[\s\-_./]+/g, '');
  const needle = fold(query);
  let index = 0;
  for (const char of fold(text)) if (char === needle[index]) index += 1;
  return index === needle.length;
}

/** Themed choices render in a popover so tables cannot clip the open list. */
export function searchSelectMarkup({
  id,
  attributes,
  value,
  options,
  label,
  empty,
  noMatches,
  esc,
  required = false,
  searchable = true,
  coded = false,
}) {
  const items = options.map((item) =>
    typeof item === 'string' ? { value: item, label: item } : item,
  );
  const current = items.find((item) => item.value === value);
  return `<div class="search-select" data-search-select>
    ${searchable && !coded ? '' : `<select hidden aria-hidden="true" tabindex="-1" data-${attributes}>${items.map((item) => `<option value="${esc(item.value)}" ${item.value === value ? 'selected' : ''}>${esc(item.label)}</option>`).join('')}</select>`}
    <div class="search-select-control"><input id="${id}-input" type="text" ${!searchable ? 'readonly' : !coded ? `data-${attributes}` : ''} data-search-input role="combobox" aria-autocomplete="${searchable ? 'list' : 'none'}" aria-haspopup="listbox" aria-expanded="false" aria-controls="${id}" aria-label="${esc(label)}" value="${esc(searchable && !coded ? value || '' : current?.label || '')}" placeholder="${esc(label)}" autocomplete="off" ${required ? 'required' : ''}>
    <button type="button" class="search-select-toggle" data-search-toggle tabindex="-1" aria-label="${esc(label)}" aria-controls="${id}">⌄</button></div>
    <div id="${id}" class="search-select-menu" data-search-menu role="listbox" aria-label="${esc(label)}" popover="manual">
    ${items.map((item, index) => `<button id="${id}-${index}" type="button" role="option" tabindex="-1" data-search-option value="${esc(item.value)}" aria-selected="${item.value === value}">${esc(item.label)}</button>`).join('')}
    <p class="search-select-empty" data-search-empty data-empty="${esc(empty)}" data-no-matches="${esc(noMatches)}" ${items.length ? 'hidden' : ''} role="status">${esc(empty)}</p></div></div>`;
}

/** Delegate once: settings can replace rows without accumulating listeners. */
export function initializeSearchSelects(root) {
  let opened = null;
  let committing = false;
  function close() {
    if (!opened) return;
    const select = opened.field.querySelector('select');
    if (select) opened.input.value = select.selectedOptions[0]?.textContent || '';
    opened.menu.hidePopover();
    opened.input.setAttribute('aria-expanded', 'false');
    opened.input.removeAttribute('aria-activedescendant');
    opened = null;
  }
  function position() {
    if (!opened?.input.isConnected) return close();
    const { input, menu } = opened;
    const rect = input.closest('.search-select-control').getBoundingClientRect();
    const width = Math.min(rect.width, innerWidth - 16);
    const below = innerHeight - rect.bottom - 8;
    const above = rect.top - 8;
    const height = Math.min(280, Math.max(64, below >= 180 || below >= above ? below : above));
    menu.style.width = `${width}px`;
    menu.style.maxHeight = `${height}px`;
    menu.style.left = `${Math.max(8, Math.min(rect.left, innerWidth - width - 8))}px`;
    menu.style.top = `${below >= 180 || below >= above ? rect.bottom + 4 : Math.max(8, rect.top - Math.min(menu.scrollHeight, height) - 4)}px`;
  }
  function filter(query = '') {
    const options = [...opened.menu.querySelectorAll('[data-search-option]')];
    for (const option of options) {
      option.hidden = !fuzzyMatch(option.textContent, query);
      option.removeAttribute('data-active');
    }
    opened.visible = options.filter((option) => !option.hidden);
    opened.index = -1;
    opened.input.removeAttribute('aria-activedescendant');
    const empty = opened.menu.querySelector('[data-search-empty]');
    empty.hidden = opened.visible.length > 0;
    empty.textContent = options.length ? empty.dataset.noMatches : empty.dataset.empty;
    position();
  }
  function open(input) {
    if (input.disabled || root.inert) return;
    if (opened?.input === input) return;
    close();
    const field = input.closest('[data-search-select]');
    const menu = field.querySelector('[data-search-menu]');
    opened = { input, menu, field, original: input.value, visible: [], index: -1 };
    menu.showPopover();
    input.setAttribute('aria-expanded', 'true');
    // Opening a populated field shows every choice; typing starts filtering.
    filter();
  }
  function choose(option) {
    const { input, field, menu } = opened;
    const control = field.querySelector('select') || input;
    control.value = option.value;
    input.value = control === input ? option.value : option.textContent;
    menu
      .querySelectorAll('[data-search-option]')
      .forEach((item) => item.setAttribute('aria-selected', String(item === option)));
    close();
    committing = true;
    try {
      control.dispatchEvent(new Event('input', { bubbles: true }));
      control.dispatchEvent(new Event('change', { bubbles: true }));
    } finally {
      committing = false;
    }
  }
  root.addEventListener('focusin', (event) => {
    if (event.target.matches('[data-search-input]') && !committing) open(event.target);
  });
  root.addEventListener('input', (event) => {
    if (!event.target.matches('[data-search-input]') || committing) return;
    open(event.target);
    filter(event.target.readOnly ? '' : event.target.value);
  });
  root.addEventListener('pointerdown', (event) => {
    if (event.target.closest('[data-search-option], [data-search-toggle]'))
      event.preventDefault();
  });
  root.addEventListener('click', (event) => {
    const toggle = event.target.closest('[data-search-toggle]');
    if (toggle) {
      const input = toggle.closest('[data-search-select]').querySelector('[data-search-input]');
      if (opened?.input === input) close();
      else {
        input.focus();
        open(input);
      }
      return;
    }
    if (event.target.matches('[data-search-input]') && !opened) open(event.target);
    const option = event.target.closest('[data-search-option]');
    if (option && opened?.menu.contains(option)) choose(option);
  });
  root.addEventListener('keydown', (event) => {
    const input = event.target;
    if (!input.matches('[data-search-input]')) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      open(input);
      if (!opened?.visible.length) return;
      const { visible } = opened;
      opened.index =
        event.key === 'ArrowDown'
          ? (opened.index + 1) % visible.length
          : (opened.index <= 0 ? visible.length : opened.index) - 1;
      visible.forEach((option, index) =>
        option.toggleAttribute('data-active', index === opened.index),
      );
      const option = visible[opened.index];
      input.setAttribute('aria-activedescendant', option.id);
      option.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'Enter' && opened) {
      event.preventDefault();
      if (opened.index >= 0) choose(opened.visible[opened.index]);
      else {
        const exact = opened.visible.find(
          (option) => option.value === input.value || option.textContent === input.value,
        );
        if (exact) choose(exact);
        else close();
      }
    } else if (event.key === 'Escape' && opened) {
      event.preventDefault();
      input.value = opened.original;
      close();
      committing = true;
      try {
        input.dispatchEvent(new Event('input', { bubbles: true }));
      } finally {
        committing = false;
      }
    } else if (event.key === 'Tab') close();
  });
  document.addEventListener('pointerdown', (event) => {
    if (opened && !opened.field.contains(event.target)) close();
  });
  root.addEventListener('focusout', () =>
    queueMicrotask(() => {
      if (opened && !opened.field.contains(document.activeElement)) close();
    }),
  );
  window.addEventListener('resize', position);
  document.addEventListener('scroll', position, true);
  return { close };
}
