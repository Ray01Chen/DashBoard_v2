import { siteMessages } from './site-messages.js';
const configurationHelp = {
  en: [
    'Configure lines, output sources and daily targets',
    '1. Basic settings: maintain lines and shift times. The station list is read-only: it lists every distinct GROUP_NAME reported by the API and can be sorted A–Z or Z–A.',
    '2. Default output source keywords: add one keyword at a time and press Add. Each keyword is matched (case, spaces and dashes ignored) against the GROUP_NAME values of each line. Every day at 08:00 lines without an output source get the matching stations; configured lines keep their choice. The overview shows "default <keyword>" as the source.',
    '3. Default detail station keywords: work the same way and choose the stations shown first when a line is opened from the overview. Lines without a match show no station data.',
    '4. Line configuration: choose the line, set its daily target and output source stations, then review the people summary. The list below shows every station the API reports for that line; it needs no ordering.',
    '5. Saving writes only your changes and returns the saved settings at once. When someone else saved first, your edits are merged with the latest settings automatically.',
    'Production details open by clicking a line in the overview. Lines with no output since 08:00 today are listed last.',
  ],
  zh: [
    '產線、產量來源與每日目標設定流程',
    '1. 基礎設定：維護產線與班別時間。站點清單為唯讀，列出 API 回報的所有 GROUP_NAME（不重複），可依名稱升冪／降冪排序並上下捲動查看。',
    '2. 預設產量來源字段：一次輸入一個字段，按新增後加入下方清單。字段會模糊比對（忽略大小寫、空白與連字號）各線的 GROUP_NAME；每天早上 08:00 為尚未配置產量來源的產線自動套用符合的站點，已配置的產線不變。生產總攬的來源顯示「已預設 某字段」。',
    '3. 預設生產細節站別字段：用法相同，決定從生產總攬點進各線時預設顯示的站別；沒有符合的站別就不顯示相關數據。',
    '4. 產線配置：依序選擇產線、設定每日目標與來源站點，並查看人員顯示；下方列出該線 API 回報的所有站點，不需設定排序。',
    '5. 儲存只送出本次修改並直接回傳已儲存的設定；若他人先儲存，會自動與最新設定合併。',
    '生產細節改由生產總攬點擊各線進入；今日（早上 08:00 起）無產量的產線排在最後。',
  ],
  th: [
    'ตั้งค่าสายการผลิต แหล่งยอดผลิต และเป้าหมายรายวัน',
    '1. การตั้งค่าพื้นฐาน: จัดการสายและเวลากะ รายการสถานีเป็นแบบอ่านอย่างเดียว แสดง GROUP_NAME ทั้งหมดที่ API รายงาน (ไม่ซ้ำ) และเรียงตามชื่อได้',
    '2. คำค้นแหล่งยอดผลิตเริ่มต้น: เพิ่มทีละคำแล้วกดเพิ่ม ระบบจับคู่แบบคลุมเครือ (ไม่สนตัวพิมพ์ ช่องว่าง และขีด) กับ GROUP_NAME ของแต่ละสาย ทุกวันเวลา 08:00 สายที่ยังไม่มีแหล่งยอดผลิตจะได้สถานีที่ตรงกัน สายที่ตั้งค่าแล้วไม่เปลี่ยน ภาพรวมแสดงแหล่งเป็น "ค่าเริ่มต้น คำค้น"',
    '3. คำค้นสถานีรายละเอียดเริ่มต้น: ใช้แบบเดียวกัน กำหนดสถานีที่แสดงเมื่อเปิดสายจากภาพรวม หากไม่มีสถานีที่ตรงกันจะไม่แสดงข้อมูล',
    '4. การตั้งค่าสาย: เลือกสาย กำหนดเป้าหมายรายวันและสถานีแหล่งยอดผลิต แล้วดูสรุปบุคลากร รายการด้านล่างแสดงทุกสถานีที่ API รายงานสำหรับสายนั้น ไม่ต้องจัดลำดับ',
    '5. การบันทึกส่งเฉพาะส่วนที่แก้ไขและคืนค่าที่บันทึกทันที หากผู้อื่นบันทึกก่อน ระบบจะรวมกับค่าล่าสุดให้อัตโนมัติ',
    'เปิดรายละเอียดการผลิตโดยคลิกสายในภาพรวม สายที่ยังไม่มียอดผลิตตั้งแต่ 08:00 วันนี้จะแสดงไว้ท้ายสุด',
  ],
};
function escapeHtml(value) {
  return String(value).replace(
    /[&<>"']/g,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character],
  );
}

export function helpMarkup({
  canManage = false,
  canManageUsers = false,
  systemRole,
  language,
  mesRefreshSupported = false,
  esc = escapeHtml,
} = {}) {
  const requestedLanguage = language || globalThis.document?.documentElement.lang || 'en';
  const locale = requestedLanguage.startsWith('zh')
    ? 'zh'
    : requestedLanguage.startsWith('th')
      ? 'th'
      : 'en';
  const settingsHelp = canManage
    ? `<section class="panel help-configuration"><h2>${esc(configurationHelp[locale][0])}</h2>${configurationHelp[
        locale
      ]
        .slice(1)
        .map((paragraph) => `<p>${esc(paragraph)}</p>`)
        .join('')}</section>`
    : '';
  const access = siteMessages[locale];
  const accessInstructions =
    systemRole === 'system_admin'
      ? access.accessHelpSystem
      : canManageUsers
        ? access.accessHelpSiteAdmin
        : '';
  const accessScreens =
    systemRole === 'system_admin'
      ? [
          ['site-management', access.sites],
          ['user-site-access', access.accessMemberships],
          ['login-site-selection', access.accessSelectSite],
        ]
      : [['login-site-selection', access.accessSelectSite]];
  const accessGuide = `<details class="panel help-topic"><summary>${esc(access.accessHelpTitle)}</summary><div><p>${esc(access.accessHelpCommon)}</p>${accessInstructions ? `<p>${esc(accessInstructions)}</p>` : ''}<p>${esc(access.accessHelpUser)}</p><div class="help-screens">${accessScreens.map(([name, caption], index) => `<details class="help-example"><summary><span>${index + 1}</span>${esc(caption)}</summary><figure><a href="/guide-images/${name}.png" target="_blank" rel="noopener"><img src="/guide-images/${name}.png" alt="${esc(caption)}" loading="lazy"></a><figcaption>${esc(caption)}</figcaption></figure></details>`).join('')}</div></div></details>`;
  const copy = {
    zh: [
      'MES 生產看板',
      '選日期、班別及產線查看實績與趨勢。總覽下方顯示當班「姓名(職務)」，以頓號分隔並維持單行，過長可水平捲動；N/A 不顯示，告警展開後查看；細節顯示兩班及負責人。達成率直接標明時段、每日或累計，不顯示說明提示。每個機種各自套用完整產線手動目標。',
      '同步狀態、失敗原因、最後成功時間與執行歷史集中在「設定 → MES 同步紀錄」。可搜尋、篩選、排序及查詢歷史日期；更新清單只讀取資料庫。一般生產頁面只顯示業務資料，缺值不代表零。',
    ],
    en: [
      'MES production board',
      'Select date, shift and line to view output and trends. Cards show Name(Job) in a full-width single-line footer, separated by 、; long rosters scroll horizontally. Alerts stay inside the expand panel. Details show both shifts and owners. Achievement is labelled Interval, Daily or Cumulative, without a help popup. Every model uses the complete manual line target.',
      'Status, failure reasons, last success and history are under Settings → MES synchronization records. Search, filter, sort and query history dates there. Refresh list reads the database. Missing production values do not mean zero.',
    ],
    th: [
      'แดชบอร์ดการผลิต MES',
      'เลือกวันที่ กะ และไลน์เพื่อดูผลผลิตและแนวโน้ม แถวล่างแสดงชื่อ(หน้าที่)ของกะที่เลือก คั่นด้วย 、 ในบรรทัดเดียว เลื่อนแนวนอนได้เมื่อรายชื่อยาว ไม่แสดง N/A เปิดดูการแจ้งเตือนได้ในส่วนรายละเอียด',
      'ดูสถานะ ข้อผิดพลาด เวลาสำเร็จล่าสุด และประวัติที่ ตั้งค่า → ประวัติการซิงค์ MES ค้นหา กรอง เรียงลำดับและเลือกวันที่ประวัติได้ รีเฟรชรายการอ่านฐานข้อมูล ค่าว่างไม่ใช่ศูนย์',
    ],
  }[locale];
  const analysisHelp = {
    zh: '從生產總攬點擊各線進入生產細節；產線與機種由總覽帶入且固定，日期與班別沿用總覽。可再選工單、工站（多選後按套用）與異常。先看「產量趨勢圖」，可切換每小時／累計；有異常紀錄時，該線（或該工站）對應時段的點直接換成閃爍的星形，懸浮可看該時段全部異常。圖下「每小時產量表」只顯示時段與數字，最後一列為合計，沒收到資料顯示 N/A，未到時段不列；匯出報表在表格右上角。告警訊息與早晚班人員在頁面最下方。',
    en: 'Open production details by clicking a line in the overview. Line and model come from the overview and stay fixed; date and shift follow the overview. Choose work order, stations (check several, then Apply) and issues. The output trend chart comes first and switches between hourly and cumulative; a slot with recorded issues turns its point on the line (or station) into a blinking star whose tooltip lists the issues. The hourly table below shows the time slot and numbers only, ends with a total row and shows N/A where no data arrived; Export report is at its top right. Alerts and day/night staff are at the bottom.',
    th: 'คลิกไลน์ในภาพรวมเพื่อเปิดรายละเอียดการผลิต ไลน์และโมเดลมาจากภาพรวมและคงที่ วันที่และกะตามภาพรวม เลือกใบสั่งงาน สถานี (เลือกหลายรายการแล้วกดใช้) และปัญหาได้ กราฟแนวโน้มผลผลิตอยู่ด้านบน สลับรายชั่วโมง/สะสมได้ หากมีบันทึกปัญหา ไอคอนปัญหาจะแสดงบนจุดของช่วงเวลานั้นในไลน์ (หรือสถานี) ตารางรายชั่วโมงแสดงเฉพาะช่วงเวลาและตัวเลข ไม่มีข้อมูลแสดง N/A ไม่แสดงช่วงที่ยังไม่ถึง การแจ้งเตือนและพนักงานกะเช้า/กะดึกอยู่ล่างสุด ส่งออกรายงานอยู่ข้างชื่อ',
  }[locale];
  const notesHelp = {
    zh: '圖下「異常紀錄」上方新增異常、下方直接顯示紀錄表格；產量僅依既有 MES 計算，不提供手動增減。新增異常依序選擇對象、時段及異常，多選後先儲存即可；說明在下方各筆紀錄直接填寫及儲存，也會同步顯示在總覽產線下拉，該時段的趨勢點換成閃爍星形。目標與 MES 原始值保留，撤銷保留原列、操作者與時間。背景刷新保留未送出的輸入與選擇。圖表的異常篩選選出相關產線，可搭配工站、機種與工單。設定的異常清單只有上傳圖片與名稱。總覽的非產線資訊都在「分組總覽」框內：左上日期、班別與計算範圍，右上分組，左下統計，右下自動刷新秒數、「選項」（旋轉、全螢幕、異常／告警篩選、顯示區塊）與匯出報表。產線順序依基礎資料的產線清單，今天沒生產的排最後。白色為未生產、綠色為有生產且無告警。「選項」可獨立隱藏倒數或分組總覽，不停止刷新。一般、全螢幕及旋轉皆適用。',
    en: 'Below the chart, Issue history has an add form above its table. Output uses MES calculations only; manual output changes are unavailable. Add issues by choosing target, period and multiple issues in one row; save without descriptions, then enter and save each description in its record below. Descriptions also update expanded overview lines, and the matching chart point becomes a blinking star. Targets and MES originals stay intact; revoked entries retain operators and times. Background refresh keeps drafts and choices. Issue filters select whole lines, combining with station, model and MO. Master data has only image upload and name. All non-line overview information sits in the Group overview panel: date, shift and metric modes top-left, groups top-right, totals bottom-left, countdown, Options (rotate, fullscreen, issue/alert filters, display sections) and export bottom-right. Lines follow the master data line list, with lines that have no output today last. White means not producing, green means producing without alerts. Countdown and summary can be hidden independently without stopping refresh, in normal, fullscreen and rotated views.',
    th: 'ใต้กราฟมีประวัติปัญหา แบบฟอร์มอยู่ด้านบนและตารางอยู่ด้านล่าง ผลผลิตคำนวณจาก MES เท่านั้น ไม่มีการปรับจำนวนด้วยตนเอง เพิ่มปัญหาโดยเลือกไลน์ ช่วงเวลาและหลายปัญหาในแถวเดียว บันทึกก่อนได้โดยไม่กรอกรายละเอียด แล้วกรอกและบันทึกคำอธิบายในแต่ละแถวด้านล่าง ข้อความจะอัปเดตในรายละเอียดไลน์ของภาพรวม และไอคอนปัญหาแสดงบนจุดของกราฟ เป้าหมายและข้อมูล MES เดิมคงอยู่ การยกเลิกเก็บผู้ดำเนินการและเวลา รีเฟรชคงข้อมูลร่าง ตัวกรองปัญหาใช้ร่วมกับสถานี รุ่นและใบสั่งผลิต ข้อมูลหลักมีเฉพาะอัปโหลดรูปและชื่อ ข้อมูลที่ไม่ใช่ไลน์ทั้งหมดอยู่ในกรอบภาพรวมกลุ่ม: ซ้ายบนวันที่ กะและโหมด ขวาบนกลุ่ม ซ้ายล่างยอดรวม ขวาล่างนับถอยหลัง ตัวเลือก (หมุนจอ เต็มจอ ตัวกรองปัญหา/แจ้งเตือน ส่วนที่แสดง) และส่งออก ไลน์เรียงตามรายการไลน์ในข้อมูลหลัก ไลน์ที่วันนี้ไม่มีการผลิตอยู่ท้ายสุด สีขาวคือยังไม่ผลิต สีเขียวคือผลิตโดยไม่มีการแจ้งเตือน ซ่อนเวลานับถอยหลังหรือสรุปแยกกันได้โดยไม่หยุดรีเฟรช ใช้ได้ทั้งปกติ เต็มจอและหมุนจอ',
  }[locale];
  const refreshHelp =
    canManage && mesRefreshSupported
      ? {
          zh: '管理員可在 MES 同步紀錄的「API 自動更新間隔（秒）」調整唯一的 GROUPRECORD 更新時間並儲存。按「重新獲取資料」依配置順序重抓來源日期，各線完成就更新畫面；舊時段保留，相同資料不重複加總。',
          en: 'Administrators can save the single GROUPRECORD update interval in seconds on MES synchronization records. Fetch data again follows configured line order for the source date and updates the screen as results arrive. Earlier periods are retained and duplicates are not added twice.',
          th: 'ผู้ดูแลปรับช่วงเวลาอัปเดต GROUPRECORD เพียงรายการเดียวได้ในประวัติการซิงค์ MES กดดึงข้อมูลใหม่เพื่อรับข้อมูลตามวันที่ต้นทางและลำดับไลน์ เก็บช่วงเวลาเดิมไว้และไม่บวกข้อมูลซ้ำ',
        }[locale]
      : '';
  return `<section class="panel help-quick-start"><h2>${esc(copy[0])}</h2><p>${esc(copy[1])}</p><p>${esc(analysisHelp)}</p><p>${esc(notesHelp)}</p><p>${esc(copy[2])}</p>${refreshHelp ? `<p>${esc(refreshHelp)}</p>` : ''}</section>${settingsHelp}${accessGuide}`;
}
