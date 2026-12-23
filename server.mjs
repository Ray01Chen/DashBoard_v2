import { PostgresDatabase, initializeDatabase } from './database.mjs';
import {
  normalizeMesConfig,
  validMesConfig,
  collectionConfig,
  stationInCollection,
  apiStations,
  outputChoices,
} from './public/mes-config.js';
import { projectLineStations } from './public/line-configuration.js';
import { startMesWorker } from './mes-worker-client.mjs';
import { queueMesRefresh, mesRefreshState } from './mes-refresh.mjs';
import { mesStatus, mesProduction, projectMesOutput, publicMesError } from './mes-output.mjs';
import { hourlyMesReport } from './mes-hourly.mjs';
import { productionAnalysis } from './mes-analysis.mjs';
import {
  writeProductionIssue,
  voidProductionIssue,
  editProductionIssue,
} from './production-notes.mjs';
import { deriveMesCatalog, catalogSourcesSql } from './mes-catalog.mjs';
import {
  siteContext,
  siteQuery,
  requestSiteId,
  bindRequestSite,
  assertSiteInput,
  requirePermission,
  accessError,
} from './site-access.mjs';
import { createSiteManagement } from './site-management.mjs';
import { alertConfig, validAlertConfig } from './public/alerts.js';
import { normalizeSchedules } from './schedule-config.mjs';
import { schedulesForLine, reportSchedule } from './public/production-schedules.js';
import http from 'node:http';
import { resolvePage } from './public/pages.js';
import { issuePresets, validateIssuePresets } from './public/issue-presets.js';
import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { translate, locales } from './public/i18n.js';
import { createAuth } from './auth.mjs';
import { defaultMonitoring, lampColors, migrateRuleControls } from './public/monitor.js';
import {
  upgradeProductionDefaults,
  validateProductionDefaults,
  buildProductionDefaults,
} from './production-defaults.mjs';
import {
  modelOf,
  productionKey,
  outputSourceFor,
  stationHasOutput,
} from './public/production-models.js';

const root = path.dirname(fileURLToPath(import.meta.url));
/** Static assets are read once per modification; ETags let no-cache revalidate cheaply. */
const staticAssets = new Map();
function staticAsset(file) {
  const full = path.join(root, 'public', file);
  const { mtimeMs, size } = statSync(full);
  const cached = staticAssets.get(full);
  if (cached?.mtimeMs === mtimeMs && cached.size === size) return cached;
  const body = readFileSync(full);
  const etag = '"' + createHash('sha1').update(body).digest('base64url') + '"';
  const asset = { mtimeMs, size, body, etag };
  staticAssets.set(full, asset);
  return asset;
}
const template = JSON.parse(readFileSync(path.join(root, 'data/template.json'), 'utf8'));
const db = new PostgresDatabase();
initializeDatabase(db, template.plant);
const auth = createAuth(db);
// Persist generated integration identities once, for every existing site.
db.exec('BEGIN IMMEDIATE');
try {
  for (const row of db.prepare('SELECT site_id,value FROM site_settings').all()) {
    const config = JSON.parse(row.value);
    const defaultsChanged = upgradeProductionDefaults(config);
    const mes = normalizeMesConfig(config.mes, config);
    const retiredMesSettings =
      Object.hasOwn(config, 'mesTargetSources') ||
      Object.hasOwn(config.mes?.intervals || {}, 'line') ||
      Object.hasOwn(config.mes?.intervals || {}, 'mo') ||
      Object.hasOwn(config.mes || {}, 'apiGroups');
    const stations = apiStations({ ...config, mes });
    if (
      defaultsChanged ||
      !isDeepStrictEqual(config.mes, mes) ||
      !isDeepStrictEqual(config.stations, stations) ||
      Object.hasOwn(config, 'mesTargetSources') ||
      Object.hasOwn(config.monitoring || {}, 'pageRotateSeconds')
    ) {
      delete config.mesTargetSources;
      if (config.monitoring) delete config.monitoring.pageRotateSeconds;
      config.mes = mes;
      config.stations = stations;
      config.version++;
      db.prepare('UPDATE site_settings SET value=? WHERE site_id=?').run(
        JSON.stringify(config),
        row.site_id,
      );
      if (retiredMesSettings)
        db.prepare(
          'INSERT INTO audit_log(username,action,version,created_at,site_id) VALUES(?,?,?,?,?)',
        ).run(
          'system',
          'mes_station_only_configuration',
          config.version,
          new Date().toISOString(),
          row.site_id,
        );
    }
  }
  db.exec('COMMIT');
} catch (error) {
  db.exec('ROLLBACK');
  throw error;
}
let mesSync;
const scoped = (sql) => siteQuery(db, sql);
const stationApiModels =
  scoped(`SELECT DISTINCT section->>'model' AS model FROM mes_snapshots s,
  jsonb_array_elements(COALESCE(s.normalized->'sections','[]'::jsonb)) section
  WHERE s.site_id=:site_id AND s.kind='station' AND COALESCE(section->>'model','')<>'' ORDER BY 1`);
const getActivity = scoped(
  'SELECT * FROM production_activity WHERE date=? AND shift=? AND row_id=? AND site_id=:site_id',
);
const setActivity = scoped(
  'INSERT INTO production_activity(date,shift,row_id,total_actual,last_increase_at,site_id) VALUES(?,?,?,?,?,:site_id) ON CONFLICT(date,shift,row_id) DO UPDATE SET total_actual=excluded.total_actual,last_increase_at=excluded.last_increase_at WHERE production_activity.site_id=excluded.site_id',
);
// All mutations reserve the writer lock before reading versions. A later worker must
// compare against the committed winner, rather than overwriting a stale snapshot.
function transaction(work, mode = 'IMMEDIATE') {
  db.exec(`BEGIN ${mode}`);
  try {
    const context = siteContext.getStore();
    if (context?.user) {
      const fresh = auth.current(context.req);
      if (!fresh) throw accessError(401, 'errAuth');
      // Freeze the server-observed site/epoch across await, even for clients
      // without assertion headers. A session switch cannot retarget a body.
      if (
        fresh.site?.id !== context.user.site?.id ||
        fresh.siteVersion !== context.user.siteVersion
      )
        throw accessError(409, 'errSiteChanged');
      if (context.business) {
        bindRequestSite(context.req, context.url, fresh);
        requirePermission(fresh, context.permission);
        if (
          fresh.siteRole !== context.user.siteRole ||
          fresh.systemRole !== context.user.systemRole
        )
          throw accessError(403, 'errForbidden');
      }
    }
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
// Settings change rarely but are read by every request: fetch the text again
// only when its revision (bumped by a trigger on every update) has moved.
const settingsCache = new Map();
function refreshConfig() {
  const siteId = requestSiteId();
  const { revision } = scoped(
    'SELECT revision FROM site_settings WHERE site_id=:site_id',
  ).get();
  let cached = settingsCache.get(siteId);
  if (cached?.revision !== revision) {
    cached = {
      revision,
      value: scoped('SELECT value FROM site_settings WHERE site_id=:site_id').get().value,
    };
    settingsCache.set(siteId, cached);
  }
  workspace.config = JSON.parse(cached.value);
}
const audit = scoped(
  'INSERT INTO audit_log(username,action,date,shift,row_id,version,created_at,site_id) VALUES(?,?,?,?,?,?,?,:site_id)',
);
const unique = (items) => [...new Set(items.filter(Boolean))];
const shiftTime = (time, offset) => {
  const [h, m] = time.split(':').map(Number);
  return `${String((h + offset) % 24).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
};
function defaultSchedule(shift) {
  const offset =
    shift === 'night' &&
    !scoped(
      "SELECT 1 FROM production_records WHERE shift='night' AND site_id=:site_id LIMIT 1",
    ).get()
      ? 12
      : 0;
  const schedule = template.slots.map((label, i) => {
    const [start, end] = label.split('-');
    return {
      id: `${shift}-p${i + 1}`,
      kind: 'production',
      start: shiftTime(start, offset),
      end: shiftTime(end, offset),
    };
  });
  const [start, end] = template.break.split('-');
  schedule.splice(3, 0, {
    id: `${shift}-b1`,
    kind: 'break',
    start: shiftTime(start, offset),
    end: shiftTime(end, offset),
  });
  return schedule;
}
let initialConfig;
const workspace = {
  get config() {
    const context = siteContext.getStore();
    return context ? context.configuration : initialConfig;
  },
  set config(value) {
    const context = siteContext.getStore();
    if (context) context.configuration = value;
    else initialConfig = value;
  },
};
// Read and seed under the same lock: two new workers may start against an empty DB.
transaction(() => {
  const saved = scoped('SELECT value FROM site_settings WHERE site_id=:site_id').get();
  if (saved) workspace.config = JSON.parse(saved.value);
  else {
    workspace.config = {
      source: template.source,
      sheet: template.sheet,
      plant: template.plant,
      version: 1,
      nextRowId: Math.max(...template.rows.map((r) => r.id)) + 1,
      lines: unique(template.rows.map((r) => r.line)),
      jobs: unique(template.rows.map((r) => r.job)),
      stations: unique(template.rows.map((r) => r.station)),
      rows: template.rows.map((r) => ({ ...r, active: true })),
      schedules: { day: defaultSchedule('day'), night: defaultSchedule('night') },
      theme: 'delta',
      language: 'en',
    };
    workspace.config.monitoring = defaultMonitoring(workspace.config);
    upgradeProductionDefaults(workspace.config);
    workspace.config.mes = normalizeMesConfig(workspace.config.mes, workspace.config);
    scoped('INSERT INTO site_settings(value,site_id) VALUES(?,:site_id)').run(
      JSON.stringify(workspace.config),
    );
  }
});
if (!workspace.config.monitoring)
  transaction(() => {
    refreshConfig();
    if (!workspace.config.monitoring) {
      workspace.config.monitoring = defaultMonitoring(workspace.config);
      workspace.config.language = 'en';
      workspace.config.version++;
      scoped('UPDATE site_settings SET value=? WHERE site_id=:site_id').run(
        JSON.stringify(workspace.config),
      );
    }
  });
if (workspace.config.monitoring.uiVersion !== 2)
  transaction(() => {
    refreshConfig();
    if (workspace.config.monitoring.uiVersion !== 2) {
      Object.assign(workspace.config.monitoring, {
        uiVersion: 2,
        refreshSeconds: 10,
        alertMode: 'all',
      });
      workspace.config.version++;
      scoped('UPDATE site_settings SET value=? WHERE site_id=:site_id').run(
        JSON.stringify(workspace.config),
      );
    }
  });
if (workspace.config.monitoring.ruleControlsVersion !== 1)
  transaction(() => {
    refreshConfig();
    if (migrateRuleControls(workspace.config.monitoring)) {
      workspace.config.version++;
      scoped('UPDATE site_settings SET value=? WHERE site_id=:site_id').run(
        JSON.stringify(workspace.config),
      );
    }
  });
// Retire only the redundant settings. Production records and their plan
// snapshots remain intact; old clients cannot restore this key on a config save.
if (Object.hasOwn(workspace.config.monitoring, 'capacity'))
  transaction(() => {
    refreshConfig();
    if (Object.hasOwn(workspace.config.monitoring, 'capacity')) {
      delete workspace.config.monitoring.capacity;
      workspace.config.version++;
      scoped('UPDATE site_settings SET value=? WHERE site_id=:site_id').run(
        JSON.stringify(workspace.config),
      );
    }
  });
transaction(() => {
  db.prepare(
    'INSERT INTO site_rows(row_id,site_id) SELECT unnest(?::int[]),1 ON CONFLICT DO NOTHING',
  ).run(workspace.config.rows.map((row) => row.id));
  db.exec(
    "SELECT setval(pg_get_serial_sequence('site_rows','row_id'),GREATEST((SELECT last_value FROM site_rows_row_id_seq),COALESCE((SELECT max(row_id) FROM site_rows),0),1))",
  );
});
// Give legacy array positions stable time IDs and retain their original row definitions.
const migrate = scoped(
  'UPDATE production_records SET slots=?,row_snapshot=? WHERE date=? AND shift=? AND row_id=? AND site_id=:site_id',
);
transaction(() => {
  refreshConfig();
  for (const r of scoped('SELECT * FROM production_records WHERE site_id=:site_id').all()) {
    const values = JSON.parse(r.slots),
      schedule = workspace.config.schedules[r.shift].filter((s) => s.kind === 'production');
    if (!getActivity.get(r.date, r.shift, r.row_id)) {
      const actual = values.reduce((sum, s) => sum + (s.actual || 0), 0);
      setActivity.run(r.date, r.shift, r.row_id, actual, actual > 0 ? r.updated_at : null);
    }
    if (values.some((s) => !s.id) || !r.row_snapshot) {
      const slots = values.map((s, i) => (s.id ? s : { ...s, ...schedule[i] }));
      migrate.run(
        JSON.stringify(slots),
        r.row_snapshot ||
          JSON.stringify(
            template.rows.find((t) => t.id === r.row_id) ||
              workspace.config.rows.find((t) => t.id === r.row_id),
          ),
        r.date,
        r.shift,
        r.row_id,
      );
    }
  }
});
const selectAll = scoped(
  'SELECT * FROM production_records WHERE date=? AND shift=? AND site_id=:site_id ORDER BY row_id',
);
function unpack(r) {
  return {
    rowId: r.row_id,
    dayTeam: r.day_team,
    nightTeam: r.night_team,
    dailyTarget: r.daily_target,
    owner: r.owner,
    slots: JSON.parse(r.slots),
    rowSnapshot: r.row_snapshot ? JSON.parse(r.row_snapshot) : null,
    defaultsSnapshot: r.defaults_snapshot ? JSON.parse(r.defaults_snapshot) : null,
    version: r.version,
    updatedAt: r.updated_at,
    updatedBy: r.updated_by,
  };
}
function fail(status, code, params = {}) {
  const error = new Error(code);
  Object.assign(error, { status, code, params });
  throw error;
}
function scope(date, shift) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date || '') ||
    !Number.isFinite(Date.parse(date)) ||
    new Date(date).toISOString().slice(0, 10) !== date
  )
    fail(400, 'errDate');
  if (!['day', 'night'].includes(shift)) fail(400, 'errShift');
}
function string(value, max = 200) {
  if (typeof value !== 'string' || value.length > max) fail(400, 'errText', { max });
  return value.trim();
}
function count(value) {
  if (value === null || value === '') return null;
  if (!Number.isSafeInteger(value) || value < 0 || value > 99999999) fail(400, 'errCount');
  return value;
}
async function body(req, maxBytes = 1024 * 1024) {
  // A UTF-8 character may span network chunks. Decode once after enforcing a byte
  // limit, otherwise Chinese/Thai text can acquire replacement characters on save.
  const chunks = [];
  let bytes = 0;
  // Drain oversized bodies without retaining their bytes. Abandoning the request
  // iterator destroys or leaves unread data on the keep-alive connection, causing
  // the next legitimate save to hang or fail with ECONNRESET.
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > maxBytes) chunks.length = 0;
    else chunks.push(chunk);
  }
  if (bytes > maxBytes) fail(413, 'errSize');
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) fail(400, 'errJson');
    if (siteContext.getStore()?.business) assertSiteInput(parsed, requestSiteId());
    return parsed;
  } catch (error) {
    if (error.code === 'errSiteAccess') throw error;
    fail(400, 'errJson');
  }
}
function json(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(data));
}
function publicConfig(user) {
  const result = {
    ...workspace.config,
    mes: normalizeMesConfig(workspace.config.mes, workspace.config),
    mesRefreshSupported: true,
    productionNotesSupported: true,
    siteId: requestSiteId(),
    issuePresets: issuePresets(workspace.config),
  };
  if (!user.permissions.includes('settings.manage')) {
    delete result.jobs;
    delete result.stations;
    delete result.nextRowId;
  }
  return result;
}
/** Stations (GROUP_NAME), detail stations and keyword bookkeeping are owned by
 * the server: a save changes line names, query names, enablement, MES timing,
 * the default keywords and the chosen output stations only. */
function mergeMesSettings(config, submitted) {
  const current = normalizeMesConfig(config.mes, config);
  if (!submitted) return current;
  return {
    ...current,
    enabled: submitted.enabled,
    hourly: submitted.hourly ?? current.hourly,
    factory: submitted.factory,
    intervalUnit: submitted.intervalUnit,
    intervals: submitted.intervals,
    sourceKeywords: submitted.sourceKeywords ?? current.sourceKeywords,
    lines: current.lines.map((line) => {
      const edit = submitted.lines.find((item) => item.id === line.id);
      if (!edit) return line;
      const merged = { ...line, name: edit.name, mesName: edit.mesName, enabled: edit.enabled };
      if (Array.isArray(edit.outputGroupIds)) {
        merged.outputGroupIds = edit.outputGroupIds;
        // A manual choice replaces a keyword default.
        if (!isDeepStrictEqual(edit.outputGroupIds, line.outputGroupIds))
          delete merged.outputPreset;
      }
      return merged;
    }),
  };
}
function validateConfig(data) {
  if (data.version !== workspace.config.version) fail(409, 'errConfigConflict');
  const next = structuredClone(workspace.config);
  if (Object.hasOwn(data, 'issuePresets')) {
    if (!validateIssuePresets(data.issuePresets)) fail(400, 'errIssuePresets');
    next.issuePresets = structuredClone(data.issuePresets);
  }
  // Stations are the GROUP_NAME values the API reported: never edited here.
  next.stations = apiStations(workspace.config);
  for (const name of ['lines', 'models', 'jobs']) {
    if (!Array.isArray(data[name]) || data[name].length > 200) fail(400, 'errCatalog');
    next[name] = data[name].map((s) => string(s, 60));
    if (
      next[name].some((s) => !s) ||
      new Set(next[name].map((s) => s.toLocaleLowerCase())).size !== next[name].length
    )
      fail(400, 'errDuplicate');
    if (
      workspace.config.mes?.managedCatalogs &&
      name === 'models' &&
      (next[name].length !== workspace.config[name].length ||
        next[name].some((value) => !workspace.config[name].includes(value)))
    )
      fail(400, 'errCatalog');
  }
  // Removed mappings are dropped: production records keep their own row snapshot.
  const maxCurrentRows = 2000;
  if (!Array.isArray(data.rows)) fail(400, 'errRows');
  const submittedRows = data.rows.filter((row) => !row?.deleted);
  if (submittedRows.length > maxCurrentRows)
    fail(400, 'errRowsLimit', { limit: maxCurrentRows, count: submittedRows.length });
  const previousRows = new Map(workspace.config.rows.map((row) => [row.id, row]));
  const catalogs = Object.fromEntries(
    ['lines', 'models', 'jobs', 'stations'].map((name) => [name, new Set(next[name])]),
  );
  const ids = new Set(),
    combinations = new Set(),
    newRowIds = new Map();
  next.rows = submittedRows.map((r) => {
    if (!r || typeof r !== 'object') fail(400, 'errRows');
    let id = r.id;
    if (id == null || (typeof id === 'string' && id.startsWith('new-'))) {
      id = Number(
        db
          .prepare('INSERT INTO site_rows(site_id) VALUES(?) RETURNING row_id')
          .get(requestSiteId()).row_id,
      );
      next.nextRowId = Math.max(next.nextRowId, id + 1);
      if (r.id) newRowIds.set(r.id, id);
    } else if (!Number.isSafeInteger(id) || !previousRows.has(id)) fail(400, 'errRows');
    if (ids.has(id)) fail(400, 'errDuplicate');
    ids.add(id);
    const previous = previousRows.get(id);
    if (Object.hasOwn(r, 'hasOutput') && typeof r.hasOutput !== 'boolean') fail(400, 'errRows');
    const row = {
      id,
      plant: workspace.config.plant,
      line: string(r.line, 60),
      model: string(modelOf(r), 60),
      job: r.job ? string(r.job, 60) : null,
      ...(Array.isArray(r.jobs) && r.jobs.length > 1
        ? { jobs: [...new Set(r.jobs.map((job) => string(job, 60)))] }
        : {}),
      station: r.station ? string(r.station, 60) : null,
      active: r.active !== false,
      hasOutput: r.hasOutput ?? previous?.hasOutput ?? true,
      ...(previous?.mesManaged
        ? { mesManaged: true, mesUnavailable: previous.mesUnavailable }
        : {}),
      dailyTarget: count(
        Object.hasOwn(r, 'dailyTarget') ? r.dailyTarget : (previous?.dailyTarget ?? null),
      ),
    };
    if (row.active) {
      // A catalog rename keeps the identity; a model reassignment needs a new ID.
      if (previous && modelOf(previous) !== row.model && catalogs.models.has(modelOf(previous)))
        fail(400, 'errMapping');
      if (
        !catalogs.lines.has(row.line) ||
        !catalogs.models.has(row.model) ||
        (row.job && !catalogs.jobs.has(row.job)) ||
        row.jobs?.some((job) => !catalogs.jobs.has(job)) ||
        (row.station && !catalogs.stations.has(row.station)) ||
        (!row.job && !row.station)
      )
        fail(400, 'errMapping');
      const key = JSON.stringify(
        workspace.config.mes?.managedCatalogs
          ? [row.line, row.model, row.station]
          : [row.line, row.model, row.job, row.station],
      );
      if (combinations.has(key)) fail(400, 'errDuplicateMapping');
      combinations.add(key);
    }
    return row;
  });
  next.schedules = normalizeSchedules(data.schedules, workspace.config.schedules, fail);
  const templates = data.scheduleTemplates ?? workspace.config.scheduleTemplates ?? [];
  if (!Array.isArray(templates) || templates.length > 50) fail(400, 'errScheduleTemplates');
  const templateIds = new Set(),
    templateNames = new Set();
  next.scheduleTemplates = templates.map((template) => {
    const id = string(template?.id, 100),
      name = string(template?.name, 60);
    if (
      !/^[a-zA-Z0-9-]+$/.test(id) ||
      id === 'default' ||
      !name ||
      templateIds.has(id) ||
      templateNames.has(name.toLocaleLowerCase())
    )
      fail(400, 'errScheduleTemplates');
    templateIds.add(id);
    templateNames.add(name.toLocaleLowerCase());
    const previous =
      workspace.config.scheduleTemplates?.find((item) => item.id === id)?.schedules ||
      workspace.config.schedules;
    return { id, name, schedules: normalizeSchedules(template.schedules, previous, fail) };
  });
  const overrides = data.lineSchedules ?? workspace.config.lineSchedules ?? {};
  if (
    !overrides ||
    typeof overrides !== 'object' ||
    Array.isArray(overrides) ||
    Object.keys(overrides).length > 200
  )
    fail(400, 'errSchedule');
  next.lineSchedules = Object.create(null);
  for (const [line, schedules] of Object.entries(overrides)) {
    if (!next.lines.includes(line)) {
      if (workspace.config.lines.includes(line)) continue; // A removed line cannot leave an orphan override.
      fail(400, 'errMapping');
    }
    next.lineSchedules[line] = normalizeSchedules(
      schedules,
      schedulesForLine(workspace.config, line),
      fail,
      [
        { input: data.schedules, output: next.schedules },
        ...templates.map((template, index) => ({
          input: template.schedules,
          output: next.scheduleTemplates[index].schedules,
        })),
      ],
    );
  }
  if (
    !['delta', 'green', 'indigo', 'amber', 'rose'].includes(data.theme) ||
    !locales.includes(data.language)
  )
    fail(400, 'errPreferences');
  const monitoring = data.monitoring || workspace.config.monitoring;
  if (
    !monitoring ||
    !Array.isArray(monitoring.groups) ||
    monitoring.groups.length > 50 ||
    !Array.isArray(monitoring.rules) ||
    monitoring.rules.length > 50 ||
    !Number.isSafeInteger(monitoring.refreshSeconds) ||
    monitoring.refreshSeconds < 1 ||
    monitoring.refreshSeconds > 3600 ||
    !['all', 'gap', 'idle'].includes(monitoring.alertMode)
  )
    fail(400, 'errMonitoring');
  const unified = alertConfig(monitoring);
  if (!validAlertConfig(monitoring)) fail(400, 'errMonitoring');
  validateProductionDefaults(data, next, workspace.config, fail);
  const groupNames = new Set(),
    groupIds = new Set();
  next.monitoring = {
    groups: monitoring.groups.map((g) => {
      if (!g || typeof g !== 'object') fail(400, 'errMonitoring');
      const name = string(g.name, 60);
      if (
        !name ||
        groupNames.has(name.toLowerCase()) ||
        !Array.isArray(g.lines) ||
        g.lines.some((l) => !next.lines.includes(l))
      )
        fail(400, 'errMonitoring');
      groupNames.add(name.toLowerCase());
      const id = g.id == null ? randomUUID() : string(g.id, 80);
      if (!id || groupIds.has(id)) fail(400, 'errMonitoring');
      groupIds.add(id);
      return { id, name, lines: [...new Set(g.lines)] };
    }),
    outputSources: Object.create(null),
    unified,
    rules: [],
  };
  for (const line of next.lines) {
    const rawSource = monitoring.outputSources?.[line],
      source = newRowIds.get(rawSource) || rawSource,
      rows = next.rows.filter((r) => r.active && stationHasOutput(r) && r.line === line);
    next.monitoring.outputSources[line] =
      source === 'all'
        ? 'all'
        : rows.find((r) => r.id === source)?.id ||
          (
            rows.find((r) => r.station === 'Pack') ||
            rows.filter((r) => r.station).at(-1) ||
            rows[0]
          )?.id ||
          null;
  }
  const ruleIds = new Set();
  next.monitoring.rules = monitoring.rules.map((r) => {
    if (
      !r ||
      !['gap', 'idle'].includes(r.type) ||
      !Number.isSafeInteger(r.threshold) ||
      r.threshold < 1 ||
      r.threshold > 99999999 ||
      !['gt', 'gte'].includes(r.comparison) ||
      !lampColors.includes(r.color) ||
      typeof r.blink !== 'boolean' ||
      typeof r.enabled !== 'boolean' ||
      typeof r.id !== 'string' ||
      !r.id.trim() ||
      r.id.length > 80 ||
      ruleIds.has(r.id)
    )
      fail(400, 'errMonitoring');
    ruleIds.add(r.id);
    return {
      id: r.id,
      type: r.type,
      threshold: r.threshold,
      comparison: r.comparison,
      color: r.color,
      blink: r.blink,
      enabled: r.enabled,
    };
  });
  Object.assign(next.monitoring, {
    uiVersion: 2,
    refreshSeconds: monitoring.refreshSeconds,
    alertMode: monitoring.alertMode,
  });
  migrateRuleControls(next.monitoring);
  const unitSources =
    monitoring.unitOutputSources ?? workspace.config.monitoring.unitOutputSources ?? {};
  if (!unitSources || typeof unitSources !== 'object' || Array.isArray(unitSources))
    fail(400, 'errMonitoring');
  next.monitoring.unitOutputSources = Object.fromEntries(
    next.productionUnits.map((unit) => {
      let raw = unitSources[productionKey(unit)];
      if (
        unit.model === 'Default' &&
        raw === workspace.config.monitoring.unitOutputSources?.[productionKey(unit)] &&
        monitoring.outputSources?.[unit.line] !==
          workspace.config.monitoring.outputSources?.[unit.line]
      )
        raw = monitoring.outputSources?.[unit.line];
      const source = newRowIds.get(raw) || raw;
      return [
        productionKey(unit),
        outputSourceFor(
          {
            ...next,
            monitoring: {
              ...next.monitoring,
              unitOutputSources: source === undefined ? {} : { [productionKey(unit)]: source },
            },
          },
          unit,
        ),
      ];
    }),
  );
  next.theme = data.theme;
  next.language = data.language;
  if (data.mes && !validMesConfig(data.mes)) fail(400, 'errMesConfig');
  next.mes = normalizeMesConfig(mergeMesSettings(workspace.config, data.mes), next);
  if (!validMesConfig(next.mes)) fail(400, 'errMesConfig');
  for (const line of next.mes.lines)
    if (
      (line.outputGroupIds || []).some(
        (id) => !outputChoices(line).some((group) => group.id === id),
      )
    )
      fail(400, 'errMesOutputConfig', { line: line.name });
  projectLineStations(next, () => {
    const id = Number(
      db
        .prepare('INSERT INTO site_rows(site_id) VALUES(?) RETURNING row_id')
        .get(requestSiteId()).row_id,
    );
    next.nextRowId = Math.max(next.nextRowId, id + 1);
    return id;
  });
  if (next.rows.length > maxCurrentRows)
    fail(400, 'errRowsLimit', { limit: maxCurrentRows, count: next.rows.length });
  if (workspace.config.mes?.managedCatalogs) {
    next.mes.managedCatalogs = true;
    for (const row of next.rows) {
      const line = next.mes.lines.find((line) => line.name === row.line);
      const group = line?.groups.find(
        (group) =>
          (group.name === row.station || group.mesName === row.station) &&
          group.active !== false,
      );
      if (!group && row.active) fail(400, 'errMapping');
      if (group && !group.enabled) {
        row.active = false;
        row.mesUnavailable = true;
      } else if (group && row.mesUnavailable) {
        row.active = true;
        row.mesUnavailable = false;
      }
    }
  }
  if (
    data.mesTargetSources &&
    Object.values(data.mesTargetSources).some((mode) => mode !== 'manual')
  )
    fail(400, 'errMapping');
  delete next.mesTargetSources;
  next.version++;
  return next;
}
// Only unsaved rows may inherit the opposite shift's captured production-day defaults.
function productionDayDefaults(date, shift) {
  const defaults = buildProductionDefaults(workspace.config, shift),
    records = selectAll.all(date, shift).map(unpack),
    saved = new Set(records.map((record) => record.rowId)),
    opposite = shift === 'day' ? 'night' : 'day';
  for (const raw of selectAll.all(date, opposite)) {
    const record = unpack(raw),
      captured = record.defaultsSnapshot?.productionDay?.[shift];
    if (captured && defaults[record.rowId] && !saved.has(record.rowId))
      defaults[record.rowId] = captured;
  }
  return defaults;
}

const csvCell = (value) => {
  let s = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return '"' + s.replaceAll('"', '""') + '"';
};
const files = {
  // Explicit guide assets only; no general filesystem or documentation access.
  ...Object.fromEntries(
    [
      'setup-order',
      'site-management',
      'user-site-access',
      'login-site-selection',
      'models-and-lines',
      'issue-quick-text',
      'line-people',
      'people-by-job',
      'line-configuration',
      'daily-targets',
      'line-details',
      'production-overview',
      'seven-line-board',
      'fullscreen-adaptive-5',
      'shared-grid-numbers',
      'fullscreen-display-options',
      'line-schedules',
      'line-selection',
      'schedule-timeline',
      'unified-alerts',
      'group-trend-dense',
    ].map((name) => [`/guide-images/${name}.png`, [`../docs/images/${name}.png`, 'image/png']]),
  ),
  '/': ['index.html', 'text/html'],
  '/personal-order-ui.js': ['personal-order-ui.js', 'text/javascript'],
  '/interaction-messages.js': ['interaction-messages.js', 'text/javascript'],
  '/workflow.css': ['workflow.css', 'text/css'],
  '/overview-interactions.css': ['overview-interactions.css', 'text/css'],
  '/navigation-flyouts.js': ['navigation-flyouts.js', 'text/javascript'],
  '/app.js': ['app.js', 'text/javascript'],
  '/site-management.js': ['site-management.js', 'text/javascript'],
  '/site-messages.js': ['site-messages.js', 'text/javascript'],
  '/site-management.css': ['site-management.css', 'text/css'],
  '/pages.js': ['pages.js', 'text/javascript'],
  '/issue-presets.js': ['issue-presets.js', 'text/javascript'],
  '/production-notes.js': ['production-notes.js', 'text/javascript'],
  '/overview-filters.js': ['overview-filters.js', 'text/javascript'],
  '/i18n.js': ['i18n.js', 'text/javascript'],
  '/schedule-preview.js': ['schedule-preview.js', 'text/javascript'],
  '/alert-display.js': ['alert-display.js', 'text/javascript'],
  '/alerts.js': ['alerts.js', 'text/javascript'],
  '/monitor.js': ['monitor.js', 'text/javascript'],
  '/list-order.js': ['list-order.js', 'text/javascript'],
  '/line-picker.js': ['line-picker.js', 'text/javascript'],
  '/choice-bulk.js': ['choice-bulk.js', 'text/javascript'],
  '/source-keywords.js': ['source-keywords.js', 'text/javascript'],
  '/board-display.js': ['board-display.js', 'text/javascript'],
  '/monitor-ui.js': ['monitor-ui.js', 'text/javascript'],
  '/design-system.css': ['design-system.css', 'text/css'],
  '/dashboard.js': ['dashboard.js', 'text/javascript'],
  '/style.css': ['style.css', 'text/css'],
  '/favicon.svg': ['favicon.svg', 'image/svg+xml'],
  '/delta-logo.svg': ['delta-logo.svg', 'image/svg+xml'],
  '/workforce-settings.js': ['workforce-settings.js', 'text/javascript'],
  '/line-configuration.js': ['line-configuration.js', 'text/javascript'],
  '/mes-detail.js': ['mes-detail.js', 'text/javascript'],
  '/station-trend.js': ['station-trend.js', 'text/javascript'],
  '/production-schedules.js': ['production-schedules.js', 'text/javascript'],
  '/production-targets.js': ['production-targets.js', 'text/javascript'],
  '/production-models.js': ['production-models.js', 'text/javascript'],
  '/catalog-settings.js': ['catalog-settings.js', 'text/javascript'],
  '/mes-config.js': ['mes-config.js', 'text/javascript'],
  '/mes-settings.js': ['mes-settings.js', 'text/javascript'],
  '/mes-sync-page.js': ['mes-sync-page.js', 'text/javascript'],
  '/workforce.css': ['workforce.css', 'text/css'],
  '/help.js': ['help.js', 'text/javascript'],
  '/line-detail.js': ['line-detail.js', 'text/javascript'],
};
const manageSites = createSiteManagement({ db, auth, body, json, transaction, template });
const server = http.createServer((req, res) =>
  siteContext.run({ req, siteId: null, business: false }, async () => {
    let lang = 'zh';
    try {
      const url = new URL(req.url, 'http://localhost');
      lang =
        url.searchParams.get('lang') ||
        req.headers['accept-language']?.split(',')[0]?.split('-')[0] ||
        'zh';
      if (!locales.includes(lang)) lang = 'zh';
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Referrer-Policy', 'same-origin');
      if (['PUT', 'DELETE', 'POST', 'PATCH'].includes(req.method)) {
        const secure =
          req.socket.encrypted ||
          (process.env.BP_TRUST_PROXY === 'true' &&
            req.headers['x-forwarded-proto'] === 'https');
        if (
          req.headers.origin &&
          req.headers.origin !== `${secure ? 'https' : 'http'}://${req.headers.host}`
        )
          fail(403, 'errOrigin');
        if (!req.headers['content-type']?.startsWith('application/json')) fail(415, 'errJson');
      }
      if (req.method === 'POST' && url.pathname === '/api/auth/login') {
        const data = await body(req),
          result = auth.login(req, data.username, data.password, data);
        if (result.code) fail(result.status, result.code);
        res.setHeader('Set-Cookie', auth.cookie(req, result.token, result.rememberMe));
        return json(res, 200, { user: result.user });
      }
      if (req.method === 'POST' && url.pathname === '/api/auth/logout') {
        auth.logout(req);
        res.setHeader('Set-Cookie', auth.cookie(req, ''));
        return json(res, 200, { ok: true });
      }
      const user = auth.current(req);
      if (url.pathname.startsWith('/api/') && !user) fail(401, 'errAuth');
      if (req.method === 'GET' && url.pathname === '/api/auth/me')
        return json(res, 200, { user });
      if (req.method === 'GET' && url.pathname === '/api/sites')
        return json(res, 200, { sites: user.sites });
      if (req.method === 'POST' && url.pathname === '/api/auth/site') {
        const data = await body(req);
        return json(res, 200, { user: auth.selectSite(req, data.siteId) });
      }
      const context = siteContext.getStore();
      context.user = user;
      if (await manageSites(req, res, url)) return;
      const issueRoute = url.pathname.match(
        /^\/api\/production\/issues(?:\/([a-f0-9-]+)\/(void|edit))?$/i,
      );
      if (url.pathname.startsWith('/api/')) {
        const readPaths = [
          '/api/config',
          '/api/defaults',
          '/api/records',
          '/api/mes/status',
          '/api/mes/history',
          '/api/mes/refresh',
          '/api/production/analysis',
        ];
        const mesWritePaths = ['/api/mes/sync', '/api/mes/configuration/rebuild'];
        let permission;
        if (req.method === 'GET' && readPaths.includes(url.pathname))
          permission = 'production.read';
        else if (req.method === 'GET' && url.pathname === '/api/export')
          permission = 'data.export';
        else if (req.method === 'POST' && issueRoute) permission = 'issues.write';
        else if (url.pathname === '/api/production/price-rates' && req.method === 'GET')
          permission = 'pricing.manage';
        else if (
          url.pathname === '/api/settings/model-prices' &&
          ['GET', 'PUT'].includes(req.method)
        )
          permission = 'pricing.manage';
        else if (
          (req.method === 'PUT' && url.pathname === '/api/config') ||
          (req.method === 'POST' && mesWritePaths.includes(url.pathname))
        )
          permission = 'settings.manage';
        else fail(404, 'errNotFound');
        context.business = true;
        context.permission = permission;
        context.url = url;
        bindRequestSite(req, url, user);
        res.setHeader('X-Site-ID', String(user.site.id));
        requirePermission(user, permission);
      }
      if (url.pathname === '/api/production/price-rates') {
        const rates = transaction(
          () =>
            Object.fromEntries(
              scoped('SELECT model,usd_cents FROM site_model_prices WHERE site_id=:site_id')
                .all()
                .map(({ model, usd_cents }) => [model, usd_cents]),
            ),
          'DEFERRED',
        );
        return json(res, 200, { rates });
      }
      if (url.pathname === '/api/settings/model-prices') {
        const input = req.method === 'PUT' ? await body(req) : null;
        const result = transaction(
          () => {
            const storedPrices = scoped(
              'SELECT model,usd_cents FROM site_model_prices WHERE site_id=:site_id',
            );
            const rates = new Map(
              storedPrices.all().map(({ model, usd_cents }) => [model, usd_cents]),
            );
            // The picker lists every model GROUPRECORD has reported for this site,
            // including models not on the overview; other names may be typed in.
            const models = stationApiModels.all().map(({ model }) => model);
            if (req.method === 'PUT') {
              const { usd } = input || {};
              const model = typeof input?.model === 'string' ? input.model.trim() : '';
              if (
                !model ||
                model.length > 100 ||
                (usd !== null &&
                  (typeof usd !== 'string' || !/^\d{1,9}(\.\d{1,2})?$/.test(usd)))
              )
                fail(400, 'errModelPrice');
              if (usd === null) {
                scoped('DELETE FROM site_model_prices WHERE site_id=:site_id AND model=?').run(
                  model,
                );
                rates.delete(model);
              } else {
                const [whole, fraction = ''] = usd.split('.');
                const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
                scoped(`INSERT INTO site_model_prices(site_id,model,usd_cents) VALUES(:site_id,?,?)
                ON CONFLICT(site_id,model) DO UPDATE SET usd_cents=excluded.usd_cents`).run(
                  model,
                  cents,
                );
                rates.set(model, cents);
              }
            }
            return {
              prices: [...rates].map(([model, cents]) => ({ model, cents })),
              models,
            };
          },
          req.method === 'PUT' ? 'IMMEDIATE' : 'DEFERRED',
        );
        return json(res, 200, result);
      }
      if (req.method === 'GET' && url.pathname === '/api/config') {
        const result = transaction(() => {
          refreshConfig();
          return publicConfig(user);
        }, 'DEFERRED');
        return json(res, 200, result);
      }
      if (req.method === 'GET' && url.pathname === '/api/mes/status') {
        const date = url.searchParams.get('date');
        if (date !== null) scope(date, 'day');
        const result = transaction(() => {
          refreshConfig();
          return {
            ...mesStatus(db, workspace.config),
            ...(date ? { production: mesProduction(db, workspace.config, date) } : {}),
          };
        }, 'DEFERRED');
        return json(res, 200, result);
      }
      if (req.method === 'GET' && url.pathname === '/api/mes/history') {
        const kind = url.searchParams.get('kind'),
          identity = url.searchParams.get('identity');
        const offset = url.searchParams.get('offset') || '0';
        const from = url.searchParams.get('from') || null,
          to = url.searchParams.get('to') || null;
        if (from) scope(from, 'day');
        if (to) scope(to, 'day');
        if (from && to && from > to) fail(400, 'errScope');
        if (
          kind !== 'station' ||
          !identity ||
          identity.length > 240 ||
          !/^\d+$/.test(offset) ||
          Number(offset) > 100000
        )
          fail(400, 'errScope');
        const result = transaction(() => {
          const job = scoped(
            'SELECT identity FROM mes_sync_jobs WHERE site_id=:site_id AND kind=? AND identity=?',
          ).get(kind, identity);
          if (!job) fail(404, 'errNotFound');
          const where = `WHERE site_id=:site_id AND kind=? AND identity=?
            ${from ? "AND attempted_at >= (?::date::timestamp AT TIME ZONE 'Asia/Bangkok')" : ''}
            ${to ? "AND attempted_at < ((?::date+1)::timestamp AT TIME ZONE 'Asia/Bangkok')" : ''}`;
          const parameters = [kind, identity, ...(from ? [from] : []), ...(to ? [to] : [])];
          const items =
            scoped(`SELECT attempted_at,query_date,status,error FROM mes_sync_attempts
            ${where} ORDER BY attempted_at DESC,id DESC LIMIT 20 OFFSET ?`).all(
              ...parameters,
              Number(offset),
            );
          const total = scoped(
            `SELECT count(*)::int AS total FROM mes_sync_attempts ${where}`,
          ).get(...parameters).total;
          return {
            items: items.map((item) => ({ ...item, error: publicMesError(item.error) })),
            total,
            offset: Number(offset),
            limit: 20,
          };
        }, 'DEFERRED');
        return json(res, 200, result);
      }
      if (req.method === 'POST' && issueRoute) {
        const input = await body(req);
        assertSiteInput(input, requestSiteId());
        const result = transaction(() => {
          refreshConfig();
          if (issueRoute[1]) {
            if (issueRoute[2] === 'edit')
              return editProductionIssue(db, issueRoute[1], input, user);
            if (Object.keys(input || {}).length) fail(400, 'errScope');
            return voidProductionIssue(db, issueRoute[1], user);
          }
          scope(input?.date, 'day');
          return writeProductionIssue(db, workspace.config, input, user, (date, filters) =>
            productionAnalysis(db, workspace.config, date, filters),
          );
        });
        return json(res, 200, result);
      }
      if (req.method === 'GET' && url.pathname === '/api/production/analysis') {
        const date = url.searchParams.get('date');
        scope(date, 'day');
        const filters = Object.fromEntries(
          [...url.searchParams].filter(([key]) =>
            [
              'line',
              'shift',
              'mo',
              'model',
              'group',
              'hour',
              'offset',
              'limit',
              'query',
              'sort',
              'direction',
              'presentation',
              'groups',
              'issues',
            ].includes(key),
          ),
        );
        if (filters.shift !== undefined && !['day', 'night', 'all'].includes(filters.shift))
          fail(400, 'errScope');
        if (
          filters.presentation !== undefined &&
          !['production', 'technical'].includes(filters.presentation)
        )
          fail(400, 'errScope');
        if (filters.hour !== undefined && !/^(\d|1\d|2[0-3])$/.test(filters.hour))
          fail(400, 'errScope');
        if (filters.groups !== undefined) {
          if (
            filters.presentation !== 'production' ||
            filters.group !== undefined ||
            filters.groups.length > 20000
          )
            fail(400, 'errScope');
          try {
            filters.groups = JSON.parse(filters.groups);
          } catch {
            fail(400, 'errScope');
          }
          if (
            !Array.isArray(filters.groups) ||
            filters.groups.length > 200 ||
            filters.groups.some(
              (group) => typeof group !== 'string' || !group.trim() || group.length > 200,
            ) ||
            new Set(filters.groups).size !== filters.groups.length
          )
            fail(400, 'errScope');
        }
        if (filters.issues !== undefined) {
          if (filters.presentation !== 'production' || filters.issues.length > 10000)
            fail(400, 'errScope');
          try {
            filters.issues = JSON.parse(filters.issues);
          } catch {
            fail(400, 'errScope');
          }
          if (
            !Array.isArray(filters.issues) ||
            filters.issues.length > 50 ||
            new Set(filters.issues).size !== filters.issues.length ||
            filters.issues.some((id) => typeof id !== 'string' || !id.trim() || id.length > 80)
          )
            fail(400, 'errScope');
        }
        if (
          (filters.query?.length || 0) > 160 ||
          (filters.sort &&
            !['line', 'mo', 'model', 'group', 'section', 'quantity', 'fetchedAt'].includes(
              filters.sort,
            )) ||
          (filters.direction && !['asc', 'desc'].includes(filters.direction))
        )
          fail(400, 'errScope');
        for (const key of ['offset', 'limit'])
          if (
            filters[key] !== undefined &&
            (!/^\d+$/.test(filters[key]) || Number(filters[key]) > 100000)
          )
            fail(400, 'errScope');
        return json(
          res,
          200,
          transaction(() => {
            refreshConfig();
            const analysis = productionAnalysis(db, workspace.config, date, filters);
            if (
              filters.groups?.some(
                (group) =>
                  !collectionConfig(workspace.config, 'collection').mes.lines.some((line) =>
                    line.groups.some((item) => item.mesName === group),
                  ),
              )
            )
              fail(400, 'errScope');
            return analysis;
          }, 'DEFERRED'),
        );
      }
      if (req.method === 'GET' && url.pathname === '/api/mes/refresh') {
        const id = url.searchParams.get('id');
        if (!/^[a-f0-9-]{36}$/.test(id || '')) fail(400, 'errScope');
        return json(
          res,
          200,
          transaction(() => {
            refreshConfig();
            const name = url.searchParams.get('line');
            const line =
              name === null
                ? undefined
                : workspace.config.mes.lines.find((line) => line.name === name);
            if (name !== null && !line) fail(400, 'errScope');
            return mesRefreshState(db, id, line);
          }, 'DEFERRED'),
        );
      }
      if (req.method === 'POST' && url.pathname === '/api/mes/sync') {
        const input = await body(req);
        if (
          !input ||
          typeof input !== 'object' ||
          Array.isArray(input) ||
          Object.keys(input).some((key) => !['date', 'line', 'shift'].includes(key)) ||
          (Object.hasOwn(input, 'line') &&
            (typeof input.line !== 'string' || !input.line.trim())) ||
          (Object.hasOwn(input, 'shift') &&
            (!Object.hasOwn(input, 'line') || !['day', 'night', 'all'].includes(input.shift)))
        )
          fail(400, 'errScope');
        const date =
          input.date ||
          new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Bangkok',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
          }).format(new Date());
        scope(date, 'day');
        const result = transaction(() => {
          refreshConfig();
          if (input.line !== undefined && !workspace.config.lines.includes(input.line))
            fail(400, 'errScope');
          const cooldown = db
            .prepare(
              `SELECT max(next_due_at) AS until FROM mes_sync_jobs
            WHERE kind='station' AND active=true AND status='error' AND error='MES HTTP 429' AND next_due_at>now()`,
            )
            .get().until;
          if (cooldown) return { queued: 0, status: 'cooldown', retryAt: cooldown };
          const refresh = queueMesRefresh(db, workspace.config, date, {
            line: input.line,
            shift: input.shift,
          });
          if (input.line !== undefined)
            db.prepare(
              'INSERT INTO security_audit(actor_id,site_id,action,details,created_at) VALUES(?,?,?,?,?)',
            ).run(
              user.id,
              requestSiteId(),
              'mes_sync_line',
              JSON.stringify({
                line: input.line,
                date,
                shift: input.shift || 'all',
                refreshId: refresh.id,
                status: refresh.status,
              }),
              new Date().toISOString(),
            );
          audit.run(
            user.username,
            'mes_sync',
            null,
            null,
            null,
            workspace.config.version,
            new Date().toISOString(),
          );
          return refresh;
        });
        if (result.id) mesSync.wake();
        return json(res, 202, result);
      }
      if (req.method === 'POST' && url.pathname === '/api/mes/configuration/rebuild') {
        const input = await body(req);
        const result = transaction(() => {
          refreshConfig();
          if (input.version !== workspace.config.version) fail(409, 'errConfigConflict');
          db.prepare(
            'INSERT INTO mes_configuration_backups(site_id,config,reason) VALUES(?,?,?)',
          ).run(
            requestSiteId(),
            JSON.stringify(workspace.config),
            'Explicit API configuration rebuild',
          );
          const sources = db.prepare(catalogSourcesSql.replace('$1', '?')).all(requestSiteId());
          if (!sources.some((source) => source.normalized?.models?.length))
            fail(400, 'errMesConfig');
          const rebuilt = deriveMesCatalog(
            workspace.config,
            sources,
            () =>
              db
                .prepare('INSERT INTO site_rows(site_id) VALUES(?) RETURNING row_id')
                .get(requestSiteId()).row_id,
            { resetJobs: true },
          );
          if (!rebuilt.models.length) fail(400, 'errMesConfig');
          rebuilt.version++;
          db.prepare('UPDATE site_settings SET value=? WHERE site_id=?').run(
            JSON.stringify(rebuilt),
            requestSiteId(),
          );
          workspace.config = rebuilt;
          return publicConfig(user);
        });
        return json(res, 200, result);
      }
      if (req.method === 'GET' && url.pathname === '/api/defaults') {
        const date = url.searchParams.get('date'),
          shift = url.searchParams.get('shift');
        scope(date, shift);
        const result = transaction(() => {
          refreshConfig();
          const defaults = productionDayDefaults(date, shift);
          const config = collectionConfig(workspace.config);
          const ids = new Set(config.rows.map((row) => row.id));
          return {
            date,
            shift,
            configVersion: workspace.config.version,
            rows: Object.fromEntries(
              Object.entries(defaults).filter(([id]) => ids.has(Number(id))),
            ),
          };
        }, 'DEFERRED');
        return json(res, 200, result);
      }
      if (req.method === 'PUT' && url.pathname === '/api/config') {
        const data = await body(req, 5 * 1024 * 1024);
        let intervalChanged = false;
        const result = transaction(() => {
          refreshConfig();
          const previousIntervals = workspace.config.mes?.intervals;
          const next = validateConfig(data);
          for (const kind of ['station']) {
            const interval = next.mes?.intervals?.[kind];
            if (interval && interval !== previousIntervals?.[kind]) {
              intervalChanged = true;
              db.prepare(
                `UPDATE mes_sync_jobs SET next_due_at=COALESCE(last_success_at,last_attempt_at)+(?::int*interval '1 second')
                WHERE site_id=? AND kind=? AND active=true AND last_attempt_at IS NOT NULL
                  AND status NOT IN ('running','error') AND refresh_pending=false`,
              ).run(interval, requestSiteId(), kind);
            }
          }
          scoped('UPDATE site_settings SET value=? WHERE site_id=:site_id').run(
            JSON.stringify(next),
          );
          workspace.config = next;
          audit.run(
            user.username,
            'settings',
            null,
            null,
            null,
            workspace.config.version,
            new Date().toISOString(),
          );
          return publicConfig(user);
        });
        if (intervalChanged) mesSync.wake();
        return json(res, 200, result);
      }
      if (req.method === 'GET' && ['/api/records', '/api/export'].includes(url.pathname)) {
        const date = url.searchParams.get('date'),
          shift = url.searchParams.get('shift');
        scope(date, shift);
        const snapshot = transaction(() => {
          refreshConfig();
          if (workspace.config.mes?.hourly) {
            return {
              ...hourlyMesReport(db, publicConfig(user), date, shift),
            };
          }
          const defaults = productionDayDefaults(date, shift);
          const records = projectMesOutput(
            db,
            workspace.config,
            date,
            shift,
            selectAll.all(date, shift).map(unpack),
            defaults,
          );
          const reportConfig = collectionConfig(publicConfig(user));
          const visibleIds = new Set([
            ...reportConfig.rows.map((row) => row.id),
            ...records.map((record) => record.rowId),
          ]);
          const visibleEntries = (entries) =>
            Object.fromEntries(
              Object.entries(entries).filter(([id]) => visibleIds.has(Number(id))),
            );
          return {
            records,
            defaults: visibleEntries(defaults),
            reportConfig,
            activity: visibleEntries(
              Object.fromEntries(
                scoped(
                  'SELECT row_id,last_increase_at,total_actual FROM production_activity WHERE date=? AND shift=? AND site_id=:site_id',
                )
                  .all(date, shift)
                  .map((r) => [
                    r.row_id,
                    { lastIncreaseAt: r.last_increase_at, totalActual: r.total_actual },
                  ])
                  .concat(
                    records
                      .filter((record) => record.source === 'MES')
                      .map((record) => [record.rowId, record.activity]),
                  ),
              ),
            ),
          };
        }, 'DEFERRED');
        const { records } = snapshot;
        if (url.pathname === '/api/records')
          return json(res, 200, {
            records,
            activity: snapshot.activity,
            defaults: snapshot.defaults,
            ...(snapshot.reportConfig ? { reportConfig: snapshot.reportConfig } : {}),
            serverTime: Date.now(),
            configVersion: workspace.config.version,
          });
        const t = (key, params) => translate(lang, key, params),
          line = url.searchParams.get('line'),
          groupId = url.searchParams.get('group'),
          group = workspace.config.monitoring.groups.find((g) => g.id === groupId);
        if (groupId && !group) fail(400, 'errMonitoring');
        const configRows = (snapshot.reportConfig || workspace.config).rows;
        const configIds = new Set(configRows.map((r) => r.id));
        const exportRows = configRows
          .filter((r) => r.active || records.some((v) => v.rowId === r.id))
          .map((r) => records.find((v) => v.rowId === r.id)?.rowSnapshot || r)
          // Removed mappings keep their reports through the stored row snapshot.
          .concat(
            records
              .filter((v) => !configIds.has(v.rowId) && v.rowSnapshot)
              .map((v) => ({ ...v.rowSnapshot, id: v.rowId })),
          )
          .filter(
            (r) =>
              stationInCollection(
                workspace.config,
                workspace.config.mes.lines.find((line) => line.name === r.line),
                r.station,
                undefined,
                'output',
              ) &&
              (!line || r.line === line || productionKey(r) === line) &&
              (!group || group.lines.includes(r.line)),
          );
        const rows = [
          [
            t('reportDate'),
            t('shift'),
            t('plant'),
            t('line'),
            t('job'),
            t('station'),
            t('dayTeam'),
            t('nightTeam'),
            t('dailyTarget'),
            t('dailyActual'),
            t('dailyGap'),
            t('owner'),
            t('timeSlot'),
            t('target'),
            t('actual'),
            t('gap'),
            t('issue'),
            'Model',
          ],
        ];
        for (const row of exportRows) {
          const r = records.find((r) => r.rowId === row.id) || snapshot.defaults[row.id];
          const slots = reportSchedule(
            snapshot.reportConfig || workspace.config,
            row.line,
            shift,
            date,
            r?.slots || [],
          );
          const actuals = slots
            .map((slot) => r?.slots.find((saved) => saved.id === slot.id)?.actual)
            .filter((value) => value != null);
          const actual = actuals.length ? actuals.reduce((sum, value) => sum + value, 0) : null;
          for (const slot of slots) {
            const m = r?.slots.find((s) => s.id === slot.id);
            rows.push([
              date,
              t(shift),
              row.plant,
              row.line,
              row.job,
              row.station,
              r?.dayTeam,
              r?.nightTeam,
              r?.dailyTarget,
              actual,
              actual !== null && r?.dailyTarget != null ? actual - r.dailyTarget : null,
              r?.owner,
              `${slot.start}-${slot.end}${slot.dayOffset ? ' (+1)' : ''}`,
              m?.target,
              m?.actual,
              m?.actual != null && m?.target != null ? m.actual - m.target : null,
              m?.issue,
              modelOf(row),
            ]);
          }
        }
        res.writeHead(200, {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="BP9-${date}-${shift}-${lang}.csv"`,
          'Cache-Control': 'no-store',
        });
        return res.end('\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n'));
      }
      const staticFile = files[url.pathname] || (resolvePage(url.pathname) ? files['/'] : null);
      if (req.method === 'GET' && staticFile) {
        const [file, type] = staticFile;
        const asset = staticAsset(file);
        if (req.headers['if-none-match'] === asset.etag) {
          res.writeHead(304, { ETag: asset.etag, 'Cache-Control': 'no-cache' });
          return res.end();
        }
        res.writeHead(200, {
          ETag: asset.etag,
          'Content-Type': type.startsWith('image/') ? type : `${type}; charset=utf-8`,
          'Cache-Control': 'no-cache',
          'Content-Security-Policy':
            "default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'",
        });
        return res.end(asset.body);
      }
      fail(404, 'errNotFound');
    } catch (error) {
      if (['55P03', '57014', '40P01', '40001'].includes(error.code)) {
        error.status = 503;
        error.code = 'errBusy';
      }
      if (!error.status) {
        console.error(error);
        error.code = 'errServer';
      }
      json(res, error.status || 500, {
        error: translate(lang, error.code || 'errServer', error.params),
        code: error.code || 'errServer',
        params: error.params || {},
      });
    }
  }),
);
// Use an uncommon application port; PORT still supports site-specific deployment.
const port = Number(process.env.PORT || 43871);
server.listen(port, '0.0.0.0', () =>
  console.log(
    `BP PULSE running at http://localhost:${port}\nPostgreSQL: ${db.options.database} / ${db.options.schema}`,
  ),
);
mesSync = startMesWorker();
server.on('error', (error) => {
  console.error(error.message);
  process.exitCode = 1;
  db.close();
  void mesSync.stop();
});
for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, () =>
    server.close(async () => {
      await mesSync.stop();
      db.close();
      process.exit(0);
    }),
  );
