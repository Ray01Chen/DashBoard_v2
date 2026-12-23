import { mesMessages } from './mes-config.js';

const copy = {
  en: {
    search: 'Search line, station, MO or model',
    line: 'Line',
    station: 'Station',
    facts: 'Station quantities',
    count: 'records',
    previous: 'Previous',
    next: 'Next',
    empty: 'No matching saved data.',
    retained:
      'GROUPRECORD quantities are deduplicated by line, station, MO, model, date and period. Earlier periods are retained; pass, fail and rework remain separate.',
  },
  zh: {
    search: '搜尋產線、站點、工單或機種',
    line: '產線',
    station: '站點',
    facts: '站點產量',
    count: '筆',
    previous: '上一頁',
    next: '下一頁',
    empty: '沒有符合條件的已保存資料。',
    retained:
      'GROUPRECORD 依產線、站點、工單、機種、日期與時段去重；保留舊時段，合格、不良與重工分開計算。',
  },
  th: {
    search: 'ค้นหาไลน์ สถานี ใบสั่งผลิต หรือรุ่น',
    line: 'ไลน์',
    station: 'สถานี',
    facts: 'ผลผลิตสถานี',
    count: 'รายการ',
    previous: 'ก่อนหน้า',
    next: 'ถัดไป',
    empty: 'ไม่มีข้อมูลที่บันทึกไว้ตรงกับตัวกรอง',
    retained:
      'GROUPRECORD ตัดข้อมูลซ้ำตามไลน์ สถานี ใบสั่งผลิต รุ่น วันที่และช่วงเวลา เก็บช่วงเวลาเดิมและแยกยอดผ่าน ไม่ผ่านและงานซ่อม',
  },
};

export function selectMesProduction(production, filters = {}, language = 'en') {
  const rows = (production?.stations || []).flatMap((source) =>
    source.sections.map((section) => ({
      ...section,
      line: source.line,
      station: source.station,
      mesLine: source.mesLine,
      mesGroup: source.mesGroup,
      syncedAt: section.fetchedAt || source.syncedAt,
    })),
  );
  const query = (filters.query || '').normalize('NFKC').toLocaleLowerCase();
  const selected = rows.filter(
    (row) =>
      (!filters.lines?.length || filters.lines.includes(row.line)) &&
      [row.line, row.station, row.mo, row.model, row.mesLine, row.mesGroup]
        .join(' ')
        .normalize('NFKC')
        .toLocaleLowerCase()
        .includes(query),
  );
  const sort = filters.sort || 'start';
  const direction = filters.direction === 'desc' ? -1 : 1;
  selected.sort(
    (a, b) =>
      direction *
      (typeof a[sort] === 'number' && typeof b[sort] === 'number'
        ? a[sort] - b[sort]
        : String(a[sort] || '').localeCompare(
            String(b[sort] || ''),
            language === 'zh' ? 'zh-TW' : language,
            { numeric: true },
          )),
  );
  return selected;
}

/** One searchable, paginated table per source type; raw details stay folded. */
export function mesProductionMarkup(production, language, esc, filters = {}) {
  if (!production) return '';
  const t = mesMessages[language] || mesMessages.en;
  const c = copy[language] || copy.en;
  const rows = selectMesProduction(production, filters, language);
  const pages = Math.max(1, Math.ceil(rows.length / 25));
  const page = Math.max(0, Math.min(filters.page || 0, pages - 1));
  const stamp = (value, clock = false) =>
    value
      ? new Date(value).toLocaleString(
          language === 'zh' ? 'zh-TW' : language === 'th' ? 'th-TH' : 'en-GB',
          clock
            ? { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }
            : { timeZone: 'Asia/Bangkok' },
        )
      : '—';
  const columns = [
    ['line', c.line],
    ['station', c.station],
    ['start', t.section],
    ['mo', t.moNumber],
    ['model', t.model],
    ['quantity', t.passQty],
    ['failQuantity', t.failQty],
    ['repassQuantity', t.repassQty],
    ['refailQuantity', t.refailQty],
    ['syncedAt', t.syncedAt],
  ];
  return `<details class="mes-production" data-mes-disclosure="production" open><summary>${esc(t.production + ' · ' + production.date)}</summary>
    <p class="sync-help">${esc(c.retained)}</p>
    <div class="sync-source-controls"><label>${esc(c.search)}<input type="search" data-source-query value="${esc(filters.query || '')}"></label><span role="status">${rows.length} ${esc(c.count)} · ${esc(t.passQty)} ${rows.reduce((sum, row) => sum + row.quantity, 0)}</span></div>
    <div class="table-scroll"><table class="sync-source-table"><thead><tr>${columns.map(([key, title]) => `<th aria-sort="${(filters.sort || 'start') === key ? (filters.direction === 'desc' ? 'descending' : 'ascending') : 'none'}">${key === 'fields' ? esc(title) : `<button class="sync-sort-button" data-source-sort="${key}">${esc(title)} ${(filters.sort || 'start') === key ? (filters.direction === 'desc' ? '↓' : '↑') : '↕'}</button>`}</th>`).join('')}</tr></thead><tbody>${
      rows
        .slice(page * 25, (page + 1) * 25)
        .map(
          (row) =>
            `<tr>${columns.map(([key]) => `<td>${key === 'start' ? `${esc(stamp(row.start, true))}–${esc(stamp(row.end, true))}` : key === 'syncedAt' ? esc(stamp(row.syncedAt)) : esc(row[key] ?? '—')}</td>`).join('')}</tr>`,
        )
        .join('') || `<tr><td colspan="${columns.length}">${esc(c.empty)}</td></tr>`
    }</tbody></table></div>
    <div class="sync-pagination"><button class="button" data-source-page="-1" ${page === 0 ? 'disabled' : ''}>${esc(c.previous)}</button><span>${page + 1} / ${pages}</span><button class="button" data-source-page="1" ${page === pages - 1 ? 'disabled' : ''}>${esc(c.next)}</button></div></details>`;
}
