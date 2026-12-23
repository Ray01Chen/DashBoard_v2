import { mesProductionMarkup } from './mes-settings.js';
import { initializeSearchSelects, searchSelectMarkup } from './line-configuration.js';

export const syncMessages = {
  en: {
    savedInterval: 'Saved API interval',
    seconds: 'seconds',
    unsavedInterval: 'Unsaved changes',
    savingInterval: 'Saving…',
    jobsTitle: 'Update status',
    sourcesTitle: 'Saved source data',
    intervalRule:
      'Routine requests are due after the last successful completion plus these seconds. The scheduler checks every second and sends requests sequentially with request spacing, so lines do not all run at the same instant. Saving recalculates waiting routine jobs; running jobs use it after completion. Manual requests, failure retries, historical backfill and gateway cooldown keep their own timing.',
    sourceDate: 'Source calendar date (Bangkok)',
    noStationData: 'No station data; previous data kept',
    title: 'MES synchronization records',
    enabled: 'Background synchronization enabled',
    disabled: 'Background synchronization disabled',
    authConfigured: 'Authentication configured',
    authMissing: 'Authentication not configured',
    refresh: 'Refresh list',
    reacquire: 'Fetch data again',
    refreshHelp:
      'Fetch the source date for every configured line in configuration order. Existing periods are kept. Duplicate clicks share the current request.',
    intervalTitle: 'API update interval (seconds)',
    intervalHelp:
      'GROUPRECORD is the only production API: one request per line returns every station for the current hour. This interval controls those requests, independently of screen refresh.',
    intervalSave: 'Save intervals',
    intervalSaved: 'Update intervals saved.',
    intervalFailed: 'Unable to save intervals. Your input is kept; retry.',
    intervalConflict:
      'These intervals changed elsewhere. Your input is kept; reload the page to review the current settings.',
    refreshQueued: 'Data refresh queued. The list updates as each line completes.',
    refreshIdle: 'No active requests. Check background synchronization and line configuration.',
    refreshCooling: 'Gateway cooldown is active. Retry after the time shown in the list.',
    cooling: 'Gateway rate limit; retry after',
    all: 'All',
    line: 'Line',
    station: 'Station',
    state: 'Status',
    never: 'Never updated',
    pending: 'Waiting',
    running: 'Running',
    success: 'Success',
    error: 'Failed',
    stale: 'Overdue',
    cooldown: 'Cooling down',
    mapping_required: 'Mapping required',
    search: 'Search line, station or MO',
    lines: 'Lines',
    selected: 'lines selected',
    noMatch: 'No matching options',
    attempt: 'Last attempt',
    succeeded: 'Last success',
    next: 'Next execution',
    result: 'Result',
    detail: 'Details',
    close: 'Close details',
    history: 'Execution history',
    empty: 'No items match the filters.',
    noHistory: 'No attempts recorded.',
    older: 'Older',
    newer: 'Newer',
    previous: 'Previous',
    more: 'Next',
    priority: 'Needs attention first',
    name: 'Name A → Z',
    recent: 'Last success: new → old',
    oldest: 'Last success: old → new',
    sort: 'Sort by',
    readFailed: 'Unable to refresh. The previous list and filters are kept.',
    historyFailed: 'Unable to load history. Retry by reopening Details.',
    loading: 'Loading…',
    help: 'Query synchronization results for the current site. Refresh list reads saved data; Fetch data again starts upstream requests (administrators only).',
    summaryHelp:
      'Never updated and overdue can overlap with other statuses; these counts are not additive.',
    readAt: 'List read at',
    unassigned: 'Not linked to a line',
    allStations: 'All stations (one GROUPRECORD read)',
    from: 'History from',
    to: 'Through',
    dateHelp: 'History dates use Bangkok time. Leave blank for all dates.',
    invalidRange: 'The end date must be on or after the start date.',
    nameDesc: 'Name Z → A',
    attemptRecent: 'Latest attempt: new → old',
    attemptOldest: 'Latest attempt: old → new',
    neverHint: 'No successful update yet.',
    failedHint: 'The upstream request failed. Previous data is kept.',
    staleHint: 'The scheduled update is overdue.',
    successHint: 'The last update completed.',
    pendingHint: 'Waiting for background execution.',
    runningHint: 'Background execution is in progress.',
    mappingHint: 'Source data saved; mapping still needs validation.',
    genericError: 'Request or response validation failed.',
  },
  zh: {
    savedInterval: '目前已儲存的 API 間隔',
    seconds: '秒',
    unsavedInterval: '有尚未儲存的變更',
    savingInterval: '儲存中…',
    jobsTitle: '更新狀態清單',
    sourcesTitle: '已保存的來源資料',
    intervalRule:
      '正常排程從上次成功完成後起算此秒數；排程器每秒檢查，逐線呼叫並保留請求間距，不會所有產線同秒執行。儲存後重算待執行的正常工作，執行中的工作完成後使用新值。手動更新、失敗重試、歷史補抓及限流冷卻依各自的時間規則執行。',
    sourceDate: '來源曆日（曼谷）',
    noStationData: '尚無站點資料，保留原資料',
    title: 'MES 同步紀錄',
    enabled: '背景同步已啟用',
    disabled: '背景同步未啟用',
    authConfigured: '認證已設定',
    authMissing: '認證尚未設定',
    refresh: '更新清單',
    reacquire: '重新獲取資料',
    refreshHelp:
      '依配置順序重新取得所有已配置產線的來源日期資料，保留既有時段；重複點擊會共用目前這一輪工作。',
    intervalTitle: 'API 自動更新間隔（秒）',
    intervalHelp:
      '只使用 GROUPRECORD：每條線一次請求，回傳目前整點小時所有站點。這裡控制 API 呼叫間隔，與畫面刷新不同。',
    intervalSave: '儲存更新間隔',
    intervalSaved: '已儲存 API 更新間隔。',
    intervalFailed: '無法儲存更新間隔，輸入已保留，請重試。',
    intervalConflict: '更新間隔已被其他操作修改，輸入已保留；請重新整理後核對目前設定。',
    refreshQueued: '已排入重新獲取資料，清單會隨各產線完成而更新。',
    refreshIdle: '目前沒有可執行的工作，請檢查背景同步與產線設定。',
    refreshCooling: 'API 限流等待中，請依清單顯示的時間再試。',
    cooling: '上游限制請求頻率，預計重試時間',
    all: '全部',
    line: '產線',
    station: '工站',
    state: '狀態',
    never: '從未成功',
    pending: '等待執行',
    running: '執行中',
    success: '成功',
    error: '失敗',
    stale: '逾期',
    cooldown: '限流冷卻',
    mapping_required: '待確認對應',
    search: '搜尋產線、工站或工單',
    lines: '產線',
    selected: '條已選',
    noMatch: '沒有符合的選項',
    attempt: '最後嘗試',
    succeeded: '最後成功',
    next: '下次執行',
    result: '結果摘要',
    detail: '詳情',
    close: '收起詳情',
    history: '執行紀錄',
    empty: '目前篩選沒有項目。',
    noHistory: '尚無嘗試紀錄。',
    older: '較舊紀錄',
    newer: '較新紀錄',
    previous: '上一頁',
    more: '下一頁',
    priority: '優先待處理',
    name: '名稱：A → Z',
    recent: '最後成功：新 → 舊',
    oldest: '最後成功：舊 → 新',
    sort: '排序',
    readFailed: '讀取失敗，已保留原清單及查詢條件。',
    historyFailed: '紀錄讀取失敗，請重新開啟詳情重試。',
    loading: '讀取中…',
    help: '查詢目前廠區的同步結果。「更新清單」讀取已保存資料；管理員可按「重新獲取資料」呼叫外部 API。',
    summaryHelp: '「從未成功」及「逾期」可能與其他狀態重疊，數量不相加。',
    readAt: '清單讀取時間',
    unassigned: '未連結至單一產線',
    allStations: '全部站點（一次 GROUPRECORD 讀取）',
    from: '紀錄起日',
    to: '紀錄迄日',
    dateHelp: '歷史紀錄依曼谷時間篩選，留空查詢所有日期。',
    invalidRange: '紀錄迄日不可早於起日。',
    nameDesc: '名稱：Z → A',
    attemptRecent: '最後嘗試：新 → 舊',
    attemptOldest: '最後嘗試：舊 → 新',
    neverHint: '尚未取得成功更新。',
    failedHint: '上游請求失敗，保留既有資料。',
    staleHint: '已超過預定更新時間。',
    successHint: '上次更新已完成。',
    pendingHint: '等待背景排程執行。',
    runningHint: '背景任務執行中。',
    mappingHint: '已保存來源，欄位對應尚待驗證。',
    genericError: '請求或回應驗證失敗。',
  },
  th: {
    savedInterval: 'ช่วงเวลา API ที่บันทึกไว้',
    seconds: 'วินาที',
    unsavedInterval: 'มีการเปลี่ยนแปลงที่ยังไม่บันทึก',
    savingInterval: 'กำลังบันทึก…',
    jobsTitle: 'สถานะการอัปเดต',
    sourcesTitle: 'ข้อมูลต้นทางที่บันทึกไว้',
    intervalRule:
      'งานปกตินับจำนวนวินาทีหลังสำเร็จล่าสุด ตรวจทุกวินาทีและเรียกทีละไลน์โดยเว้นระยะคำขอ จึงไม่เรียกทุกไลน์พร้อมกัน บันทึกแล้วคำนวณเวลางานปกติที่รอใหม่ งานที่กำลังทำใช้ค่าใหม่เมื่อเสร็จ คำขอด้วยตนเอง การลองใหม่ ประวัติย้อนหลังและการรอข้อจำกัดมีเวลาของตนเอง',
    sourceDate: 'วันที่ข้อมูลต้นทาง (กรุงเทพฯ)',
    noStationData: 'ไม่มีข้อมูลสถานี เก็บข้อมูลเดิมไว้',
    title: 'ประวัติการซิงค์ MES',
    enabled: 'เปิดซิงค์เบื้องหลัง',
    disabled: 'ยังไม่เปิดซิงค์เบื้องหลัง',
    authConfigured: 'ตั้งค่าการยืนยันตัวตนแล้ว',
    authMissing: 'ยังไม่ตั้งค่าการยืนยันตัวตน',
    refresh: 'รีเฟรชรายการ',
    reacquire: 'ดึงข้อมูลใหม่',
    refreshHelp:
      'ดึงข้อมูลตามวันที่ต้นทางของทุกไลน์ตามลำดับการตั้งค่า เก็บช่วงเวลาเดิมไว้ การกดซ้ำใช้คำขอที่กำลังทำงานอยู่',
    intervalTitle: 'ช่วงเวลาอัปเดต API (วินาที)',
    intervalHelp:
      'ใช้ GROUPRECORD เท่านั้น: หนึ่งคำขอต่อสายส่งคืนทุกสถานีของชั่วโมงปัจจุบัน ค่านี้แยกจากการรีเฟรชหน้าจอ',
    intervalSave: 'บันทึกช่วงเวลา',
    intervalSaved: 'บันทึกช่วงเวลาอัปเดตแล้ว',
    intervalFailed: 'บันทึกช่วงเวลาไม่สำเร็จ เก็บค่าที่กรอกไว้แล้ว โปรดลองอีกครั้ง',
    intervalConflict:
      'ช่วงเวลาถูกแก้ไขจากที่อื่น เก็บค่าที่กรอกไว้แล้ว โปรดโหลดหน้าใหม่เพื่อตรวจสอบค่าปัจจุบัน',
    refreshQueued: 'เข้าคิวดึงข้อมูลใหม่แล้ว รายการจะอัปเดตเมื่อแต่ละไลน์เสร็จ',
    refreshIdle: 'ไม่มีงานที่พร้อมทำงาน โปรดตรวจสอบการซิงค์และการตั้งค่าไลน์',
    refreshCooling: 'กำลังรอตามข้อจำกัด API โปรดลองอีกครั้งตามเวลาที่แสดงในรายการ',
    cooling: 'ต้นทางจำกัดคำขอ ลองใหม่หลัง',
    all: 'ทั้งหมด',
    line: 'สายการผลิต',
    station: 'สถานี',
    state: 'สถานะ',
    never: 'ยังไม่เคยสำเร็จ',
    pending: 'รอดำเนินการ',
    running: 'กำลังทำงาน',
    success: 'สำเร็จ',
    error: 'ล้มเหลว',
    stale: 'เกินกำหนด',
    cooldown: 'รอพ้นจำกัดคำขอ',
    mapping_required: 'รอตรวจการจับคู่',
    search: 'ค้นหาสาย สถานี หรือใบสั่งผลิต',
    lines: 'สายการผลิต',
    selected: 'สายที่เลือก',
    noMatch: 'ไม่พบตัวเลือก',
    attempt: 'พยายามล่าสุด',
    succeeded: 'สำเร็จล่าสุด',
    next: 'ครั้งถัดไป',
    result: 'ผลโดยย่อ',
    detail: 'รายละเอียด',
    close: 'ปิดรายละเอียด',
    history: 'ประวัติการทำงาน',
    empty: 'ไม่พบรายการตามตัวกรอง',
    noHistory: 'ยังไม่มีประวัติ',
    older: 'เก่ากว่า',
    newer: 'ใหม่กว่า',
    previous: 'ก่อนหน้า',
    more: 'ถัดไป',
    priority: 'รายการที่ต้องจัดการก่อน',
    name: 'ชื่อ A → Z',
    recent: 'สำเร็จล่าสุด: ใหม่ → เก่า',
    oldest: 'สำเร็จล่าสุด: เก่า → ใหม่',
    sort: 'เรียงตาม',
    readFailed: 'อ่านไม่ได้ เก็บรายการและตัวกรองเดิมไว้แล้ว',
    historyFailed: 'อ่านประวัติไม่ได้ โปรดเปิดรายละเอียดใหม่',
    loading: 'กำลังโหลด…',
    help: 'ค้นหาผลการซิงค์ของพื้นที่ปัจจุบัน รีเฟรชรายการอ่านข้อมูลที่บันทึกไว้ ผู้ดูแลสามารถกดดึงข้อมูลใหม่เพื่อเรียก API',
    summaryHelp: 'ยังไม่เคยสำเร็จและเกินเวลาอาจซ้ำกับสถานะอื่น จึงไม่ควรบวกจำนวนเข้าด้วยกัน',
    readAt: 'เวลาอ่านรายการ',
    unassigned: 'ไม่ได้เชื่อมกับไลน์เดียว',
    allStations: 'ทุกสถานี (อ่าน GROUPRECORD ครั้งเดียว)',
    from: 'ประวัติตั้งแต่',
    to: 'ถึงวันที่',
    dateHelp: 'กรองประวัติตามเวลากรุงเทพฯ เว้นว่างเพื่อดูทุกวัน',
    invalidRange: 'วันสิ้นสุดต้องไม่อยู่ก่อนวันเริ่มต้น',
    nameDesc: 'ชื่อ Z → A',
    attemptRecent: 'พยายามล่าสุด: ใหม่ → เก่า',
    attemptOldest: 'พยายามล่าสุด: เก่า → ใหม่',
    neverHint: 'ยังไม่มีการอัปเดตสำเร็จ',
    failedHint: 'คำขอต้นทางล้มเหลว เก็บข้อมูลเดิมไว้',
    staleHint: 'เกินเวลาที่กำหนด',
    successHint: 'การอัปเดตล่าสุดเสร็จแล้ว',
    pendingHint: 'รอการทำงานเบื้องหลัง',
    runningHint: 'กำลังทำงานเบื้องหลัง',
    mappingHint: 'บันทึกต้นทางแล้ว รอตรวจสอบการจับคู่',
    genericError: 'คำขอหรือการตรวจข้อมูลล้มเหลว',
  },
};

export const syncJobKey = (job) => JSON.stringify([job.kind, job.identity]);
export function syncJobState(job, now = Date.now()) {
  if (job.status === 'empty') return 'noStationData';
  if (job.status === 'running') return 'running';
  if (job.status === 'error')
    return job.error === 'MES HTTP 429' && Date.parse(job.next_due_at) > now
      ? 'cooldown'
      : 'error';
  if (!job.last_success_at) return 'never';
  if (job.status === 'mapping_required') return 'mapping_required';
  if (job.stale) return 'stale';
  return job.status;
}

export function selectSyncJobs(jobs, filters, language = 'en', now = Date.now()) {
  const query = (filters.query || '').normalize('NFKC').toLocaleLowerCase();
  const rank = {
    never: 0,
    error: 1,
    cooldown: 1,
    mapping_required: 1,
    stale: 2,
    pending: 3,
    running: 4,
    success: 5,
    noStationData: 5,
  };
  const time = (job) => Date.parse(job.last_success_at) || 0;
  const attempt = (job) => Date.parse(job.last_attempt_at) || 0;
  return jobs
    .filter(
      (job) =>
        (!filters.kind || job.kind === filters.kind) &&
        (!filters.lines?.length || filters.lines.includes(job.line)) &&
        (!filters.state ||
          (filters.state === 'never'
            ? !job.last_success_at
            : filters.state === 'error'
              ? job.status === 'error'
              : filters.state === 'pending'
                ? job.status === 'pending'
                : filters.state === 'stale'
                  ? job.stale
                  : syncJobState(job, now) === filters.state)) &&
        [job.label, job.line, job.station]
          .join(' ')
          .normalize('NFKC')
          .toLocaleLowerCase()
          .includes(query),
    )
    .sort(
      (a, b) =>
        (filters.sort === 'attemptRecent'
          ? attempt(b) - attempt(a)
          : filters.sort === 'attemptOldest'
            ? attempt(a) - attempt(b)
            : filters.sort === 'recent'
              ? time(b) - time(a)
              : filters.sort === 'oldest'
                ? time(a) - time(b)
                : ['name', 'nameDesc'].includes(filters.sort)
                  ? 0
                  : rank[syncJobState(a, now)] - rank[syncJobState(b, now)]) ||
        (filters.sort === 'nameDesc' ? -1 : 1) *
          a.label.localeCompare(b.label, language === 'zh' ? 'zh-TW' : language, {
            numeric: true,
          }),
    );
}

export function createMesSyncPage({
  container,
  api,
  esc,
  canManage = () => false,
  requestRefresh,
  saveIntervals,
}) {
  const selects = initializeSearchSelects(container);
  let language = 'en',
    active = false,
    contextVersion = 0,
    sequence = 0,
    busy = false,
    result = null,
    expanded = null;
  let filters = { lines: [], kind: '', state: '', sort: 'priority', query: '', page: 0 };
  const histories = new Map();
  let sourceMarkup = null;
  const sourceFilters = { query: '', page: 0 };
  let sourceDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  let lineQuery = '';
  let pendingLanguage = null;
  let readAt = null;
  let historyDates = { from: '', to: '' };
  let historySequence = 0;
  let intervalDraft = null;
  let savingIntervals = false;
  const t = (key) => (syncMessages[language] || syncMessages.en)[key] || key;
  const stamp = (value) =>
    value
      ? new Date(value).toLocaleString(
          language === 'zh' ? 'zh-TW' : language === 'th' ? 'th-TH' : 'en-GB',
          { timeZone: 'Asia/Bangkok' },
        )
      : '—';
  const message = (text, error = false) => {
    const node = container.querySelector('[data-sync-message]');
    if (!active || !node) return;
    node.textContent = text;
    node.classList.toggle('error-banner', error);
    node.setAttribute('role', error ? 'alert' : 'status');
  };
  function picker(field, values) {
    return searchSelectMarkup({
      id: `sync-${field}-options`,
      attributes: `sync-filter="${field}"`,
      value: filters[field],
      options: values.map((value) => ({ value, label: t(value || 'all') })),
      label: t(field === 'state' ? 'state' : field === 'sort' ? 'sort' : 'kind'),
      empty: t('noMatch'),
      noMatches: t('noMatch'),
      esc,
      searchable: false,
    });
  }
  function shell() {
    selects.close();
    sourceMarkup = null;
    container.innerHTML = `<section class="panel sync-panel sync-interval-panel" data-sync-interval-panel><h3>${esc(t('intervalTitle'))}</h3><p data-sync-interval-current class="sync-saved-value" role="status"></p><p class="sync-help">${esc(t('intervalHelp'))}</p>${canManage() ? `<form data-sync-interval-form class="sync-interval-form"><label>GROUPRECORD · ${esc(t('seconds'))}<input type="number" min="1" max="86400" step="1" required data-sync-interval="station" value="${esc(intervalDraft?.station ?? (result?.intervalUnit === 'seconds' ? result.intervals?.station : '') ?? '')}"></label><button class="button" type="submit">${esc(t('intervalSave'))}</button><span data-sync-interval-state role="status"></span></form>` : ''}<p class="sync-help">${esc(t('intervalRule'))}</p><p data-sync-message role="status"></p></section>
      <section class="panel sync-management sync-panel"><div class="sync-heading"><h3>${esc(t('jobsTitle'))}</h3><div class="sync-actions"><button class="button" data-sync-refresh>${esc(t('refresh'))}</button></div></div>
      <p class="sync-help">${esc(t('help'))}</p>
      <p class="sync-context"><span data-sync-configuration></span><span data-sync-read-at></span></p><div><div class="sync-summary" data-sync-summary></div><p class="sync-help">${esc(t('summaryHelp'))}</p></div>
      <div class="sync-filters"><label>${esc(t('search'))}<input type="search" data-sync-search placeholder="${esc(t('search'))}" value="${esc(filters.query)}"></label>
      <details class="sync-line-picker"><summary data-sync-line-summary>${esc(t('lines'))}</summary><div data-sync-line-options></div></details>
      <label>${esc(t('state'))}${picker('state', ['', 'never', 'pending', 'running', 'success', 'noStationData', 'error', 'cooldown', 'stale', 'mapping_required'])}</label><label>${esc(t('sort'))}${picker('sort', ['priority', 'name', 'nameDesc', 'attemptRecent', 'attemptOldest', 'recent', 'oldest'])}</label></div>
      <div class="table-scroll" data-sync-table></div><div class="sync-pagination"><button class="button" data-sync-page="-1">${esc(t('previous'))}</button><span data-sync-page-label></span><button class="button" data-sync-page="1">${esc(t('more'))}</button></div></section>
      <section class="panel sync-panel"><h3>${esc(t('sourcesTitle'))}</h3><div class="sync-heading"><label class="sync-source-date">${esc(t('sourceDate'))}<input type="date" data-source-date value="${sourceDate}"></label>${canManage() ? `<button class="button" data-sync-reacquire>${esc(t('reacquire'))}</button>` : ''}</div>${canManage() ? `<p class="sync-help">${esc(t('refreshHelp'))}</p>` : ''}<div data-sync-sources></div></section>`;
    lineOptions();
    paint();
  }
  function paintInterval() {
    const current = container.querySelector('[data-sync-interval-current]');
    if (!current) return;
    const ready = result?.intervalUnit === 'seconds' && result.intervals;
    current.textContent = ready
      ? `${t('savedInterval')}: ${result.intervals.station} ${t('seconds')}`
      : t('loading');
    for (const input of container.querySelectorAll('[data-sync-interval]')) {
      if (input.dataset.loaded !== 'true' && ready && !intervalDraft) {
        input.value = result.intervals[input.dataset.syncInterval];
        input.dataset.loaded = 'true';
      }
      input.disabled = savingIntervals || !ready;
    }
    const dirty = intervalDraft && Number(intervalDraft.station) !== result?.intervals?.station;
    const state = container.querySelector('[data-sync-interval-state]');
    if (state)
      state.textContent = savingIntervals
        ? t('savingInterval')
        : dirty
          ? t('unsavedInterval')
          : '';
    const button = container.querySelector('[data-sync-interval-form] button');
    if (button) button.disabled = savingIntervals || busy || !ready || !dirty;
  }
  function lineOptions() {
    const node = container.querySelector('[data-sync-line-options]');
    const focusedSearch = document.activeElement?.matches('[data-sync-line-search]');
    const selection = focusedSearch ? document.activeElement.selectionStart : null;
    const scrollTop = node.scrollTop;
    const focusedLine = node.contains(document.activeElement)
      ? document.activeElement.dataset.syncLine !== undefined
        ? document.activeElement.value
        : null
      : null;
    const lines = [
      ...new Set((result?.jobs || []).map((job) => job.line).filter(Boolean)),
    ].sort((a, b) => a.localeCompare(b, language, { numeric: true }));
    node.innerHTML = `<input type="search" data-sync-line-search aria-label="${esc(t('lines'))}" placeholder="${esc(t('lines'))}" value="${esc(lineQuery)}"><button class="button" data-sync-all-lines>${esc(t('all'))}</button>${lines.map((line) => `<label ${line.toLocaleLowerCase().includes(lineQuery.toLocaleLowerCase()) ? '' : 'hidden'}><input type="checkbox" data-sync-line value="${esc(line)}" ${filters.lines.includes(line) ? 'checked' : ''}>${esc(line)}</label>`).join('')}`;
    if (focusedLine)
      [...node.querySelectorAll('[data-sync-line]')]
        .find((input) => input.value === focusedLine)
        ?.focus({ preventScroll: true });
    if (focusedSearch) {
      const input = node.querySelector('[data-sync-line-search]');
      input.focus({ preventScroll: true });
      input.setSelectionRange(selection, selection);
    }
    node.scrollTop = scrollTop;
    container.querySelector('[data-sync-line-summary]').textContent = filters.lines.length
      ? `${filters.lines.length} ${t('selected')}`
      : `${t('lines')}: ${t('all')}`;
  }
  function historyMarkup(job) {
    const cached = histories.get(syncJobKey(job));
    const state = syncJobState(job);
    const dateControls = `<div class="sync-history-dates"><label>${esc(t('from'))}<input type="date" data-sync-history-date="from" value="${historyDates.from}"></label><label>${esc(t('to'))}<input type="date" data-sync-history-date="to" value="${historyDates.to}"></label></div><p class="sync-help">${esc(t('dateHelp'))}</p>`;
    return `<div class="sync-job-detail"><p>${esc(job.label)} · ${esc(t(job.kind))}</p><p>${esc(t(state))}${job.error ? ` · <code>${esc(job.error === 'request_failed' ? t('genericError') : job.error)}</code>` : ''}</p>${state === 'cooldown' ? `<p>${esc(t('cooling'))} ${esc(stamp(job.next_due_at))}</p>` : ''}
      <h3>${esc(t('history'))}</h3>${dateControls}${!cached ? `<p>${esc(t('loading'))}</p>` : cached.failed ? `<p role="alert">${esc(t('historyFailed'))}</p>` : `<div class="table-scroll"><table><thead><tr><th>${esc(t('attempt'))}</th><th>${esc(t('sourceDate'))}</th><th>${esc(t('result'))}</th></tr></thead><tbody>${cached.items.map((item) => `<tr><td>${esc(stamp(item.attempted_at))}</td><td>${esc(item.query_date?.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3') || '—')}</td><td>${esc(t(item.status === 'empty' ? 'noStationData' : item.status))}${item.error ? ` · <code>${esc(item.error === 'request_failed' ? t('genericError') : item.error)}</code>` : ''}</td></tr>`).join('') || `<tr><td colspan="3">${esc(t('noHistory'))}</td></tr>`}</tbody></table></div><div class="sync-actions"><button class="button" data-sync-history-page="-1" ${cached.offset === 0 ? 'disabled' : ''}>${esc(t('newer'))}</button><button class="button" data-sync-history-page="1" ${cached.offset + cached.limit >= cached.total ? 'disabled' : ''}>${esc(t('older'))}</button></div>`}</div>`;
  }
  function paint() {
    if (!active || !container.querySelector('[data-sync-table]')) return;
    paintInterval();
    if (pendingLanguage && !busy) {
      language = pendingLanguage;
      pendingLanguage = null;
      shell();
      return;
    }
    const jobs = result?.jobs || [];
    container.querySelector('[data-sync-configuration]').textContent = result
      ? `${t(result.enabled ? 'enabled' : 'disabled')} · ${t(result.authentication?.configured ? 'authConfigured' : 'authMissing')}`
      : t('loading');
    container.querySelector('[data-sync-read-at]').textContent = readAt
      ? `${t('readAt')}: ${stamp(readAt)}`
      : '';
    container.querySelector('[data-sync-summary]').innerHTML = [
      'never',
      'pending',
      'running',
      'error',
      'stale',
    ]
      .map(
        (state) =>
          `<button class="button" data-sync-state="${state}" aria-pressed="${filters.state === state}">${esc(t(state))} <b>${jobs.filter((job) => (state === 'never' ? !job.last_success_at : state === 'error' ? job.status === 'error' : state === 'pending' ? job.status === 'pending' : state === 'stale' ? job.stale : job.status === state)).length}</b></button>`,
      )
      .join('');
    const list = selectSyncJobs(jobs, filters, language);
    const pages = Math.max(1, Math.ceil(list.length / 25));
    filters.page = Math.min(filters.page, pages - 1);
    const table = container.querySelector('[data-sync-table]');
    const scroll = table.scrollLeft;
    const scrollTop = table.scrollTop;
    const focused = table.contains(document.activeElement) ? document.activeElement : null;
    const focusedDate = focused?.dataset.syncHistoryDate;
    const focusedDetail = focused?.dataset.syncDetail;
    table.innerHTML = `<table class="sync-job-table"><thead><tr>${['line', 'station', 'state', 'attempt', 'succeeded', 'next', 'result', 'detail'].map((key) => (['attempt', 'succeeded'].includes(key) ? `<th aria-sort="${filters.sort === (key === 'attempt' ? 'attemptRecent' : 'recent') ? 'descending' : filters.sort === (key === 'attempt' ? 'attemptOldest' : 'oldest') ? 'ascending' : 'none'}"><button class="sync-sort-button" data-sync-sort="${key}">${esc(t(key))} ${filters.sort === (key === 'attempt' ? 'attemptRecent' : 'recent') ? '&#8595;' : filters.sort === (key === 'attempt' ? 'attemptOldest' : 'oldest') ? '&#8593;' : '&#8597;'}</button></th>` : `<th>${esc(t(key))}</th>`)).join('')}</tr></thead><tbody>${
      list
        .slice(filters.page * 25, (filters.page + 1) * 25)
        .map((job) => {
          const state = syncJobState(job),
            key = syncJobKey(job);
          const httpError = /^MES (?:HTTP|OAuth token HTTP) \d{3}$/.test(job.error || '')
            ? job.error
            : null;
          const hint =
            !job.last_success_at && job.status !== 'error' && state !== 'running'
              ? 'neverHint'
              : {
                  success: 'successHint',
                  error: 'failedHint',
                  cooldown: 'cooling',
                  running: 'runningHint',
                  pending: 'pendingHint',
                  stale: 'staleHint',
                  mapping_required: 'mappingHint',
                }[state] || 'neverHint';
          return `<tr data-sync-job="${esc(key)}"><td>${esc(job.line || t('unassigned'))}</td><td>${esc(job.station || t('allStations'))}</td><td><span class="mes-sync-status ${job.status === 'error' ? 'is-error' : job.status === 'success' ? 'is-success' : ''}">${esc(t(state))}</span></td><td>${esc(stamp(job.last_attempt_at))}</td><td>${esc(stamp(job.last_success_at))}</td><td>${esc(stamp(job.next_due_at))}</td><td>${httpError ? `<code>${esc(httpError)}</code> · ` : ''}${esc(t(hint))}</td><td><button class="button" data-sync-detail="${esc(key)}" aria-expanded="${expanded === key}">${esc(t(expanded === key ? 'close' : 'detail'))}</button></td></tr>${expanded === key ? `<tr data-sync-expanded><td colspan="8">${historyMarkup(job)}</td></tr>` : ''}`;
        })
        .join('') || `<tr><td colspan="8">${esc(t('empty'))}</td></tr>`
    }</tbody></table>`;
    table.scrollLeft = scroll;
    table.scrollTop = scrollTop;
    if (focusedDate)
      table
        .querySelector(`[data-sync-history-date="${focusedDate}"]`)
        ?.focus({ preventScroll: true });
    if (focusedDetail)
      [...table.querySelectorAll('[data-sync-detail]')]
        .find((node) => node.dataset.syncDetail === focusedDetail)
        ?.focus({ preventScroll: true });
    container.querySelector('[data-sync-page-label]').textContent =
      `${filters.page + 1} / ${pages} · ${list.length}`;
    container.querySelector('[data-sync-page="-1"]').disabled = filters.page === 0;
    container.querySelector('[data-sync-page="1"]').disabled = filters.page === pages - 1;
    container.querySelectorAll('[data-sync-refresh]').forEach((button) => {
      button.disabled = busy;
    });
    const source = container.querySelector('[data-sync-sources]');
    const markup = mesProductionMarkup(result?.production, language, esc, {
      ...sourceFilters,
      lines: filters.lines,
    });
    if (sourceMarkup !== markup) {
      const details = [...source.querySelectorAll('[data-mes-disclosure]')];
      const open = new Map(details.map((node) => [node.dataset.mesDisclosure, node.open]));
      const queryFocus = source.querySelector('[data-source-query]') === document.activeElement;
      const queryPosition = queryFocus ? document.activeElement.selectionStart : null;
      const focusedSort = source.contains(document.activeElement)
        ? document.activeElement.dataset.sourceSort
        : null;
      const focused = source.contains(document.activeElement)
        ? document.activeElement.closest('[data-mes-disclosure]')?.dataset.mesDisclosure
        : null;
      const scroll = [...source.querySelectorAll('.table-scroll')].map(
        (node) => node.scrollLeft,
      );
      source.innerHTML = markup;
      sourceMarkup = markup;
      for (const node of source.querySelectorAll('[data-mes-disclosure]'))
        if (open.has(node.dataset.mesDisclosure))
          node.open = open.get(node.dataset.mesDisclosure);
      [...source.querySelectorAll('.table-scroll')].forEach((node, index) => {
        node.scrollLeft = scroll[index] || 0;
      });
      if (focused)
        [...source.querySelectorAll('[data-mes-disclosure]')]
          .find((node) => node.dataset.mesDisclosure === focused)
          ?.querySelector(':scope > summary')
          ?.focus({ preventScroll: true });
      if (queryFocus) {
        const input = source.querySelector('[data-source-query]');
        input?.focus({ preventScroll: true });
        input?.setSelectionRange(queryPosition, queryPosition);
      } else if (focusedSort)
        source
          .querySelector(`[data-source-sort="${focusedSort}"]`)
          ?.focus({ preventScroll: true });
    }
    source.hidden = !markup;
  }
  async function refresh() {
    if (!active || busy) return;
    const current = ++sequence;
    busy = true;
    paint();
    try {
      const next = await api('/api/mes/status?date=' + sourceDate);
      if (!active || current !== sequence) return;
      result = next;
      readAt = new Date().toISOString();
      lineOptions();
      paint();
      message('');
      return true;
    } catch {
      if (active && current === sequence) message(t('readFailed'), true);
      return false;
    } finally {
      if (current === sequence) {
        busy = false;
        paint();
      }
    }
  }
  async function history(key, offset = 0) {
    const current = contextVersion;
    const request = ++historySequence;
    const [kind, identity] = JSON.parse(key);
    const query = new URLSearchParams({ kind, identity, offset: String(offset) });
    for (const [name, value] of Object.entries(historyDates)) if (value) query.set(name, value);
    try {
      const value = await api('/api/mes/history?' + query);
      if (active && current === contextVersion && request === historySequence) {
        histories.set(key, value);
        paint();
      }
    } catch {
      if (active && current === contextVersion && request === historySequence) {
        histories.set(key, { failed: true });
        paint();
      }
    }
  }
  container.addEventListener('input', (event) => {
    if (event.target.matches('[data-sync-interval]')) {
      intervalDraft = Object.fromEntries(
        [...container.querySelectorAll('[data-sync-interval]')].map((input) => [
          input.dataset.syncInterval,
          input.value,
        ]),
      );
      paintInterval();
    } else if (event.target.matches('[data-source-query]')) {
      sourceFilters.query = event.target.value;
      sourceFilters.page = 0;
      paint();
    } else if (event.target.matches('[data-sync-line-search]')) {
      lineQuery = event.target.value;
      for (const label of container.querySelectorAll('[data-sync-line-options] label'))
        label.hidden = !label.textContent
          .toLocaleLowerCase()
          .includes(lineQuery.toLocaleLowerCase());
    } else if (event.target.matches('[data-sync-search]')) {
      filters.query = event.target.value;
      filters.page = 0;
      paint();
    }
  });
  container.addEventListener('change', (event) => {
    const data = event.target.dataset;
    if (Object.hasOwn(data, 'sourceDate')) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(event.target.value)) return;
      sourceDate = event.target.value;
      sourceFilters.page = 0;
      void refresh();
      return;
    }
    if (data.syncHistoryDate) {
      const input = event.target;
      input.setCustomValidity('');
      if (!input.reportValidity()) return;
      const dates = { ...historyDates, [data.syncHistoryDate]: input.value };
      if (dates.from && dates.to && dates.from > dates.to) {
        input.setCustomValidity(t('invalidRange'));
        input.reportValidity();
        return;
      }
      historyDates = dates;
      histories.clear();
      paint();
      if (expanded) void history(expanded);
    }
    if (data.syncFilter) {
      filters[data.syncFilter] = event.target.value;
      filters.page = 0;
      paint();
    }
    if (Object.hasOwn(data, 'syncLine')) {
      filters.lines = [...container.querySelectorAll('[data-sync-line]:checked')].map(
        (input) => input.value,
      );
      filters.page = 0;
      lineOptions();
      paint();
    }
  });
  container.addEventListener('click', async (event) => {
    const button = event.target.closest('button');
    if (!button || button.disabled) return;
    const data = button.dataset;
    if (data.sourceSort) {
      sourceFilters.direction =
        sourceFilters.sort === data.sourceSort && sourceFilters.direction !== 'desc'
          ? 'desc'
          : 'asc';
      sourceFilters.sort = data.sourceSort;
      paint();
    } else if (data.sourcePage) {
      sourceFilters.page = Math.max(0, sourceFilters.page + Number(data.sourcePage));
      paint();
    } else if (Object.hasOwn(data, 'syncRefresh')) await refresh();
    else if (data.syncSort) {
      const recent = data.syncSort === 'attempt' ? 'attemptRecent' : 'recent';
      const oldest = data.syncSort === 'attempt' ? 'attemptOldest' : 'oldest';
      filters.sort = filters.sort === recent ? oldest : recent;
      filters.page = 0;
      const control = container.querySelector('[data-sync-filter="sort"]');
      control.value = filters.sort;
      control.closest('[data-search-select]').querySelector('[data-search-input]').value = t(
        filters.sort,
      );
      paint();
      container
        .querySelector(`[data-sync-sort="${data.syncSort}"]`)
        ?.focus({ preventScroll: true });
    } else if (data.syncDetail) {
      expanded = expanded === data.syncDetail ? null : data.syncDetail;
      paint();
      if (expanded) await history(expanded);
    } else if (data.syncHistoryPage && expanded) {
      const cached = histories.get(expanded);
      if (cached && !cached.failed)
        await history(
          expanded,
          Math.max(0, cached.offset + Number(data.syncHistoryPage) * cached.limit),
        );
    } else if (data.syncPage) {
      filters.page += Number(data.syncPage);
      paint();
    } else if (data.syncState) {
      filters.state = filters.state === data.syncState ? '' : data.syncState;
      filters.page = 0;
      const control = container.querySelector('[data-sync-filter="state"]');
      control.value = filters.state;
      control.closest('[data-search-select]').querySelector('[data-search-input]').value = t(
        filters.state || 'all',
      );
      paint();
    } else if (Object.hasOwn(data, 'syncAllLines')) {
      filters.lines = [];
      filters.page = 0;
      lineOptions();
      paint();
    }
  });
  container.addEventListener('submit', async (event) => {
    if (!event.target.matches('[data-sync-interval-form]')) return;
    event.preventDefault();
    if (!canManage() || savingIntervals || busy || !result || !event.target.reportValidity())
      return;
    savingIntervals = true;
    paintInterval();
    try {
      const saved = await saveIntervals(
        Object.fromEntries(
          [...event.target.querySelectorAll('[data-sync-interval]')].map((input) => [
            input.dataset.syncInterval,
            Number(input.value),
          ]),
        ),
      );
      result.intervals = saved;
      intervalDraft = null;
      for (const input of event.target.querySelectorAll('[data-sync-interval]'))
        delete input.dataset.loaded;
      const loaded = await refresh();
      message(t('intervalSaved') + (loaded ? '' : ' ' + t('readFailed')), !loaded);
    } catch (error) {
      message(
        t(error.code === 'errConfigConflict' ? 'intervalConflict' : 'intervalFailed'),
        true,
      );
    } finally {
      savingIntervals = false;
      paintInterval();
    }
  });
  container.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-sync-reacquire]');
    if (!button || !canManage()) return;
    button.disabled = true;
    try {
      const response = await requestRefresh(sourceDate);
      await refresh();
      message(
        t(
          response.status === 'cooldown'
            ? 'refreshCooling'
            : response.status === 'idle'
              ? 'refreshIdle'
              : 'refreshQueued',
        ),
      );
    } catch {
      message(t('readFailed'), true);
    } finally {
      button.disabled = false;
    }
  });
  const timer = setInterval(() => {
    if (active && !document.hidden) void refresh();
  }, 15000);
  return {
    async enter(nextLanguage, scope = {}) {
      language = nextLanguage;
      if (scope.line) filters.lines = [scope.line];
      if (/^\d{4}-\d{2}-\d{2}$/.test(scope.date || '')) {
        sourceDate = scope.date;
        historyDates = { from: scope.date, to: scope.date };
      }
      active = true;
      shell();
      await refresh();
    },
    leave() {
      intervalDraft = null;
      active = false;
      sequence++;
      contextVersion++;
      busy = false;
      result = expanded = null;
      readAt = null;
      historyDates = { from: '', to: '' };
      historySequence++;
      lineQuery = '';
      pendingLanguage = null;
      histories.clear();
      filters = { lines: [], kind: '', state: '', sort: 'priority', query: '', page: 0 };
      selects.close();
      container.replaceChildren();
    },
    refresh,
    setLanguage(value) {
      if (busy) pendingLanguage = value;
      else if (language !== value) {
        language = value;
        pendingLanguage = null;
        shell();
      }
    },
    dispose() {
      clearInterval(timer);
    },
  };
}
