import { apiStations, keywordGroups, foldKeyword, maxSourceKeywords } from './mes-config.js';
import { sortByName } from './list-order.js';

export const sourceKeywordMessages = {
  zh: {
    stations: '站點清單',
    stationsHint: '各產線 API 回傳的 GROUP_NAME（不重複），會自動更新。',
    noStations: 'API 尚未回傳站點。',
    ascending: '名稱升冪',
    descending: '名稱降冪',
    output: '預設產量來源關鍵字',
    outputHint:
      '每天 08:00 用關鍵字比對各線的 GROUP_NAME（部分符合即可，不分大小寫）。尚未配置產量來源的線，會以比對到的站點加總；已配置的線不變。',
    detail: '預設生產細節工站關鍵字',
    detailHint:
      '每天 08:00 用關鍵字比對各線的 GROUP_NAME。從生產總攬點進產線時，預設顯示比對到的工站。',
    placeholder: '輸入關鍵字',
    add: '加入',
    remove: '移除',
    empty: '尚未設定關鍵字。',
    matches: '符合 {count} 條線',
    duplicate: '此關鍵字已在清單中。',
    limit: '關鍵字最多 {count} 個。',
  },
  en: {
    stations: 'Station list',
    stationsHint:
      'Distinct GROUP_NAME values reported by each line’s API; updated automatically.',
    noStations: 'No stations reported by the API yet.',
    ascending: 'Name A–Z',
    descending: 'Name Z–A',
    output: 'Default output source keywords',
    outputHint:
      'Every day at 08:00 each line’s GROUP_NAME values are matched against these keywords (partial, case-insensitive). A line without output stations sums the matched stations; configured lines stay as they are.',
    detail: 'Default production detail station keywords',
    detailHint:
      'Every day at 08:00 each line’s GROUP_NAME values are matched against these keywords. Opening a line from the overview shows the matched stations.',
    placeholder: 'Enter a keyword',
    add: 'Add',
    remove: 'Remove',
    empty: 'No keywords yet.',
    matches: 'Matches {count} lines',
    duplicate: 'This keyword is already in the list.',
    limit: 'At most {count} keywords.',
  },
  th: {
    stations: 'รายการสถานี',
    stationsHint: 'GROUP_NAME ที่ API ของแต่ละสายส่งมา (ไม่ซ้ำ) อัปเดตอัตโนมัติ',
    noStations: 'API ยังไม่ส่งสถานี',
    ascending: 'ชื่อจากน้อยไปมาก',
    descending: 'ชื่อจากมากไปน้อย',
    output: 'คีย์เวิร์ดต้นทางผลผลิตเริ่มต้น',
    outputHint:
      'ทุกวันเวลา 08:00 จะเทียบ GROUP_NAME ของแต่ละสายกับคีย์เวิร์ด (ตรงบางส่วน ไม่สนตัวพิมพ์) สายที่ยังไม่กำหนดสถานีนับผลผลิตจะใช้ผลรวมของสถานีที่ตรงกัน สายที่กำหนดแล้วคงเดิม',
    detail: 'คีย์เวิร์ดสถานีรายละเอียดการผลิตเริ่มต้น',
    detailHint:
      'ทุกวันเวลา 08:00 จะเทียบ GROUP_NAME ของแต่ละสายกับคีย์เวิร์ด เมื่อเปิดสายจากภาพรวมจะแสดงสถานีที่ตรงกัน',
    placeholder: 'ป้อนคีย์เวิร์ด',
    add: 'เพิ่ม',
    remove: 'ลบ',
    empty: 'ยังไม่มีคีย์เวิร์ด',
    matches: 'ตรงกับ {count} สาย',
    duplicate: 'คีย์เวิร์ดนี้อยู่ในรายการแล้ว',
    limit: 'คีย์เวิร์ดได้สูงสุด {count} รายการ',
  },
};

const messages = (language) => sourceKeywordMessages[language] || sourceKeywordMessages.en;
const keywordsOf = (config, kind) => config.mes?.sourceKeywords?.[kind] || [];

/** Read-only, sortable list of every station the API reported. */
export function stationListMarkup(config, { language, esc, order = 'asc' }) {
  const t = messages(language);
  const names = sortByName(apiStations(config), language, order);
  return `<section class="panel catalog-card api-station-card">
    <div class="panel-heading"><h3>${esc(t.stations)}</h3><span class="count-badge">${names.length}</span></div>
    <div class="list-sort-controls">${['asc', 'desc']
      .map(
        (direction) =>
          `<button type="button" class="button" data-action="sort-api-stations" data-direction="${direction}" aria-pressed="${order === direction}">${esc(direction === 'asc' ? t.ascending : t.descending)}</button>`,
      )
      .join('')}</div>
    <p class="form-hint">${esc(t.stationsHint)}</p>
    ${
      names.length
        ? `<ol class="api-station-list" data-api-station-list>${names.map((name) => `<li>${esc(name)}</li>`).join('')}</ol>`
        : `<p class="form-hint">${esc(t.noStations)}</p>`
    }
  </section>`;
}

/** Keyword list for one kind ('output' or 'detail'): add above, list below. */
export function sourceKeywordsMarkup(config, kind, { language, esc, icon }) {
  const t = messages(language);
  const keywords = keywordsOf(config, kind);
  const lines = config.mes?.lines || [];
  const matches = (keyword) =>
    lines.filter((line) => keywordGroups(line.groups || [], [keyword]).groups.length).length;
  return `<section class="panel catalog-card source-keyword-card" data-source-keywords="${kind}">
    <div class="panel-heading"><h3>${esc(t[kind])}</h3><span class="count-badge">${keywords.length}</span></div>
    <p class="form-hint">${esc(t[`${kind}Hint`])}</p>
    <div class="catalog-add">
      <input id="new-keyword-${kind}" maxlength="60" placeholder="${esc(t.placeholder)}" aria-label="${esc(t[kind])}">
      <button type="button" class="button" data-action="add-source-keyword" data-kind="${kind}">${icon('plus')}${esc(t.add)}</button>
    </div>
    <div class="catalog-items">${
      keywords.length
        ? keywords
            .map(
              (keyword, index) => `<div class="catalog-item source-keyword-item">
        <span class="source-keyword-name">${esc(keyword)}</span><small>${esc(t.matches.replace('{count}', matches(keyword)))}</small>
        <button type="button" class="icon-button" data-action="remove-source-keyword" data-kind="${kind}" data-index="${index}" aria-label="${esc(`${t.remove} ${keyword}`)}">${icon('close')}</button>
      </div>`,
            )
            .join('')
        : `<p class="form-hint">${esc(t.empty)}</p>`
    }</div>
  </section>`;
}

/** Add a keyword to the draft; returns an error message key or null. */
export function addSourceKeyword(config, kind, value) {
  const keyword = String(value || '').trim();
  if (!keyword) return 'empty';
  config.mes.sourceKeywords ||= { output: [], detail: [] };
  const list = (config.mes.sourceKeywords[kind] ||= []);
  if (list.some((item) => foldKeyword(item) === foldKeyword(keyword))) return 'duplicate';
  if (list.length >= maxSourceKeywords) return 'limit';
  list.push(keyword.slice(0, 60));
  return null;
}

export function removeSourceKeyword(config, kind, index) {
  const list = config.mes?.sourceKeywords?.[kind];
  if (!list || index < 0 || index >= list.length) return false;
  list.splice(index, 1);
  return true;
}

export const sourceKeywordError = (language, code) =>
  messages(language)[code]?.replace('{count}', maxSourceKeywords) || '';
