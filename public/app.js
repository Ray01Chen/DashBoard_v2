import { createNavigationFlyouts } from './navigation-flyouts.js';
import { createSiteManagementUI } from './site-management.js';
import { boardDisplayPreferences } from './board-display.js';
import { listOrder, byProduction, sortByName } from './list-order.js';
import { linePickerMarkup, linePickerGroups, updateLinePicker } from './line-picker.js';
import { handleMonitorAction, expandedMonitorKey } from './monitor-ui.js';
import { schedulePreview } from './schedule-preview.js';
import { alertConfig, validAlertConfig } from './alerts.js';
import {
  scheduleFor,
  scheduleCatalog,
  scheduleTemplate,
  editScheduleTemplate,
  applyScheduleTemplate,
  clockHourShift,
} from './production-schedules.js';
import { createMesSyncPage } from './mes-sync-page.js';
import { createMesDetail } from './mes-detail.js';
import { collectionGroups } from './mes-config.js';
import { pagePath, resolvePage } from './pages.js';
import {
  issuePresets,
  issueSettingsMarkup,
  validateIssuePresets,
  prepareIssueImage,
  issueIconMarkup,
} from './issue-presets.js';
import {
  productionUnits,
  orderedStationRows,
  modelOf,
  productionKey,
  productionSelection,
  matchesProductionSelection,
  productionLabel,
  productionIdentityMarkup,
  stationHasOutput,
  productionPersonnel,
  personnelMarkup,
  lineStaffingProfiles,
} from './production-models.js';
import {
  catalogImpact,
  renameCatalogItem,
  removeCatalogItem,
  moveCatalogItem,
  configurationSavePayload,
  mergeConfigurationChanges,
} from './catalog-settings.js';
import {
  workforceSettingsMarkup,
  lineStaffingMarkup,
  handleWorkforceChange,
  handleWorkforceAction,
  changeStaffAssignment,
  addStaffAssignments,
  staffPickerMarkup,
  createSettingsId,
  updateMapping,
  setupSteps,
  setupTitleKeys,
  setupReadiness,
  setupAccess,
} from './workforce-settings.js';
import {
  lineConfigurationMarkup,
  initializeSearchSelects,
  searchSelectMarkup,
  lineTargetPreview,
  lineConfigurationMessages,
  setLineOutputStations,
} from './line-configuration.js';
import { helpMarkup } from './help.js';
import { showLineDetail, refreshLineDetailAnalysis } from './line-detail.js';
import { linesForGroup, currentScheduleInterval, monitorRecomputeDue } from './monitor.js';
import { translate, localeTags, locales } from './i18n.js';
import { installBulkChoices } from './choice-bulk.js';
import {
  stationListMarkup,
  sourceKeywordsMarkup,
  addSourceKeyword,
  removeSourceKeyword,
  sourceKeywordError,
} from './source-keywords.js';
import { renderMonitoring, groupSettings, alertSettings } from './dashboard.js';

const $ = (s) => document.querySelector(s),
  $$ = (s) => [...document.querySelectorAll(s)];
const paths = {
  shield: 'M12 3 3 7v6c0 5 9 9 9 9s9-4 9-9V7L12 3Z M8 12l3 3 5-6',
  users:
    'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M17 4a4 4 0 0 1 0 8 M22 21v-2a4 4 0 0 0-3-3.87',
  book: 'M12 6v15 M3 4h5a4 4 0 0 1 4 2 4 4 0 0 1 4-2h5v15h-5a4 4 0 0 0-4 2 4 4 0 0 0-4-2H3V4Z',
  factory: 'M3 21V10l6 3V7l6 3V3h6v18H3Z',
  grid: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  clipboard: 'M9 5H5v16h14V5h-4 M9 3h6v4H9z M8 12h8 M8 16h5',
  alert: 'm12 3 10 18H2L12 3Z M12 9v5 M12 17h.01',
  plus: 'M12 5v14 M5 12h14',
  calendar: 'M4 5h16v16H4z M8 3v4 M16 3v4 M4 10h16',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M12 2v2 M12 20v2 M2 12h2 M20 12h2 M5 5l1.5 1.5 M17.5 17.5 19 19 M5 19l1.5-1.5 M17.5 6.5 19 5',
  moon: 'M21 13A9 9 0 0 1 11 3a9 9 0 1 0 10 10Z',
  download: 'M12 3v12 m-5-5 5 5 5-5 M4 16v5h16v-5',
  target: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18 M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10',
  layers: 'm12 3 10 5-10 5L2 8l10-5Z M2 12l10 5 10-5 M2 16l10 5 10-5',
  trend: 'm3 17 6-6 4 4 8-10 M15 5h6v6',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18 M12 7v5l3 2',
  refresh: 'M20 8a8 8 0 1 0 0 9 M20 3v6h-6',
  search: 'M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14 M15 15l6 6',
  left: 'm14 6-6 6 6 6',
  right: 'm10 6 6 6-6 6',
  up: 'm6 14 6-6 6 6',
  down: 'm6 10 6 6 6-6',
  edit: 'm15 4 5 5 M4 16 16 4a2 2 0 0 1 4 4L8 20H4v-4Z',
  close: 'm6 6 12 12 M6 18 18 6',
  check: 'm5 12 4 4L19 6',
  trash: 'M3 6h18 M9 6V3h6v3 M6 6l1 15h10l1-15 M10 10v7 M14 10v7',
  info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18 M12 11v6 M12 7h.01',
  settings:
    'M9 3h6l1 3 3 1 2 5-2 5-3 1-1 3H9l-1-3-3-1-2-5 2-5 3-1 1-3Z M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8',
  sliders: 'M4 6h16 M4 12h16 M4 18h16 M8 3v6 M16 9v6 M10 15v6',
  panel: 'M3 4h18v16H3z M9 4v16 M15 9l-3 3 3 3',
  globe:
    'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18 M3 12h18 M12 3c5 5 5 13 0 18 M12 3c-5 5-5 13 0 18',
  palette:
    'M12 3a9 9 0 1 0 0 18h2a2 2 0 0 0 0-4h-1a1 1 0 0 1 0-2h3a5 5 0 0 0 5-5c0-4-5-7-9-7Z M7 9h.01 M11 6h.01 M16 8h.01 M6 14h.01',
};
const icon = (name) =>
  `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name] || paths.info}"/></svg>`;
function hydrate(root = document) {
  root.querySelectorAll('[data-icon]').forEach((e) => (e.innerHTML = icon(e.dataset.icon)));
}
const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const themes = ['delta', 'green', 'indigo', 'amber', 'rose'];
paths.fullscreen = 'M8 3H3v5 M16 3h5v5 M3 16v5h5 M21 16v5h-5';
paths.logout = 'M9 4H4v16h5 M14 8l4 4-4 4 M8 12h12';
const draftId = () => createSettingsId();
function stored(key, value) {
  try {
    if (value === undefined) return localStorage.getItem(key);
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {}
  return null;
}
function today() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}
const state = {
  user: null,
  baseConfig: null,
  reportConfig: null,
  get config() {
    return ['overview', 'details'].includes(this.view)
      ? this.reportConfig || this.baseConfig
      : this.baseConfig;
  },
  set config(value) {
    this.baseConfig = value;
    this.reportConfig = null;
  },
  records: new Map(),
  activity: {},
  serverOffset: 0,
  defaults: {},
  dailyReport: null,
  scheduleLine: '',
  scheduleTemplateId: 'default',
  scheduleApplyLines: [],
  groupId: '',
  issueFilters: [],
  colorFilters: [],
  chartLine: '',
  date: today(),
  shift: 'day',
  overviewScope: 'all',
  loadedScope: '',
  line: '',
  slotId: '',
  search: '',
  status: 'all',
  view: 'overview',
  page: 1,
  pageSize: 10,
  loading: true,
  sequence: 0,
  language: locales.includes(stored('bp-language')) ? stored('bp-language') : 'en',
  theme: themes.includes(stored('bp-theme')) ? stored('bp-theme') : 'delta',
  collapsed: stored('bp-collapsed') === 'true',
  draft: null,
  settingsTab: 'structure',
  mappingLine: null,
  staffingLine: null,
  targetSourceLine: null,
  staffChoices: {},
  personJob: null,
  mappingBatch: [{ job: '', station: '' }],
  connection: 'syncing',
  lastTime: null,
};
const navigationFlyouts = createNavigationFlyouts();
const searchSelects = initializeSearchSelects($('#settings-body'));
const boardDefaultsKey = 'bp-board-defaults';
function migrateBoardDisplayDefaults() {
  const existing = stored(boardDefaultsKey);
  if (existing) {
    try {
      return boardDisplayPreferences(JSON.parse(existing));
    } catch {}
  }
  let previous;
  try {
    previous = JSON.parse(stored('bp-board-display'));
  } catch {}
  const defaults = boardDisplayPreferences({
    trend: stored('bp-board-trend') === 'true',
    share: stored('bp-board-share') === 'true',
    ...previous,
  });
  const serialized = JSON.stringify(defaults);
  stored(boardDefaultsKey, serialized);
  if (stored(boardDefaultsKey) === serialized) {
    for (const key of ['bp-board-display', 'bp-board-trend', 'bp-board-share'])
      stored(key, null);
  }
  return defaults;
}
const initialBoardDisplay = migrateBoardDisplayDefaults();
let boardDisplay = initialBoardDisplay;
function boardDisplayKey() {
  return `bp-board-display:${state.user.id}:${state.user.site.id}`;
}
function loadBoardDisplay() {
  let saved;
  if (state.user?.site) {
    try {
      saved = JSON.parse(stored(boardDisplayKey()));
    } catch {}
  }
  boardDisplay = boardDisplayPreferences({ ...initialBoardDisplay, ...saved });
}
const canUse = (permission) =>
  !!state.user?.site && !!state.user.permissions?.includes(permission);
const canManage = () => canUse('settings.manage');
let overviewMeasure = 'quantity';
let overviewRates = null;
let overviewRateError = null;
let rateRevision = 0;
let pricingPageRevision = 0;
/** Special settings sub-pages: each needs its own permission, and the page needs at least one. */
const specialSettingsPages = [
  { key: 'amounts', permission: 'pricing.manage', label: 'pricing' },
];
const specialPages = () => specialSettingsPages.filter((page) => canUse(page.permission));
function renderSpecialTabs() {
  const pages = specialPages();
  $('#special-settings-tabs').innerHTML = pages
    .map(
      (page, index) =>
        `<a href="${pagePath('pricing')}" role="tab" class="${index ? '' : 'selected'}" aria-selected="${!index}" data-i18n="${page.label}">${esc(t(page.label))}</a>`,
    )
    .join('');
  for (const section of $$('[data-special-page]'))
    section.hidden = !pages.some((page) => page.key === section.dataset.specialPage);
}
const canManageUsers = () =>
  state.user?.systemRole === 'system_admin' || canUse('users.manage');
const isAdministration = (view) => ['sites', 'users'].includes(view);
let administration,
  workspaceIdentity,
  switchingSite = false;
const t = (key, params) => translate(state.language, key, params);
const number = (v) =>
  v == null ? '—' : new Intl.NumberFormat(localeTags[state.language]).format(v);
const hasWholeDayScope = () => ['overview', 'details'].includes(state.view);
const reportScope = () => (hasWholeDayScope() ? state.overviewScope : state.shift);
function syncReportScopeButtons() {
  const scope = reportScope();
  for (const button of $$('[data-report-scope]')) {
    const selected = button.dataset.reportScope === scope;
    button.hidden = button.dataset.reportScope === 'all' && !hasWholeDayScope();
    button.classList.toggle('selected', selected);
    button.setAttribute('aria-pressed', String(selected));
  }
}
const label = (s) => `${s.start}–${s.end}`;
const minutes = (s) => {
  const [h, m] = s.split(':').map(Number);
  return h * 60 + m;
};
const duration = (s) => (minutes(s.end) - minutes(s.start) + 1440) % 1440;
const overnight = (s) => s.end < s.start;
let settingsSaving = false,
  issueUploads = 0,
  settingsFailure = '',
  toastTimer,
  confirmResolve,
  settingsSnapshot = '';
let pageIndex = Number.isInteger(history.state?.pageIndex) ? history.state.pageIndex : 0;
let handlingPageHistory = false;
let restoringPageHistory = false;
let syncScope = {};
let manualRefresh = null;
let manualRefreshTimer;
const lineRefreshes = new Map();
const lineRefreshKey = (line) => JSON.stringify([state.user?.site?.id, line]);
function lineRefreshState(line) {
  const route = state.baseConfig?.mes?.lines.find((item) => item.name === line);
  return {
    available:
      canManage() &&
      state.baseConfig?.mesRefreshSupported === true &&
      state.baseConfig?.mes?.enabled,
    enabled: !!route?.enabled && collectionGroups(state.baseConfig, route).length > 0,
    busy: !!manualRefresh || lineRefreshes.has(lineRefreshKey(line)),
  };
}
async function requestLineRefresh(line) {
  const stateForLine = lineRefreshState(line);
  if (!stateForLine.available || !stateForLine.enabled || stateForLine.busy) return;
  const key = lineRefreshKey(line),
    identity = workspaceIdentity;
  const entry = { timer: null };
  lineRefreshes.set(key, entry);
  renderMonitoring(monitorContext(), { chart: false });
  const finish = () => {
    clearTimeout(entry.timer);
    if (lineRefreshes.get(key) === entry) lineRefreshes.delete(key);
    if (state.user && workspaceIdentity === identity)
      renderMonitoring(monitorContext(), { chart: false });
  };
  try {
    const result = await api('/api/mes/sync', {
      method: 'POST',
      body: JSON.stringify({ date: state.date, line, shift: reportScope() }),
    });
    if (!result.id || workspaceIdentity !== identity || lineRefreshes.get(key) !== entry) {
      finish();
      return;
    }
    const poll = async () => {
      if (workspaceIdentity !== identity || lineRefreshes.get(key) !== entry) {
        finish();
        return;
      }
      try {
        const progress = await api(
          '/api/mes/refresh?' + new URLSearchParams({ id: result.id, line }),
        );
        if (workspaceIdentity !== identity || lineRefreshes.get(key) !== entry) {
          finish();
          return;
        }
        if (['overview', 'details'].includes(state.view)) await loadRecords(true);
        if (progress.pending > 0) entry.timer = setTimeout(poll, 3000);
        else finish();
      } catch {
        finish();
      }
    };
    entry.timer = setTimeout(poll, 1000);
  } catch {
    finish();
  }
}

async function requestMesRefresh(date = state.date) {
  if (manualRefresh) return manualRefresh;
  if (!canManage() || !state.baseConfig?.mesRefreshSupported) return loadRecords(true);
  const siteId = state.user?.site?.id;
  const result = await api('/api/mes/sync', { method: 'POST', body: JSON.stringify({ date }) });
  if (!result.id) {
    if (['overview', 'details'].includes(state.view)) await loadRecords(true);
    return result;
  }
  manualRefresh = result;
  const poll = async () => {
    if (state.user?.site?.id !== siteId) {
      clearTimeout(manualRefreshTimer);
      manualRefresh = null;
      return;
    }
    try {
      const status = await api('/api/mes/refresh?' + new URLSearchParams({ id: result.id }));
      if (['overview', 'details'].includes(state.view)) await loadRecords(true);
      if (state.view === 'mesSync') await mesSyncPage.refresh();
      if (status.pending > 0) manualRefreshTimer = setTimeout(poll, 5000);
      else manualRefresh = null;
    } catch {
      manualRefresh = null;
    }
  };
  manualRefreshTimer = setTimeout(poll, 1000);
  return result;
}

async function saveMesIntervals(intervals) {
  const baseline = state.baseConfig;
  const draft = { ...baseline, mes: { ...baseline.mes, intervals } };
  for (let attempt = 0; attempt < 3; attempt++) {
    const latest = await api('/api/config');
    const payload = mergeConfigurationChanges(baseline, draft, latest);
    try {
      const saved = await api('/api/config', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      state.config = saved;
      return saved.mes.intervals;
    } catch (error) {
      if (error.code !== 'errConfigConflict' || attempt === 2) throw error;
    }
  }
}
history.replaceState({ ...history.state, pageIndex }, '', location.href);

function readPageScope(search = location.search) {
  const params = new URLSearchParams(search);
  const date = params.get('date');
  if (/^\d{4}-\d{2}-\d{2}$/.test(date || '') && Number.isFinite(Date.parse(date)))
    state.date = date;
  if (['day', 'night', 'all'].includes(params.get('shift'))) {
    state.overviewScope = params.get('shift');
    if (params.get('shift') !== 'all') state.shift = params.get('shift');
  }
  if (state.view === 'details') {
    const line = params.get('line');
    state.line = line ? JSON.stringify([line, params.get('model')]) : '';
    // Production details opens from an overview line only.
    if (!state.line) state.view = 'overview';
  }
  if (state.view === 'mesSync')
    syncScope = { line: params.get('line') || '', date: date || state.date };
}

function pageAddress() {
  const path = pagePath(state.view, state.settingsTab);
  const params = new URLSearchParams();
  if (state.view === 'details') {
    const selected = productionSelection(state.line);
    if (selected?.line || state.line) params.set('line', selected?.line || state.line);
    if (selected?.model) params.set('model', selected.model);
    params.set('date', state.date);
    params.set('shift', reportScope());
  } else if (state.view === 'mesSync') {
    if (syncScope.line) params.set('line', syncScope.line);
    if (syncScope.date) params.set('date', syncScope.date);
  }
  return path + (params.size ? '?' + params : '');
}

/** Retain real page addresses without reloading a shared settings draft. Only
 * a successful guarded transition creates history; rerenders never add pages. */
function syncPageAddress(replace = false) {
  if (!state.scopeInitialized && !isAdministration(state.view)) return;
  if (!state.user || (!state.config && !isAdministration(state.view)) || handlingPageHistory)
    return;
  const path = pageAddress();
  if (!path || location.pathname + location.search === path) return;
  if (!replace) pageIndex++;
  history[replace ? 'replaceState' : 'pushState']({ pageIndex }, '', path);
}
function followPageLink(event) {
  if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
    return false;
  event.preventDefault();
  return true;
}
window.addEventListener('popstate', async (event) => {
  if (restoringPageHistory) {
    restoringPageHistory = false;
    return;
  }
  const nextIndex = event.state?.pageIndex;
  const route = resolvePage(location.pathname);
  if (!route || !Number.isInteger(nextIndex)) return;
  handlingPageHistory = true;
  const accepted = await setView(route.view, {
    tab: route.tab,
    history: false,
    restoreScope: true,
  });
  handlingPageHistory = false;
  if (accepted) {
    pageIndex = nextIndex;
    syncPageAddress(true);
  } else if (nextIndex !== pageIndex) {
    restoringPageHistory = true;
    history.go(pageIndex - nextIndex);
  }
});
hydrate();
$('#report-date').value = state.date;
function toast(message, link) {
  clearTimeout(toastTimer);
  $('#toast').textContent = message;
  if (link) {
    const anchor = document.createElement('a');
    anchor.href = link.href;
    anchor.textContent = link.label;
    anchor.addEventListener('click', (event) => {
      if (!followPageLink(event)) return;
      syncScope = link.scope;
      void setView('mesSync');
    });
    $('#toast').append(' ', anchor);
  }
  $('#toast').hidden = false;
  toastTimer = setTimeout(() => ($('#toast').hidden = true), link ? 10000 : 5000);
}
async function api(url, options = {}) {
  let res;
  const { allowAnonymous = false, ...request } = options;
  try {
    res = await fetch(url, {
      ...request,
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'Accept-Language': state.language,
        ...siteHeaders(),
        ...request.headers,
      },
    });
  } catch {
    const e = new Error(t('errNetwork'));
    e.code = 'errNetwork';
    throw e;
  }
  const data = await res.json();
  if (!res.ok) {
    if (res.status === 401 && !allowAnonymous) showLogin(true);
    const e = new Error(data.code ? t(data.code, data.params) : data.error || t('errServer'));
    e.code = data.code;
    e.params = data.params;
    throw e;
  }
  return data;
}
function siteHeaders() {
  return state.user?.site
    ? {
        'X-Site-ID': String(state.user.site.id),
        'X-Site-Version': String(state.user.siteVersion),
      }
    : {};
}
function applyFeatureAccess() {
  $('#export').hidden = !canUse('data.export');
  $('#overview-measure').hidden = !canUse('pricing.manage');
}
function applyAccess() {
  $$('[data-admin-only]').forEach((el) => (el.hidden = !canManage()));
  $('[data-view="users"]').hidden = !canManageUsers();
  $('[data-view="settings"]').hidden = !canManage() || !state.user?.site;
  $('[data-view="pricing"]').hidden = !specialPages().length;
  $('#open-price-settings').hidden = !specialPages().length;
  renderSpecialTabs();
  $('.template-note').hidden = !canManage() || !state.user?.site;
  $('#current-user').textContent = state.user
    ? `${state.user.username} · ${t('role_' + (state.user.systemRole === 'system_admin' ? 'system_admin' : state.user.siteRole || 'user'))}`
    : '';
  $('#logout').hidden = !state.user;
  $$('[data-system-only]').forEach(
    (node) => (node.hidden = state.user?.systemRole !== 'system_admin'),
  );
  $('#current-site-name').textContent = state.user?.site?.site_name || 'BP PULSE';
  $('#board-site-name').textContent = state.user?.site?.site_name || '';
  $('#board-site-name').title = state.user?.site?.site_name || '';
  $('#site-select').innerHTML =
    (state.user?.site ? '' : `<option value="">${esc(t('accessSelectSite'))}</option>`) +
    listOrder(state.user?.sites || [])
      .map(
        (site) =>
          `<option value="${site.id}">${esc(site.site_name || site.site_code)}</option>`,
      )
      .join('');
  $('#site-select').value = String(state.user?.site?.id || '');
  $('#site-select').title = state.user?.site?.site_name || '';
  $('#site-select').disabled = !state.user;
  applyFeatureAccess();
  navigationFlyouts.accessChanged();
}
function showLogin(expired = false) {
  resetOverviewMeasure();
  pricingPageRevision++;
  $('#pricing-list').replaceChildren();
  for (const entry of lineRefreshes.values()) clearTimeout(entry.timer);
  lineRefreshes.clear();
  clearTimeout(manualRefreshTimer);
  manualRefresh = null;
  mesSyncPage.leave();
  state.user = null;
  document.body.classList.remove('authenticated');
  applyAccess();
  $('#login-error').hidden = !expired;
  if (expired) showError('#login-error', { code: 'errAuth' });
  prepareSiteLogin();
  if (!$('#login-dialog').open) $('#login-dialog').showModal();
}
function prepareSiteLogin() {
  const choosing = !!state.user?.needsSiteSelection;
  for (const field of ['login-username', 'login-password'])
    $('#' + field).closest('label').hidden = choosing;
  $('#login-remember-field').hidden = choosing;
  $('#login-site-field').hidden = !choosing;
  $('#login-other-account').hidden = !choosing;
  $('#login-no-sites').hidden = !choosing || !!state.user.sites.length;
  $('#login-site').innerHTML =
    `<option value="">${esc(t('accessSelectSite'))}</option>` +
    listOrder(state.user?.sites || [])
      .map(
        (site) =>
          `<option value="${site.id}">${esc(site.site_name || site.site_code)}</option>`,
      )
      .join('');
  $('#login-submit').hidden = choosing && !state.user.sites.length;
  $('#login-submit').textContent = t(choosing ? 'accessChooseSite' : 'loginSubmit');
}
async function initializeWorkspace(user) {
  const identity = user.id + ':' + (user.site?.id || '');
  if (workspaceIdentity && workspaceIdentity !== identity) {
    location.reload();
    return false;
  }
  state.user = user;
  loadBoardDisplay();
  if (!user.site && user.systemRole !== 'system_admin') {
    document.body.classList.remove('authenticated');
    prepareSiteLogin();
    if (!$('#login-dialog').open) $('#login-dialog').showModal();
    return false;
  }
  if (!user.site && user.sites.length) {
    document.body.classList.remove('authenticated');
    prepareSiteLogin();
    if (!$('#login-dialog').open) $('#login-dialog').showModal();
    return false;
  }
  workspaceIdentity = identity;
  const requestedScope = location.search;
  const requestedPage = resolvePage(location.pathname) || { view: 'overview' };
  state.view = requestedPage.view;
  state.settingsTab = requestedPage.tab || 'structure';
  if (state.view === 'sites' && user.systemRole !== 'system_admin') state.view = 'overview';
  if (state.view === 'users' && !canManageUsers()) state.view = 'overview';
  if (state.view === 'mesSync' && !canUse('production.read')) state.view = 'overview';
  if (state.view === 'pricing' && !specialPages().length) state.view = 'overview';
  if (!user.site) {
    state.view = 'sites';
    document.body.classList.add('authenticated');
    applyAccess();
    updateHeadings();
    await administration.render('sites');
    syncPageAddress(true);
    return true;
  }
  if (!canManage() && state.view === 'settings') {
    state.view = 'overview';
    state.draft = null;
  }
  state.config = await api('/api/config');
  if (state.view === 'settings') beginSettingsDraft();
  if (state.scopeInitialized) readPageScope(requestedScope);
  if (!state.scopeInitialized) {
    const date = today(),
      yesterday = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Bangkok',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date(Date.now() - 86400000));
    if (state.config.mes?.hourly) {
      state.date = date;
      state.shift = clockHourShift(state.config);
    } else
      for (const day of [date, yesterday])
        for (const shift of ['day', 'night'])
          if (currentScheduleInterval(state.config, day, shift, Date.now())) {
            state.date = day;
            state.shift = shift;
          }
    state.scopeInitialized = true;
    readPageScope(requestedScope);
    $('#report-date').value = state.date;
    syncReportScopeButtons();
  }
  if (!stored('bp-theme')) applyTheme(state.config.theme);
  if (!stored('bp-language')) applyLanguage(state.config.language);
  document.body.classList.add('authenticated');
  applyAccess();
  updateHeadings();
  populateLineFilters();
  if (isAdministration(state.view)) await administration.render(state.view);
  else if (state.view === 'mesSync') {
    $('#mes-sync-date').value = syncScope.date || today();
    render();
    await mesSyncPage.enter(state.language, syncScope);
  } else if (state.view === 'pricing') await loadPriceSettings();
  else await loadRecords();
  if (state.view === 'settings') renderSettings();
  syncPageAddress(true);
  return true;
}
function showError(selector, error) {
  const el = $(selector);
  el.dataset.errorCode = error.code || 'errServer';
  el.dataset.errorParams = JSON.stringify(error.params || {});
  el.textContent = t(el.dataset.errorCode, error.params);
  el.hidden = false;
}
function applyTheme(theme, persist = false) {
  state.theme = theme;
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]').content = getComputedStyle(
    document.documentElement,
  )
    .getPropertyValue('--primary')
    .trim();
  $('#theme-select').value = theme;
  if (persist) stored('bp-theme', theme);
  if (state.config) renderChart();
}
function overlayNavigation() {
  return (
    document.body.classList.contains('fullscreen-board') ||
    (state.view === 'overview' && boardDisplay.rotation === 90) ||
    matchMedia('(max-width: 1100px)').matches
  );
}
function closeNavigation() {
  navigationFlyouts.close();
  document.body.classList.remove('navigation-open');
  applyCollapse();
}
function toggleNavigation() {
  if (overlayNavigation()) document.body.classList.toggle('navigation-open');
  else {
    state.collapsed = !state.collapsed;
    stored('bp-collapsed', String(state.collapsed));
  }
  applyCollapse();
  if (overlayNavigation() && document.body.classList.contains('navigation-open'))
    $('#sidebar [data-view]').focus();
}
function applyCollapse() {
  document.body.classList.toggle('sidebar-collapsed', state.collapsed);
  const overlay = overlayNavigation();
  const open = document.body.classList.contains('navigation-open');
  const expanded = overlay ? open : !state.collapsed;
  for (const id of ['#collapse-sidebar', '#toggle-navigation']) {
    const button = $(id);
    button.setAttribute('aria-expanded', String(expanded));
    button.title = t(
      overlay
        ? open
          ? 'closeNavigation'
          : 'toggleNavigation'
        : state.collapsed
          ? 'expand'
          : 'collapse',
    );
    button.setAttribute('aria-label', button.title);
  }
  $('#navigation-scrim').hidden = !overlay || !open;
  $('#sidebar').inert = overlay && !open;
  $('#sidebar').setAttribute('aria-hidden', String(overlay && !open));
  $('#sidebar').setAttribute('role', overlay ? 'dialog' : 'complementary');
  $('#sidebar').setAttribute('aria-modal', String(overlay && open));
}
function translateStatic(root = document) {
  for (const [attribute, target] of [
    ['data-i18n', 'textContent'],
    ['data-i18n-placeholder', 'placeholder'],
    ['data-i18n-title', 'title'],
    ['data-i18n-aria', 'aria-label'],
  ])
    root.querySelectorAll(`[${attribute}]`).forEach((e) => {
      const value = t(e.getAttribute(attribute));
      if (target === 'aria-label') e.setAttribute(target, value);
      else e[target] = value;
    });
}
function applyLanguage(language, persist = false) {
  state.language = language;
  document.documentElement.lang = { zh: 'zh-Hant', en: 'en', th: 'th' }[language];
  document.title = `BP9 · ${t('appTitle')}`;
  $('#language-select').value = language;
  $('#login-language').value = language;
  if (persist) stored('bp-language', language);
  translateStatic();
  $('#save-settings').innerHTML =
    icon('check') + esc(t(settingsSaving ? 'saving' : 'saveSettings'));
  $$('.error-banner[data-error-code]').forEach(
    (el) =>
      (el.textContent = t(el.dataset.errorCode, JSON.parse(el.dataset.errorParams || '{}'))),
  );
  $('#toast').hidden = true;
  $('#theme-select').innerHTML = listOrder(themes)
    .map((v) => `<option value="${v}">${esc(t(v))}</option>`)
    .join('');
  $('#theme-select').value = state.theme;
  applyCollapse();
  updateConnection();
  updateHeadings();
  applyAccess();
  if ($('#login-dialog').open && state.user?.needsSiteSelection) prepareSiteLogin();
  if (isAdministration(state.view) && !state.config) administration?.render(state.view);
  if (state.config) {
    populateLineFilters();
    render();
    if (state.view === 'settings' && canManage()) renderSettings();
    if (state.view === 'mesSync') mesSyncPage.setLanguage(state.language);
  }
}
function updateConnection() {
  const e = $('#connection');
  e.hidden = true;
  $('#last-updated').hidden = true;
  e.replaceChildren();
  $('#last-updated').textContent = '';
}
function updateHeadings() {
  const view = state.view;
  document.body.dataset.page = view;
  document.title = `${state.user?.site?.site_code || 'BP PULSE'} · ${t(view)}`;
  $('#breadcrumb').textContent = t(view);
  $('#page-title').textContent = t(view);
  $('#page-description').textContent = t(`${view}Desc`);
  if (view === 'pricing') {
    // Special settings hosts sub-pages; amounts is the first of them.
    $('#breadcrumb').textContent = t('specialSettings') + ' / ' + t('pricing');
    document.title = `${state.user?.site?.site_code || 'BP PULSE'} · ${t('pricing')}`;
    $('#page-title').textContent = t('specialSettings');
    $('#page-description').textContent = t('specialSettingsDesc');
  }
  $('#table-heading').textContent = t('tableTitle');
  $('#table-description').textContent = t('tableDesc');
  $('#report-content').hidden = [
    'settings',
    'pricing',
    'help',
    'sites',
    'users',
    'mesSync',
  ].includes(view);
  $('#mes-sync-content').hidden = view !== 'mesSync';
  $('#administration-content').hidden = !isAdministration(view);
  syncReportScopeButtons();
  $('#export').hidden = !canUse('data.export');
  $('#help-content').hidden = view !== 'help';
  $('#settings-content').hidden = view !== 'settings';
  $('#pricing-content').hidden = view !== 'pricing' || !specialPages().length;
  $('#overview-panels').hidden = view !== 'overview';
  $('#save-settings').hidden = view !== 'settings';
  $$('[data-view]').forEach((b) => {
    b.classList.toggle('active', b.dataset.view === view);
    b.setAttribute('aria-current', b.dataset.view === view ? 'page' : 'false');
  });
  navigationFlyouts.setActive(view);
  // The board and the line heading name the report pages themselves.
  $('.page-heading').hidden = ['overview', 'details'].includes(view);
  $('#metric-scope-controls').hidden = !hasWholeDayScope();
  // Details place the export button above their hourly table once it renders.
  const exportSlot =
    view === 'details'
      ? $('#mes-production-detail [data-detail-export-slot]')
      : $('#overview-export-slot');
  if (exportSlot && $('#export').parentElement !== exportSlot) exportSlot.append($('#export'));
  updateSettingsNavigation();
}
function updateSettingsNavigation() {
  const inSettings = state.view === 'settings';
  for (const button of document.querySelectorAll('[data-open-settings]')) {
    const active = inSettings && state.settingsTab === button.dataset.openSettings;
    button.classList.toggle('active', active);
    button.setAttribute('aria-current', active ? 'page' : 'false');
  }
  const settingsNav = $('[data-view="settings"]');
  settingsNav.classList.toggle('active', inSettings);
  settingsNav.setAttribute('aria-current', inSettings ? 'page' : 'false');
  if (inSettings) {
    const [title, description] = {
      structure: ['structure', 'catalogsDesc'],
      personnel: ['personnel', 'personnelDesc'],
      staffing: ['staffing', 'staffingDesc'],
      workforce: ['workforce', 'workforceDesc'],
      targets: ['targets', 'targetsDesc'],
      groups: ['groupSettings', 'groupsDesc'],
      alerts: ['alertSettings', 'alertSettingsDesc'],
      appearance: ['appearance', 'appearanceDesc'],
    }[state.settingsTab] || ['settings', 'settingsDesc'];
    $('#breadcrumb').textContent = t('settings') + ' / ' + t(title);
    document.title = `BP9 · ${t(title)}`;
    $('#page-title').textContent = t(title);
    $('#page-description').textContent = t(description);
  }
  if (!canManage()) $('#save-settings').hidden = true;
  applyAccess();
}
function allRows() {
  if (!state.config) return [];
  const rows = state.config.rows
    .filter((r) => r.active || state.records.has(r.id))
    .map((r) => state.records.get(r.id)?.rowSnapshot || r);
  for (const r of state.records.values())
    if (!rows.some((v) => v.id === r.rowId) && r.rowSnapshot) rows.push(r.rowSnapshot);
  return orderedStationRows(state.config, rows);
}
function detailUnits() {
  const allowed = linesForGroup(
    state.config,
    '',
    allRows().map((row) => row.line),
  );
  const units = [
    ...new Map(
      [...productionUnits(state.config), ...allRows()]
        .filter((row) => allowed.includes(row.line))
        .map((row) => [productionKey(row), row]),
    ).values(),
  ];
  for (const line of allowed)
    if (!units.some((unit) => unit.line === line)) units.push({ line, lineOnly: true });
  const selected = productionSelection(state.line);
  if (
    selected &&
    allowed.includes(selected.line) &&
    !units.some((unit) => productionKey(unit) === state.line)
  )
    units.push(selected);
  return byProduction(units, state.config.lines);
}
function detailLines() {
  return detailUnits().map(productionKey);
}
function getRows() {
  const lines = detailLines();
  return byProduction(allRows(), state.config.lines).filter(
    (row) =>
      (state.view !== 'details' || lines.includes(productionKey(row))) &&
      matchesProductionSelection(row, state.line),
  );
}
function schedule() {
  const scope = reportScope();
  if (!state.config) return [];
  const line = productionSelection(state.line)?.line || state.line;
  return line ? scheduleFor(state.config, line, scope) : scheduleCatalog(state.config, scope);
}
function allSlots() {
  const slots = schedule()
    .filter((s) => s.kind === 'production')
    .map((s) => ({ ...s, historical: false }));
  const rowIds = new Set(getRows().map((row) => row.id));
  for (const r of state.records.values())
    if (rowIds.has(r.rowId))
      for (const s of r.slots)
        if (!slots.some((v) => v.id === s.id)) slots.push({ ...s, historical: true });
  return slots;
}
function measurement(record, id = state.slotId) {
  return record?.slots.find((s) => s.id === id);
}
const hasData = (s) => s && ((s.actual !== null && s.actual !== undefined) || !!s.issue);
function populateLineFilters() {
  const values = detailLines();
  const markup =
    '<option value="">' +
    esc(t('allLines')) +
    '</option>' +
    (state.line && !values.includes(state.line)
      ? `<option value="${esc(state.line)}">${esc(productionSelection(state.line)?.line || state.line)}</option>`
      : '') +
    detailUnits()
      .map(
        (unit) =>
          '<option value="' +
          esc(productionKey(unit)) +
          '">' +
          esc(productionLabel(unit)) +
          '</option>',
      )
      .join('');
  $('#line-select').innerHTML = markup;
  $('#line-select').value = state.line;
  $('#line-total').textContent = t('lineCount', { count: values.length });
}
function combineShiftReports(reports) {
  // Combine the two shift reports when the current source has no whole-day projection.
  const savedByShift = Object.fromEntries(
    reports.map(([shift, data]) => [
      shift,
      new Map(data.records.map((row) => [row.rowId, row])),
    ]),
  );
  const defaultsByShift = Object.fromEntries(
    reports.map(([shift, data]) => [shift, data.defaults || {}]),
  );
  const savedIds = new Set(
    reports.flatMap(([, data]) => data.records.map((record) => record.rowId)),
  );
  const defaultIds = new Set(
    reports.flatMap(([, data]) => Object.keys(data.defaults || {}).map(Number)),
  );
  const combined = (rowId, includeUnsaved) => {
    const halves = reports
      .map(([shift]) => {
        const saved = savedByShift[shift].get(rowId);
        const value = saved || defaultsByShift[shift][rowId];
        return value
          ? {
              shift,
              saved,
              value,
              slots: (value.slots || []).map((slot) => ({
                ...slot,
                shift,
                ...(saved ? {} : { actual: slot.lineShared ? slot.actual : null, issue: '' }),
              })),
            }
          : null;
      })
      .filter(Boolean);
    if (!halves.length || (!includeUnsaved && !halves.some((half) => half.saved))) return null;
    const saved = halves.map((half) => half.saved).find(Boolean);
    const base = saved || halves[0].value;
    return {
      ...base,
      rowId,
      version: Math.max(0, ...halves.map((half) => half.saved?.version || 0)),
      dayTeam: halves.find((half) => half.shift === 'day')?.value.dayTeam,
      nightTeam: halves.find((half) => half.shift === 'night')?.value.nightTeam,
      owner: halves.find((half) => half.value.owner)?.value.owner,
      slots: halves.flatMap((half) => half.slots),
    };
  };
  return {
    configVersion: reports[0]?.[1].configVersion,
    serverTime: Math.max(...reports.map(([, data]) => data.serverTime || 0)),
    reportConfig: reports[0]?.[1].reportConfig,
    records: [...savedIds].map((id) => combined(id, false)).filter(Boolean),
    defaults: Object.fromEntries(
      [...defaultIds].map((id) => [id, combined(id, true)]).filter(([, value]) => value),
    ),
    activity: Object.assign({}, ...reports.map(([, data]) => data.activity || {})),
  };
}
async function loadRecords(background = false) {
  background = background === true;
  if (!state.config || (background && state.refreshing)) return;
  if (background && state.view === 'overview' && overviewMeasure === 'price') {
    void refreshOverviewRates();
  }
  state.refreshing = true;
  const seq = ++state.sequence;
  if (!background) {
    state.loading = true;
    state.records.clear();
    state.dailyReport = null;
    render();
  }
  state.connection = 'syncing';
  $('#error-banner').hidden = true;
  updateConnection();
  try {
    const scope = reportScope();
    const date = state.date;
    const shifts = hasWholeDayScope() ? ['day', 'night'] : [scope];
    let reports, latest;
    // Both shifts and the configuration must describe the same version. MES
    // discovery can commit between reads; retry the whole read, never combine it.
    for (let attempt = 0; attempt < 3; attempt++) {
      reports = await Promise.all(
        shifts.map(async (shift) => {
          const data = await api(`/api/records?date=${date}&shift=${shift}`);
          if (!data.defaults) {
            const defaults = await api(`/api/defaults?date=${date}&shift=${shift}`);
            data.defaults = defaults.rows || defaults.defaults || defaults;
          }
          return [shift, data];
        }),
      );
      if (seq !== state.sequence) return;
      if (new Set(reports.map(([, data]) => data.configVersion)).size > 1) continue;
      const version = reports[0][1].configVersion;
      latest =
        version === state.baseConfig.version ? state.baseConfig : await api('/api/config');
      if (seq !== state.sequence) return;
      if (latest.version === version) break;
      latest = null;
    }
    if (!latest || new Set(reports.map(([, data]) => data.configVersion)).size > 1) {
      const error = new Error(t('errRefreshConflict'));
      error.code = 'errRefreshConflict';
      throw error;
    }
    const dailyReport = reports.length === 2 ? combineShiftReports(reports) : null;
    const data = scope === 'all' ? dailyReport : reports.find(([shift]) => shift === scope)[1];
    if (seq !== state.sequence) return;
    if (latest.version !== state.baseConfig.version) {
      state.config = latest;
      if (seq !== state.sequence) return;
    }
    state.dailyReport = dailyReport;
    state.reportConfig = data.reportConfig || null;
    state.defaults = data.defaults || {};
    state.records = new Map(data.records.map((r) => [r.rowId, r]));
    state.activity = data.activity || {};
    state.serverOffset = (data.serverTime || Date.now()) - Date.now();
    state.loadedScope = `${date}|${scope}`;
    state.loading = false;
    state.connection = 'connected';
    state.lastTime = Date.now();
    if (state.view === 'settings' && state.draft) {
      if (!settingsDirty() && !settingsFailure && !settingsInputFocused()) {
        state.draft = structuredClone(state.baseConfig);
        settingsSnapshot = JSON.stringify(state.draft);
        renderSettings();
      }
      updateSettingsSaveState();
    }
    populateLineFilters();
    render();
    updateConnection();
  } catch (error) {
    if (seq !== state.sequence) return;
    state.connection = 'offline';
    if (!background) {
      state.loading = true;
      state.records.clear();
    }
    render();
    updateConnection();
    showError('#error-banner', error);
  } finally {
    if (seq === state.sequence) {
      state.refreshing = false;
      configureAutoRefresh();
    }
  }
}
function render() {
  if (state.view === 'details') syncPageAddress(true);
  const selection = productionSelection(state.line);
  mesDetail.update({
    siteId: state.user?.site?.id,
    view: state.view,
    enabled: !!(
      state.baseConfig?.mes?.hourly ||
      state.baseConfig?.mes?.enabled ||
      state.baseConfig?.mes?.managedCatalogs
    ),
    date: state.date,
    shift: reportScope(),
    line: selection?.line || state.line,
    model: selection?.model || '',
    language: state.language,
    version: state.config?.version,
    refreshedAt: state.lastTime,
    notesConfig: state.baseConfig,
    canAnnotate: canUse('issues.write'),
  });
  document.body.classList.toggle('mes-hourly-mode', !!state.config?.mesReporting);
  updateSyncAnalysis();
  if (isAdministration(state.view)) {
    administration?.render(state.view);
    return;
  }
  administration?.hide();
  if (!state.config) return;
  if (state.view === 'mesSync') return;
  $('#line-dashboard').hidden = state.view !== 'overview';
  if (state.view === 'pricing') return;
  applyFeatureAccess();
  if (state.view === 'help')
    $('#help-content').innerHTML = helpMarkup({
      canManage: canManage(),
      canManageUsers: canUse('users.manage'),
      systemRole: state.user.systemRole,
      mesRefreshSupported: state.baseConfig?.mesRefreshSupported,
      language: state.language,
      t,
      esc,
      icon,
    });
  const mesAnalysis = !!(
    state.baseConfig?.mes?.hourly ||
    state.baseConfig?.mes?.enabled ||
    state.baseConfig?.mes?.managedCatalogs
  );
  $('.records-panel').hidden = state.view !== 'details' || mesAnalysis || !getRows().length;
  renderDetailPersonnel(mesAnalysis);
  $('#detail-heading').hidden = state.view !== 'details';
  renderVisuals();
  refreshLineDetailAnalysis($('#line-detail-dialog'), {
    siteId: state.user?.site?.id,
    language: state.language,
    refreshedAt: state.lastTime,
    version: state.config?.version,
  });
  renderSlotTabs();
  renderTable();
  $('#export').disabled = state.loading;
}
const mesDetail = createMesDetail({
  container: $('#mes-production-detail'),
  api,
  esc,
  icon,
  exportButton: $('#export'),
});
function renderDetailPersonnel(mesAnalysis) {
  const panel = $('#detail-personnel');
  panel.hidden = state.view !== 'details' || !mesAnalysis;
  if (panel.hidden) return;
  const rows = getRows();
  const records = [...state.records.values(), ...Object.values(state.defaults)];
  panel.innerHTML = ['day', 'night', 'owners']
    .map((role) => {
      const people = new Map();
      for (const row of rows)
        for (const person of productionPersonnel(
          state.config,
          row,
          role,
          records,
          state.date,
          Date.now() + state.serverOffset,
        ))
          people.set(JSON.stringify([person.name, person.job]), person);
      return people.size
        ? `<div class="shift-people"><strong>${esc(t(role === 'owners' ? 'owner' : role))}</strong><span class="personnel-list">${personnelMarkup([...people.values()], t, esc)}</span></div>`
        : '';
    })
    .join('');
  if (!panel.textContent.trim()) panel.hidden = true;
}
const syncAnalysis = createMesDetail({
  container: $('#mes-sync-analysis'),
  api,
  esc,
  technical: true,
});
const mesSyncPage = createMesSyncPage({
  container: $('#mes-sync-management'),
  api,
  esc,
  canManage: () => canManage() && state.baseConfig?.mesRefreshSupported === true,
  requestRefresh: requestMesRefresh,
  saveIntervals: saveMesIntervals,
});
$('#mes-sync-date').value = today();
function updateSyncAnalysis() {
  syncAnalysis.update({
    siteId: state.user?.site?.id,
    view: state.view,
    enabled: $('#mes-sync-source-panel').open,
    date: $('#mes-sync-date').value || today(),
    line: syncScope.line || '',
    shift: 'all',
    language: state.language,
    version: state.baseConfig?.version,
  });
}
$('#mes-sync-source-panel').addEventListener('toggle', updateSyncAnalysis);
$('#mes-sync-date').addEventListener('change', updateSyncAnalysis);
function renderVisuals() {
  const breaks = schedule().filter((s) => s.kind === 'break');
  $('#break-summary').textContent = breaks.length
    ? t('breakSummary', { times: breaks.map(label).join(' / ') })
    : t('noBreak');
  renderChart();
}
// Planned targets are visible before an operator enters actual output. Saved snapshots win.
function monitorRecords(saved = state.records, defaults = state.defaults) {
  const records = [...saved.values()];
  for (const row of state.config.rows.filter((r) => r.active && !saved.has(r.id))) {
    const initial = defaults[row.id];
    if (initial)
      records.push({
        ...initial,
        rowId: row.id,
        slots: (initial.slots || []).map((s) => ({
          ...s,
          actual: s.lineShared ? s.actual : null,
          issue: '',
        })),
      });
  }
  return records;
}
function monitorContext() {
  const scope = reportScope();
  const board = document.body.classList.contains('fullscreen-board');
  const config = {
    ...state.config,
    schedules: {
      ...state.config.schedules,
      all: [...state.config.schedules.day, ...state.config.schedules.night],
    },
  };
  return {
    config,
    expansionKey: expandedMonitorKey(state.date),
    records: monitorRecords(),
    dailyRecords: state.dailyReport
      ? monitorRecords(
          new Map(state.dailyReport.records.map((record) => [record.rowId, record])),
          state.dailyReport.defaults,
        )
      : null,
    date: state.date,
    shift: scope,
    activity: state.activity,
    now: Date.now() + state.serverOffset,
    groupId: state.view === 'details' ? '' : state.groupId,
    issueFilters: state.issueFilters,
    colorFilters: state.colorFilters,
    setOverviewFilters: (issues, colors) => {
      state.issueFilters = issues;
      state.colorFilters = colors;
      renderChart();
    },
    detail: state.view === 'details',
    board,
    language: state.language,
    metricScope: ['day', 'cumulative'].includes(stored('bp-metric-scope'))
      ? stored('bp-metric-scope')
      : 'interval',
    priceMode:
      state.view === 'overview' && canUse('pricing.manage') && overviewMeasure === 'price',
    priceRates: overviewRates,
    priceError: overviewRateError ? t(overviewRateError) : null,
    chartLine: state.view === 'details' ? state.line : state.chartLine,
    lineRefreshState,
    t,
    esc,
    number,
    icon,
    notesConfig: state.baseConfig,
    canAnnotate: canUse('issues.write'),
  };
}
document.addEventListener('production-notes-changed', () => void loadRecords(true));
function resetOverviewMeasure() {
  rateRevision++;
  overviewMeasure = 'quantity';
  overviewRates = null;
  overviewRateError = null;
}
async function refreshOverviewRates() {
  const revision = ++rateRevision;
  try {
    const { rates } = await api('/api/production/price-rates');
    if (revision !== rateRevision) return;
    overviewRates = rates;
    overviewRateError = null;
  } catch (error) {
    if (revision !== rateRevision) return;
    overviewRates = null;
    overviewRateError = error.code || 'errServer';
    if (['errForbidden', 'errSiteChanged'].includes(error.code)) {
      state.user.permissions = state.user.permissions.filter(
        (code) => code !== 'pricing.manage',
      );
      resetOverviewMeasure();
      applyFeatureAccess();
      toast(error.message);
    }
  }
  if (state.config && state.view === 'overview') renderChart();
}
for (const button of $$('[data-overview-measure]')) {
  button.onclick = () => {
    if (!canUse('pricing.manage') || button.dataset.overviewMeasure === overviewMeasure) return;
    if (button.dataset.overviewMeasure === 'quantity') resetOverviewMeasure();
    else {
      overviewMeasure = 'price';
      void refreshOverviewRates();
    }
    renderChart();
  };
}
function renderChart() {
  hideTrendTooltip();
  $('#overview-panels').hidden =
    state.view !== 'details' ||
    !getRows().length ||
    !!(
      state.baseConfig?.mes?.hourly ||
      state.baseConfig?.mes?.enabled ||
      state.baseConfig?.mes?.managedCatalogs
    );
  applyBoardDisplay();
  for (const button of document.querySelectorAll('[data-metric-scope]')) {
    const selected =
      button.dataset.metricScope ===
      (['day', 'cumulative'].includes(stored('bp-metric-scope'))
        ? stored('bp-metric-scope')
        : 'interval');
    button.setAttribute('aria-pressed', String(selected));
  }
  for (const button of $$('[data-overview-measure]')) {
    button.setAttribute(
      'aria-pressed',
      String(button.dataset.overviewMeasure === overviewMeasure && canUse('pricing.manage')),
    );
  }
  if (state.config?.monitoring) renderMonitoring(monitorContext());
}
function renderSlotTabs() {
  const slots = allSlots();
  if (!slots.some((s) => s.id === state.slotId)) state.slotId = slots[0]?.id || '';
  let html = '';
  for (const s of schedule()) {
    if (s.kind === 'break')
      html += `<span class="break-label">${esc(t('break'))} ${label(s)}</span>`;
    else html += slotTab(s, false);
  }
  for (const s of slots.filter((s) => s.historical)) html += slotTab(s, true);
  $('#slot-tabs').innerHTML = html;
}
function slotTab(s, historical) {
  const selected = s.id === state.slotId;
  return `<button role="tab" aria-selected="${selected}" tabindex="${selected ? 0 : -1}" data-slot="${esc(s.id)}" class="slot-tab ${selected ? 'selected' : ''}">${label(s)}${overnight(s) ? `<sup>+1</sup>` : ''}<small>${esc(historical ? t('archived') : t('minutes', { count: duration(s) }))}</small></button>`;
}
function filteredRows() {
  return getRows().filter((row) => {
    const r = state.records.get(row.id),
      s = measurement(r);
    if (
      (state.status === 'filled' && !hasData(s)) ||
      (state.status === 'pending' && (hasData(s) || !stationHasOutput(row, state.config))) ||
      (state.status === 'issue' && !s?.issue)
    )
      return false;
    return (
      !state.search ||
      [
        row.line,
        modelOf(row),
        row.job,
        row.station,
        r?.owner,
        r?.dayTeam,
        r?.nightTeam,
        s?.issue,
      ]
        .join(' ')
        .toLocaleLowerCase()
        .includes(state.search.toLocaleLowerCase())
    );
  });
}
function gapHtml(target, actual) {
  const gap = target != null && actual != null ? actual - target : null;
  return `<span class="${gap < 0 ? 'negative' : gap > 0 ? 'positive' : 'muted'}">${gap > 0 ? '+' : ''}${number(gap)}</span>`;
}
function renderTable() {
  if (state.loading) {
    $('#records-body').innerHTML =
      `<tr><td colspan="9" class="empty-cell">${esc(t(state.connection === 'offline' ? 'loadFailed' : 'loading'))}</td></tr>`;
    $('#table-summary').textContent = t('loading');
    $('#previous-page').disabled = true;
    $('#next-page').disabled = true;
    return;
  }
  const rows = filteredRows(),
    pages = Math.max(1, Math.ceil(rows.length / state.pageSize));
  state.page = Math.min(state.page, pages);
  const start = (state.page - 1) * state.pageSize;
  $('#row-count').textContent = number(rows.length);
  $('#records-body').innerHTML =
    rows
      .slice(start, start + state.pageSize)
      .map((row) => {
        const r = state.records.get(row.id),
          s =
            measurement(r) || state.defaults[row.id]?.slots.find((s) => s.id === state.slotId),
          status = !stationHasOutput(row, state.config)
            ? 'noOutput'
            : s?.issue
              ? 'issue'
              : hasData(s)
                ? 'filled'
                : 'pending',
          archived = !state.config.rows.find((v) => v.id === row.id)?.active;
        const people = ['day', 'night', 'owners']
          .map((role) => {
            const assigned = productionPersonnel(
              state.config,
              row,
              role,
              [...state.records.values(), ...Object.values(state.defaults)],
              state.date,
              Date.now() + state.serverOffset,
            );
            return assigned.length
              ? '<span class="shift-people"><strong>' +
                  esc(t(role === 'owners' ? 'owner' : role)) +
                  '</strong><span class="personnel-list">' +
                  personnelMarkup(assigned, t, esc) +
                  '</span></span>'
              : '';
          })
          .join('');
        return `<tr><td data-label="${esc(t('lineStation'))}"><div class="station-cell"><span class="station-details">${productionIdentityMarkup(row, esc)}<small>${esc(row.station ? t('stationLabel', { name: row.station }) : t('noStation'))}${archived ? ' · ' + esc(t('archived')) : ''}</small></span></div></td><td data-label="${esc(t('job'))}">${row.job ? `<span class="job-tag" title="${esc(row.job)}">${esc(row.job)}</span>` : '—'}</td><td data-label="${esc(t('shiftPersonnel'))}" class="team-cell">${people}</td><td data-label="${esc(t('target'))}" class="number ${s?.target == null ? 'muted' : ''}">${number(s?.target)}</td><td data-label="${esc(t('actual'))}" class="number ${s?.actual == null ? 'muted' : ''}">${number(s?.actual)}</td><td data-label="${esc(t('gap'))}" class="number">${gapHtml(s?.target, s?.actual)}</td><td data-label="${esc(t('issue'))}" class="issue-cell">${s?.issue ? `<span class="issue-text">${esc(s.issue)}</span>` : '<span class="muted">—</span>'}</td><td data-label="${esc(t('status'))}"><span class="status-tag ${status}"><i></i>${esc(t(status === 'issue' ? 'hasIssue' : status))}</span></td></tr>`;
      })
      .join('') ||
    `<tr><td colspan="9" class="empty-cell"><strong>${esc(t('noResults'))}</strong><span>${esc(t('noResultsDesc'))}</span></td></tr>`;
  $('#table-summary').textContent =
    t('tableSummary', {
      start: rows.length ? start + 1 : 0,
      end: Math.min(start + state.pageSize, rows.length),
      total: rows.length,
    }) +
    ' · ' +
    t('gapFormula');
  $('#page-indicator').textContent = `${state.page} / ${pages}`;
  $('#previous-page').disabled = state.page === 1;
  $('#next-page').disabled = state.page >= pages;
}
function confirmText(title, description, yes, no) {
  $('#confirm-title').textContent = title;
  $('#confirm-description').textContent = description;
  $('#confirm-yes').textContent = yes;
  $('#confirm-no').textContent = no;
  $('#confirm-dialog').showModal();
  return new Promise((resolve) => (confirmResolve = resolve));
}
function confirmAction(
  title,
  description,
  yes = 'confirm',
  no = 'continueEditing',
  params = {},
) {
  return confirmText(t(title), t(description, params), t(yes), t(no));
}
function finishConfirm(value) {
  $('#confirm-dialog').close();
  confirmResolve?.(value);
  confirmResolve = null;
}
$('#confirm-yes').onclick = () => finishConfirm(true);
$('#confirm-no').onclick = () => finishConfirm(false);
$('#confirm-dialog').addEventListener('cancel', (e) => {
  e.preventDefault();
  finishConfirm(false);
});
function updateSettingsSaveState() {
  const conflict = !!state.draft && state.draft.version !== state.baseConfig?.version;
  const issueListValid = !state.draft || validateIssuePresets(issuePresets(state.draft));
  const policiesValid =
    !state.draft ||
    (validAlertConfig(state.draft.monitoring) &&
      [...document.querySelectorAll('[data-policy-field]')].every(
        (input) => input.validity.valid,
      ));
  const targetsValid = $$('[data-line-daily-target]').every((input) => input.validity.valid);
  const lineFieldsValid = $$('[data-mapping-line-filter]').every(
    (input) => input.validity.valid,
  );
  const status = settingsSaving
    ? 'saving'
    : settingsFailure
      ? settingsFailure
      : conflict
        ? 'settingsDraftConflict'
        : !lineFieldsValid
          ? 'errPendingLineStation'
          : !targetsValid
            ? 'errCount'
            : !issueListValid
              ? 'errIssuePresets'
              : !policiesValid
                ? 'errMonitoring'
                : localSettingsDraftSaved() && settingsDirty()
                  ? 'settingsDraftSaved'
                  : settingsDirty()
                    ? 'settingsUnsaved'
                    : 'settingsUpToDate';
  $('#settings-save-status').textContent = t(status);
  $('#settings-save-status').dataset.state = settingsSaving
    ? 'saving'
    : settingsFailure
      ? 'error'
      : settingsDirty() || conflict
        ? 'draft'
        : 'saved';
  const editor = $('[data-line-editor-state]');
  if (editor) {
    const text = lineConfigurationMessages[state.language] || lineConfigurationMessages.en;
    editor.dataset.draft = String(settingsDirty() || conflict);
    editor.textContent = settingsDirty() || conflict ? text.editorDraft : text.editorSaved;
  }
  const scheduleStatus = $('[data-schedule-save-state]');
  if (scheduleStatus) {
    scheduleStatus.textContent = t(status);
    scheduleStatus.dataset.unsaved = String(settingsDirty());
  }
  for (const button of $$('[data-save-settings]')) {
    button.disabled =
      settingsSaving ||
      issueUploads > 0 ||
      !issueListValid ||
      !policiesValid ||
      !targetsValid ||
      !lineFieldsValid;
    button.innerHTML = icon('check') + esc(t(settingsSaving ? 'saving' : 'saveSettings'));
  }
  for (const button of $$('[data-save-draft]')) button.disabled = settingsSaving;
  $('#reload-settings').disabled = settingsSaving;
  const note = $('#settings-draft-note');
  note.textContent = t(
    state.draft?.version !== state.config?.version
      ? 'settingsDraftConflict'
      : 'settingsDraftHint',
  );
}
function settingsInputFocused() {
  return !!document.activeElement?.matches(
    '#settings-body input, #settings-body textarea, #settings-body select',
  );
}
function settingsDirty() {
  return !!state.draft && JSON.stringify(state.draft) !== settingsSnapshot;
}
let localDraftSnapshot = '';
function localSettingsDraftSaved() {
  return !!state.draft && JSON.stringify(state.draft) === localDraftSnapshot;
}
function settingsNeedProtection() {
  return settingsDirty() && !localSettingsDraftSaved();
}
function settingsDraftKey() {
  return `bp-settings-draft:${state.user.id}:${state.user.site.id}`;
}
function settingsLineKey() {
  return `bp-settings-line:${state.user.id}:${state.user.site.id}`;
}
function selectConfigurationLine(name) {
  if (!state.draft?.lines.includes(name)) return;
  state.mappingLine = name;
  state.targetSourceLine = name;
  stored(settingsLineKey(), name);
}
function beginSettingsDraft() {
  settingsFailure = '';
  state.draft = structuredClone(state.config);
  settingsSnapshot = JSON.stringify(state.draft);
  localDraftSnapshot = '';
  try {
    const key = settingsDraftKey();
    let serialized = stored(key);
    if (!serialized && state.user.site.id === 1) {
      const oldKey = 'bp-settings-draft:' + state.user.username;
      serialized = stored(oldKey);
      if (serialized) {
        stored(key, serialized);
        if (stored(key) === serialized) stored(oldKey, null);
      }
    }
    const saved = JSON.parse(serialized);
    const draft = saved?.draft;
    // Check the browser-storage envelope before using it as a renderable draft.
    if (
      draft &&
      typeof saved.baseline === 'string' &&
      JSON.stringify(draft) !== saved.baseline &&
      Number.isInteger(draft.version) &&
      draft.version >= (state.config.staffingResetVersion || 0) &&
      ['lines', 'jobs', 'stations', 'rows', 'personnel'].every((key) =>
        Array.isArray(draft[key]),
      ) &&
      ['day', 'night'].every((key) => Array.isArray(draft.schedules?.[key])) &&
      Array.isArray(draft.monitoring?.groups) &&
      Array.isArray(draft.monitoring?.rules)
    ) {
      state.draft = draft;
      settingsSnapshot = saved.baseline;
      localDraftSnapshot = JSON.stringify(draft);
    }
  } catch {}
  // Filters and batch pairs are UI state, never fields in the shared configuration.
  state.mappingLine = stored(settingsLineKey());
  state.staffingLine = null;
  state.targetSourceLine = null;
  state.staffChoices = {};
  state.personJob = null;
  state.mappingBatch = [{ job: '', station: '' }];
}
async function setView(view, options = {}) {
  if ((!state.config && !isAdministration(view)) || !state.user || !pagePath(view))
    return false;
  if (administration?.isBusy() || switchingSite) return false;
  if (
    (view === 'sites' && state.user.systemRole !== 'system_admin') ||
    (view === 'users' && !canManageUsers()) ||
    (view === 'pricing' && !specialPages().length) ||
    (view === 'mesSync' && !canUse('production.read'))
  ) {
    toast(t('errForbidden'));
    return false;
  }
  if (view === 'settings' && !canManage()) {
    toast(t('errForbidden'));
    return false;
  }
  // Production details opens from an overview line only.
  if (view === 'details' && !state.line) view = 'overview';
  if (
    state.view === 'settings' &&
    view !== 'settings' &&
    settingsNeedProtection() &&
    !(await confirmAction('discardTitle', 'discardDesc', 'discard'))
  )
    return false;
  if (settingsSaving) return false;
  if (view !== 'overview') await leaveFullscreen();
  if (state.view === 'mesSync' && view !== 'mesSync') mesSyncPage.leave();
  if (state.view === 'overview' && view !== 'overview') resetOverviewMeasure();
  if (state.view === 'pricing' && view !== 'pricing') {
    pricingPageRevision++;
    $('#pricing-list').replaceChildren();
  }
  state.view = view;
  if (options.restoreScope) {
    readPageScope();
    $('#report-date').value = state.date;
    syncReportScopeButtons();
  }
  if (view === 'details') populateLineFilters();
  if (view === 'settings' && options.tab) state.settingsTab = options.tab;
  state.page = 1;
  state.status = 'all';
  $('#status-select').value = 'all';
  if (view === 'settings' && !state.draft) {
    beginSettingsDraft();
  } else if (view !== 'settings') {
    state.draft = null;
  }
  if (options.history !== false) syncPageAddress();
  updateHeadings();
  if (isAdministration(view)) await administration.render(view);
  else if (view === 'mesSync') {
    $('#mes-sync-date').value = syncScope.date || today();
    render();
    await mesSyncPage.enter(state.language, syncScope);
  } else if (view === 'settings') renderSettings();
  else if (view === 'pricing') await loadPriceSettings();
  else if (
    view !== 'help' &&
    (state.loadedScope !== `${state.date}|${reportScope()}` ||
      (hasWholeDayScope() && !state.dailyReport))
  )
    await loadRecords();
  else render();
  return true;
}
// Settings drafts stay local until Save; the server validates and atomically stores the whole configuration.
function showSettingsError(error) {
  showError('#settings-error', error);
  $('#settings-error').scrollIntoView({ block: 'nearest' });
}

/** All routes use the same dependency check, including shortcuts outside Settings. */
function settingsStepName(key) {
  return t(setupTitleKeys[key] || key);
}
function setupBlockedReason(access) {
  return t('setupBlockedReason', {
    steps: access.missing
      .map((key) => `${setupSteps.indexOf(key) + 1}. ${settingsStepName(key)}`)
      .join(', '),
  });
}
function openSettingsStep(key) {
  if (key === 'targets') key = 'workforce';
  if (!state.draft || settingsSaving || !setupSteps.includes(key)) return;
  const access = setupAccess(state.draft)[key];
  if (!access.enabled) return toast(setupBlockedReason(access));
  state.settingsTab = key;
  syncPageAddress();
  renderSettings();
}
const setupStepMarkup = new WeakMap();
function renderSetupProgress() {
  if (!state.draft) return;
  const ready = setupReadiness(state.draft);
  const access = setupAccess(state.draft);
  const current = setupSteps.indexOf(state.settingsTab);
  const completed = setupSteps.filter((key) => ready[key]).length;
  $('#setup-progress').innerHTML =
    `<div><strong>${esc(t('setupSequence'))}</strong><span>${esc(t('setupCompletion', { count: completed, total: setupSteps.length }))}</span></div>
    <p>${esc(t('setupSequenceHint'))}</p>`;
  for (const [index, key] of setupSteps.entries()) {
    const button = $(`[data-settings-tab="${key}"]`);
    const status = t(ready[key] ? 'stepReady' : 'stepPending');
    button.disabled = settingsSaving || !access[key].enabled;
    button.setAttribute('aria-disabled', String(button.disabled));
    button.title = access[key].enabled ? status : setupBlockedReason(access[key]);
    const markup = `<span class="step-number">${index + 1}</span><span>${esc(settingsStepName(key))}</span>
      <span class="step-state ${ready[key] ? 'is-ready' : ''}" aria-hidden="true">${ready[key] ? '&#10003;' : '&#183;'}</span>`;
    // A blur event can run between pointer down/up on a navigation label.
    // Keep identical children so the first click still reaches its anchor.
    if (setupStepMarkup.get(button) !== markup) {
      button.innerHTML = markup;
      setupStepMarkup.set(button, markup);
    }
    button.setAttribute(
      'aria-label',
      t('stepLabel', { step: index + 1, name: settingsStepName(key), status }) +
        (access[key].enabled ? '' : ` · ${setupBlockedReason(access[key])}`),
    );
  }
  const next = setupSteps[current + 1];
  const nextButton = $('#setup-next');
  nextButton.hidden = !next;
  nextButton.dataset.nextStep = next || '';
  nextButton.disabled = settingsSaving || (!!next && !access[next].enabled);
  nextButton.textContent = next ? t('nextSetupStep', { name: settingsStepName(next) }) : '';
  const reason = next
    ? access[next].enabled
      ? t('setupNextReady')
      : setupBlockedReason(access[next])
    : t('setupLastStep');
  nextButton.title = reason;
  $('#setup-next-reason').textContent = reason;
}
$('#setup-next').onclick = () => {
  openSettingsStep($('#setup-next').dataset.nextStep);
  window.scrollTo({ top: 0, behavior: 'smooth' });
};

/** Pending checkbox choices are local UI state. Only Add selected changes the
 * settings draft; clearing ticks never removes already assigned colleagues. */
function updateStaffSelection(field) {
  const checkboxes = [...field.querySelectorAll('[data-staff-person]')];
  const people = checkboxes.filter((input) => input.checked).map((input) => input.value);
  const key = JSON.stringify([field.dataset.staffUnit, field.dataset.staffRole]);
  state.staffChoices[key] = { job: field.querySelector('[data-staff-job]').value, people };
  field.querySelector('[data-staff-selection-count]').textContent = t('selectedPeopleCount', {
    count: people.length,
  });
  field.querySelector('[data-staff-add-label]').textContent = t('addStaffSelected', {
    count: people.length,
  });
  field.querySelector('[data-action="add-staff-person"]').disabled = !people.length;
  field.querySelector('[data-action="staff-select-all"]').disabled =
    people.length === checkboxes.length;
  field.querySelector('[data-action="staff-clear-selection"]').disabled = !people.length;
}

async function loadPriceSettings() {
  const revision = ++pricingPageRevision;
  const list = $('#pricing-list');
  const status = $('#pricing-status');
  list.replaceChildren();
  $('#pricing-error').hidden = true;
  status.dataset.i18n = 'accessLoading';
  status.textContent = t('accessLoading');
  status.hidden = false;
  const version = state.user?.siteVersion;
  if (!canUse('pricing.manage')) return;
  try {
    const data = await api('/api/settings/model-prices');
    if (
      revision !== pricingPageRevision ||
      state.view !== 'pricing' ||
      !canUse('pricing.manage') ||
      state.user.siteVersion !== version
    )
      return;
    renderPricing(data);
  } catch (error) {
    if (revision !== pricingPageRevision || state.view !== 'pricing') return;
    showError('#pricing-error', error);
    status.removeAttribute('data-i18n');
    status.textContent = '';
  }
}
// Job menus are top-layer popovers: place each under its trigger when it opens.
document.addEventListener(
  'beforetoggle',
  (event) => {
    const menu = event.target;
    if (!menu.matches?.('[data-line-job-menu]') || event.newState !== 'open') return;
    const rect = menu.parentElement.querySelector('.line-job-trigger').getBoundingClientRect();
    const width = Math.max(rect.width, 180);
    menu.style.minWidth = `${width}px`;
    menu.style.left = `${Math.max(8, Math.min(rect.left, innerWidth - width - 8))}px`;
    const below = innerHeight - rect.bottom;
    menu.style.top =
      below >= 200 || below >= rect.top
        ? `${rect.bottom + 4}px`
        : `${Math.max(8, rect.top - Math.min(menu.childElementCount * 36 + 12, 260) - 4)}px`;
  },
  true,
);
const pricingSelects = initializeSearchSelects($('#pricing-add'));
const usdText = (cents) => (cents === null ? '' : (cents / 100).toFixed(2));
const usdValue = (field) => (field.value === '' ? null : Number(field.value).toFixed(2));
let pricingRows = [];
/** One add row (model picker with free input + amount); below, only the amounts added. */
function renderPricing({ prices, models = [] }) {
  pricingRows = prices;
  pricingSelects.close();
  const add = $('#pricing-add');
  add.elements.usd.value = '';
  $('#pricing-model-field').innerHTML = searchSelectMarkup({
    id: 'pricing-model',
    attributes: 'pricing-model',
    value: '',
    options: models,
    label: t('modelPriceModel'),
    empty: t('modelPriceNoModels'),
    noMatches: t('modelPriceCustom'),
    esc,
    required: true,
  });
  $('#pricing-list').innerHTML = listOrder(prices)
    .map(
      ({ model, cents }) =>
        `<tr data-price-model="${esc(model)}"><td>${esc(model)}</td><td><input type="number" inputmode="decimal" min="0" max="999999999.99" step="0.01" required data-price-edit aria-label="${esc(model + ' ' + t('modelPriceUsd'))}" value="${usdText(cents)}"></td><td><button type="button" class="icon-button" data-price-delete aria-label="${esc(t('modelPriceDelete') + ' ' + model)}" title="${esc(t('modelPriceDelete'))}">${icon('trash')}</button></td></tr>`,
    )
    .join('');
  $('.amount-table').hidden = !prices.length;
  const status = $('#pricing-status');
  status.dataset.i18n = 'priceEmpty';
  status.textContent = t('priceEmpty');
  status.hidden = prices.length > 0;
}
async function savePrice(owner, model, usd) {
  if (!canUse('pricing.manage') || owner.inert) return false;
  owner.inert = true;
  $('#pricing-error').hidden = true;
  try {
    const data = await api('/api/settings/model-prices', {
      method: 'PUT',
      body: JSON.stringify({ model, usd }),
    });
    if (state.view === 'pricing') renderPricing(data);
    toast(t('accessSaved'));
    return true;
  } catch (error) {
    showError('#pricing-error', error);
    return false;
  } finally {
    owner.inert = false;
  }
}
$('#pricing-add').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const model = form.querySelector('[data-pricing-model]').value.trim();
  if (!model || form.elements.usd.value === '') return form.reportValidity();
  if (
    pricingRows.some((row) => row.model === model) &&
    !(await confirmAction(
      'modelPriceOverwriteTitle',
      'modelPriceOverwrite',
      'confirm',
      'cancel',
      {
        model,
      },
    ))
  )
    return;
  await savePrice(form, model, usdValue(form.elements.usd));
});
$('#pricing-list').addEventListener('change', (event) => {
  const input = event.target.closest('[data-price-edit]');
  if (!input || !input.reportValidity() || input.value === '') return;
  const row = input.closest('[data-price-model]');
  void savePrice(row, row.dataset.priceModel, usdValue(input));
});
$('#pricing-list').addEventListener('click', async (event) => {
  const row = event.target.closest('[data-price-delete]')?.closest('[data-price-model]');
  if (!row) return;
  const model = row.dataset.priceModel;
  if (
    !(await confirmAction('modelPriceDelete', 'modelPriceDeleteConfirm', 'remove', 'cancel', {
      model,
    }))
  )
    return;
  void savePrice(row, model, null);
});
$('#open-price-settings').onclick = (event) => {
  if (followPageLink(event)) void setView('pricing');
};

function renderSettings() {
  if (!state.draft || !canManage()) return;
  searchSelects.close();
  const access = setupAccess(state.draft);
  if (!access[state.settingsTab]?.enabled) {
    const missing = access[state.settingsTab]?.missing || ['structure'];
    state.settingsTab = missing[0];
    syncPageAddress(true);
  }
  if (!state.draft.lines.includes(state.mappingLine)) {
    if (state.mappingLine) toast(t('settingsLineUnavailable'));
    state.mappingLine = state.draft.lines[0] || '';
    stored(settingsLineKey(), state.mappingLine);
  }
  updateSettingsNavigation();
  renderSetupProgress();
  $$('[data-settings-tab]').forEach((button) => {
    const selected = button.dataset.settingsTab === state.settingsTab;
    button.classList.toggle('selected', selected);
    button.setAttribute('aria-selected', String(selected));
    button.setAttribute('aria-controls', 'settings-body');
    button.tabIndex = selected && !button.disabled ? 0 : -1;
  });
  const context = { draft: state.draft, t, esc, icon, language: state.language };
  const markup = {
    structure: () => structureMarkup() + issueSettingsMarkup(context) + scheduleMarkup(),
    personnel: () => workforceSettingsMarkup({ ...context, selectedJob: state.personJob }),
    staffing: () =>
      lineStaffingMarkup({
        ...context,
        selectedLine: state.staffingLine,
        choices: state.staffChoices,
      }),
    workforce: () =>
      lineConfigurationMarkup({
        ...context,
        selectedLine: state.mappingLine,
        draftDirty: settingsDirty(),
      }),
    groups: () => groupSettings(context),
    alerts: () => alertSettings(context),
    appearance: () => appearanceMarkup(),
  };
  $('#settings-body').innerHTML = markup[state.settingsTab]();
  $('#settings-body').setAttribute('aria-label', settingsStepName(state.settingsTab));
  syncSchedulePicker();
  updateSettingsSaveState();
}
function validateLineField(input) {
  const text = lineConfigurationMessages[state.language] || lineConfigurationMessages.en;
  const message = state.draft.lines.includes(input.value) ? '' : text.invalidChoice;
  input.setCustomValidity(message);
  return !message;
}
function syncSchedulePicker() {
  updateLinePicker($('#schedule-line-picker'), state.draft, state.scheduleApplyLines, {
    t,
    language: state.language,
  });
}
function structureMarkup() {
  const draft = state.draft;
  const context = { language: state.language, esc, icon };
  return `<div class="settings-section-heading"><div><h2>${esc(t('catalogsTitle'))}</h2><p>${esc(t('catalogsDesc'))}</p></div></div>
    <div class="catalog-grid">${['lines', 'jobs']
      .map(
        (name) => `<section class="panel catalog-card">
      <div class="panel-heading"><h3>${esc(t(name))}</h3><span class="count-badge">${draft[name].length}</span></div><div class="list-sort-controls">${['asc', 'desc'].map((direction) => `<button type="button" class="button" data-action="sort-catalog" data-catalog="${name}" data-direction="${direction}">${esc(t(direction === 'asc' ? 'sortNameAscending' : 'sortNameDescending'))}</button>`).join('')}</div><p class="form-hint">${esc(t('catalogOrderHint'))}</p>
      <div class="catalog-items">${draft[name]
        .map((value, index) => ({ value, index }))
        .map(
          ({
            value,
            index,
          }) => `<div class="catalog-item" data-catalog-order="${name}" data-catalog-value="${esc(value)}">
        <button type="button" draggable="true" data-catalog-drag="${name}" data-catalog-value="${esc(value)}" aria-label="${esc(t('catalogDrag') + ' ' + value)}">⠿</button>
        <input maxlength="60" data-catalog-name="${name}" data-index="${index}" value="${esc(value)}" aria-label="${esc(t('rename'))} ${esc(value)}">
        <button class="icon-button" data-action="remove-catalog" data-catalog="${name}" data-index="${index}" aria-label="${esc(t('remove'))} ${esc(value)}">${icon('close')}</button>
      </div>`,
        )
        .join('')}</div>
      <div class="catalog-add">
        <input id="new-${name}" maxlength="60" placeholder="${esc(t('addName'))}" aria-label="${esc(t('add'))} ${esc(t(name))}">
        <button class="button" data-action="add-catalog" data-catalog="${name}">${icon('plus')}${esc(t('add'))}</button>
      </div>
    </section>`,
      )
      .join(
        '',
      )}${stationListMarkup(draft, { ...context, order: state.apiStationOrder })}${['output', 'detail'].map((kind) => sourceKeywordsMarkup(draft, kind, context)).join('')}</div>`;
}
// Editing an inherited line creates its own copy on first change; selecting a
// line alone never mutates the shared template or another line's draft.
function scheduleDraft(edit = false) {
  if (!state.draft.lines.includes(state.scheduleLine)) state.scheduleLine = '';
  if (!scheduleTemplate(state.draft, state.scheduleTemplateId))
    state.scheduleTemplateId = 'default';
  if (!state.scheduleLine)
    return edit
      ? editScheduleTemplate(state.draft, state.scheduleTemplateId)
      : scheduleTemplate(state.draft, state.scheduleTemplateId).schedules;
  const overrides =
    state.draft.lineSchedules ||
    (edit ? (state.draft.lineSchedules = Object.create(null)) : {});
  if (edit && !Object.hasOwn(overrides, state.scheduleLine))
    Object.defineProperty(overrides, state.scheduleLine, {
      value: structuredClone(state.draft.schedules),
      enumerable: true,
      writable: true,
      configurable: true,
    });
  return Object.hasOwn(overrides, state.scheduleLine)
    ? overrides[state.scheduleLine]
    : state.draft.schedules;
}

// Schedules are part of the master-data step; existing time IDs are sent unchanged.
function scheduleMarkup() {
  const schedules = scheduleDraft();
  state.scheduleApplyLines = state.scheduleApplyLines.filter((line) =>
    state.draft.lines.includes(line),
  );
  const custom = Object.hasOwn(state.draft.lineSchedules || {}, state.scheduleLine);
  return `<section id="structure-schedule" class="schedule-settings"><div class="settings-section-heading"><div><h2>${esc(t('scheduleTitle'))}</h2><p>${esc(t('scheduleDesc'))}</p></div></div>
    <section class="panel schedule-template-tools">
      <label>${esc(t('savedScheduleTemplates'))}<select id="schedule-template-select">
        <option value="default">${esc(t('scheduleTemplate'))}</option>
        ${listOrder(state.draft.scheduleTemplates || [])
          .map(
            (template) =>
              `<option value="${esc(template.id)}" ${template.id === state.scheduleTemplateId ? 'selected' : ''}>${esc(template.name)}</option>`,
          )
          .join('')}
      </select></label>
      <label>${esc(t('templateName'))}<input id="schedule-template-name" maxlength="60" value="${state.scheduleTemplateId === 'default' ? '' : esc(scheduleTemplate(state.draft, state.scheduleTemplateId)?.name || '')}" placeholder="${esc(t('templateName'))}"></label>
      <button class="button" data-action="add-schedule-template">${esc(t('newScheduleTemplate'))}</button>
      <button class="button" data-action="rename-schedule-template" ${state.scheduleTemplateId === 'default' ? 'disabled' : ''}>${esc(t('rename'))}</button>
      <button class="button" data-action="delete-schedule-template" ${state.scheduleTemplateId === 'default' ? 'disabled' : ''}>${esc(t('remove'))}</button>
    </section>
    <section class="panel schedule-scope">
      <label>${esc(t('scheduleScope'))}<select id="schedule-line-select">
        <option value="">${esc(t('editSelectedTemplate'))}</option>
        ${listOrder(state.draft.lines)
          .map(
            (line) =>
              `<option value="${esc(line)}" ${state.scheduleLine === line ? 'selected' : ''}>${esc(line)}</option>`,
          )
          .join('')}
      </select></label>
      <span class="muted">${esc(t(state.scheduleLine ? (custom ? 'scheduleCustom' : 'scheduleInherited') : 'scheduleTemplateHint'))}</span>
      ${state.scheduleLine ? `<div><button class="button" data-action="copy-schedule-template">${esc(t('copyScheduleTemplate'))}</button><button class="button" data-action="inherit-schedule" ${custom ? '' : 'disabled'}>${esc(t('inheritSchedule'))}</button></div>` : ''}
    </section>
    ${schedulePreview(state.draft, schedules, state.scheduleLine, { t, esc, previewKey: state.schedulePreviewKey })}
    <div class="schedule-legend"><span class="schedule-legend-production">${esc(t('production'))}</span><span class="schedule-legend-break">${esc(t('break'))}</span></div>
    <div class="schedule-grid">${['day', 'night']
      .map(
        (shift) => `<section class="panel schedule-card">
      <div class="panel-heading"><h3>${icon(shift === 'day' ? 'sun' : 'moon')}${esc(t(shift))}</h3><span class="count-badge">${schedules[shift].length}</span></div>
      <div class="schedule-items">${schedules[shift]
        .map(
          (
            slot,
            index,
          ) => `<div class="schedule-item ${slot.kind === 'break' ? 'is-break' : 'is-production'}">
        <div class="schedule-item-top">
          <select data-time-field="kind" data-shift-key="${shift}" data-index="${index}" aria-label="${esc(t('type'))}">
            <option value="production" ${slot.kind === 'production' ? 'selected' : ''}>${esc(t('production'))}</option>
            <option value="break" ${slot.kind === 'break' ? 'selected' : ''}>${esc(t('break'))}</option>
          </select>
          <select data-move-shift="${shift}" data-index="${index}" aria-label="${esc(t('shift'))}">
            <option value="day" ${shift === 'day' ? 'selected' : ''}>${esc(t('day'))}</option>
            <option value="night" ${shift === 'night' ? 'selected' : ''}>${esc(t('night'))}</option>
          </select>
          <span class="schedule-duration">${esc(t('minutes', { count: duration(slot) }))}${overnight(slot) ? ' · ' + esc(t('overnight')) : ''}</span>
          <div class="schedule-actions">
            <button class="icon-button" data-action="slot-up" data-shift-key="${shift}" data-index="${index}" ${index === 0 ? 'disabled' : ''} aria-label="${esc(t('moveUp'))}">${icon('up')}</button>
            <button class="icon-button" data-action="slot-down" data-shift-key="${shift}" data-index="${index}" ${index === schedules[shift].length - 1 ? 'disabled' : ''} aria-label="${esc(t('moveDown'))}">${icon('down')}</button>
            <button class="icon-button" data-action="remove-slot" data-shift-key="${shift}" data-index="${index}" aria-label="${esc(t('remove'))} ${esc(label(slot))}">${icon('trash')}</button>
          </div>
        </div>
        <div class="schedule-time-fields">
          <label>${esc(t('start'))}<input type="time" value="${esc(slot.start)}" data-time-field="start" data-shift-key="${shift}" data-index="${index}" required></label>
          <span>→</span>
          <label>${esc(t('end'))}<input type="time" value="${esc(slot.end)}" data-time-field="end" data-shift-key="${shift}" data-index="${index}" required></label>
        </div>
        ${slot.kind === 'break' ? `<label class="break-target-option"><input type="checkbox" data-time-field="includeTarget" data-shift-key="${shift}" data-index="${index}" ${slot.includeTarget === true ? 'checked' : ''}><span>${esc(t('breakIncludeTarget'))}</span></label><p class="break-target-hint">${esc(t('breakIncludeTargetHelp'))}</p>` : ''}
      </div>`,
        )
        .join('')}</div>
      <div class="schedule-add">
        <button class="button" data-action="add-slot" data-shift-key="${shift}" data-kind="production">${icon('plus')}${esc(t('addSlot'))}</button>
        <button class="button" data-action="add-slot" data-shift-key="${shift}" data-kind="break">${icon('plus')}${esc(t('addBreak'))}</button>
      </div>
    </section>`,
      )
      .join('')}</div>
    ${
      !state.scheduleLine
        ? `<fieldset class="panel schedule-apply"><legend>${esc(t('applyTemplateLines'))}</legend>
      ${linePickerMarkup(state.draft, state.scheduleApplyLines, { t, esc, language: state.language })}
      <div class="schedule-apply-actions"><button class="button" data-action="apply-schedule-template" ${state.scheduleApplyLines.length ? '' : 'disabled'}>${esc(t('applySelectedTemplate', { count: state.scheduleApplyLines.length }))}</button></div>
      <p class="form-hint">${esc(t('templateApplyHint'))}</p>
      <div class="schedule-save-actions"><button class="button primary" data-save-settings data-action="save-schedule-settings">${esc(t('saveSettings'))}</button><span class="schedule-save-state" data-schedule-save-state role="status"></span></div>
    </fieldset>`
        : ''
    }
    <div class="calculation-note">${icon('info')}<span>${esc(t('scheduleProtect'))}</span></div></section>`;
}
function appearanceMarkup() {
  return `<div class="settings-section-heading"><div><h2>${esc(t('appearanceTitle'))}</h2><p>${esc(t('appearanceDesc'))}</p></div></div><section class="panel appearance-card"><h3>${esc(t('defaultTheme'))}</h3><div class="theme-options">${listOrder(
    themes,
  )
    .map(
      (theme) =>
        `<button class="theme-option ${state.draft.theme === theme ? 'selected' : ''}" data-action="default-theme" data-theme-name="${theme}" aria-pressed="${state.draft.theme === theme}"><span class="swatch swatch-${theme}">${state.draft.theme === theme ? icon('check') : ''}</span><strong>${esc(t(theme))}</strong></button>`,
    )
    .join(
      '',
    )}</div><div class="appearance-fields"><label>${esc(t('defaultLanguage'))}<select id="default-language"><option value="zh" ${state.draft.language === 'zh' ? 'selected' : ''}>Chinese</option><option value="en" ${state.draft.language === 'en' ? 'selected' : ''}>English</option><option value="th" ${state.draft.language === 'th' ? 'selected' : ''}>Thai</option></select></label><div><span>${esc(t('browserPrefs'))}</span><button class="button" data-action="use-defaults">${icon('refresh')}${esc(t('useDefaults'))}</button></div></div><div class="theme-preview" data-theme="${state.draft.theme}"><span class="preview-icon">BP</span><div><strong>BP PULSE · ${esc(t('preview'))}</strong><p>${esc(t('previewDesc'))}</p></div><span class="preview-check">${icon('check')}</span></div></section>`;
}
function renameCatalog(catalog, index, value) {
  const old = state.draft[catalog][index],
    name = value.trim();
  if (
    !name ||
    state.draft[catalog].some(
      (s, i) => i !== index && s.toLocaleLowerCase() === name.toLocaleLowerCase(),
    )
  ) {
    toast(t('errDuplicate'));
    return false;
  }
  if (!renameCatalogItem(state.draft, catalog, old, name)) return false;
  const field = { lines: 'line', models: 'model', jobs: 'job' }[catalog];
  for (const pair of state.mappingBatch) if (pair[field] === old) pair[field] = name;
  if (catalog === 'jobs' && state.personJob === old) state.personJob = name;
  if (['jobs', 'lines', 'models'].includes(catalog)) {
    // Filter choices are UI state, but must follow the same catalog rename as
    // directory people and units. Retain pending IDs rather than losing ticks.
    state.staffChoices = Object.fromEntries(
      Object.entries(state.staffChoices).map(([key, choice]) => {
        const [unitKey, role] = JSON.parse(key);
        const [line, model] = JSON.parse(unitKey);
        const unit = {
          line: catalog === 'lines' && line === old ? name : line,
          model: catalog === 'models' && model === old ? name : model,
        };
        return [
          JSON.stringify([
            model === undefined ? JSON.stringify([unit.line]) : productionKey(unit),
            role,
          ]),
          { ...choice, job: catalog === 'jobs' && choice.job === old ? name : choice.job },
        ];
      }),
    );
  }
  if (state.schedulePreviewKey && ['lines', 'models'].includes(catalog)) {
    const [line, model] = JSON.parse(state.schedulePreviewKey);
    state.schedulePreviewKey = productionKey({
      line: catalog === 'lines' && line === old ? name : line,
      model: catalog === 'models' && model === old ? name : model,
    });
  }
  if (catalog === 'lines') {
    state.scheduleApplyLines = state.scheduleApplyLines.map((line) =>
      line === old ? name : line,
    );
    if (state.scheduleLine === old) state.scheduleLine = name;
    if (state.mappingLine === old) state.mappingLine = name;
    if (state.targetSourceLine === old) state.targetSourceLine = name;
    if (state.staffingLine === old) state.staffingLine = name;
  }
  return true;
}

$('#settings-body').addEventListener('input', (event) => {
  if (event.target.matches('[data-line-picker-search]')) {
    syncSchedulePicker();
    return;
  }
  if (settingsSaving || !canManage() || !state.draft) return;
  // Capture text/target edits immediately so leaving or saving while focused is safe.
  const data = event.target.dataset;
  if (data.mappingLineFilter !== undefined) {
    validateLineField(event.target);
    updateSettingsSaveState();
    return;
  }
  if (data.issueLabel !== undefined) {
    state.draft.issuePresets = structuredClone(issuePresets(state.draft));
    const item = state.draft.issuePresets[Number(data.issueIndex)];
    item.label = event.target.value;
    item.labels = { en: item.label };
    updateSettingsSaveState();
    return;
  }
  if (data.lineDailyTarget !== undefined && state.draft.lines.includes(data.lineDailyTarget)) {
    state.draft.lineTargetOverrides ||= {};
    Object.defineProperty(state.draft.lineTargetOverrides, data.lineDailyTarget, {
      value: event.target.value.trim() === '' ? null : Number(event.target.value),
      enumerable: true,
      writable: true,
      configurable: true,
    });
    const preview = $('[data-line-target-preview]');
    if (preview)
      preview.innerHTML = lineTargetPreview(
        state.draft,
        data.lineDailyTarget,
        state.language,
        esc,
      );
    updateSettingsSaveState();
    return;
  }
  if (data.personField === 'name' || data.lineTarget !== undefined) {
    handleWorkforceChange(state.draft, event.target);
    updateSettingsSaveState();
    renderSetupProgress();
  }
});
$('#settings-body').addEventListener('change', async (e) => {
  if (settingsSaving || !canManage() || !state.draft) return;
  const el = e.target,
    d = el.dataset;
  if (d.lineDailyTarget !== undefined) {
    updateSettingsSaveState();
    return;
  }
  if (d.lineOutputIds !== undefined) {
    // Output stations add up; none checked leaves the line unconfigured.
    const ids = [
      ...el
        .closest('[data-line-output-menu]')
        .querySelectorAll('[data-line-output-ids]:checked'),
    ].map((input) => input.value);
    if (setLineOutputStations(state.draft, state.mappingLine, ids)) {
      const template = document.createElement('template');
      template.innerHTML = lineConfigurationMarkup({
        draft: state.draft,
        esc,
        language: state.language,
        selectedLine: state.mappingLine,
        draftDirty: true,
      });
      // Update the summary, source state and station badges; keep the menu open.
      for (const selector of ['[data-line-output-summary]', '[data-line-output-state]'])
        $(selector).textContent = template.content.querySelector(selector)?.textContent || '';
      $('.line-group-section').replaceWith(
        template.content.querySelector('.line-group-section'),
      );
      updateSettingsSaveState();
    }
    return;
  }
  if (d.issueUpload !== undefined && state.draft && canManage() && !settingsSaving) {
    if (!el.files.length) return;
    const row = el.closest('[data-issue-preset-index]');
    const draft = state.draft,
      site = workspaceIdentity,
      id = row.dataset.issueId;
    const message = row.querySelector('[data-issue-image-message]');
    el.disabled = true;
    issueUploads++;
    updateSettingsSaveState();
    try {
      const image = await prepareIssueImage(el.files[0]);
      if (state.draft !== draft || workspaceIdentity !== site) return;
      draft.issuePresets = structuredClone(issuePresets(draft));
      const item = draft.issuePresets.find((item) => item.id === id);
      if (!item) return;
      item.image = image;
      row.querySelector('[data-issue-preview]').innerHTML = issueIconMarkup(item, esc, icon);
      message.textContent = '';
      updateSettingsSaveState();
    } catch {
      message.textContent = t('errIssueImage');
    } finally {
      el.disabled = false;
      el.value = '';
      issueUploads--;
      updateSettingsSaveState();
    }
    return;
  }
  if (d.staffingLineFilter !== undefined) {
    state.staffingLine = el.value;
    renderSettings();
    $('[data-staffing-line-filter]').focus();
    return;
  }
  if (d.staffJob !== undefined || d.staffPerson !== undefined) {
    const field = el.closest('[data-staff-unit]');
    const job = field.querySelector('[data-staff-job]').value;
    if (d.staffJob !== undefined) {
      const [line, model] = JSON.parse(field.dataset.staffUnit);
      field.querySelector('.staff-person-picker').innerHTML = staffPickerMarkup({
        draft: state.draft,
        unit: model === undefined ? { line } : { line, model },
        field: field.dataset.staffRole,
        job,
        esc,
        language: state.language,
      });
      field.querySelector('[data-staff-add-hint]').textContent = t(
        job &&
          !field.querySelector('[data-staff-person]') &&
          !field.querySelector('[data-action="staff-manage-people"]')
          ? 'noMorePeople'
          : 'staffAddHint',
      );
    }
    updateStaffSelection(field);
    return;
  }
  if (d.mappingLineFilter !== undefined) {
    if (!validateLineField(el)) return;
    selectConfigurationLine(el.value);
    renderSettings();
    $('[data-mapping-line-filter]').focus();
    return;
  }
  if (d.personJobFilter !== undefined) {
    state.personJob = el.value;
    renderSettings();
    $('#person-job-filter').focus();
    return;
  }
  if (d.batchField !== undefined) {
    state.mappingBatch[Number(d.batchIndex)][d.batchField] = el.value;
    renderSettings();
    $(`[data-batch-field="${d.batchField}"]`)?.focus();
    return;
  }
  if (handleWorkforceChange(state.draft, el)) {
    if (d.mesTargetSource !== undefined) renderSettings();
    if (d.personField === 'job') {
      const person = state.draft.personnel[Number(d.personIndex)];
      // Follow an explicit move so a filtered directory cannot make the edited
      // person appear lost. Name/active changes keep their existing DOM focus.
      if (state.personJob !== '') state.personJob = person.job;
      renderSettings();
      $(`[data-person-field="job"][data-person-index="${Number(d.personIndex)}"]`)?.focus();
      toast(t('personJobChanged', { name: person.name, job: person.job }));
    }
    renderSetupProgress();
    updateSettingsSaveState();
    $('#settings-error').hidden = true;
    return;
  }
  if (d.personField === 'job' || d.personField === 'active') {
    renderSettings();
    showSettingsError({ code: 'errPersonnel' });
    return;
  }
  if (d.groupName !== undefined) {
    state.draft.monitoring.groups[Number(d.groupName)].name = el.value;
  } else if (d.groupMember !== undefined) {
    const group = state.draft.monitoring.groups[Number(d.groupMember)];
    group.lines = el.checked
      ? [...new Set([...group.lines, el.value])]
      : group.lines.filter((l) => l !== el.value);
    const count = $('[data-group-count="' + d.groupMember + '"]');
    if (count) count.textContent = t('selectedLineCount', { count: group.lines.length });
  } else if (d.outputSource) {
    state.draft.monitoring.outputSources[d.outputSource] =
      el.value === 'all' || el.value.startsWith('new-') ? el.value : Number(el.value);
  } else if (d.unitOutputSource) {
    state.draft.monitoring.unitOutputSources ||= {};
    state.draft.monitoring.unitOutputSources[d.unitOutputSource] =
      el.value === 'all' || el.value.startsWith('new-') ? el.value : Number(el.value);
  } else if (el.id === 'refresh-seconds') {
    state.draft.monitoring.refreshSeconds = Number(el.value);
  } else if (d.policy) {
    state.draft.monitoring.unified = alertConfig(state.draft.monitoring);
    state.draft.monitoring.unified[d.policy][d.policyField] =
      d.policyField === 'enabled' ? el.checked : Number(el.value);
    const reporting = state.draft.monitoring.unified.reporting;
    const timeline = $('[data-reporting-timeline]');
    if (timeline)
      timeline.textContent = t('reportingTimeline', {
        grace: reporting.graceMinutes,
        red: reporting.redAfterMinutes,
      });
  } else if (d.alertField) {
    state.draft.monitoring.rules[Number(d.index)][d.alertField] = ['enabled', 'blink'].includes(
      d.alertField,
    )
      ? el.checked
      : d.alertField === 'threshold'
        ? Number(el.value)
        : el.value;
  } else if (d.catalogName) {
    renameCatalog(d.catalogName, Number(d.index), el.value);
    renderSettings();
  } else if (d.rowField || d.rowActive !== undefined || d.rowOutput !== undefined) {
    const index = Number(d.rowOutput ?? d.rowActive ?? d.index);
    const patch = d.rowField
      ? { [d.rowField]: el.value || null }
      : d.rowOutput !== undefined
        ? { hasOutput: el.checked }
        : { active: el.checked };
    const result = updateMapping(state.draft, index, patch);
    renderSettings();
    if (!result.ok) return showSettingsError({ code: result.code });
  } else if (el.id === 'schedule-template-select') {
    state.scheduleTemplateId = el.value;
    state.scheduleLine = '';
    renderSettings();
    return;
  } else if (d.scheduleApplyGroup !== undefined) {
    const group = linePickerGroups(state.draft).find(
      (group) => group.id === d.scheduleApplyGroup,
    );
    if (group)
      state.scheduleApplyLines = el.checked
        ? [...new Set([...state.scheduleApplyLines, ...group.lines])]
        : state.scheduleApplyLines.filter((line) => !group.lines.includes(line));
    syncSchedulePicker();
    return;
  } else if (d.scheduleApplyLine !== undefined) {
    state.scheduleApplyLines = el.checked
      ? [...new Set([...state.scheduleApplyLines, d.scheduleApplyLine])]
      : state.scheduleApplyLines.filter((line) => line !== d.scheduleApplyLine);
    syncSchedulePicker();
    return;
  } else if (el.id === 'schedule-line-select') {
    state.scheduleLine = el.value;
    renderSettings();
    return;
  } else if (d.schedulePreviewUnit !== undefined) {
    state.schedulePreviewKey = el.value;
    renderSettings();
    return;
  } else if (d.timeField) {
    const slot = scheduleDraft(true)[d.shiftKey][Number(d.index)];
    slot[d.timeField] = d.timeField === 'includeTarget' ? el.checked : el.value;
    if (d.timeField === 'kind') delete slot.includeTarget;
    renderSettings();
  } else if (d.moveShift) {
    const schedules = scheduleDraft(true);
    const [slot] = schedules[d.moveShift].splice(Number(d.index), 1);
    schedules[el.value].push(slot);
    renderSettings();
  } else if (el.id === 'default-language') state.draft.language = el.value;
  updateSettingsSaveState();
  renderSetupProgress();
  $('#settings-error').hidden = true;
});
$('#settings-body').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.id.startsWith('new-keyword-')) {
    e.preventDefault();
    $(`[data-action="add-source-keyword"][data-kind="${e.target.id.slice(12)}"]`).click();
  } else if (e.key === 'Enter' && e.target.id.startsWith('new-')) {
    e.preventDefault();
    $(`[data-action="add-catalog"][data-catalog="${e.target.id.slice(4)}"]`).click();
  }
});
let catalogDrag = null;
$('#settings-body').addEventListener('dragstart', (event) => {
  const handle = event.target.closest('[data-catalog-drag]');
  if (!handle || !event.dataTransfer || settingsSaving || !canManage()) return;
  catalogDrag = { list: handle.dataset.catalogDrag, value: handle.dataset.catalogValue };
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('text/plain', catalogDrag.value);
});
$('#settings-body').addEventListener('dragover', (event) => {
  const row = event.target.closest('[data-catalog-order]');
  if (catalogDrag && row?.dataset.catalogOrder === catalogDrag.list) event.preventDefault();
});
$('#settings-body').addEventListener('drop', (event) => {
  const row = event.target.closest('[data-catalog-order]');
  if (!catalogDrag || row?.dataset.catalogOrder !== catalogDrag.list) return;
  event.preventDefault();
  moveCatalogItem(state.draft[catalogDrag.list], catalogDrag.value, row.dataset.catalogValue);
  catalogDrag = null;
  renderSettings();
});
$('#settings-body').addEventListener('dragend', () => {
  catalogDrag = null;
});
$('#settings-body').addEventListener('click', async (e) => {
  const issueButton = e.target.closest('[data-issue-action]');
  if (issueButton && state.draft && canManage() && !settingsSaving) {
    state.draft.issuePresets = structuredClone(issuePresets(state.draft));
    const index = Number(issueButton.dataset.issueIndex);
    const action = issueButton.dataset.issueAction;
    if (action === 'add')
      state.draft.issuePresets.push({
        id: draftId(),
        label: '',
        active: true,
      });
    else if (action === 'remove') state.draft.issuePresets.splice(index, 1);
    renderSettings();
    return;
  }
  const workforceButton = e.target.closest('[data-workforce-action]');
  if (workforceButton && state.draft && !settingsSaving && canManage()) {
    const result = handleWorkforceAction(state.draft, workforceButton);
    if (result.handled) {
      renderSettings();
      if (result.focusId) $('#' + result.focusId)?.focus();
    }
    return;
  }
  const b = e.target.closest('[data-action]');
  if (!b || settingsSaving || !canManage()) return;
  const { action, catalog, index, shiftKey, kind, themeName } = b.dataset,
    i = Number(index),
    draft = state.draft;
  if (action === 'sort-catalog') {
    draft[catalog] = sortByName(draft[catalog], state.language, b.dataset.direction);
    renderSettings();
    return;
  }
  if (action === 'sort-api-stations') {
    state.apiStationOrder = b.dataset.direction;
    renderSettings();
    return;
  }
  if (action === 'configuration-people' || action === 'configuration-roster') {
    state.staffingLine = state.mappingLine;
    state.personJob = '';
    openSettingsStep(action === 'configuration-people' ? 'staffing' : 'personnel');
    return;
  }
  if (action === 'save-schedule-settings') return saveSettings();
  if (action === 'add-schedule-template' || action === 'rename-schedule-template') {
    const name = $('#schedule-template-name').value.trim();
    if (
      !name ||
      (draft.scheduleTemplates || []).some(
        (template) =>
          template.id !==
            (action === 'rename-schedule-template' ? state.scheduleTemplateId : '') &&
          template.name.toLocaleLowerCase() === name.toLocaleLowerCase(),
      )
    )
      return toast(t('errScheduleTemplates'));
    if (action === 'add-schedule-template') {
      const id = draftId();
      (draft.scheduleTemplates ||= []).push({
        id,
        name,
        schedules: structuredClone(scheduleTemplate(draft, state.scheduleTemplateId).schedules),
      });
      state.scheduleTemplateId = id;
      state.scheduleLine = '';
    } else scheduleTemplate(draft, state.scheduleTemplateId).name = name;
    renderSettings();
    return;
  }
  if (action === 'delete-schedule-template') {
    if (
      state.scheduleTemplateId === 'default' ||
      !(await confirmAction('deleteTemplateTitle', 'deleteTemplateDesc'))
    )
      return;
    draft.scheduleTemplates = draft.scheduleTemplates.filter(
      (template) => template.id !== state.scheduleTemplateId,
    );
    state.scheduleTemplateId = 'default';
    state.scheduleLine = '';
    renderSettings();
    return;
  }
  if (action === 'close-line-picker') {
    $('#schedule-line-picker').open = false;
    $('#schedule-line-picker > summary').focus();
    return;
  }
  if (action === 'schedule-select-all' || action === 'schedule-clear-lines') {
    state.scheduleApplyLines = action === 'schedule-select-all' ? [...draft.lines] : [];
    syncSchedulePicker();
    return;
  }
  if (action === 'apply-schedule-template') {
    const lines = listOrder(
      state.scheduleApplyLines.filter((line) => draft.lines.includes(line)),
    );
    if (
      lines.length &&
      (await confirmAction(
        'replaceScheduleTitle',
        'applyTemplateConfirm',
        'confirm',
        'cancel',
        { lines: lines.join(', ') },
      ))
    ) {
      applyScheduleTemplate(draft, state.scheduleTemplateId, lines);
      renderSettings();
      toast(t('templateApplied', { count: lines.length }));
    }
    return;
  }
  if (action === 'copy-schedule-template' || action === 'inherit-schedule') {
    if (!state.scheduleLine) return;
    if (
      Object.hasOwn(state.draft.lineSchedules || {}, state.scheduleLine) &&
      !(await confirmAction('replaceScheduleTitle', 'replaceScheduleDesc'))
    )
      return;
    state.draft.lineSchedules ||= Object.create(null);
    if (action === 'inherit-schedule') delete state.draft.lineSchedules[state.scheduleLine];
    else
      Object.defineProperty(state.draft.lineSchedules, state.scheduleLine, {
        value: structuredClone(scheduleTemplate(draft, state.scheduleTemplateId).schedules),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    renderSettings();
    return;
  }
  if (action === 'resolve-line-staffing') {
    const line = b.dataset.staffLine;
    if (!draft.lines.includes(line)) return;
    const profile = lineStaffingProfiles(draft, line)[Number(b.dataset.staffProfile)];
    if (!profile) return;
    draft.lineStaffingOverrides ||= {};
    Object.defineProperty(draft.lineStaffingOverrides, line, {
      value: structuredClone(profile),
      enumerable: true,
      writable: true,
      configurable: true,
    });
    renderSettings();
    return;
  }
  if (action === 'staff-manage-people') {
    state.personJob = b.closest('[data-staff-unit]').querySelector('[data-staff-job]').value;
    openSettingsStep('personnel');
    $('[data-workforce-action="add-person"]')?.focus();
    return;
  }
  if (action === 'staff-select-all' || action === 'staff-clear-selection') {
    const field = b.closest('[data-staff-unit]');
    field.querySelectorAll('[data-staff-person]').forEach((input) => {
      input.checked = action === 'staff-select-all';
    });
    updateStaffSelection(field);
    return;
  }
  if (action === 'add-staff-person' || action === 'remove-staff-person') {
    const field = b.closest('[data-staff-unit]'),
      [line, model] = JSON.parse(field.dataset.staffUnit);
    const role = field.dataset.staffRole;
    const adding = action === 'add-staff-person';
    const changed = adding
      ? addStaffAssignments(
          draft,
          model === undefined ? { line } : { line, model },
          role,
          field.querySelector('[data-staff-job]').value,
          [...field.querySelectorAll('[data-staff-person]:checked')].map(
            (input) => input.value,
          ),
        )
      : changeStaffAssignment(
          draft,
          model === undefined ? { line } : { line, model },
          role,
          b.dataset.personId,
          false,
        );
    if (changed) {
      const key = JSON.stringify([field.dataset.staffUnit, role]);
      if (adding && state.staffChoices[key]) state.staffChoices[key].people = [];
      renderSettings();
      [...$$('[data-staff-unit]')]
        .find(
          (item) =>
            item.dataset.staffUnit === field.dataset.staffUnit &&
            item.dataset.staffRole === role,
        )
        ?.querySelector('[data-staff-person], [data-staff-job]')
        ?.focus();
    }
    return;
  }
  if (action === 'add-group')
    draft.monitoring.groups.push({
      id: draftId(),
      name: `${t('newGroup')} ${draft.monitoring.groups.length + 1}`,
      lines: [],
    });
  else if (action === 'remove-group') draft.monitoring.groups.splice(i, 1);
  else if (action === 'add-alert')
    draft.monitoring.rules.push({
      id: draftId(),
      type: b.dataset.ruleType,
      threshold: b.dataset.ruleType === 'gap' ? 5 : 300,
      comparison: 'gte',
      color: 'yellow',
      blink: true,
      enabled: true,
    });
  else if (action === 'remove-alert') draft.monitoring.rules.splice(i, 1);
  else if (action === 'add-source-keyword') {
    const input = $(`#new-keyword-${kind}`);
    const error = addSourceKeyword(draft, kind, input.value);
    if (error === 'empty') return input.focus();
    if (error) return toast(sourceKeywordError(state.language, error));
  } else if (action === 'remove-source-keyword') {
    if (!removeSourceKeyword(draft, kind, i)) return;
  } else if (action === 'add-catalog') {
    const value = $(`#new-${catalog}`).value.trim();
    if (
      !value ||
      draft[catalog].some((v) => v.toLocaleLowerCase() === value.toLocaleLowerCase())
    )
      return toast(t('errDuplicate'));
    draft[catalog].push(value);
  } else if (action === 'remove-catalog') {
    const removed = draft[catalog][i];
    const impact = catalogImpact(draft, catalog, removed);
    if (
      !(await confirmAction(
        'retireCatalogTitle',
        'retireCatalogDesc',
        'confirm',
        'continueEditing',
        { name: removed, ...impact },
      ))
    )
      return;
    removeCatalogItem(draft, catalog, removed);
    if (!draft.lines.includes(state.mappingLine)) state.mappingLine = null;
  } else if (action === 'remove-slot') scheduleDraft(true)[shiftKey].splice(i, 1);
  else if (action === 'slot-up' || action === 'slot-down') {
    const items = scheduleDraft(true)[shiftKey],
      j = i + (action === 'slot-up' ? -1 : 1);
    if (j >= 0 && j < items.length) [items[i], items[j]] = [items[j], items[i]];
  } else if (action === 'add-slot') {
    const items = scheduleDraft(true)[shiftKey],
      start = items.at(-1)?.end || (shiftKey === 'day' ? '08:00' : '20:00'),
      endMinutes = (minutes(start) + (kind === 'break' ? 10 : 60)) % 1440;
    items.push({
      id: draftId(),
      kind,
      start,
      end: `${String(Math.floor(endMinutes / 60)).padStart(2, '0')}:${String(endMinutes % 60).padStart(2, '0')}`,
    });
  } else if (action === 'default-theme') draft.theme = themeName;
  else if (action === 'use-defaults') {
    stored('bp-language', null);
    stored('bp-theme', null);
    applyTheme(state.config.theme);
    applyLanguage(state.config.language);
    toast(t('defaultsApplied'));
    return;
  }
  renderSettings();
  $('#settings-error').hidden = true;
  if (action === 'add-source-keyword') $(`#new-keyword-${kind}`)?.focus();
});
$$('[data-settings-tab]').forEach(
  (b) =>
    (b.onclick = (event) => {
      if (!followPageLink(event) || b.disabled) return;
      openSettingsStep(b.dataset.settingsTab);
    }),
);
$('.settings-tabs').addEventListener('keydown', (event) => {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  const tabs = $$('[data-settings-tab]').filter((tab) => !tab.disabled),
    index = tabs.indexOf(event.target);
  if (index < 0) return;
  event.preventDefault();
  const next =
    event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? tabs.length - 1
        : (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
  tabs[next].click();
  tabs[next].focus();
});
async function saveSettings() {
  if (!canManage() || settingsSaving || !state.draft) return;
  const invalid = $$('[data-mapping-line-filter], [data-line-daily-target]').find(
    (input) => !input.validity.valid,
  );
  if (invalid) {
    invalid.reportValidity();
    updateSettingsSaveState();
    return toast(t('errPendingLineStation'));
  }
  settingsSaving = true;
  settingsFailure = '';
  let confirmed = false;
  $('#settings-body').inert = true;
  updateSettingsSaveState();
  renderSetupProgress();
  $('#settings-error').hidden = true;
  try {
    const baseline = JSON.parse(settingsSnapshot);
    let next;
    // Send the draft against the settings it started from. Only a version
    // conflict (MES discovery or another editor) fetches fresh settings and
    // merges the edits; genuine overlaps keep the draft. The reply is the
    // committed settings, so no read-back is needed.
    let latest = baseline;
    for (let attempt = 0; attempt < 3; attempt++) {
      const payload = attempt
        ? mergeConfigurationChanges(baseline, state.draft, latest)
        : state.draft;
      try {
        next = await api('/api/config', {
          method: 'PUT',
          body: JSON.stringify(configurationSavePayload(payload)),
        });
        break;
      } catch (error) {
        if (error.code !== 'errConfigConflict' || attempt === 2) throw error;
        latest = await api('/api/config');
      }
    }
    confirmed = true;
    state.config = next;
    state.draft = structuredClone(next);
    settingsSnapshot = JSON.stringify(state.draft);
    localDraftSnapshot = '';
    stored(settingsDraftKey(), null);
    if (!stored('bp-theme')) applyTheme(next.theme);
    if (!stored('bp-language')) applyLanguage(next.language);
    populateLineFilters();
    renderSettings();
    await loadRecords();
    toast(t('settingsSaved'));
  } catch (error) {
    settingsFailure = confirmed ? 'settingsRelatedRefreshFailed' : 'settingsSaveFailed';
    if (!confirmed) {
      const serialized = JSON.stringify({ draft: state.draft, baseline: settingsSnapshot });
      stored(settingsDraftKey(), serialized);
      if (stored(settingsDraftKey()) === serialized)
        localDraftSnapshot = JSON.stringify(state.draft);
    }
    showSettingsError(error);
  } finally {
    settingsSaving = false;
    $('#settings-body').inert = false;
    updateSettingsSaveState();
    renderSetupProgress();
  }
}
$$('[data-save-settings]').forEach((button) => {
  button.onclick = saveSettings;
});
$('#reload-settings').onclick = async () => {
  if (!canManage() || settingsSaving || !state.draft) return;
  if (
    settingsDirty() &&
    !(await confirmAction('reloadSettingsTitle', 'reloadSettingsDesc', 'loadSavedSettings'))
  )
    return;
  settingsSaving = true;
  settingsFailure = '';
  $('#settings-body').inert = true;
  updateSettingsSaveState();
  try {
    // Fetch successfully before discarding a local draft. Older browser drafts
    // must not be able to bring removed jobs/people back into shared settings.
    const latest = await api('/api/config');
    state.config = latest;
    stored(settingsDraftKey(), null);
    beginSettingsDraft();
    renderSettings();
    $('#settings-error').hidden = true;
    populateLineFilters();
    await loadRecords();
  } catch (error) {
    settingsFailure = 'settingsReloadFailed';
    showSettingsError(error);
  } finally {
    settingsSaving = false;
    $('#settings-body').inert = false;
    updateSettingsSaveState();
    renderSetupProgress();
  }
};
$$('[data-save-draft]').forEach((button) => {
  button.onclick = () => {
    if (!state.draft || settingsSaving || !canManage()) return;
    const serialized = JSON.stringify({ draft: state.draft, baseline: settingsSnapshot });
    stored(settingsDraftKey(), serialized);
    // Browser storage can be unavailable or full. Never claim a draft is safe
    // until it can actually be read back; leave navigation protection enabled.
    if (stored(settingsDraftKey()) !== serialized) return toast(t('settingsDraftFailed'));
    localDraftSnapshot = JSON.stringify(state.draft);
    updateSettingsSaveState();
    toast(t('settingsDraftSaved'));
  };
});

$$('[data-view]').forEach(
  (b) =>
    (b.onclick = async (event) => {
      if (!followPageLink(event)) return;
      const drawer = overlayNavigation();
      const moved = await setView(b.dataset.view, {
        tab: b.dataset.view === 'settings' ? 'structure' : undefined,
      });
      if (moved) {
        closeNavigation();
        if (drawer) $('#main').focus({ preventScroll: true });
      }
    }),
);
$('#toggle-navigation').onclick = toggleNavigation;
$('#navigation-scrim').onclick = () => {
  closeNavigation();
  $('#toggle-navigation').focus();
};
document.addEventListener('keydown', (event) => {
  const displayMenu = $('.board-display-options');
  if (event.key === 'Escape' && displayMenu.open && !$('dialog[open]')) {
    displayMenu.open = false;
    displayMenu.querySelector('summary').focus();
    event.stopImmediatePropagation();
    return;
  }
  if (
    event.key === 'Escape' &&
    document.body.classList.contains('navigation-open') &&
    !$('dialog[open]')
  ) {
    closeNavigation();
    $('#toggle-navigation').focus();
    event.stopImmediatePropagation();
  }
  // Keep keyboard focus in the temporary drawer, like a modal navigation panel.
  if (
    event.key === 'Tab' &&
    overlayNavigation() &&
    document.body.classList.contains('navigation-open')
  ) {
    const controls = [...$('#sidebar').querySelectorAll('a,button,summary')].filter(
      (node) => node.checkVisibility() && !node.disabled,
    );
    const first = controls[0],
      last = controls.at(-1);
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }
});
$('#open-settings').onclick = (event) => {
  if (followPageLink(event)) void setView('settings');
};
$$('[data-open-settings]').forEach(
  (b) =>
    (b.onclick = (event) => {
      if (!followPageLink(event) || settingsSaving) return;
      setView('settings', { tab: b.dataset.openSettings });
    }),
);
$('#collapse-sidebar').onclick = toggleNavigation;
$('#language-select').onchange = () => applyLanguage($('#language-select').value, true);
$('#theme-select').onchange = () => applyTheme($('#theme-select').value, true);
$('#report-date').onchange = async () => {
  if (!$('#report-date').value) {
    $('#report-date').value = state.date;
    return;
  }
  state.date = $('#report-date').value;
  state.page = 1;
  loadRecords();
};
$('#today').onclick = async () => {
  state.date = today();
  $('#report-date').value = state.date;
  state.page = 1;
  loadRecords();
};
$$('[data-report-scope]').forEach(
  (b) =>
    (b.onclick = async () => {
      const scope = b.dataset.reportScope;
      if (reportScope() === scope) return;
      if (hasWholeDayScope()) state.overviewScope = scope;
      if (scope !== 'all') state.shift = scope;
      state.page = 1;
      state.slotId = '';
      syncReportScopeButtons();
      loadRecords();
    }),
);
function selectDetailLine(value) {
  state.line = value;
  state.page = 1;
  populateLineFilters();
  syncPageAddress();
  render();
}
$('#line-select').onchange = () => selectDetailLine($('#line-select').value);
$('#status-select').onchange = () => {
  state.status = $('#status-select').value;
  state.page = 1;
  renderTable();
};
$('#search').oninput = () => {
  state.search = $('#search').value.trim();
  state.page = 1;
  renderTable();
};
$('#previous-page').onclick = () => {
  state.page--;
  renderTable();
};
$('#next-page').onclick = () => {
  state.page++;
  renderTable();
};
$('#slot-tabs').onclick = (e) => {
  const b = e.target.closest('[data-slot]');
  if (b) {
    state.slotId = b.dataset.slot;
    state.page = 1;
    renderSlotTabs();
    renderTable();
  }
};
$('#slot-tabs').onkeydown = (e) => {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
  e.preventDefault();
  const slots = allSlots(),
    i = slots.findIndex((s) => s.id === state.slotId),
    n = slots.length,
    next =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? n - 1
          : (i + (e.key === 'ArrowRight' ? 1 : -1) + n) % n;
  state.slotId = slots[next].id;
  renderSlotTabs();
  renderTable();
  $('[data-slot][aria-selected="true"]').focus();
};
$('#refresh').onclick = loadRecords;
$('#group-tabs').onclick = (e) => {
  const button = e.target.closest('[data-group]');
  if (button) {
    state.groupId = button.dataset.group;
    state.chartLine = '';
    renderChart();
  }
};
$('#line-cards').onclick = async (e) => {
  const refresh = e.target.closest('[data-line-refresh]');
  if (refresh) {
    e.preventDefault();
    await requestLineRefresh(refresh.dataset.lineRefresh);
    return;
  }
  if (await handleMonitorAction(e, monitorContext())) {
    renderChart();
    return;
  }
  const button = e.target.closest('[data-monitor-line]');
  if (button) {
    if (document.body.classList.contains('fullscreen-board')) {
      showLineDetail($('#line-detail-dialog'), {
        ...monitorContext(),
        api,
        siteId: state.user?.site?.id,
        line: button.dataset.monitorLine,
        defaults: state.defaults,
      });
      return;
    }
    state.line = button.dataset.monitorLine;
    populateLineFilters();
    setView('details');
    window.scrollTo({ top: 0 });
  }
};
$('#chart-line').onchange = () => selectDetailLine($('#chart-line').value);
// The countdown ticks every second; time-based monitoring states (current slot,
// idle seconds) are recomputed every few seconds or when the view changes.
// Data refreshes still render immediately through their own path.
const monitorClock = { at: 0, view: '' };
setInterval(() => {
  updateRefreshCountdown();
  if (
    !state.user ||
    !state.config ||
    !['overview', 'details'].includes(state.view) ||
    $('#login-dialog').open
  )
    return;
  if (!monitorRecomputeDue(monitorClock, state.view, Date.now())) return;
  renderMonitoring(monitorContext(), { chart: false });
}, 1000);
let refreshTimer,
  refreshPeriod,
  nextRefreshAt = 0;
function updateRefreshCountdown() {
  const node = $('#refresh-interval');
  if (node)
    node.textContent = t('refreshCountdown', {
      seconds: Math.max(0, Math.ceil((nextRefreshAt - Date.now()) / 1000)),
    });
}
function scheduleAutoRefresh() {
  clearTimeout(refreshTimer);
  nextRefreshAt = Date.now() + refreshPeriod * 1000;
  updateRefreshCountdown();
  refreshTimer = setTimeout(async () => {
    try {
      if (
        state.user &&
        ['overview', 'details'].includes(state.view) &&
        !state.loading &&
        !state.refreshing &&
        !$('#login-dialog').open &&
        document.visibilityState === 'visible'
      )
        await loadRecords(true);
    } finally {
      scheduleAutoRefresh();
    }
  }, refreshPeriod * 1000);
}
function configureAutoRefresh() {
  const seconds = state.config?.monitoring.refreshSeconds || 10;
  if (refreshPeriod === seconds) {
    updateRefreshCountdown();
    return;
  }
  refreshPeriod = seconds;
  scheduleAutoRefresh();
}
$('#export').onclick = async () => {
  const b = $('#export');
  b.disabled = true;
  try {
    const scope = reportScope();
    // Details export their line; the overview exports the group it shows.
    const suffix =
      state.view === 'details'
        ? `&line=${encodeURIComponent(state.line)}`
        : state.groupId
          ? `&group=${encodeURIComponent(state.groupId)}`
          : '';
    const responses = await Promise.all(
      (scope === 'all' ? ['day', 'night'] : [scope]).map((shift) =>
        fetch(`/api/export?date=${state.date}&shift=${shift}&lang=${state.language}${suffix}`, {
          headers: siteHeaders(),
        }),
      ),
    );
    if (responses.some((response) => response.status === 401)) {
      showLogin(true);
      throw new Error(t('errAuth'));
    }
    if (responses.some((response) => !response.ok)) throw new Error(t('errServer'));
    const csv = await Promise.all(responses.map((response) => response.text()));
    const combined =
      scope === 'all'
        ? [
            csv[0].trimEnd(),
            ...csv.slice(1).map((value) => value.split(/\r?\n/).slice(1).join('\n').trimEnd()),
          ]
            .filter(Boolean)
            .join('\n') + '\n'
        : csv[0];
    const url = URL.createObjectURL(new Blob([combined], { type: 'text/csv;charset=utf-8' })),
      a = document.createElement('a');
    a.href = url;
    a.download = `BP9-${state.date}-${scope}-${state.language}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast(t('exported'));
  } catch (error) {
    toast(error.message);
  } finally {
    b.disabled = false;
  }
};
document.addEventListener('keydown', (e) => {
  if (
    e.key === '/' &&
    state.view === 'details' &&
    !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName) &&
    !$$('dialog[open]').length &&
    state.view !== 'settings'
  ) {
    e.preventDefault();
    $('#search').focus();
  }
});
window.addEventListener('beforeunload', (e) => {
  if (settingsNeedProtection()) {
    e.preventDefault();
    e.returnValue = '';
  }
});

installBulkChoices(document);

document.addEventListener('click', (e) => {
  for (const picker of $$('.group-line-picker[open]'))
    if (!picker.contains(e.target)) picker.open = false;
});
function applyBoardDisplay() {
  const board = document.body.classList.contains('fullscreen-board');
  const { trend, share } = boardDisplay;
  for (const [key, visible] of Object.entries(boardDisplay)) {
    document.body.setAttribute('data-board-' + key, String(visible));
    const checkbox = $(`[data-board-display="${key}"]`);
    if (checkbox) checkbox.checked = visible;
  }
  const rotationButton = $('#rotate-board');
  rotationButton.dataset.i18n = boardDisplay.rotation === 90 ? 'boardRestore' : 'boardRotate';
  rotationButton.textContent = t(rotationButton.dataset.i18n);
  rotationButton.setAttribute('aria-pressed', String(boardDisplay.rotation === 90));
  $('.group-trend-panel').hidden = !trend;
  $('.share-panel').hidden = !share;
  $('.dashboard-top-charts').hidden = !trend && !share;
  $('.dashboard-top-charts').classList.toggle('single-chart', trend !== share);
  $('.dashboard-top-charts').dataset.chartMode =
    trend && share ? 'both' : trend ? 'trend' : share ? 'share' : 'none';
  document.body.classList.toggle('board-with-charts', board && (trend || share));
  positionBoardDisplay();
}
function positionBoardDisplay() {
  const panel = $('.board-display-panel');
  if (!panel.matches(':popover-open')) return;
  if (boardDisplay.rotation === 90) {
    panel.style.left = '';
    panel.style.top = '';
    return;
  }
  const rect = $('.board-display-options > summary').getBoundingClientRect();
  panel.style.left =
    Math.max(
      12,
      Math.min(rect.right - panel.offsetWidth, innerWidth - panel.offsetWidth - 12),
    ) + 'px';
  panel.style.top =
    Math.max(12, Math.min(rect.bottom + 8, innerHeight - panel.offsetHeight - 12)) + 'px';
}
$('.board-display-options').addEventListener('toggle', (event) => {
  const panel = $('.board-display-panel');
  if (event.target.open) {
    if (!panel.matches(':popover-open')) panel.showPopover();
    positionBoardDisplay();
  } else if (panel.matches(':popover-open')) panel.hidePopover();
});
window.addEventListener('resize', positionBoardDisplay);
function saveBoardDisplay() {
  const serialized = JSON.stringify(boardDisplay);
  if (state.user?.site) {
    stored(boardDisplayKey(), serialized);
    if (stored(boardDisplayKey()) !== serialized) toast(t('boardDisplayStorageFailed'));
  }
  renderChart();
}
$('#rotate-board').onclick = () => {
  boardDisplay.rotation = boardDisplay.rotation === 90 ? 0 : 90;
  closeNavigation();
  saveBoardDisplay();
};
$('.board-display-options').addEventListener('change', (event) => {
  const checkbox = event.target.closest('[data-board-display]');
  if (!checkbox) return;
  boardDisplay[checkbox.dataset.boardDisplay] = checkbox.checked;
  saveBoardDisplay();
});
$('[data-board-display-reset]').onclick = () => {
  boardDisplay = boardDisplayPreferences();
  saveBoardDisplay();
};
document.addEventListener('click', (event) => {
  if (!event.target.closest('.board-display-options')) $('.board-display-options').open = false;
});

for (const button of document.querySelectorAll('[data-metric-scope]')) {
  button.onclick = () => {
    stored('bp-metric-scope', button.dataset.metricScope);
    renderChart();
  };
}
let chartWidth = 0;
const chartObserver = new ResizeObserver((entries) => {
  const width = Math.round(entries[0].contentRect.width);
  if (width > 0 && width !== chartWidth) {
    chartWidth = width;
    if (state.config && state.view === 'details') renderChart();
  }
});
chartObserver.observe($('#chart'));
// Re-measure plots when sidebar, display options or fullscreen change their
// containers. Geometry keys prevent the SVG redraw from triggering a loop.
const trendGeometry = new WeakMap();
const trendObserver = new ResizeObserver((entries) => {
  let chartChanged = false,
    capacityChanged = false;
  for (const { target, contentRect } of entries) {
    const width = Math.round(contentRect.width),
      height = Math.round(contentRect.height);
    const key = `${width}:${height}`,
      previous = trendGeometry.get(target);
    if (width > 0 && previous !== key) {
      trendGeometry.set(target, key);
      if (target.id !== 'line-cards' || Number(previous?.split(':')[0]) !== width)
        chartChanged = true;
      else if (document.body.classList.contains('fullscreen-board')) capacityChanged = true;
    }
  }
  if (state.config && ['overview', 'details'].includes(state.view)) {
    if (chartChanged) renderChart();
    else if (capacityChanged) renderMonitoring(monitorContext(), { chart: false });
  }
});
trendObserver.observe($('#group-trend'));
trendObserver.observe($('#line-cards'));
window.addEventListener('resize', () => {
  closeNavigation();
  if (
    state.config &&
    (state.view === 'details' || document.body.classList.contains('fullscreen-board'))
  )
    renderChart();
});
async function leaveFullscreen() {
  document.body.classList.remove('fullscreen-board');
  closeNavigation();
  hideTrendTooltip();
  if (state.config) renderChart();
  if (document.fullscreenElement) {
    try {
      await document.exitFullscreen();
    } catch {}
  }
}
$('#enter-fullscreen').onclick = () => {
  // Release any ordinary-mode height animation before measuring full capacity.
  document.body.classList.add('fullscreen-board');
  closeNavigation();
  renderChart();
  window.scrollTo({ top: 0 });
  try {
    document.documentElement.requestFullscreen?.().catch(() => {});
  } catch {}
};
$('#exit-fullscreen').onclick = leaveFullscreen;
$('#back-overview').onclick = () => setView('overview');
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement) {
    document.body.classList.remove('fullscreen-board');
    closeNavigation();
    if (state.config) renderChart();
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    hideTrendTooltip();
    if (document.body.classList.contains('fullscreen-board') && !$('#line-detail-dialog').open)
      leaveFullscreen();
  }
});
function hideTrendTooltip() {
  $('#trend-tooltip').hidden = true;
}
function positionTrendTooltip(x, y) {
  const tip = $('#trend-tooltip');
  tip.style.left = Math.max(8, Math.min(x + 14, innerWidth - tip.offsetWidth - 8)) + 'px';
  tip.style.top = Math.max(8, Math.min(y + 14, innerHeight - tip.offsetHeight - 8)) + 'px';
}
document.addEventListener('pointerover', (e) => {
  const point = e.target.closest('[data-trend-tip]');
  if (!point) return;
  const tip = $('#trend-tooltip');
  tip.textContent = point.dataset.trendTip;
  tip.hidden = false;
  positionTrendTooltip(e.clientX, e.clientY);
});
document.addEventListener('pointermove', (e) => {
  if (!$('#trend-tooltip').hidden) positionTrendTooltip(e.clientX, e.clientY);
});
document.addEventListener('pointerout', (e) => {
  if (e.target.closest('[data-trend-tip]') && !e.relatedTarget?.closest?.('[data-trend-tip]'))
    hideTrendTooltip();
});
document.addEventListener('focusin', (e) => {
  const point = e.target.closest('[data-trend-tip]');
  if (!point) return;
  const rect = point.getBoundingClientRect();
  $('#trend-tooltip').textContent = point.dataset.trendTip;
  $('#trend-tooltip').hidden = false;
  positionTrendTooltip(rect.x, rect.y);
});
document.addEventListener('focusout', hideTrendTooltip);
window.addEventListener('scroll', hideTrendTooltip, true);

applyTheme(state.theme);
applyLanguage(state.language);
$('#login-dialog').addEventListener('cancel', (e) => e.preventDefault());
$('#login-language').onchange = () => applyLanguage($('#login-language').value, true);
administration = createSiteManagementUI({
  mount: $('#administration-content'),
  api,
  getUser: () => state.user,
  t,
  esc,
  toast,
  onNavigate: (view) => setView(view),
  onAccessChange: async () => {
    const { user } = await api('/api/auth/me');
    state.user = user;
    applyAccess();
  },
  confirm: (key) =>
    key === 'accessDeleteConfirm'
      ? confirmText(t('accessDeleteUser'), t(key), t('accessDeleteUser'), t('accessCancel'))
      : confirmText(t('accessRevoke'), t(key), t('accessRevoke'), t('accessCancel')),
});
$('#site-select').onchange = async (event) => {
  const chosen = event.target.value,
    previous = String(state.user?.site?.id || '');
  if (!chosen || chosen === previous) return;
  event.target.value = previous;
  if (switchingSite) return;
  switchingSite = true;
  event.target.disabled = true;
  const main = $('#main'),
    sidebar = $('#sidebar'),
    controls = $('.topbar-right');
  const inert = [main.inert, sidebar.inert, controls.inert];
  let navigating = false;
  try {
    if (settingsSaving || administration.isBusy()) return;
    if (
      settingsNeedProtection() &&
      !(await confirmText(
        t('accessSelectSite'),
        t('accessSwitchConfirm'),
        t('accessChooseSite'),
        t('accessCancel'),
      ))
    )
      return;
    main.inert = true;
    sidebar.inert = true;
    controls.inert = true;
    await api('/api/auth/site', {
      method: 'POST',
      body: JSON.stringify({ siteId: Number(chosen) }),
    });
    navigating = true;
    // Reload clears every queue, preview and cache. Until then keep the old
    // site label so the visible old dataset is never labelled as the new site.
    location.reload();
  } catch (error) {
    toast(error.message);
  } finally {
    if (!navigating) {
      switchingSite = false;
      event.target.disabled = false;
      [main.inert, sidebar.inert, controls.inert] = inert;
    }
  }
};
$('#login-other-account').onclick = async () => {
  try {
    await api('/api/auth/logout', { method: 'POST', body: '{}', allowAnonymous: true });
    location.reload();
  } catch (error) {
    showError('#login-error', error);
  }
};
$('#login-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = $('#login-submit');
  if (button.disabled) return;
  $('#login-error').hidden = true;
  button.disabled = true;
  button.textContent = t('loggingIn');
  try {
    const choosing = !!state.user?.needsSiteSelection;
    if (choosing && !$('#login-site').value)
      throw Object.assign(new Error(t('accessSelectSite')), { code: 'accessSelectSite' });
    const { user } = await api(choosing ? '/api/auth/site' : '/api/auth/login', {
      method: 'POST',
      allowAnonymous: true,
      body: JSON.stringify(
        choosing
          ? { siteId: Number($('#login-site').value) }
          : {
              username: $('#login-username').value.trim(),
              password: $('#login-password').value,
              rememberMe: $('#login-remember').checked,
            },
      ),
    });
    $('#login-password').value = '';
    if (await initializeWorkspace(user)) $('#login-dialog').close();
  } catch (error) {
    showError('#login-error', error);
  } finally {
    button.disabled = false;
    button.textContent = t(state.user?.needsSiteSelection ? 'accessChooseSite' : 'loginSubmit');
  }
});
$('#logout').onclick = async () => {
  if (settingsSaving) return;
  const dirty = settingsNeedProtection();
  if (dirty && !(await confirmAction('logoutTitle', 'logoutDesc', 'logout', 'continueEditing')))
    return;
  try {
    await api('/api/auth/logout', {
      method: 'POST',
      body: '{}',
      allowAnonymous: true,
    });
    mesSyncPage.leave();
    state.draft = null;
    state.config = null;
    state.records.clear();
    state.view = 'overview';
    $('#settings-body').innerHTML = '';
    $('#records-body').innerHTML = '';
    // Let the reloaded page open login after it finishes initialization. Opening
    // a form here lets quick typing land in a document that is about to vanish.
    location.reload();
  } catch (error) {
    toast(error.message);
  }
};
try {
  const { user } = await api('/api/auth/me', { allowAnonymous: true });
  await initializeWorkspace(user);
} catch (error) {
  if (error.code === 'errAuth') showLogin();
  else {
    showLogin();
    showError('#login-error', error);
  }
}
