import { outputStationGroups } from './mes-config.js';
import { updateAlertDisplay, productionStatusText, updateAlertList } from './alert-display.js';
import { buildLineMonitor } from './monitor.js';
import { renderTrend, sum, overviewMetricsMarkup } from './dashboard.js';
import { createMesDetail } from './mes-detail.js';
import {
  sameProduction,
  productionIdentityMarkup,
  orderedStationRows,
  stationHasOutput,
  productionPersonnel,
  personnelMarkup,
} from './production-models.js';

const analyses = new WeakMap();

/** Refresh an open analysis with the same saved-data polling as the page. */
export function refreshLineDetailAnalysis(dialog, { siteId, language, refreshedAt, version }) {
  const analysis = analyses.get(dialog);
  if (!dialog.open || !analysis?.context) return;
  if (analysis.context.siteId !== siteId) {
    dialog.close();
    return;
  }
  analysis.context = { ...analysis.context, language, refreshedAt, version };
  analysis.detail.update(analysis.context);
}

/** Read-only drill-down stays inside fullscreen; opening it never changes the board's group or page. */
export function showLineDetail(dialog, context) {
  const { config, records, line, date, shift, t, esc, number, icon } = context;
  const monitor = buildLineMonitor(
    config,
    records,
    date,
    shift,
    context.activity,
    context.now,
    context.dailyRecords,
  ).find((item) => (item.key || item.line) === line);
  if (!monitor) return;

  // Prefer each saved row definition so a later station rename or reassignment
  // cannot silently change the historical details shown by this dialog.
  const rowMap = new Map(config.rows.map((row) => [row.id, row]));
  for (const record of records) {
    if (record.rowSnapshot) rowMap.set(record.rowId, record.rowSnapshot);
  }
  const rows = orderedStationRows(config, [...rowMap.values()]).filter(
    (row) =>
      sameProduction(row, monitor) &&
      (row.active !== false || records.some((record) => record.rowId === row.id)),
  );
  const recordMap = new Map(records.map((record) => [record.rowId, record]));
  // Stations whose output adds up to the line total.
  const mesLine = config.mes?.lines?.find((item) => item.name === monitor.line);
  const outputStations = new Set(
    (mesLine ? outputStationGroups(config, mesLine) : []).flatMap((group) => [
      group.name,
      group.mesName,
    ]),
  );
  const stationRecord = (row) => recordMap.get(row.id) || context.defaults?.[row.id];
  // Monitor series already contains the union of saved and current intervals.
  // Pairing it with today's schedule by index mislabels historical intervals.
  const series = monitor.series.map((value) => ({ ...value, slot: value }));
  const people = ['day', 'night', 'owners']
    .map((role) => {
      const assigned = productionPersonnel(config, monitor, role, records, date, context.now);
      return assigned.length
        ? '<span class="shift-people"><strong>' +
            esc(t(role === 'owners' ? 'owner' : role)) +
            '</strong><span class="personnel-list">' +
            personnelMarkup(assigned, t, esc) +
            '</span></span>'
        : '';
    })
    .join('');
  const dailyMonitor =
    shift !== 'all' && context.dailyRecords
      ? buildLineMonitor(
          config,
          context.dailyRecords,
          date,
          'all',
          context.activity,
          context.now,
        ).find((item) => (item.key || item.line) === line)
      : monitor;
  dialog.querySelector('#line-detail-content').innerHTML = `
    <header class="line-modal-header" data-detail-line="${esc(monitor.key || monitor.line)}">
      <div class="line-modal-identity">
        <span class="section-eyebrow">${esc(date)} · ${esc(t(shift === 'all' ? 'overviewAll' : shift))} · ${esc(t('details'))}</span>
        <h2 id="line-modal-title">${productionIdentityMarkup(monitor, esc, { singleLine: true })}</h2>
        <div class="line-modal-personnel">${people}</div>
      </div>
      <div class="line-modal-totals">${overviewMetricsMarkup({ ...monitor, dailyTarget: dailyMonitor?.target ?? null }, context)}</div>
      <button class="icon-button" data-close-line-dialog aria-label="${esc(t('close'))}">${icon('close')}</button>
    </header>
    <div class="line-modal-body"><section class="detail-alert-panel"><strong data-detail-status>${esc(productionStatusText(monitor, t, context.now))}</strong><details><summary>${esc(t('alertDetails'))}</summary><p data-detail-alert></p><ul data-detail-alert-list></ul></details></section>
      <section class="line-modal-trend"><h3>${esc(t('hourlyTrend'))}</h3><div class="line-modal-plot"></div></section>
      <div class="line-modal-table-wrap"><table class="line-modal-table"><thead><tr><th>${esc(t('timeSlot'))}</th><th>${esc(t('target'))}</th><th>${esc(t('actual'))}</th><th>${esc(t('gap'))}</th></tr></thead><tbody>${series.map((value) => `<tr><td>${esc(value.slot.start)}–${esc(value.slot.end)}</td><td>${number(value.target)}</td><td>${number(value.actual)}</td><td>${number(value.target != null && value.actual != null ? value.actual - value.target : null)}</td></tr>`).join('')}</tbody></table></div>
      <div class="line-modal-stations">${rows
        .map((row) => {
          const record = stationRecord(row);
          const counted = outputStations.has(row.station);
          return `<section${counted ? ' class="is-output-station"' : ''}><div class="line-modal-station-heading"><h3>${esc(row.station || t('noStation'))}<small>${esc(row.job || t('noJob'))}</small></h3>${counted ? `<span class="line-modal-output-badge">${esc(t('countsToOutput'))}</span>` : ''}</div>
          ${stationHasOutput(row, config) ? '' : `<p class="muted">${esc(t('noOutput'))}</p>`}<dl><div><dt>${esc(t('target'))}</dt><dd>${number(sum(record?.slots.map((slot) => slot.target) || []))}</dd></div><div><dt>${esc(t('actual'))}</dt><dd>${number(sum(record?.slots.map((slot) => slot.actual) || []))}</dd></div></dl>
          ${
            (record?.slots || [])
              .filter((slot) => slot.issue)
              .map(
                (slot) =>
                  `<p class="line-modal-issue"><b>${esc(slot.start)}–${esc(slot.end)}</b> ${esc(slot.issue)}</p>`,
              )
              .join('') || `<p class="muted">${esc(t('noIssues'))}</p>`
          }</section>`;
        })
        .join('')}</div>
    </div>`;
  dialog.querySelector('[data-close-line-dialog]').onclick = () => dialog.close();
  if (!dialog.open) dialog.showModal();
  const plot = dialog.querySelector('.line-modal-plot');
  updateAlertDisplay(dialog.querySelector('[data-detail-alert]'), monitor, t, context.now);
  updateAlertList(dialog.querySelector('[data-detail-alert-list]'), monitor.unified, t);
  if (
    context.api &&
    (config.mes?.hourly || config.mes?.enabled || config.mes?.managedCatalogs)
  ) {
    let analysis = analyses.get(dialog);
    if (!analysis) {
      const container = document.createElement('section');
      container.className = 'panel production-analysis';
      analysis = {
        container,
        detail: createMesDetail({ container, api: context.api, esc, icon }),
      };
      analyses.set(dialog, analysis);
    }
    const body = dialog.querySelector('.line-modal-body');
    body.replaceChildren(body.firstElementChild, analysis.container);
    const next = {
      siteId: context.siteId,
      view: 'details',
      enabled: true,
      date,
      shift,
      line: monitor.line,
      model: monitor.model || '',
      notesConfig: context.notesConfig,
      canAnnotate: context.canAnnotate,
      language: context.language,
      refreshedAt: Date.now(),
    };
    analysis.detail.update(next);
    analysis.context = next;
    // Bind once per dialog: refreshes while open must not stack stale listeners.
    if (!analysis.closeBound) {
      analysis.closeBound = true;
      dialog.addEventListener('close', () =>
        analysis.detail.update({ ...analysis.context, view: '' }),
      );
    }
    return;
  }
  renderTrend(plot, series, context);
  let previousSize = '';
  const observer = new ResizeObserver(([entry]) => {
    const size = `${Math.round(entry.contentRect.width)}:${innerHeight}`;
    if (entry.contentRect.width > 0 && size !== previousSize) {
      previousSize = size;
      renderTrend(plot, series, context);
    }
  });
  observer.observe(plot);
  // Reopening the dialog must not leave observers attached to retired plots.
  dialog.addEventListener('close', () => observer.disconnect(), { once: true });
}
