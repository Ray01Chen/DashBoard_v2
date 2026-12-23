/** Monitoring presentation only. Alert evaluation and report values stay in
 * their existing modules; temporary expansion/filter state never enters CONFIG. */
import { localeTags } from './i18n.js';
import { lineIssues } from './overview-filters.js';
import { issueLabel, issueDescription, issueIconMarkup } from './issue-presets.js';
import { alertConfig } from './alerts.js';
import {
  productionIdentityMarkup,
  productionLabel,
  sameProduction,
  productionPersonnel,
  personnelMarkup,
} from './production-models.js';
import { schedulesForLine } from './production-schedules.js';
import { productionWindows } from './monitor.js';
import { productionState, updateAlertList } from './alert-display.js';
const expanded = new Set();
export const expandedMonitorKey = (date) =>
  [...expanded].find((key) => key.startsWith(date))?.slice(date.length);
let rendered = new Map();

// Keep exact values separate from the fitted text. Geometry is measured in
// batches and cached so quiet polling does not repeatedly reformat stable data.
const numericViews = new WeakMap();
export function setMonitorNumber(node, value, ctx, prefix = '', suffix = '', fitValue = value) {
  const valid = Number.isFinite(fitValue);
  const full = valid ? prefix + ctx.number(value) + suffix : ctx.number(value);
  const previous = numericViews.get(node);
  if (
    previous?.full === full &&
    previous.value === fitValue &&
    previous.language === ctx.language
  )
    return;
  node.title = full;
  node.textContent = full;
  numericViews.set(node, {
    value: fitValue,
    prefix,
    suffix,
    valid,
    full,
    language: ctx.language,
  });
}
/** Cards always show the full plain number; when it does not fit, only the
 * font shrinks (the card box never grows and no E/K/M notation is used). The
 * label may give way down to its CSS min-width; the number gets the rest. */
const minimumFitScale = 0.42;
export function fitMonitorNumbers(cards) {
  const rotation = document.body.dataset.boardRotation || '';
  const entries = [...cards.querySelectorAll('.line-card-values b')]
    .map((node) => {
      const view = numericViews.get(node),
        width = node.parentElement?.clientWidth || 0;
      if (!view || width <= 0) return null;
      const key = `${view.full}|${width}|${rotation}`;
      return view.fittedKey === key ? null : { node, view, key, width };
    })
    .filter(Boolean);
  entries.forEach(({ node, view }) => {
    node.style.fontSize = '';
    if (node.textContent !== view.full) node.textContent = view.full;
  });
  // Read everything first, then write once: a single reflow for all cards.
  const axis = (rect) => (rotation === '90' ? rect.height : rect.width);
  const textWidth = (node) => {
    if (typeof document.createRange !== 'function') return node.scrollWidth;
    const range = document.createRange();
    range.selectNodeContents(node);
    return axis(range.getBoundingClientRect());
  };
  for (const item of entries) {
    const label = item.node.previousElementSibling;
    const gap = parseFloat(getComputedStyle(item.node.parentElement).columnGap) || 0;
    item.base = parseFloat(getComputedStyle(item.node).fontSize);
    item.text = textWidth(item.node);
    item.room =
      item.width - (label ? gap + (parseFloat(getComputedStyle(label).minWidth) || 0) : 0);
  }
  for (const item of entries) {
    if (item.text > item.room - 0.5)
      item.node.style.fontSize = `${(item.base * Math.max(minimumFitScale, (item.room - 1) / item.text)).toFixed(1)}px`;
  }
  entries.forEach(({ view, key }) => {
    view.fittedKey = key;
  });
}
export function achievement(actual, target) {
  return actual == null || !(target > 0) ? null : (actual / target) * 100;
}
export function slotPresentation(line, { config, date, shift, now }) {
  const windows = productionWindows(
    { ...config, schedules: schedulesForLine(config, line.line) },
    date,
    shift,
  ).sort((a, b) => a.startAt - b.startAt);
  const next = windows.find((slot) => slot.startAt > now);
  const reported = line.series.filter((slot) => slot.target != null || slot.actual != null);
  const previous = [...(reported.length ? reported : line.series)]
    .filter((slot) => slot.endAt <= now)
    .sort((a, b) => b.endAt - a.endAt)[0];
  const state = productionState(line, now);
  return {
    state,
    slot: line.currentSlot || (state === 'upcoming' ? next : previous),
    label: line.currentSlot
      ? 'currentInterval'
      : state === 'upcoming'
        ? 'nextSlot'
        : 'previousSlot',
    next,
  };
}
export function achievementView(line, ctx) {
  const daily = ctx.metricScope === 'day',
    cumulative = ctx.metricScope === 'cumulative';
  const actual = daily
    ? line.dailyActual
    : cumulative
      ? line.cumulativeActual
      : line.currentActual;
  const target = daily
    ? line.dailyTarget
    : cumulative
      ? line.cumulativeTarget
      : line.currentTarget;
  const value = achievement(actual, target);
  const label = daily
    ? 'achievementDaily'
    : cumulative
      ? 'achievementCumulative'
      : 'achievementInterval';
  const policy = alertConfig(ctx.config.monitoring).performance;
  return {
    value: value == null ? null : Number(value.toFixed(1)),
    label,
    text: value == null ? '—' : ctx.number(Number(value.toFixed(1))) + '%',
    full: value == null ? '—' : ctx.number(Number(value.toFixed(1))) + '%',
    tone:
      value == null
        ? 'unknown'
        : value >= policy.green
          ? 'positive'
          : value >= policy.red
            ? 'warning-value'
            : 'negative',
  };
}

function cardPersonnel(line, ctx) {
  const roles =
    ctx.shift === 'all'
      ? line.currentSlot?.shift
        ? [line.currentSlot.shift]
        : ['day', 'night']
      : [ctx.shift];
  const people = roles.flatMap((role) =>
    productionPersonnel(ctx.config, line, role, ctx.records || [], ctx.date, ctx.now),
  );
  const badges = lineIssues(ctx.config, line)
    .map((issue) => {
      const tip =
        new Date(issue.startAt).toLocaleString(localeTags[ctx.language], {
          timeZone: 'Asia/Bangkok',
        }) +
        ' · ' +
        issueLabel(issue.preset, ctx.language);
      const preset =
        ctx.config.issuePresets?.find((item) => item.id === issue.issue_id) || issue.preset;
      return `<button type="button" class="issue-chip icon-button" data-issue-show="${ctx.esc(issue.id)}" data-trend-tip="${ctx.esc(tip)}" title="${ctx.esc(tip)}" aria-label="${ctx.esc(tip)}">${issueIconMarkup(preset, ctx.esc, ctx.icon)}</button>`;
    })
    .join('');
  const roster = personnelMarkup(
    [
      ...new Map(
        people.map((person) => [JSON.stringify([person.name, person.job]), person]),
      ).values(),
    ],
    ctx.t,
    ctx.esc,
  );
  return (
    (badges ? `<span class="overview-issue-icons">${badges}</span>` : '') +
    (roster ? `<span class="overview-personnel-names">${roster}</span>` : '')
  );
}
export function rememberMonitorLines(lines) {
  rendered = new Map(lines.map((line) => [line.key || line.line, line]));
}
function lineRefreshButton(line, ctx) {
  const state = ctx.lineRefreshState?.(line.line);
  if (!state?.available) return '';
  return `<button type="button" class="button line-refresh-button" data-line-refresh="${ctx.esc(line.line)}" ${!state.enabled || state.busy ? 'disabled' : ''} aria-busy="${!!state.busy}" aria-label="${ctx.esc(ctx.t('reacquireLineData') + ' · ' + line.line)}">${ctx.esc(ctx.t(state.busy ? 'refreshingLineData' : 'reacquireLineData'))}</button>`;
}
// A keyword default names its keywords instead of the matched stations.
const sourceText = (line, t) =>
  t('sourceLabel', {
    name: line.sourcePreset?.length
      ? t('sourcePreset', { keywords: line.sourcePreset.join(', ') })
      : line.sourceLabel === 'all'
        ? t('allStations')
        : line.sourceLabel || t('noSource'),
  });
/** Unit of the card numbers: pieces, or USD (with a note when the model has no amount). */
export const cardUnitText = (t, priceMode, unpriced = false) =>
  t('unitLabel', {
    name: priceMode ? 'USD' + (unpriced ? ' · ' + t('priceMissing') : '') : t('unitPieces'),
  });
/** Source and unit sit on separate lines so neither is cut off. */
function sourceMarkup(line, ctx) {
  const { t, esc } = ctx;
  const source = sourceText(line, t),
    unit = cardUnitText(t, ctx.priceMode);
  return `<span class="line-source" title="${esc(source)}">${esc(source)}</span><span class="line-unit" data-line-unit title="${esc(unit)}">${esc(unit)}</span>`;
}
export function monitorCard(line, ctx, metrics) {
  const { t, esc, icon } = ctx,
    key = line.key || line.line;
  const rate = achievementView(line, ctx);
  const open = expanded.has(ctx.date + key);
  return `<article class="line-card alarm-${line.status}${line.blink ? ' blinking-frame' : ''}${open ? ' is-expanded' : ''}" data-monitor-line="${esc(key)}" role="group" aria-label="${esc(productionLabel(line))}">
    <span class="line-card-top"><button type="button" class="line-identity-open" title="${esc(t('details'))}">${productionIdentityMarkup(line, esc)}</button>${sourceMarkup(line, ctx)}</span>
    <span class="line-card-values">${metrics}<span class="achievement-metric"><small data-achievement-label>${esc(t(rate.label))}</small><b class="${rate.tone}" data-achievement title="${esc(rate.full)}">${esc(rate.text)}</b></span></span>
    <span class="line-trend"></span>

    <div class="line-card-status line-card-personnel" data-card-personnel>${cardPersonnel(line, ctx)}</div>
    <div class="line-card-actions"><button type="button" class="card-reason-toggle icon-button" data-line-expand aria-expanded="${open}" aria-label="${esc(t('alertDetails'))}" title="${esc(t('alertDetails'))}">${icon('down')}</button></div>
    <section class="card-expanded-details row-expansion" ${open ? '' : 'hidden'}><strong>${esc(t('alertDetails'))}</strong><ul data-card-alert-list></ul><div data-card-issues></div>${lineRefreshButton(line, ctx)}</section>
  </article>`;
}
export function updateMonitorCard(card, line, ctx) {
  const { t } = ctx;
  const rate = achievementView(line, ctx);
  const open = expanded.has(ctx.date + (line.key || line.line));
  const classes =
    'line-card alarm-' +
    line.status +
    (line.blink ? ' blinking-frame' : '') +
    (open ? ' is-expanded' : '');
  if (card.className !== classes) card.className = classes;
  card.setAttribute(
    'aria-label',
    productionLabel(line) + ' · ' + t('alertState_' + line.unified.severity),
  );
  const sourceLine = card.querySelector('.line-source');
  const source = sourceText(line, t);
  if (sourceLine.textContent !== source) sourceLine.textContent = source;
  sourceLine.title = source;
  setMonitorNumber(card.querySelector('[data-achievement]'), rate.value, ctx, '', '%');
  card.querySelector('[data-achievement]').className = rate.tone;
  const people = card.querySelector('[data-card-personnel]');
  const markup = cardPersonnel(line, ctx);
  if (people.innerHTML !== markup) people.innerHTML = markup;
  card.querySelector('[data-achievement-label]').textContent = t(rate.label);
  card.querySelector('.card-expanded-details').hidden = !open;
  card.querySelector('[data-line-expand]').setAttribute('aria-expanded', String(open));
  const refreshState = ctx.lineRefreshState?.(line.line);
  let refreshButton = card.querySelector('[data-line-refresh]');
  if (!refreshState?.available) refreshButton?.remove();
  else {
    if (!refreshButton) {
      card
        .querySelector('.card-expanded-details')
        .insertAdjacentHTML('beforeend', lineRefreshButton(line, ctx));
      refreshButton = card.querySelector('[data-line-refresh]');
    }
    refreshButton.disabled = !refreshState.enabled || refreshState.busy;
    refreshButton.setAttribute('aria-busy', String(!!refreshState.busy));
    refreshButton.textContent = t(
      refreshState.busy ? 'refreshingLineData' : 'reacquireLineData',
    );
    refreshButton.setAttribute('aria-label', t('reacquireLineData') + ' · ' + line.line);
  }
  if (open) {
    const reasons = line.unified.reasons || [];
    updateAlertList(
      card.querySelector('[data-card-alert-list]'),
      { ...line.unified, results: reasons },
      t,
    );
    const rows = new Map(ctx.config.rows.map((row) => [row.id, row]));
    const notes = (ctx.records || []).flatMap((record) => {
      const row = record.rowSnapshot || rows.get(record.rowId);
      if (!row || !sameProduction(row, line)) return [];
      return (record.slots || [])
        .filter((slot) => slot.issue)
        .map((slot) => ({ row, record, slot }));
    });
    const details = card.querySelector('[data-card-issues]');
    const events = lineIssues(ctx.config, line);
    const content = JSON.stringify([
      notes,
      events,
      ctx.language,
      reasons.length,
      t('noCurrentAlerts'),
    ]);
    if (details.dataset.content !== content) {
      details.dataset.content = content;
      details.innerHTML =
        events
          .map(
            (issue) =>
              `<div class="reported-issue"><strong>${ctx.esc(new Date(issue.startAt).toLocaleString(localeTags[ctx.language], { timeZone: 'Asia/Bangkok' }) + ' · ' + issueLabel(issue.preset, ctx.language))}</strong><p>${ctx.esc(issue.description || issueDescription(issue.preset, ctx.language))}</p></div>`,
          )
          .join('') +
          notes
            .map(
              ({ row, record, slot }) =>
                `<div class="reported-issue"><strong>${ctx.esc([row.job, row.station].filter(Boolean).join(' / '))}</strong><span>${ctx.esc(slot.start + '–' + slot.end)}</span><p>${ctx.esc(slot.issue)}</p>${record.updatedAt ? `<small>${ctx.esc(new Intl.DateTimeFormat(localeTags[ctx.language], { timeZone: 'Asia/Bangkok', dateStyle: 'short', timeStyle: 'short' }).format(new Date(record.updatedAt)))}${record.updatedBy ? ' · ' + ctx.esc(record.updatedBy) : ''}</small>` : ''}</div>`,
            )
            .join('') ||
        (reasons.length
          ? ''
          : `<p class="no-current-alerts">${ctx.esc(t('noCurrentAlerts'))}</p>`);
    }
  }
}
export async function handleMonitorAction(event, ctx) {
  const card = event.target.closest('.line-card');
  const line = card && rendered.get(card.dataset.monitorLine);
  if (!line) return false;
  if (event.target.closest('[data-issue-show]')) {
    event.preventDefault();
    expanded.clear();
    expanded.add(ctx.date + (line.key || line.line));
    updateMonitorCard(card, line, ctx);
    return true;
  }
  const toggle = event.target.closest('[data-line-expand]');
  if (!toggle) return !!event.target.closest('.card-expanded-details');
  event.preventDefault();
  const id = ctx.date + (line.key || line.line),
    open = !expanded.has(id);
  if (!open) {
    const panel = card.querySelector('.card-expanded-details');
    if (panel.dataset.closing) return true;
    panel.dataset.closing = 'true';
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
      await panel
        .animate(
          [
            { height: panel.offsetHeight + 'px', opacity: 1 },
            { height: '0px', opacity: 0 },
          ],
          { duration: 180, easing: 'ease-out' },
        )
        .finished.catch(() => {});
    delete panel.dataset.closing;
    expanded.delete(id);
  } else {
    expanded.clear();
    expanded.add(id);
  }
  card.querySelector('.card-expanded-details').hidden = !open;
  toggle.setAttribute('aria-expanded', String(open));
  updateMonitorCard(card, line, ctx);
  if (open && !ctx.board)
    card.querySelector('.card-expanded-details').scrollIntoView({ block: 'nearest' });
  return true;
}
