import { createHash } from 'node:crypto';
import { requestSiteId } from './site-access.mjs';
import { readProductionIssues } from './production-notes.mjs';
import {
  normalizeMesConfig,
  collectionConfig,
  outputStationGroups,
  explicitOutput,
} from './public/mes-config.js';
import {
  scheduleFor,
  mesClockSchedules,
  mesReportHours,
  productionDate,
  isArchivedProductionDate,
} from './public/production-schedules.js';
import { productionKey, outputSourceFor } from './public/production-models.js';
import { buildProductionDefaults } from './production-defaults.mjs';
import {
  modelDailyTarget as targetForModel,
  capturedDailyTarget,
} from './public/production-targets.js';
import { hourlyTargets, mesModelName } from './mes-identities.mjs';
import { productionAnalysis } from './mes-analysis.mjs';
import {
  stationFactKey,
  stationFactOwners,
  stationObservationActivity,
} from './mes-adapter.mjs';
export { hourlyTargets, mesModelName } from './mes-identities.mjs';

const rowId = (lineId, groupId, model) =>
  -Number.parseInt(
    createHash('sha256')
      .update(JSON.stringify([lineId, groupId, model]))
      .digest('hex')
      .slice(0, 12),
    16,
  ) - 1;

function explicitOutputs(config) {
  if (!config.mes?.lines?.some((line) => !explicitOutput(line))) return config;
  return {
    ...config,
    mes: {
      ...config.mes,
      lines: config.mes.lines.map((line) => {
        if (explicitOutput(line)) return line;
        const ids = outputStationGroups(config, line).map((group) => group.id);
        return ids.length ? { ...line, outputGroupIds: ids } : line;
      }),
    },
  };
}

/** Separate reporting configuration keeps original editable schedules and all
 * manual backend records intact. Only recognized MES groups become report rows. */
export function hourlyMesReport(db, sourceConfig, date, shift, now = Date.now()) {
  // Every station of a line is reported (details list them all); line totals
  // still add only the chosen output stations.
  // Report rows are virtual and cannot resolve legacy row IDs, so legacy output
  // choices become explicit station lists before every station is collected.
  sourceConfig = collectionConfig(explicitOutputs(sourceConfig), 'collection');
  const mes = normalizeMesConfig(sourceConfig.mes, sourceConfig);
  const evidence = mes.managedCatalogs
    ? productionAnalysis(db, sourceConfig, date, { shift }, now, 'collection')
    : null;
  const evidenceCells = new Map(
    (evidence?.stationHours || []).map((cell) => [
      JSON.stringify([cell.line, cell.model, cell.group, cell.hour]),
      cell,
    ]),
  );
  const sources = db
    .prepare(
      `SELECT identity,query_date,normalized,synced_at,payload->'request' AS request
    FROM mes_snapshots WHERE site_id=? AND kind='station' AND query_date BETWEEN ? AND ? AND normalized IS NOT NULL`,
    )
    .all(
      requestSiteId(),
      date.replaceAll('-', ''),
      productionDate(Date.parse(date + 'T00:00:00+07:00') + 86400000).replaceAll('-', ''),
    );
  const config = structuredClone(sourceConfig);
  Object.assign(config, {
    mesReporting: true,
    rows: [],
    lines: [...sourceConfig.lines],
    models: [],
    stations: [],
    productionUnits: [],
    lineSchedules: {},
    mesTargetSchedules: {},
    lineAvailability: {},
  });
  const jobs = db
    .prepare('SELECT * FROM mes_sync_jobs WHERE site_id=? AND active=true')
    .all(requestSiteId());
  for (const name of config.lines) {
    const line = mes.lines.find((item) => item.name === name);
    const issues = [];
    const groups =
      line?.groups.filter((group) => group.enabled && group.active !== false) || [];
    if (!mes.enabled || !line?.enabled) issues.push('lineDisabled');
    if (!groups.length && line?.stationCollectionMode !== 'output')
      issues.push('lineNotConfigured');
    if (
      line?.stationCollectionMode === 'output' &&
      !outputStationGroups(sourceConfig, line).length
    )
      issues.push('lineOutputNotConfigured');
    const related = jobs.filter(
      (job) =>
        job.kind === 'station' &&
        // One job per line collects every station of the line.
        (job.identity === line?.id || job.request?.lineId === line?.id),
    );
    if (related.some((job) => job.status === 'error')) issues.push('lineApiFailed');
    else if (
      related.some(
        (job) =>
          job.last_success_at &&
          now - Date.parse(job.last_success_at) > mes.intervals[job.kind] * 1000,
      )
    )
      issues.push('lineApiStale');
    if (evidence?.stationHours.some((cell) => cell.line === name && !cell.complete))
      issues.push('lineDataIncomplete');
    config.lineAvailability[name] = issues;
    config.lineSchedules[name] = mesClockSchedules(sourceConfig, name);
  }
  config.monitoring = { ...config.monitoring, outputSources: {}, unitOutputSources: {} };
  const records = [],
    defaults = {},
    activity = {};
  const currentDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(now));
  for (const line of mes.lines.filter((line) => line.enabled)) {
    const selectedSources = sources
      .filter(
        (source) =>
          source.request.factory === mes.factory &&
          source.request.lineId === line.id &&
          (date < currentDate || source.request.lineName === line.mesName) &&
          line.groups.some(
            (group) =>
              (group.id === source.identity ||
                (source.request.lineName === line.mesName &&
                  group.mesName === source.request.groupName)) &&
              group.enabled &&
              group.active !== false,
          ),
      )
      .sort((a, b) => (a.query_date || date).localeCompare(b.query_date || date));
    const owners = stationFactOwners(selectedSources);
    const byGroup = new Map();
    for (const source of selectedSources) {
      const group = line.groups.find(
        (group) => group.id === source.identity || group.mesName === source.request.groupName,
      );
      const previous = byGroup.get(group.id);
      const sections = (source.normalized.sections || source.normalized.events || [])
        .filter((item) => {
          const owner = owners.get(stationFactKey(source, item.id));
          return !owner || owner.source === source || owner.ambiguous;
        })
        .map((item) => ({ ...item, fetchedAt: item.fetchedAt || source.synced_at }));
      byGroup.set(group.id, {
        ...source,
        identity: group.id,
        normalized: {
          ...source.normalized,
          observations: [
            ...(previous?.normalized.observations || []),
            ...(source.normalized.observations || []),
          ],
          context: previous?.normalized.context || source.normalized.context,
          modelAliases: {
            ...previous?.normalized.modelAliases,
            ...source.normalized.modelAliases,
          },
          sections: [...(previous?.normalized.sections || []), ...sections],
        },
      });
    }
    const snapshots = [...byGroup.values()].sort(
      (a, b) =>
        line.groups.findIndex((group) => group.id === a.identity) -
        line.groups.findIndex((group) => group.id === b.identity),
    );
    if (!snapshots.length) continue;
    const observedModels = new Set(
      snapshots.flatMap((source) =>
        (source.normalized.sections || source.normalized.events || []).map(
          (item) => item.model,
        ),
      ),
    );
    const aliases = Object.assign(
      {},
      ...snapshots.map((source) => source.normalized.modelAliases || {}),
    );
    // A suffix can be part of the upstream model identity, such as "-B".
    // Preserve observed codes before applying legacy display-description aliases.
    for (const model of observedModels) aliases[model] = model;
    const currentUnits = (sourceConfig.productionUnits || []).filter(
      (unit) => unit.line === line.name,
    );
    const factModels = new Set(
      snapshots.flatMap((source) =>
        (source.normalized.sections || source.normalized.events || []).map(
          (item) => item.model,
        ),
      ),
    );
    for (const model of factModels)
      if (model && !currentUnits.some((unit) => mesModelName(unit.model, aliases) === model))
        currentUnits.push({ line: line.name, model, dailyTarget: null });
    const schedules = mesClockSchedules(sourceConfig, line.name);
    const windows = mesReportHours(sourceConfig, line.name, date, shift);
    const liveDefaults = {
      day: buildProductionDefaults(sourceConfig, 'day'),
      night: buildProductionDefaults(sourceConfig, 'night'),
    };
    config.lineSchedules[line.name] = schedules;
    config.mesTargetSchedules[line.name] = scheduleFor(sourceConfig, line.name, 'all');
    for (const unit of currentUnits) {
      const model = mesModelName(unit.model, aliases);
      if (!observedModels.has(model)) continue;
      // Two display units resolving to the same source model are ambiguous.
      if (
        currentUnits.filter((other) => mesModelName(other.model, aliases) === model).length !==
        1
      )
        continue;
      const unitRows = [];
      for (const source of snapshots) {
        const group = line.groups.find((group) => group.id === source.identity);
        const items = source.normalized.sections || source.normalized.events || [];
        const matching = items.filter((item) => item.model === model);
        const id = rowId(line.id, group.id, unit.model);
        const mapping = sourceConfig.rows.find(
          (row) =>
            !row.deleted &&
            row.line === line.name &&
            row.model === unit.model &&
            row.station === group.name,
        );
        const row = {
          id,
          line: line.name,
          model: unit.model,
          mesModelCode: model,
          station: group.name,
          job: mapping?.job || '',
          active: true,
          hasOutput: mapping?.hasOutput !== false,
          mesSource: true,
        };
        const captured = isArchivedProductionDate(sourceConfig, line.name, date, now)
          ? source.normalized.context
          : null;
        const modelDailyTarget = captured
          ? capturedDailyTarget(captured, unit)
          : targetForModel(sourceConfig, line.name, unit.model);
        const targets = hourlyTargets(
          captured?.schedule || scheduleFor(sourceConfig, line.name, 'all'),
          modelDailyTarget,
        );
        if (captured?.historicalPlanUnknown) targets.fill(null);
        const slots = windows.map((slot) => {
          const { hour, startAt: start, endAt: end } = slot;
          const hourItems = matching.filter((item) => {
            const at = Date.parse(item.start || item.timestamp);
            return at >= start && at < end;
          });
          const known =
            start < now &&
            hourItems.every(
              (item) =>
                Date.parse(item.fetchedAt) >= start &&
                (end > now || Date.parse(item.fetchedAt) >= end),
            );
          const quantity = hourItems.reduce((sum, item) => sum + item.quantity, 0);
          return {
            ...slot,
            target: targets[hour],
            actual: evidence
              ? (evidenceCells.get(
                  JSON.stringify([line.name, model, source.request.groupName, hour]),
                )?.actual ?? null)
              : known && hourItems.length
                ? quantity
                : null,
            issue: '',
            mesSource: true,
          };
        });
        const target = slots.every((slot) => slot.target === null)
          ? null
          : slots.reduce((sum, slot) => sum + (slot.target ?? 0), 0);
        const dayPreset = captured
          ? captured.defaults?.day?.[mapping?.id]
          : liveDefaults.day[mapping?.id];
        const nightPreset = captured
          ? captured.defaults?.night?.[mapping?.id]
          : liveDefaults.night[mapping?.id];
        const initial = {
          rowId: id,
          dayTeam: dayPreset?.dayTeam || '',
          nightTeam: nightPreset?.nightTeam || '',
          owner: dayPreset?.owner || '',
          personnel: dayPreset?.personnel,
          sourceDailyTarget: modelDailyTarget,
          dailyTarget: target,
          slots: slots.map((slot) => ({ ...slot, actual: null })),
          configVersion: sourceConfig.version,
        };
        const last =
          matching
            .filter(
              (item) =>
                item.quantity > 0 &&
                slots.some((slot) => {
                  const at = Date.parse(item.start || item.timestamp);
                  return at >= slot.startAt && at < slot.endAt;
                }),
            )
            .map((item) => item.lastIncreaseAt ?? item.timestamp)
            .sort()
            .at(-1) || null;
        const record = {
          ...initial,
          slots,
          rowSnapshot: row,
          version: 0,
          source: 'MES',
          updatedAt: source.synced_at,
          activity: {
            lastIncreaseAt: last,
            ...stationObservationActivity([source], model, now),
            totalActual: slots.reduce((sum, slot) => sum + (slot.actual ?? 0), 0),
          },
        };
        records.push(record);
        defaults[id] = initial;
        activity[id] = record.activity;
        unitRows.push(row);
        config.rows.push(row);
      }
      if (unitRows.length) {
        config.productionUnits.push({
          ...structuredClone(unit),
          dailyTarget: targetForModel(sourceConfig, line.name, unit.model),
        });
        // The chosen output stations decide directly; a newly reported station needs
        // no saved row. No guessing: a line without a choice stays unconfigured.
        const chosen = explicitOutput(line)
          ? outputStationGroups(sourceConfig, line).map((group) => group.name)
          : [
              sourceConfig.rows.find((row) => row.id === outputSourceFor(sourceConfig, unit))
                ?.station,
            ];
        const output = unitRows.find((row) => chosen.includes(row.station)) ?? null;
        config.monitoring.unitOutputSources[productionKey(unit)] = output?.id ?? null;
        config.monitoring.outputSources[line.name] = output?.id ?? null;
      }
    }
  }
  config.models = [...new Set(config.rows.map((row) => row.model))];
  config.stations = [...new Set(config.rows.map((row) => row.station))];
  for (const name of config.lines)
    if (
      !records.some(
        (record) =>
          record.rowSnapshot.line === name && record.slots.some((slot) => slot.actual !== null),
      )
    )
      config.lineAvailability[name].push('lineNoApiData');
  config.schedules =
    config.lineSchedules[config.lines[0]] || mesClockSchedules(sourceConfig, null);
  config.monitoring.groups = (config.monitoring.groups || [])
    .map((group) => ({
      ...group,
      lines: group.lines.filter((line) => config.lines.includes(line)),
    }))
    .filter((group) => group.lines.length);
  const notes = readProductionIssues(db, sourceConfig, date);
  config.productionIssues = notes.filter(
    (entry) =>
      !entry.voided &&
      (records.some((record) => record.rowSnapshot.line === entry.line)
        ? records.some(
            (record) =>
              record.rowSnapshot.line === entry.line &&
              record.slots.some((slot) => slot.startAt === entry.startAt),
          )
        : mesReportHours(sourceConfig, entry.line, date, shift).some(
            (hour) => hour.startAt === entry.startAt,
          )),
  );
  return { reportConfig: config, records, defaults, activity };
}
