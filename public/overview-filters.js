import { issuePresets, issueLabel } from './issue-presets.js';
import { bulkChoiceMarkup } from './choice-bulk.js';
import { mesModelName } from './production-models.js';

export const overviewFilterCopy = {
  zh: {
    issues: '異常',
    alerts: '告警',
    white: '白色（尚未生產）',
    red: '紅色',
    yellow: '黃色',
    blue: '藍色',
    purple: '紫色',
    green: '綠色（生產中，無告警）',
    search: '搜尋異常',
    none: '沒有符合條件的產線',
  },
  en: {
    issues: 'Issues',
    alerts: 'Alerts',
    white: 'White (not producing)',
    red: 'Red',
    yellow: 'Yellow',
    blue: 'Blue',
    purple: 'Purple',
    green: 'Green (producing, no alert)',
    search: 'Search issues',
    none: 'No matching lines',
  },
  th: {
    issues: 'ปัญหา',
    alerts: 'การแจ้งเตือน',
    white: 'สีขาว (ยังไม่ผลิต)',
    red: 'สีแดง',
    yellow: 'สีเหลือง',
    blue: 'สีน้ำเงิน',
    purple: 'สีม่วง',
    green: 'สีเขียว (กำลังผลิต ไม่มีการแจ้งเตือน)',
    search: 'ค้นหาปัญหา',
    none: 'ไม่มีไลน์ตรงตามเงื่อนไข',
  },
};
export function lineIssues(config, line) {
  return (config.productionIssues || [])
    .filter(
      (issue) =>
        issue.line === line.line &&
        (!issue.model || issue.model === (line.modelCode || mesModelName(line.model || ''))),
    )
    .sort(
      (a, b) =>
        a.startAt - b.startAt ||
        String(a.created_at).localeCompare(String(b.created_at)) ||
        a.id.localeCompare(b.id),
    );
}
export function lineAlertColor(line) {
  if (line.onBreak || (line.productionState && line.productionState !== 'productionUnknown'))
    return 'white';
  if (line.status !== 'neutral' && line.status !== 'green') return line.status;
  if (
    line.productionState === 'productionUnknown' ||
    line.availability?.some((state) => ['lineApiFailed', 'lineApiStale'].includes(state))
  )
    return 'neutral';
  return line.status === 'green' || (line.active && line.hasProduced) ? 'green' : 'neutral';
}
export function filterOverviewLines(lines, config, issues = [], colors = []) {
  const issueLines = new Set(
    lines
      .filter((line) =>
        lineIssues(config, line).some((issue) => issues.includes(issue.issue_id)),
      )
      .map((line) => line.line),
  );
  const colorLines = new Set(
    lines.filter((line) => colors.includes(lineAlertColor(line))).map((line) => line.line),
  );
  return lines.filter(
    (line) =>
      (!issues.length || issueLines.has(line.line)) &&
      (!colors.length || colorLines.has(line.line)),
  );
}
export function renderOverviewFilters(ctx) {
  const holder = document.querySelector('#overview-scope-filters');
  if (!holder || ctx.detail) return;
  const text = overviewFilterCopy[ctx.language] || overviewFilterCopy.en;
  const presets = issuePresets(ctx.config).filter((item) => item.active);
  for (const entry of ctx.config.productionIssues || [])
    if (!presets.some((preset) => preset.id === entry.issue_id)) presets.push(entry.preset);
  const colors = [
    ...new Set([
      'white',
      'green',
      ...(ctx.config.monitoring.rules || [])
        .filter((rule) => rule.enabled)
        .map((rule) => rule.color),
      ...(Object.values(ctx.config.monitoring.unified || {}).some((rule) => rule.enabled)
        ? ['green', 'yellow', 'red']
        : []),
    ]),
  ];
  const key = JSON.stringify([
    presets,
    colors,
    ctx.language,
    ctx.issueFilters,
    ctx.colorFilters,
  ]);
  if (holder.dataset.key === key) return;
  const opened = [...holder.querySelectorAll('details')].map((node) => node.open);
  holder.dataset.key = key;
  holder.innerHTML = `<details><summary>${ctx.esc(text.issues)} (${ctx.issueFilters?.length || 0})</summary><div class="overview-filter-options"><input type="search" data-overview-issue-search placeholder="${ctx.esc(text.search)}">${bulkChoiceMarkup(ctx.language, ctx.esc)}${presets.map((preset) => `<label data-overview-issue-option><input type="checkbox" data-overview-issue="${ctx.esc(preset.id)}" ${ctx.issueFilters?.includes(preset.id) ? 'checked' : ''}>${ctx.esc(issueLabel(preset, ctx.language))}</label>`).join('')}</div></details><details><summary>${ctx.esc(text.alerts)} (${ctx.colorFilters?.length || 0})</summary><div class="overview-filter-options">${bulkChoiceMarkup(ctx.language, ctx.esc)}${colors.map((color) => `<label><input type="checkbox" data-overview-color="${ctx.esc(color)}" ${ctx.colorFilters?.includes(color) ? 'checked' : ''}><i class="overview-color color-${ctx.esc(color)}"></i>${ctx.esc(text[color] || color)}</label>`).join('')}</div></details>`;
  [...holder.querySelectorAll('details')].forEach(
    (node, index) => (node.open = opened[index] || false),
  );
  holder.oninput = (event) => {
    if (event.target.matches('[data-overview-issue-search]'))
      for (const row of holder.querySelectorAll('[data-overview-issue-option]'))
        row.hidden = !row.textContent
          .toLocaleLowerCase()
          .includes(event.target.value.toLocaleLowerCase());
  };
  holder.onchange = () =>
    ctx.setOverviewFilters(
      [...holder.querySelectorAll('[data-overview-issue]:checked')].map(
        (el) => el.dataset.overviewIssue,
      ),
      [...holder.querySelectorAll('[data-overview-color]:checked')].map(
        (el) => el.dataset.overviewColor,
      ),
    );
}
