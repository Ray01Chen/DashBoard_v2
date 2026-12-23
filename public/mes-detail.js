import { initializeSearchSelects, searchSelectMarkup } from './line-configuration.js';
import { bulkChoiceMarkup } from './choice-bulk.js';
import { stationTrendSvg, stationTrendTable } from './station-trend.js';
import { translate } from './i18n.js';
import { createProductionNotes } from './production-notes.js';
import { issueLabel, issueIconMarkup } from './issue-presets.js';
import { overviewFilterCopy } from './overview-filters.js';

const businessCopy = {
  zh: {
    title: '產量趨勢圖',
    scope: '目前範圍',
    source: '產線產量來源站',
    hourly: '每小時產量',
    chartMode: '圖表類型',
    hourlyTable: '每小時產量表',
    cumulativeTable: '累計產量表',
    period: '時段',
    tableTotal: '合計',
    issueList: '異常',
    noStartedHours: '所選範圍尚未開始，暫無已開始時段。',
    sharedTarget: '目標（各站共用）',
    chooseStations: '選擇工站（可多選）',
    noDetailStations: '這條線沒有預設的生產細節工站，請從「工站」選擇要看的工站。',
    lineTotal: '產線合計（計入產量的工站）',
    stationsSelected: '已選 {count} 個工站',
    allStationsSelected: '全部工站（{count}）',
    searchStations: '搜尋工站',
    apply: '套用',
    cancel: '取消',
    received: '已收到資料',
    zero: '已收到資料，產量為 0',
    future: '尚未到此時段（計 0）',
    partial: '本小時累計，持續更新',
    reset: '清除篩選',
    recorded: '已記錄產量',
    planned: '篩選範圍目標',
    gap: '篩選範圍差額',
    rate: '篩選範圍達成率',
    coverage: '有產量紀錄的小時',
    pieces: '件',
    cumulative: '累計產量',
    missing: '未收到資料（N/A）',
    summary: '每小時彙總',
    records: '生產明細',
    total: '筆',
    search: '搜尋選項',
    noMatches: '沒有符合的選項',
  },
  en: {
    title: 'Production trend',
    scope: 'Current scope',
    source: 'Configured output stations',
    hourly: 'Hourly output',
    chartMode: 'Chart type',
    hourlyTable: 'Hourly output table',
    cumulativeTable: 'Cumulative output table',
    period: 'Time slot',
    tableTotal: 'Total',
    issueList: 'Issues',
    noStartedHours: 'The selected period has not started yet.',
    sharedTarget: 'Target (shared by stations)',
    chooseStations: 'Select stations (multiple)',
    noDetailStations:
      'This line has no default detail stations. Choose stations under “Station”.',
    lineTotal: 'Line total (output stations)',
    stationsSelected: '{count} stations',
    allStationsSelected: 'All stations ({count})',
    searchStations: 'Search stations',
    apply: 'Apply',
    cancel: 'Cancel',
    received: 'Data received',
    zero: 'Data received, zero output',
    future: 'Future period (counted as 0)',
    partial: 'Current hour, updating',
    reset: 'Clear filters',
    recorded: 'Recorded output',
    planned: 'Filtered target',
    gap: 'Filtered gap',
    rate: 'Filtered achievement',
    coverage: 'Hours with output records',
    pieces: 'pcs',
    cumulative: 'Cumulative recorded output',
    missing: 'No data received (N/A)',
    summary: 'Hourly summary',
    records: 'Production detail',
    total: 'records',
    search: 'Search options',
    noMatches: 'No matching options',
  },
  th: {
    title: 'แนวโน้มผลผลิต',
    scope: 'ขอบเขตปัจจุบัน',
    source: 'สถานีผลผลิตที่กำหนด',
    hourly: 'ผลผลิตรายชั่วโมง',
    chartMode: 'ประเภทกราฟ',
    hourlyTable: 'ตารางผลผลิตรายชั่วโมง',
    cumulativeTable: 'ตารางผลผลิตสะสม',
    period: 'ช่วงเวลา',
    tableTotal: 'รวม',
    issueList: 'ปัญหา',
    noStartedHours: 'ช่วงเวลาที่เลือกยังไม่เริ่ม',
    sharedTarget: 'เป้าหมายร่วมของทุกสถานี',
    chooseStations: 'เลือกสถานี (เลือกได้หลายรายการ)',
    noDetailStations: 'สายนี้ไม่มีสถานีรายละเอียดเริ่มต้น โปรดเลือกสถานีจาก “สถานี”',
    lineTotal: 'รวมทั้งไลน์ (สถานีนับยอด)',
    stationsSelected: '{count} สถานี',
    allStationsSelected: 'ทุกสถานี ({count})',
    searchStations: 'ค้นหาสถานี',
    apply: 'ใช้ตัวกรอง',
    cancel: 'ยกเลิก',
    received: 'ได้รับข้อมูลแล้ว',
    zero: 'ได้รับข้อมูล ผลผลิตเป็น 0',
    future: 'ยังไม่ถึงช่วงเวลา (คิดเป็น 0)',
    partial: 'ชั่วโมงปัจจุบัน กำลังอัปเดต',
    reset: 'ล้างตัวกรอง',
    recorded: 'ผลผลิตที่บันทึก',
    planned: 'เป้าหมายตามตัวกรอง',
    gap: 'ส่วนต่างตามตัวกรอง',
    rate: 'อัตราบรรลุตามตัวกรอง',
    coverage: 'ชั่วโมงที่มีบันทึกผลผลิต',
    pieces: 'ชิ้น',
    cumulative: 'ผลผลิตสะสมที่บันทึก',
    missing: 'ยังไม่ได้รับข้อมูล (N/A)',
    summary: 'สรุปรายชั่วโมง',
    records: 'รายละเอียดการผลิต',
    total: 'รายการ',
    search: 'ค้นหาตัวเลือก',
    noMatches: 'ไม่พบตัวเลือกที่ตรงกัน',
  },
};

const copy = {
  th: {
    title: 'การวิเคราะห์การผลิตรายชั่วโมง',
    help: 'ยอดรวมของไลน์ใช้สถานีผลผลิตเดียว ไม่รวมจำนวนข้ามสถานี ข้อมูลที่ขาดแสดง — และแสดง 0 เมื่อยืนยันว่าเป็นศูนย์เท่านั้น',
    all: 'ทั้งหมด',
    line: 'ไลน์',
    mo: 'ใบสั่งผลิต',
    model: 'รุ่น',
    group: 'สถานี',
    hour: 'ชั่วโมง',
    target: 'เป้าหมาย',
    actual: 'ผลผลิตจริง',
    gap: 'ส่วนต่าง',
    achievement: 'อัตราบรรลุเป้าหมาย',
    status: 'สถานะข้อมูล',
    sources: 'การคำนวณและข้อมูลต้นทาง',
    anomalies: 'ข้อมูลผิดปกติและสาเหตุ',
    refresh: 'รีเฟรชรายละเอียด',
    loading: 'กำลังโหลดข้อมูล…',
    error: 'ไม่สามารถโหลดข้อมูล กรุณาลองอีกครั้ง',
    empty: 'ไม่มีข้อมูลที่ยืนยันได้สำหรับขอบเขตนี้',
    hourly: 'ผลผลิตรายชั่วโมง',
    cumulative: 'ผลผลิตสะสม',
    workOrders: 'จำนวนตามใบสั่งผลิต',
    models: 'จำนวนตามรุ่น',
    stations: 'จำนวนแต่ละสถานี',
    gaps: 'ส่วนต่างผลผลิตรายชั่วโมง',
    included: 'รวมในการคำนวณ',
    excluded: 'ไม่รวมในการคำนวณ',
    raw: 'ฟิลด์ API ต้นฉบับ',
    more: 'หน้าถัดไป',
    previous: 'หน้าก่อนหน้า',
    normal: 'ปกติ',
    explicit_zero: 'ยืนยันผลผลิตเป็นศูนย์',
    no_data: 'ไม่มีข้อมูล / ยังไม่ทราบ',
    not_elapsed: 'ยังไม่ถึงช่วงเวลานี้',
    data_anomaly: 'ข้อมูลผิดปกติ',
    targetWarning: 'ข้อมูลเป้าหมายไม่ครบ',
    field_missing: 'ฟิลด์ไม่ครบ',
    partial_hour: 'ชั่วโมงยังไม่สิ้นสุด ข้อมูลยังไม่ครบ',
    formula:
      'จำนวน = ผลรวม PASS_QTY ที่ไม่ซ้ำสำหรับใบสั่งผลิต รุ่น และสถานีเดียวกันในชั่วโมงนี้ ยอดรวมของไลน์ใช้สถานีผลผลิตเดียว',
  },
  zh: {
    title: '每小時生產來源與計算',
    help: '產線合計只使用指定產出工站；不同工站的數量不重複加總。缺值顯示 —，明確的零產量才顯示 0。',
    all: '全部',
    line: '產線',
    mo: '工單',
    model: '機種',
    group: '工站',
    hour: '小時',
    target: '目標',
    actual: '實績',
    gap: '差額',
    achievement: '達成率',
    status: '資料狀態',
    sources: '計算與原始來源',
    anomalies: '資料異常與原因',
    refresh: '重新查詢',
    loading: '讀取生產來源…',
    error: '無法讀取資料，請重試。',
    empty: '此範圍沒有可確認的資料。',
    hourly: '每小時產量',
    cumulative: '累計產量',
    workOrders: '工單產量',
    models: '機種產量',
    stations: '工站產量（各站獨立）',
    gaps: '每小時產量差額',
    included: '已納入',
    excluded: '未納入',
    raw: 'API 原始欄位',
    more: '下一頁',
    previous: '上一頁',
    normal: '正常',
    explicit_zero: '明確零產出',
    no_data: '無資料／無法確認',
    not_elapsed: '尚未到此時段',
    data_anomaly: '資料異常',
    targetWarning: '目標資料不完整',
    formula: '本小時數量 = 相同工單、機種、工站的唯一 PASS_QTY 加總。產線合計不跨工站相加。',
  },
  en: {
    title: 'Hourly production sources and calculations',
    help: 'Line totals use one output station. Do not sum across stations. Missing values stay —; only explicit zero is 0.',
    all: 'All',
    line: 'Line',
    mo: 'MO',
    model: 'Model',
    group: 'Station',
    hour: 'Hour',
    target: 'Target',
    actual: 'Actual',
    gap: 'Gap',
    achievement: 'Achievement',
    status: 'Data status',
    sources: 'Calculation and source records',
    anomalies: 'Data anomalies and reasons',
    refresh: 'Refresh details',
    loading: 'Loading sources…',
    error: 'Unable to load sources. Please retry.',
    empty: 'No confirmed data for this scope.',
    hourly: 'Hourly production',
    cumulative: 'Cumulative production',
    workOrders: 'MO quantities',
    models: 'Model quantities',
    stations: 'Station quantities (independent)',
    gaps: 'Hourly production gap',
    included: 'Included',
    excluded: 'Excluded',
    raw: 'Original API fields',
    more: 'Next page',
    previous: 'Previous page',
    normal: 'Normal',
    explicit_zero: 'Explicit zero',
    no_data: 'No data / unknown',
    not_elapsed: 'Not elapsed',
    data_anomaly: 'Data anomaly',
    targetWarning: 'Incomplete target data',
    formula:
      'Quantity = SUM of unique PASS_QTY for the same MO/model/station in this hour. Line totals use one output station.',
  },
};
const reasons = {
  manual_target_missing: '尚未設定手動每日目標。',
  duplicate_source_record: '重複紀錄，僅計算一次。',
  superseded_source_record: '舊站點識別的同筆紀錄，已採用較新確認的來源；未重複計數。',
  conflicting_source_records: '來源識別相同但數值衝突，計算保留缺值。',
  invalid_source_fields: '來源必要欄位不完整。',
  unvalidated_source: '來源未通過驗證。',
  rejected_source_response: '此回應驗證失敗，未計入。',
  synchronization_failed: '最近同步失敗。',
  source_stale: '來源尚未取得或已過期。',
  future_source_period: '來源屬於尚未開始的時段，未計入實績。',
  not_the_output_station: '本筆計入工站實績；產線合計只使用選定的產出工站。',
  output_station_unknown: '尚無可確認的產出工站，產線合計保留缺值。',
};

export function createMesDetail({
  container,
  api,
  esc,
  icon = () => '',
  technical = false,
  exportButton = null,
}) {
  copy.zh.field_missing = '欄位缺失';
  copy.zh.partial_hour = '時段進行中，資料尚未完整';
  copy.en.field_missing = 'Missing fields';
  copy.en.partial_hour = 'Hour in progress; partial data';
  let context = {},
    data = null,
    filters = {},
    sequence = 0,
    lastKey = '',
    view = 'summary',
    chartMode = 'hourly';
  const searchControls = initializeSearchSelects(container);
  const productionNotes = createProductionNotes({
    container,
    api,
    esc,
    icon,
    onSaved: async () => {
      await load();
      document.dispatchEvent(new CustomEvent('production-notes-changed'));
    },
  });
  const b = (key) => (businessCopy[context.language] || businessCopy.en)[key];
  const t = (key) => (copy[context.language] || copy.en)[key] || key;
  const reason = (key) =>
    context.language === 'zh' ? reasons[key] || key : key.replaceAll('_', ' ');
  const n = (value) =>
    value === null || value === undefined
      ? '—'
      : Number(value).toLocaleString(undefined, { maximumFractionDigits: 2 });
  const stamp = (value) =>
    value
      ? new Date(value).toLocaleString(context.language === 'zh' ? 'zh-TW' : 'en-GB', {
          timeZone: 'Asia/Bangkok',
        })
      : '—';
  function replace(markup) {
    const menus = [
      ...container.querySelectorAll(
        '[data-station-menu]:popover-open,[data-analysis-issue-menu]:popover-open',
      ),
    ].map((menu) => ({
      selector: menu.hasAttribute('data-station-menu')
        ? '[data-station-menu]'
        : '[data-analysis-issue-menu]',
      choices: [...menu.querySelectorAll('input[type="checkbox"]')]
        .filter((input) => input.checked)
        .map((input) => input.value),
      query: menu.querySelector('input[type="search"]')?.value || '',
      scroll: menu.scrollTop,
      focusSearch:
        menu.contains(document.activeElement) && document.activeElement.type === 'search',
      focusValue:
        menu.contains(document.activeElement) && document.activeElement.type === 'checkbox'
          ? document.activeElement.value
          : null,
    }));
    const focused = container.contains(document.activeElement)
      ? {
          filter:
            document.activeElement.dataset.analysisFilter ||
            document.activeElement
              .closest('[data-search-select]')
              ?.querySelector('[data-analysis-filter]')?.dataset.analysisFilter,
          key: document.activeElement.closest('details')?.dataset.analysisKey,
          summary: document.activeElement.matches('summary'),
          noteField: document.activeElement.dataset.noteField,
          noteKind: document.activeElement.dataset.noteKind,
          noteEditDescription: document.activeElement.dataset.noteEditDescription,
          selectionStart: document.activeElement.selectionStart,
          selectionEnd: document.activeElement.selectionEnd,
        }
      : null;
    // Only the technical source table pages; the business tables keep their own scroll.
    const tableSelector = '[data-analysis-key="trace"] > .table-scroll';
    const scroll = container.querySelector(tableSelector)?.scrollLeft || 0;
    const scrollTop = container.querySelector(tableSelector)?.scrollTop || 0;
    const numericScroll = container.querySelector('[data-station-number-table] .table-scroll');
    const numericPosition = numericScroll && {
      left: numericScroll.scrollLeft,
      top: numericScroll.scrollTop,
    };
    const notePositions = [...container.querySelectorAll('[data-note-records]')].map(
      (node) => ({
        kind: node.dataset.noteRecords,
        left: node.scrollLeft,
        top: node.scrollTop,
      }),
    );
    const open = new Map(
      [
        ...container.querySelectorAll('details[data-analysis-key],details[data-note-panel]'),
      ].map((node) => [node.dataset.analysisKey || node.dataset.notePanel, node.open]),
    );
    searchControls.close();
    const template = document.createElement('template');
    template.innerHTML = markup;
    for (const node of template.content.querySelectorAll(
      'details[data-analysis-key],details[data-note-panel]',
    ))
      if (
        !['trace', 'anomalies'].includes(node.dataset.analysisKey) &&
        open.has(node.dataset.analysisKey || node.dataset.notePanel)
      )
        node.open = open.get(node.dataset.analysisKey || node.dataset.notePanel);
    container.replaceChildren(template.content);
    // The page's export button sits at the top right of the hourly table.
    const exportSlot = container.querySelector('[data-detail-export-slot]');
    if (exportButton && exportSlot && !container.closest('[hidden]'))
      exportSlot.append(exportButton);
    for (const previous of menus) {
      const menu = container.querySelector(previous.selector);
      if (!menu) continue;
      menu.dataset.restoreChoices = 'true';
      for (const input of menu.querySelectorAll('input[type="checkbox"]'))
        input.checked = previous.choices.includes(input.value);
      const search = menu.querySelector('input[type="search"]');
      if (search) {
        search.value = previous.query;
        search.dispatchEvent(new Event('input', { bubbles: true }));
      }
      menu.showPopover();
      menu.scrollTop = previous.scroll;
      const focus = previous.focusSearch
        ? search
        : [...menu.querySelectorAll('input[type="checkbox"]')].find(
            (input) => input.value === previous.focusValue,
          );
      focus?.focus({ preventScroll: true });
    }
    const table = container.querySelector(tableSelector);
    if (table) {
      table.scrollLeft = scroll;
      table.scrollTop = scrollTop;
    }
    const numericTable = container.querySelector('[data-station-number-table] .table-scroll');
    if (numericTable && numericPosition) {
      numericTable.scrollLeft = numericPosition.left;
      numericTable.scrollTop = numericPosition.top;
    }
    for (const position of notePositions) {
      const table = container.querySelector(`[data-note-records="${position.kind}"]`);
      if (table) {
        table.scrollLeft = position.left;
        table.scrollTop = position.top;
      }
    }
    if (focused?.noteField || focused?.noteEditDescription) {
      const selector = focused.noteField
        ? `[data-note-field="${focused.noteField}"][data-note-kind="${focused.noteKind}"]`
        : `[data-note-edit-description="${CSS.escape(focused.noteEditDescription)}"]`;
      const control = container.querySelector(selector);
      control?.focus({ preventScroll: true });
      if (
        control &&
        typeof focused.selectionStart === 'number' &&
        ['textarea', 'input'].includes(control.tagName.toLowerCase()) &&
        control.type !== 'number'
      )
        control.setSelectionRange(focused.selectionStart, focused.selectionEnd);
    } else if (focused?.filter) {
      const control = container.querySelector(`[data-analysis-filter="${focused.filter}"]`);
      (control?.closest('[data-search-select]')?.querySelector('input') || control)?.focus({
        preventScroll: true,
      });
    } else if (focused?.summary)
      [...container.querySelectorAll('details[data-analysis-key]')]
        .find((node) => node.dataset.analysisKey === focused.key)
        ?.querySelector(':scope > summary')
        ?.focus({ preventScroll: true });
  }
  function trend(items, title, cumulative = false) {
    const max = Math.max(1, ...items.flatMap((item) => [item.actual ?? 0, item.target ?? 0]));
    const paths = [];
    let actual = [],
      target = [];
    const flush = (points, kind) => {
      if (points.length) paths.push(`<polyline class="${kind}" points="${points.join(' ')}"/>`);
      points.length = 0;
    };
    const bars = items
      .map((item, index) => {
        const x = 16 + index * 20,
          y = 135 - ((item.actual || 0) / max) * 110;
        if (item.actual === null) flush(actual, 'analysis-actual');
        else actual.push(`${x + 6},${y}`);
        if (item.target === null) flush(target, 'analysis-target');
        else target.push(`${x + 6},${135 - (item.target / max) * 110}`);
        return `<g data-analysis-hour="${item.hour}" tabindex="0" role="button" aria-label="${item.hour}:00"><title>${esc(item.hour + ':00 · ' + t('actual') + ' ' + n(item.actual) + ' · ' + t('target') + ' ' + n(item.target))}</title>${!cumulative && item.actual !== null ? `<rect x="${x}" y="${y}" width="12" height="${Math.max(1, 135 - y)}"/>` : ''}<rect class="analysis-hit" x="${x - 3}" y="15" width="20" height="130"/>${index % 4 === 0 ? `<text x="${x}" y="158">${item.hour}:00</text>` : ''}</g>`;
      })
      .join('');
    flush(actual, 'analysis-actual');
    flush(target, 'analysis-target');
    return `<section class="panel"><h3>${esc(title)}</h3><p><span class="analysis-legend-actual">${esc(t('actual'))}</span> / <span class="analysis-legend-target">${esc(t('target'))}</span></p>${items.every((item) => item.actual === null && item.target === null) ? `<p>${esc(t('empty'))}</p>` : `<svg class="analysis-trend" viewBox="0 0 505 165" role="img" aria-label="${esc(title)}">${bars}${paths.join('')}</svg>`}</section>`;
  }
  function comparisons(items, title, filter) {
    const max = Math.max(1, ...items.map((item) => item.actual ?? 0));
    return `<section class="panel"><h3>${esc(title)}</h3>${items.map((item) => `<button class="analysis-comparison" data-analysis-select="${filter}" data-analysis-value="${esc(item.name)}" title="${esc(item.name + ' · ' + n(item.actual))}"><span>${esc(item.name)}</span>${item.actual === null ? '<span>—</span>' : `<meter min="0" max="${max}" value="${item.actual}"></meter>`}<b>${n(item.actual)}</b></button>`).join('') || `<p>${esc(t('empty'))}</p>`}</section>`;
  }
  // With several stations the chart also draws the line total: the output stations
  // added up, exactly the figure the overview line chart shows.
  function chartSeries() {
    const stations = data.stationSeries.map((station, index) => ({
      ...station,
      colorIndex: index,
    }));
    const line = data.stationSeries[0]?.line;
    return stations.length > 1 && data.hours.length
      ? [
          {
            line,
            group: '',
            name: b('lineTotal'),
            total: true,
            hours: data.hours,
            cumulative: data.cumulative,
          },
          ...stations,
        ]
      : stations;
  }
  function businessPlots() {
    if (technical || container.hidden || !data) return;
    const plot = container.querySelector('[data-business-plot]');
    if (!plot?.clientWidth) return;
    plot.innerHTML = stationTrendSvg(chartSeries(), {
      mode: chartMode,
      issues: data.issues || [],
      issueText: (issue) =>
        [issue.group, issueLabel(issue.preset, context.language), issue.description]
          .filter(Boolean)
          .join(' · '),
      width: plot.clientWidth,
      height: innerWidth < 600 ? 290 : 340,
      esc,
      number: n,
      text: (key) => b(key) || t(key),
    });
  }
  if (!technical) new ResizeObserver(businessPlots).observe(container);

  function renderBusiness() {
    const prefix = container.id === 'mes-production-detail' ? 'production' : 'line-production';
    const field = (key, options) =>
      `<label class="analysis-filter-field"><span>${esc(t(key))}</span>${searchSelectMarkup({
        id: `${prefix}-filter-${key}`,
        attributes: `analysis-filter="${key}"`,
        value: filters[key] || '',
        options: [
          { value: '', label: t('all') },
          ...(filters[key] && !options.includes(filters[key]) ? [filters[key]] : []),
          ...options,
        ],
        label: t(key),
        empty: t('empty'),
        noMatches: b('noMatches'),
        coded: true,
        esc,
      })}</label>`;
    const selectedGroups = filters.groups ?? [
      ...new Set(data.stationSeries.map((station) => station.group)),
    ];
    const stationOptions = [...new Set([...data.available.groups, ...selectedGroups])]
      .map(
        (group) =>
          `<label data-station-option><input type="checkbox" data-station-choice value="${esc(group)}" ${selectedGroups.includes(group) ? 'checked' : ''}><span>${esc(group)}</span></label>`,
      )
      .join('');
    // A short summary keeps the button one line tall; the full list is in its tooltip.
    const pickerLabel = !selectedGroups.length
      ? b('chooseStations')
      : selectedGroups.length === 1
        ? selectedGroups[0]
        : b(
            selectedGroups.length >= data.available.groups.length
              ? 'allStationsSelected'
              : 'stationsSelected',
          ).replace('{count}', selectedGroups.length);
    const picker = `<div class="analysis-station-picker"><span>${esc(t('group'))}</span><button type="button" class="button station-picker-toggle" data-station-picker popovertarget="${prefix}-stations" aria-label="${esc(b('chooseStations'))}" title="${esc(selectedGroups.join('、'))}"><span class="station-picker-value">${esc(pickerLabel)}</span><span aria-hidden="true">⌄</span></button><div id="${prefix}-stations" popover="auto" class="analysis-station-menu" data-station-menu><label>${esc(b('searchStations'))}<input type="search" data-station-search placeholder="${esc(b('searchStations'))}"></label>${bulkChoiceMarkup(context.language, esc)}<div class="analysis-station-options">${stationOptions || `<p>${esc(t('empty'))}</p>`}</div><p data-station-no-matches hidden>${esc(b('noMatches'))}</p><div class="analysis-station-actions"><button type="button" class="button" data-station-cancel>${esc(b('cancel'))}</button><button type="button" class="button primary" data-station-apply>${esc(b('apply'))}</button></div></div></div>`;
    // Line and model come from the overview card; they are shown, not chosen here.
    const fixed = (key, value) =>
      `<div class="analysis-filter-field analysis-fixed-field" data-analysis-fixed="${key}"><span>${esc(t(key))}</span><output>${esc(value || t('all'))}</output></div>`;
    const issueText = overviewFilterCopy[context.language] || overviewFilterCopy.en;
    const controls = [
      fixed('line', context.line),
      fixed('model', context.model),
      field('mo', data.available.orders),
      picker,
      `<div class="analysis-station-picker"><span>${esc(issueText.issues)}</span><button type="button" class="button station-picker-toggle" data-analysis-issue-picker popovertarget="${prefix}-issues">${esc(issueText.issues)} (${filters.issues?.length || 0})<span aria-hidden="true">⌄</span></button><div id="${prefix}-issues" popover="auto" class="analysis-station-menu" data-analysis-issue-menu><label>${esc(issueText.search)}<input type="search" data-analysis-issue-search></label>${bulkChoiceMarkup(context.language, esc)}<div class="analysis-station-options">${(data.available.issues || []).map((preset) => `<label data-analysis-issue-option><input type="checkbox" data-analysis-issue-choice value="${esc(preset.id)}" ${filters.issues?.includes(preset.id) ? 'checked' : ''}>${issueIconMarkup(preset, esc, icon)}<span>${esc(issueLabel(preset, context.language))}</span></label>`).join('')}</div><p data-analysis-issue-no-matches hidden>${esc(b('noMatches'))}</p><div class="analysis-station-actions"><button type="button" class="button" data-analysis-issue-cancel>${esc(b('cancel'))}</button><button type="button" class="button primary" data-analysis-issue-apply>${esc(b('apply'))}</button></div></div></div>`,
    ].join('');
    const legend =
      (chartSeries()[0]?.total
        ? `<span class="station-total"><i class="station-legend-line"></i>${esc(b('lineTotal'))}</span>`
        : '') +
      data.stationSeries
        .map(
          (station, index) =>
            `<span class="station-color-${index % 12}"><i class="station-legend-line"></i>${esc(station.name || station.group)}${station.output ? `<span class="line-modal-output-badge" data-output-station>${esc(translate(context.language, 'countsToOutput'))}</span>` : ''}</span>`,
        )
        .join('');
    replace(`<div class="analysis-filter-bar"><div class="analysis-filters">${controls}</div></div>
      <section class="analysis-main-chart"><div class="analysis-chart-heading"><h3>${esc(b('title'))}</h3><div class="sync-source-tabs" role="group" aria-label="${esc(b('chartMode'))}">${['hourly', 'cumulative'].map((mode) => `<button type="button" class="button" data-station-mode="${mode}" aria-pressed="${chartMode === mode}">${esc(b(mode))}</button>`).join('')}</div></div><div class="station-chart-legend">${legend}<span><i class="station-legend-target"></i>${esc(b('sharedTarget'))}</span></div>${data.stationSeries.length ? '' : `<p class="analysis-note" data-no-detail-stations>${esc(b('noDetailStations'))}</p>`}<div class="analysis-business-plot" data-business-plot="${chartMode}"></div><div class="station-state-legend"><span>● ${esc(b('received'))}</span><span>■ ${esc(b('zero'))}</span><span>○ ${esc(b('missing'))}</span></div></section>
      <section class="analysis-data-table station-number-table" data-station-number-table data-mode="${chartMode}"><div class="station-table-heading"><h3>${esc(b(chartMode + 'Table'))}</h3><div class="station-table-actions" data-detail-export-slot></div></div>${stationTrendTable(chartSeries(), { mode: chartMode, esc, number: n, text: (key) => b(key) || t(key) })}</section>
      ${productionNotes.markup(data, context)}`);
    businessPlots();
  }
  function render() {
    if (!technical) {
      renderBusiness();
      return;
    }
    const labels = {
      en: {
        summary: 'Summary',
        hours: 'Hourly detail',
        trace: 'Source records',
        anomalies: 'Issues',
        query: 'Search MO, model, line or station',
      },
      zh: {
        summary: '數量總覽',
        hours: '每小時明細',
        trace: '來源紀錄',
        anomalies: '異常查核',
        query: '搜尋工單、機種、產線或站點',
      },
      th: {
        summary: 'ภาพรวม',
        hours: 'รายละเอียดรายชั่วโมง',
        trace: 'ข้อมูลต้นทาง',
        anomalies: 'ตรวจสอบปัญหา',
        query: 'ค้นหาใบสั่งผลิต รุ่น ไลน์ หรือสถานี',
      },
    };
    const labelsForLanguage = labels[context.language] || labels.en;
    const tabs = technical
      ? '<div class="sync-source-tabs" role="group">' +
        Object.entries(labelsForLanguage)
          .filter(([key]) => key !== 'query')
          .map(
            ([key, label]) =>
              '<button class="button" data-analysis-view="' +
              key +
              '" aria-pressed="' +
              (view === key) +
              '">' +
              esc(label) +
              '</button>',
          )
          .join('') +
        '</div>'
      : '';
    const definitions = {
      line: 'lines',
      mo: 'orders',
      model: 'models',
      group: 'groups',
    };
    const controls = Object.entries(definitions)
      .filter(([key]) => technical || !context[key] || !['line', 'model'].includes(key))
      .map(
        ([key, list]) =>
          `<label>${esc(t(key))}<select data-analysis-filter="${key}"><option value="">${esc(t('all'))}</option>${data.available[list].map((value) => `<option value="${esc(value)}" ${filters[key] === value ? 'selected' : ''}>${esc(value)}</option>`).join('')}</select></label>`,
      )
      .join('');
    const hours = (view !== 'hours' ? [] : data.hours)
      .filter((hour) => filters.hour === undefined || hour.hour === Number(filters.hour))
      .map(
        (hour) =>
          `<details data-analysis-key="hour-${hour.hour}" class="analysis-hour"><summary>${esc(hour.calendarDate)} ${hour.start} · ${esc(t('target'))} ${n(hour.target)} · ${esc(t('actual'))} ${n(hour.actual)} · ${esc(t(hour.status))}</summary><p>${esc(t('formula'))}</p>${
            data.hourlyOrders
              .filter((row) => row.hour === hour.hour)
              .map(
                (row) =>
                  `<details data-analysis-key="${esc(JSON.stringify([row.hour, row.line, row.mo, row.model, row.group]))}"><summary>${esc([row.line, row.mo, row.model, row.group].join(' / '))} · ${n(row.actual)}</summary>${technical ? `<button class="button" data-analysis-hour="${hour.hour}">${esc(t('sources'))} (${row.sourceRecords})</button>` : ''}</details>`,
              )
              .join('') || `<p>${esc(t('empty'))}</p>`
          }</details>`,
      )
      .join('');
    const anomalies = [...data.targetReasons, ...data.anomalies];
    replace(`<div class="settings-section-heading"><div><h2>${esc(t('title'))}</h2><p>${esc(t('help'))}</p></div><button class="button" data-analysis-refresh>${esc(t('refresh'))}</button></div>${tabs}<div class="analysis-filters">${technical ? `<label>${esc(labelsForLanguage.query)}<input type="search" data-analysis-filter="query" value="${esc(filters.query || '')}"></label>` : ''}${controls}<label>${esc(t('hour'))}<select data-analysis-filter="hour"><option value="">${esc(t('all'))}</option>${data.hours.map((hour) => `<option value="${hour.hour}" ${filters.hour !== undefined && Number(filters.hour) === hour.hour ? 'selected' : ''}>${hour.start}</option>`).join('')}</select></label></div>
      ${technical ? `<details data-analysis-key="anomalies" ${view === 'anomalies' ? 'open' : 'hidden'}><summary>${esc(t('anomalies'))} (${anomalies.length})</summary><ul>${anomalies.map((item) => `<li>${esc([item.line, item.group, item.mo, item.hour === undefined ? null : item.hour + ':00', reason(item.code), item.error].filter(Boolean).join(' · '))}</li>`).join('')}</ul></details>` : ''}
      <div class="analysis-charts" ${technical && view !== 'summary' ? 'hidden' : ''}>${trend(data.hours, t('hourly'))}${trend(data.cumulative, t('cumulative'), true)}${comparisons(data.workOrders, t('workOrders'), 'mo')}${comparisons(data.models, t('models'), 'model')}${comparisons(data.stations, t('stations'), 'group')}<section class="panel"><h3>${esc(t('gaps'))}</h3>${
        data.hours
          .filter((item) => item.gap !== null)
          .map(
            (item) =>
              `<button class="analysis-comparison" data-analysis-hour="${item.hour}"><span>${item.start}</span><b>${n(item.gap)}</b><span>${item.achievement === null ? '—' : n(item.achievement) + '%'}</span></button>`,
          )
          .join('') ||
        `<p>${esc(t(data.hours.some((hour) => hour.target === null) ? 'targetWarning' : 'empty'))}</p>`
      }</section></div>${hours}
      ${
        technical
          ? `<details data-analysis-key="trace" ${view === 'trace' ? 'open' : 'hidden'}><summary>${esc(t('sources'))} · ${data.pagination.offset} / ${data.pagination.total}</summary><div class="table-scroll"><table><thead><tr>${[
              'hour',
              'line',
              'mo',
              'model',
              'group',
              'actual',
              'status',
              'raw',
            ]
              .map((key) => {
                const sort = { hour: 'section', actual: 'quantity' }[key] || key;
                return `<th>${['status', 'raw'].includes(key) ? esc(t(key)) : `<button class="sync-sort-button" data-analysis-sort="${sort}">${esc(t(key))} ${filters.sort === sort ? (filters.direction === 'desc' ? '↓' : '↑') : '↕'}</button>`}</th>`;
              })
              .join(
                '',
              )}</tr></thead><tbody>${data.traces.map((item) => `<tr><td>${esc(item.section || '—')}</td><td>${esc(item.line || '—')}</td><td>${esc(item.mo)}</td><td>${esc(item.model || '—')}</td><td>${esc(item.group || '—')}</td><td>${n(item.quantity)}</td><td>${esc(t(item.included ? 'included' : 'excluded'))}<br>${esc(item.reason ? reason(item.reason) : '')}</td><td><details data-analysis-key="raw-${esc(item.id)}"><summary>GROUPRECORD · ${esc(stamp(item.fetchedAt))}</summary><pre>${esc(JSON.stringify({ sourceHash: item.sourceHash, sourceTime: item.sourceTime, fields: item.raw }, null, 2))}</pre></details></td></tr>`).join('')}</tbody></table></div><button class="button" data-analysis-page="-1" ${data.pagination.offset === 0 ? 'disabled' : ''}>${esc(t('previous'))}</button><button class="button" data-analysis-page="1" ${data.pagination.offset + data.pagination.limit >= data.pagination.total ? 'disabled' : ''}>${esc(t('more'))}</button></details>`
          : ''
      }`);
  }
  async function load() {
    const current = ++sequence;
    container.setAttribute('aria-busy', 'true');
    if (!data) container.innerHTML = `<p role="status">${esc(t('loading'))}</p>`;
    try {
      const result = await api(
        '/api/production/analysis?' +
          new URLSearchParams({
            date: context.date,
            shift: context.shift || 'all',
            sort: 'section',
            direction: 'asc',
            presentation: technical ? 'technical' : 'production',
            ...Object.fromEntries(
              Object.entries(filters).map(([key, value]) => [
                key,
                ['groups', 'issues'].includes(key) ? JSON.stringify(value) : value,
              ]),
            ),
          }),
      );
      if (current !== sequence) return;
      // A stale/dependent filter stays visible and returns an empty scope;
      // never silently widen a user's selection to other stations or models.
      data = result;
      render();
    } catch {
      if (current === sequence)
        container.innerHTML = `<p role="alert">${esc(t('error'))}</p><button class="button" data-analysis-refresh>${esc(t('refresh'))}</button>`;
    } finally {
      if (current === sequence) container.setAttribute('aria-busy', 'false');
    }
  }
  container.addEventListener('change', (event) => {
    const key = event.target.dataset.analysisFilter;
    if (!key) return;
    if (!technical && context[key] && ['line', 'model'].includes(key)) return;
    if (event.target.value) filters[key] = event.target.value;
    else delete filters[key];
    delete filters.offset;
    void load();
  });
  container.addEventListener(
    'toggle',
    (event) => {
      if (
        event.target.matches('[data-station-menu],[data-analysis-issue-menu]') &&
        event.newState === 'open'
      ) {
        const menu = event.target;
        const issues = menu.hasAttribute('data-analysis-issue-menu');
        const button = container.querySelector(
          issues ? '[data-analysis-issue-picker]' : '[data-station-picker]',
        );
        const rect = button.getBoundingClientRect();
        const width = Math.min(Math.max(300, rect.width), innerWidth - 24);
        menu.style.width = `${width}px`;
        menu.style.left = `${Math.max(12, Math.min(rect.left, innerWidth - width - 12))}px`;
        menu.style.top = `${rect.bottom + 280 < innerHeight ? rect.bottom + 6 : Math.max(12, rect.top - 340)}px`;
        if (menu.dataset.restoreChoices) delete menu.dataset.restoreChoices;
        else {
          for (const input of menu.querySelectorAll('[data-station-choice]'))
            input.checked = filters.groups
              ? filters.groups.includes(input.value)
              : data.stationSeries.some((station) => station.group === input.value);
          for (const input of menu.querySelectorAll('[data-analysis-issue-choice]'))
            input.checked = filters.issues?.includes(input.value) || false;
        }
      }
      const key = event.target.dataset.analysisKey;
      if (event.target.open && key?.startsWith('hour-') && filters.hour === undefined) {
        filters.hour = key.slice(5);
        delete filters.offset;
        void load();
      }
    },
    true,
  );
  container.addEventListener('input', (event) => {
    if (event.target.matches('[data-analysis-issue-search]')) {
      const menu = event.target.closest('[data-analysis-issue-menu]');
      const query = event.target.value.normalize('NFKC').toLocaleLowerCase();
      const options = [...menu.querySelectorAll('[data-analysis-issue-option]')];
      for (const option of options)
        option.hidden = !option.textContent
          .normalize('NFKC')
          .toLocaleLowerCase()
          .includes(query);
      menu.querySelector('[data-analysis-issue-no-matches]').hidden = options.some(
        (option) => !option.hidden,
      );
      return;
    }
    if (!event.target.matches('[data-station-search]')) return;
    const query = event.target.value.normalize('NFKC').toLocaleLowerCase();
    const menu = event.target.closest('[data-station-menu]');
    const options = [...menu.querySelectorAll('[data-station-option]')];
    for (const option of options)
      option.hidden = !option.textContent.normalize('NFKC').toLocaleLowerCase().includes(query);
    menu.querySelector('[data-station-no-matches]').hidden = options.some(
      (option) => !option.hidden,
    );
  });
  container.addEventListener('click', (event) => {
    if (event.target.closest('[data-analysis-issue-cancel]')) {
      container.querySelector('[data-analysis-issue-menu]').hidePopover();
      return;
    }
    if (event.target.closest('[data-analysis-issue-apply]')) {
      filters.issues = [
        ...container.querySelectorAll('[data-analysis-issue-choice]:checked'),
      ].map((input) => input.value);
      delete filters.offset;
      container.querySelector('[data-analysis-issue-menu]').hidePopover();
      void load().then(() =>
        container.querySelector('[data-analysis-issue-picker]')?.focus({ preventScroll: true }),
      );
      return;
    }
    const mode = event.target.closest('[data-station-mode]');
    if (mode) {
      chartMode = mode.dataset.stationMode;
      renderBusiness();
      container
        .querySelector(`[data-station-mode="${chartMode}"]`)
        ?.focus({ preventScroll: true });
      return;
    }
    if (event.target.closest('[data-station-cancel]')) {
      container.querySelector('[data-station-menu]').hidePopover();
      return;
    }
    if (event.target.closest('[data-station-apply]')) {
      filters.groups = [...container.querySelectorAll('[data-station-choice]:checked')].map(
        (input) => input.value,
      );
      delete filters.group;
      delete filters.offset;
      container.querySelector('[data-station-menu]').hidePopover();
      void load().then(() =>
        container.querySelector('[data-station-picker]')?.focus({ preventScroll: true }),
      );
      return;
    }
    const button = event.target.closest(
      '[data-analysis-refresh],[data-analysis-hour],[data-analysis-select],[data-analysis-page],[data-analysis-view],[data-analysis-sort]',
    );
    if (!button) return;
    if (button.dataset.analysisSort) {
      filters.direction =
        filters.sort === button.dataset.analysisSort && filters.direction !== 'desc'
          ? 'desc'
          : 'asc';
      filters.sort = button.dataset.analysisSort;
      delete filters.offset;
    }
    if (button.dataset.analysisView) {
      view = button.dataset.analysisView;
      render();
      return;
    }
    if (button.dataset.analysisHour !== undefined) {
      filters.hour = button.dataset.analysisHour;
      if (technical) view = 'trace';
      delete filters.offset;
    }
    if (button.dataset.analysisSelect) {
      filters[button.dataset.analysisSelect] = button.dataset.analysisValue;
      delete filters.offset;
    }
    if (button.dataset.analysisPage)
      filters.offset = String(
        Math.max(
          0,
          data.pagination.offset + Number(button.dataset.analysisPage) * data.pagination.limit,
        ),
      );
    void load();
  });
  container.addEventListener('keydown', (event) => {
    if (event.target.matches('[data-analysis-hour]') && ['Enter', ' '].includes(event.key)) {
      event.preventDefault();
      event.target.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    }
  });
  return {
    update(next) {
      const previous = context;
      context = next;
      if (
        previous.siteId !== next.siteId ||
        previous.date !== next.date ||
        previous.shift !== next.shift ||
        previous.line !== next.line ||
        previous.model !== next.model
      ) {
        data = null;
        filters = {};
        lastKey = '';
        container.replaceChildren();
        sequence++;
      }
      container.hidden = next.view !== (technical ? 'mesSync' : 'details') || !next.enabled;
      if (container.hidden) {
        searchControls.close();
        for (const menu of container.querySelectorAll(
          '[data-station-menu]:popover-open,[data-analysis-issue-menu]:popover-open',
        ))
          menu.hidePopover();
        sequence++;
        return;
      }
      const key = JSON.stringify([
        next.siteId,
        next.date,
        next.shift,
        next.line,
        next.model,
        next.language,
        next.version,
        next.refreshedAt,
      ]);
      if (key === lastKey) return;
      if (next.date !== data?.date) filters = {};
      if (next.line) filters.line = next.line;
      else if (previous.line) delete filters.line;
      if (next.model) filters.model = next.model;
      else if (previous.model) delete filters.model;
      lastKey = key;
      void load();
    },
  };
}
