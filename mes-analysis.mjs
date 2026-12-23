import { modelDailyTarget, capturedDailyTarget } from './public/production-targets.js';
import { stationFactKey, stationFactOwners } from './mes-adapter.mjs';
import { hourlyTargets, mesModelName } from './mes-identities.mjs';
import {
  scheduleFor,
  mesReportHours,
  productionDate,
  isArchivedProductionDate,
} from './public/production-schedules.js';
import { requestSiteId } from './site-access.mjs';
import { readProductionIssues } from './production-notes.mjs';
import { issuePresets } from './public/issue-presets.js';
import {
  collectionConfig,
  collectionGroups,
  explicitOutput,
  outputStationGroups,
  stationInCollection,
} from './public/mes-config.js';

const identity = (row) =>
  JSON.stringify([
    row.LINE_NAME,
    row.GROUP_NAME,
    row.MO_NUMBER,
    row.MODEL_NAME,
    row.WORK_DATE,
    row.SECTION,
  ]);
const quantity = (value) => Number.isSafeInteger(value) && value >= 0;
const sourceFields = [
  'LINE_NAME',
  'GROUP_NAME',
  'MO_NUMBER',
  'MODEL_NAME',
  'WORK_DATE',
  'SECTION',
  'PASS_QTY',
  'LASTDATE',
];
export const pickFields = (row, fields = sourceFields) =>
  Object.fromEntries(
    fields.filter((key) => Object.hasOwn(row, key)).map((key) => [key, row[key]]),
  );
const sum = (items, value) => items.reduce((total, item) => total + value(item), 0);
const keyOf = (item) => JSON.stringify([item.line, item.mo, item.model, item.group, item.hour]);

/** Presentation zeros never replace stored evidence or affect overview alerts. */
function stationProductionAnalysis({
  config,
  date,
  shift,
  filters,
  available,
  selected,
  linePlans,
  lineWindows,
  now,
  notes,
  issueChoices,
}) {
  const requested = filters.groups ?? (filters.group ? [filters.group] : null);
  available = {
    ...available,
    issues: issueChoices,
    hours: (lineWindows.get(filters.line) || lineWindows.values().next().value || []).map(
      ({ hour, start, calendarDate }) => ({ hour, start, calendarDate }),
    ),
  };
  const chosen = config.mes.lines
    .filter((line) => !filters.line || line.name === filters.line)
    .flatMap((line) => {
      // By default details show the line's keyword detail stations (set daily at
      // 08:00); without them no station is shown until one is chosen. Output
      // stations are marked: only they add up to the line total.
      const output = new Set(outputStationGroups(config, line).map((group) => group.id));
      const defaults = new Set(line.detailGroupIds || []);
      return (
        requested === null
          ? collectionGroups(config, line).filter((group) => defaults.has(group.id))
          : line.groups.filter((group) => requested.includes(group.mesName))
      ).map((group) => ({
        line: line.name,
        group: group.mesName,
        name: group.name,
        output: output.has(group.id),
      }));
    });
  const valid = selected.filter(
    (row) =>
      row.included &&
      chosen.some((station) => station.line === row.line && station.group === row.group),
  );
  const stationSeries = chosen
    .sort((a, b) => a.line.localeCompare(b.line, 'en', { numeric: true, sensitivity: 'base' }))
    .map((station) => {
      const plan = linePlans.get(station.line);
      const evidence = valid.filter(
        (row) => row.line === station.line && row.group === station.group,
      );
      const hours = (lineWindows.get(station.line) || [])
        .filter((hour) => filters.hour === undefined || hour.hour === Number(filters.hour))
        .map((hour) => {
          const rows = evidence.filter((row) => row.hour === hour.hour);
          const received = rows.length > 0;
          const future = hour.startAt >= now;
          const actual = future ? 0 : sum(rows, (row) => row.quantity);
          const target = plan?.known && plan.units ? plan.targets[hour.hour] : null;
          const state = future
            ? 'future'
            : !received
              ? 'missing'
              : actual === 0
                ? 'zero'
                : hour.endAt > now
                  ? 'partial'
                  : 'received';
          return {
            ...hour,
            actual,
            hourActual: actual,
            target,
            received: received && !future,
            partial: !future && hour.endAt > now,
            state,
            gap: target === null ? null : actual - target,
            achievement: target > 0 ? (actual / target) * 100 : null,
          };
        });
      let actualTotal = 0,
        targetTotal = 0;
      const cumulative = hours.map((hour) => {
        actualTotal += hour.actual;
        if (hour.target !== null) targetTotal += hour.target;
        return {
          ...hour,
          actual: actualTotal,
          target: hour.target === null ? null : targetTotal,
        };
      });
      const target =
        hours.length && hours.every((hour) => hour.target !== null) ? targetTotal : null;
      return { ...station, hours, cumulative, actual: actualTotal, target };
    });
  const withinScope = (entry) =>
    stationSeries.some(
      (station) =>
        station.line === entry.line &&
        (!entry.group_id || station.group === entry.group) &&
        station.hours.some((hour) => hour.startAt === entry.startAt),
    ) &&
    (!filters.model || entry.model === null || entry.model === filters.model) &&
    (!filters.mo || entry.mo === null || entry.mo === filters.mo);
  const issueHistory = notes.filter(withinScope);
  // One station shows its own hours; several stations of one line show the summed
  // output stations, because the plan target belongs to the line, not to a station.
  const counted =
    stationSeries.length === 1
      ? stationSeries
      : stationSeries.filter((station) => station.output);
  const lineHours =
    counted.length && counted.every((station) => station.line === counted[0].line)
      ? counted[0].hours.map((hour, index) => {
          const actual = sum(counted, (station) => station.hours[index].actual);
          const received = counted.some((station) => station.hours[index].received);
          const state =
            hour.state === 'future'
              ? 'future'
              : !received
                ? 'missing'
                : actual === 0
                  ? 'zero'
                  : hour.partial
                    ? 'partial'
                    : 'received';
          return {
            ...hour,
            actual,
            hourActual: actual,
            received,
            state,
            gap: hour.target === null ? null : actual - hour.target,
            achievement: hour.target > 0 ? (actual / hour.target) * 100 : null,
          };
        })
      : [];
  let runningActual = 0,
    runningTarget = 0;
  const lineCumulative = lineHours.map((hour) => {
    runningActual += hour.actual;
    if (hour.target !== null) runningTarget += hour.target;
    return {
      ...hour,
      actual: runningActual,
      target: hour.target === null ? null : runningTarget,
    };
  });
  return {
    date,
    shift,
    available,
    filters,
    stationSeries,
    issues: issueHistory.filter((entry) => !entry.voided),
    issueHistory,
    hours: lineHours,
    cumulative: lineCumulative,
  };
}

/** One GROUPRECORD read model drives detail tables, charts and exports.
 * Only explicit source zero
 * becomes zero; empty, rejected and incomplete evidence remains missing. */
export function productionAnalysis(
  db,
  config,
  date,
  filters = {},
  now = Date.now(),
  scope = 'collection',
) {
  const notes =
    filters.presentation === 'production' ? readProductionIssues(db, config, date) : null;
  const allowed = new Set(config.lines);
  const issueChoices = issuePresets(config).filter((preset) => preset.active);
  for (const entry of notes || [])
    if (allowed.has(entry.line) && !issueChoices.some((preset) => preset.id === entry.issue_id))
      issueChoices.push(entry.preset);
  if (filters.issues?.length) {
    const issueLines = new Set(
      notes
        .filter((entry) => !entry.voided && filters.issues.includes(entry.issue_id))
        .map((entry) => entry.line),
    );
    for (const line of allowed) if (!issueLines.has(line)) allowed.delete(line);
  }
  if (filters.issues?.length) {
    config = {
      ...config,
      lines: config.lines.filter((line) => allowed.has(line)),
      productionUnits: config.productionUnits.filter((unit) => allowed.has(unit.line)),
      models: [
        ...new Set(
          config.productionUnits
            .filter((unit) => allowed.has(unit.line))
            .map((unit) => unit.model)
            .filter(Boolean),
        ),
      ],
      rows: config.rows.filter((row) => allowed.has(row.line)),
      mes: { ...config.mes, lines: config.mes.lines.filter((line) => allowed.has(line.name)) },
    };
  }
  config = collectionConfig(config, scope);
  const siteId = requestSiteId(),
    queryDate = date.replaceAll('-', ''),
    nextDate = productionDate(Date.parse(date + 'T00:00:00+07:00') + 86400000).replaceAll(
      '-',
      '',
    ),
    shift = filters.shift || 'all';
  const windows = mesReportHours(config, filters.line || null, date, shift);
  const lineWindows = new Map(
    config.mes.lines.map((line) => [line.name, mesReportHours(config, line.name, date, shift)]),
  );
  const sources = db
    .prepare(
      `SELECT * FROM mes_snapshots WHERE site_id=? AND kind='station' AND query_date BETWEEN ? AND ?`,
    )
    .all(siteId, queryDate, nextDate)
    .filter((source) => source.payload?.request?.factory === config.mes.factory);
  const modelAliases = Object.fromEntries(
    sources
      .filter((source) => source.kind === 'station')
      .flatMap((source) =>
        (source.payload?.effectivePages || source.payload?.pages || []).flatMap((page) =>
          Array.isArray(page) ? page : [],
        ),
      )
      .filter((row) => typeof row?.MODEL_NAME === 'string')
      .map((row) => [row.MODEL_NAME, row.MODEL_NAME]),
  );
  if (filters.model) filters = { ...filters, model: mesModelName(filters.model, modelAliases) };
  const jobs = db
    .prepare('SELECT * FROM mes_sync_jobs WHERE site_id=? AND active=true')
    .all(siteId);
  const attempts = db
    .prepare(
      `SELECT * FROM mes_sync_attempts WHERE site_id=? AND kind='station' AND query_date BETWEEN ? AND ? AND status='error' ORDER BY attempted_at DESC LIMIT 200`,
    )
    .all(siteId, queryDate, nextDate);
  const traces = [],
    anomalies = [],
    seen = new Map();
  const outputGroups = new Map();
  for (const line of config.mes.lines) {
    const rows = config.rows.filter(
      (row) => row.line === line.name && row.active && !row.deleted,
    );
    const models = new Set([
      ...config.models,
      ...sources
        .filter((source) => source.normalized && source.payload?.request?.lineId === line.id)
        .flatMap((source) => (source.normalized.sections || []).map((item) => item.model))
        .filter(Boolean),
    ]);
    for (const model of models) {
      const choices = rows.filter(
        (row) =>
          mesModelName(row.model, modelAliases) === mesModelName(model, modelAliases) ||
          row.model === model,
      );
      const configured =
        config.monitoring?.unitOutputSources?.[JSON.stringify([line.name, model])];
      const selected = choices.find((row) => row.id === configured);
      const selectedGroup = line.groups.find((group) =>
        [group.name, group.mesName].includes(selected?.station),
      );
      outputGroups.set(
        JSON.stringify([line.mesName, mesModelName(model, modelAliases)]),
        explicitOutput(line)
          ? outputStationGroups(config, line).map((group) => group.mesName)
          : [
              selectedGroup?.mesName ||
                selected?.station ||
                line.groups.find(
                  (group) =>
                    group.enabled && group.active !== false && /packing/i.test(group.mesName),
                )?.mesName ||
                line.groups.filter((group) => group.enabled && group.active !== false).at(-1)
                  ?.mesName,
            ].filter(Boolean),
      );
    }
  }
  const addTrace = (source, raw, index, forcedReason = null) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      raw = {};
      forcedReason = 'invalid_source_fields';
    }
    const request = source.payload?.request || source.request || {};
    const line = config.mes.lines.find(
      (item) => item.id === request.lineId || item.mesName === request.lineName,
    );
    if (
      !stationInCollection(config, line, raw.GROUP_NAME || request.groupName, undefined, scope)
    )
      return;
    const hour =
      typeof raw.SECTION === 'string' && /^\d{2}:\d{2}-/.test(raw.SECTION)
        ? Number(raw.SECTION.slice(0, 2))
        : null;
    const window = (lineWindows.get(line?.name) || windows).find(
      (slot) => slot.hour === hour && slot.calendarDate.replaceAll('-', '') === raw.WORK_DATE,
    );
    // A valid source from today's early morning belongs to yesterday's night.
    // Reading adjacent stored dates must never move it to the selected night.
    if (!window && /^\d{8}$/.test(raw.WORK_DATE || '') && hour !== null && hour < 24) return;
    const sourceJob = jobs.find(
      (job) => job.kind === 'station' && job.identity === source.identity,
    );
    const syncState =
      sourceJob?.status === 'error'
        ? 'synchronization_failed'
        : sourceJob &&
            (!sourceJob.last_success_at ||
              now - Date.parse(sourceJob.last_success_at) > config.mes.intervals.station * 1000)
          ? 'source_stale'
          : 'normal';
    const trace = {
      id: `${source.identity}:${source.query_date}:${index}`,
      recordKey: identity(raw),
      sourceHash: source.source_hash,
      api: 'GROUPRECORD',
      line: line?.name || raw.LINE_NAME || request.lineName,
      mesLine: raw.LINE_NAME,
      group: raw.GROUP_NAME,
      mo: String(raw.MO_NUMBER ?? ''),
      model: raw.MODEL_NAME,
      hour,
      calendarDate: window?.calendarDate || null,
      startAt: window?.startAt ?? null,
      endAt: window?.endAt ?? null,
      section: raw.SECTION,
      quantity: quantity(raw.PASS_QTY) ? raw.PASS_QTY : null,
      sourceTime: raw.LASTDATE ?? null,
      fetchedAt:
        source.normalized?.sections?.find(
          (item) =>
            item.id ===
            JSON.stringify([
              raw.WORK_DATE,
              raw.LINE_NAME,
              raw.GROUP_NAME,
              raw.MO_NUMBER,
              raw.MODEL_NAME,
              raw.SECTION,
            ]),
        )?.fetchedAt ||
        source.synced_at ||
        source.attempted_at,
      raw: pickFields(raw, sourceFields),
      included: false,
      syncState,
      reason: forcedReason,
      // Every output station of the line counts; `outputGroup` names the first.
      outputGroups: (() => {
        const chosen = outputGroups.get(JSON.stringify([raw.LINE_NAME, raw.MODEL_NAME]));
        return chosen?.length
          ? chosen
          : outputStationGroups(config, line || { groups: [] }).map((group) => group.mesName);
      })(),
    };
    trace.outputGroup = trace.outputGroups[0] || null;
    if (
      !trace.reason &&
      (!line ||
        raw.LINE_NAME !== request.lineName ||
        raw.GROUP_NAME !== request.groupName ||
        raw.WORK_DATE !== source.query_date ||
        hour === null ||
        hour > 23 ||
        !trace.mo ||
        !trace.model ||
        trace.quantity === null)
    )
      trace.reason = 'invalid_source_fields';
    if (!trace.reason && trace.startAt >= now) trace.reason = 'future_source_period';
    const id = identity(raw);
    if (!trace.reason && seen.has(id)) {
      const previous = seen.get(id);
      if (JSON.stringify(previous.raw) === JSON.stringify(trace.raw))
        trace.reason = 'duplicate_source_record';
      else {
        trace.reason = 'conflicting_source_records';
        previous.included = false;
        previous.reason = 'conflicting_source_records';
      }
    }
    if (!trace.reason) {
      trace.included = true;
      seen.set(id, trace);
    }
    traces.push(trace);
  };
  const owners = stationFactOwners(sources.filter((item) => item.kind === 'station'));
  for (const source of sources.filter((item) => item.kind === 'station')) {
    const rawRows = (source.payload.effectivePages || source.payload.pages || []).flatMap(
      (page) => (Array.isArray(page) ? page : []),
    );
    rawRows.forEach((raw, index) => {
      const id = JSON.stringify([
        raw?.WORK_DATE,
        raw?.LINE_NAME,
        raw?.GROUP_NAME,
        raw?.MO_NUMBER,
        raw?.MODEL_NAME,
        raw?.SECTION,
      ]);
      const owner = owners.get(stationFactKey(source, id));
      addTrace(
        source,
        raw,
        index,
        !source.normalized
          ? 'unvalidated_source'
          : owner && !owner.ambiguous && owner.source !== source
            ? 'superseded_source_record'
            : null,
      );
    });
  }
  for (const source of attempts) {
    if (!source.payload || source.request?.factory !== config.mes.factory) continue;
    for (const [index, raw] of (source.payload.pages || [])
      .flatMap((page) => (Array.isArray(page) ? page : []))
      .entries())
      addTrace(
        { ...source, payload: { ...source.payload, request: source.request } },
        raw,
        index,
        'rejected_source_response',
      );
  }
  const scopedTraces = traces.filter((item) => !filters.line || item.line === filters.line);
  const available = {
    lines:
      filters.presentation === 'production' || !filters.line
        ? config.lines
        : config.lines.filter((line) => line === filters.line),
    models: [
      ...new Set([
        ...(filters.line
          ? config.productionUnits
              .filter((unit) => unit.line === filters.line)
              .map((unit) => mesModelName(unit.model, modelAliases))
          : config.models),
        ...scopedTraces.map((item) => item.model).filter(Boolean),
      ]),
    ],
    groups: filters.line
      ? [
          ...new Set([
            ...(config.mes.lines.find((line) => line.name === filters.line)?.groups || []).map(
              (group) => group.mesName,
            ),
            ...traces.filter((item) => item.line === filters.line).map((item) => item.group),
          ]),
        ]
      : [
          ...new Set(
            config.mes.lines
              .flatMap((line) => line.groups.map((group) => group.mesName))
              .concat(scopedTraces.map((item) => item.group))
              .filter(Boolean),
          ),
        ],
    orders: [
      ...new Set(
        scopedTraces
          .filter((item) => !filters.model || item.model === filters.model)
          .map((item) => item.mo)
          .filter(Boolean),
      ),
    ],
  };
  if (filters.presentation === 'production') {
    const inFacet = (item, except) =>
      (!filters.line || item.line === filters.line) &&
      (except === 'model' || !filters.model || item.model === filters.model) &&
      (except === 'mo' || !filters.mo || item.mo === filters.mo) &&
      (!filters.groups || filters.groups.includes(item.group));
    available.orders = [
      ...new Set(
        traces
          .filter((item) => inFacet(item, 'mo'))
          .map((item) => item.mo)
          .filter(Boolean),
      ),
    ];
    available.models = [
      ...new Set(
        [
          ...(!filters.mo && !filters.groups
            ? config.productionUnits
                .filter((unit) => !filters.line || unit.line === filters.line)
                .map((unit) => mesModelName(unit.model, modelAliases))
            : []),
          ...traces.filter((item) => inFacet(item, 'model')).map((item) => item.model),
        ].filter(Boolean),
      ),
    ];
  }
  const selected = traces.filter(
    (item) =>
      (!filters.line || item.line === filters.line) &&
      (!filters.model || item.model === filters.model) &&
      (!filters.mo || item.mo === filters.mo) &&
      (!filters.group || item.group === filters.group) &&
      (!filters.groups || filters.groups.includes(item.group)) &&
      (filters.hour === undefined || item.hour === Number(filters.hour)) &&
      [item.line, item.mo, item.model, item.group]
        .join(' ')
        .normalize('NFKC')
        .toLocaleLowerCase()
        .includes((filters.query || '').normalize('NFKC').toLocaleLowerCase()),
  );
  const scopedJobs = jobs.filter(
    (job) =>
      job.kind === 'station' &&
      stationInCollection(
        config,
        config.mes.lines.find((line) => line.id === job.request.lineId),
        job.request.groupName,
        undefined,
        scope,
      ) &&
      (!filters.line ||
        config.mes.lines.some(
          (line) => line.name === filters.line && line.id === job.request.lineId,
        )) &&
      (!filters.group || job.request.groupName === filters.group),
  );
  const staleSources = new Set(
    scopedJobs
      .filter(
        (job) =>
          job.status === 'error' ||
          !job.last_success_at ||
          now - Date.parse(job.last_success_at) > config.mes.intervals.station * 1000,
      )
      .map((job) => job.identity),
  );
  for (const job of scopedJobs)
    if (staleSources.has(job.identity))
      anomalies.push({
        code: job.status === 'error' ? 'synchronization_failed' : 'source_stale',
        line: config.mes.lines.find((line) => line.id === job.request.lineId)?.name,
        group: job.request.groupName,
        error:
          job.error && /^MES (?:HTTP|OAuth token HTTP) \d{3}$/.test(job.error)
            ? job.error
            : job.error
              ? 'request_failed'
              : null,
        lastSuccessAt: job.last_success_at,
      });
  const targets = Array.from({ length: 24 }, () => 0);
  const business = filters.presentation === 'production';
  let targetKnown = business || (!filters.mo && !filters.group);
  const linePlans = new Map(
    config.mes.lines.map((line) => [
      line.name,
      { known: true, units: 0, targets: Array(24).fill(0) },
    ]),
  );
  const targetReasons = [];
  const selectedUnits = config.productionUnits.filter(
    (unit) =>
      (!filters.line || unit.line === filters.line) &&
      (!filters.model || mesModelName(unit.model, modelAliases) === filters.model) &&
      (filters.model ||
        traces.some(
          (item) =>
            item.line === unit.line &&
            item.model === mesModelName(unit.model, modelAliases) &&
            (business
              ? item.included
              : filters.group
                ? item.group === filters.group
                : item.outputGroups.includes(item.group)),
        )),
  );
  for (const trace of traces.filter(
    (item) =>
      item.included &&
      (business
        ? item.outputGroups.includes(item.group) || filters.model
        : filters.group
          ? item.group === filters.group
          : item.outputGroups.includes(item.group)) &&
      (!filters.line || item.line === filters.line) &&
      (!filters.model || item.model === filters.model),
  ))
    if (
      !selectedUnits.some(
        (unit) =>
          unit.line === trace.line && mesModelName(unit.model, modelAliases) === trace.model,
      )
    )
      selectedUnits.push({ line: trace.line, model: trace.model });
  if (!filters.model)
    for (const line of config.lines)
      if (
        (!filters.line || line === filters.line) &&
        Object.hasOwn(config.lineTargetOverrides || {}, line) &&
        !selectedUnits.some((unit) => unit.line === line)
      )
        selectedUnits.push({ line, model: null });
  if (!selectedUnits.length) targetKnown = false;
  for (const unit of selectedUnits) {
    const plan = linePlans.get(unit.line);
    if (plan) plan.units++;
    const line = config.mes.lines.find((line) => line.name === unit.line);
    const chosenGroups = outputGroups.get(
      JSON.stringify([line?.mesName, mesModelName(unit.model, modelAliases)]),
    );
    const groups = chosenGroups?.length
      ? chosenGroups
      : outputStationGroups(config, line || { groups: [] }).map((group) => group.mesName);
    const context = isArchivedProductionDate(config, unit.line, date, now)
      ? sources
          .filter(
            (source) =>
              source.payload?.request?.lineId === line?.id &&
              groups.includes(source.payload?.request?.groupName),
          )
          .sort((a, b) => (a.query_date || queryDate).localeCompare(b.query_date || queryDate))
          .find((source) => source.normalized?.context)?.normalized.context
      : null;
    const dailyTarget = context
      ? capturedDailyTarget(context, unit)
      : modelDailyTarget(config, unit.line, unit.model);
    if (!quantity(dailyTarget)) {
      targetKnown = false;
      if (plan) plan.known = false;
      targetReasons.push({ line: unit.line, code: 'manual_target_missing' });
      continue;
    }
    hourlyTargets(
      context?.schedule || scheduleFor(config, unit.line, 'all'),
      dailyTarget,
    ).forEach((value, hour) => {
      targets[hour] += value ?? 0;
      if (plan) plan.targets[hour] += value ?? 0;
    });
  }
  if (business)
    return stationProductionAnalysis({
      config,
      date,
      shift,
      filters,
      available,
      selected,
      linePlans,
      lineWindows,
      now,
      notes,
      issueChoices,
    });
  if (!config.productionUnits.length) targetKnown = false;
  const output = (item) =>
    filters.group || (item.outputGroup && item.outputGroups.includes(item.group));
  for (const item of traces) {
    item.includedInLine = item.included && item.outputGroups.includes(item.group);
    item.lineExclusionReason = item.includedInLine
      ? null
      : item.reason || (item.outputGroup ? 'not_the_output_station' : 'output_station_unknown');
    if (item.included && !item.outputGroup && !filters.group)
      anomalies.push({
        code: 'output_station_unknown',
        line: item.line,
        mo: item.mo,
        hour: item.hour,
        group: item.group,
      });
  }
  const hours = windows.map((window) => {
    const { hour, startAt, endAt, calendarDate, dayOffset, start } = window;
    const records = selected.filter((item) => item.hour === hour && output(item));
    const included = records.filter((item) => item.included);
    const incomplete =
      (!filters.group &&
        selected.some((item) => item.hour === hour && item.included && !item.outputGroup)) ||
      records.some(
        (item) =>
          [
            'conflicting_source_records',
            'invalid_source_fields',
            'rejected_source_response',
          ].includes(item.reason) ||
          (item.syncState !== 'normal' && Date.parse(item.fetchedAt) < item.endAt),
      );
    // Completeness describes evidence quality. A later failed refresh must not
    // erase quantities already validated and stored; conflicting keys remain
    // excluded individually by addTrace above.
    const actual =
      included.length && startAt < now ? sum(included, (item) => item.quantity) : null;
    const target = targetKnown ? targets[hour] : null;
    const status = incomplete
      ? 'data_anomaly'
      : actual === 0
        ? 'explicit_zero'
        : actual !== null
          ? endAt > now
            ? 'partial_hour'
            : 'normal'
          : startAt >= now
            ? 'not_elapsed'
            : 'no_data';
    return {
      hour,
      start,
      calendarDate,
      dayOffset,
      startAt,
      endAt,
      target,
      actual,
      knownActual: included.length ? sum(included, (item) => item.quantity) : null,
      gap: actual !== null && target !== null ? actual - target : null,
      achievement:
        actual !== null && target > 0 && ['normal', 'explicit_zero'].includes(status)
          ? (actual / target) * 100
          : null,
      status,
      complete: !incomplete && actual !== null && ['normal', 'explicit_zero'].includes(status),
      orders: [...new Set(included.map((item) => item.mo))],
      formula: 'SUM(unique PASS_QTY at the selected output GROUP_NAME in [hour, hour+1))',
      recordCount: records.length,
    };
  });
  let cumulativeActual = 0,
    cumulativeTarget = 0,
    actualComplete = true;
  const cumulative = hours.map((hour) => {
    if (hour.actual === null) actualComplete = false;
    else cumulativeActual += hour.actual;
    if (hour.target !== null) cumulativeTarget += hour.target;
    return {
      hour: hour.hour,
      calendarDate: hour.calendarDate,
      start: hour.start,
      startAt: hour.startAt,
      actual: actualComplete ? cumulativeActual : null,
      knownActual: cumulativeActual,
      target: targetKnown ? cumulativeTarget : null,
      complete: actualComplete,
    };
  });
  const breakdown = (key, stationMode = false) => {
    const groups = new Map();
    for (const item of selected.filter(
      (item) => item.included && (stationMode || output(item)),
    )) {
      const name = item[key] || '';
      const entry = groups.get(name) || {
        name,
        actual: 0,
        records: 0,
        target: null,
        achievement: null,
      };
      entry.actual += item.quantity;
      entry.records++;
      groups.set(name, entry);
    }
    if (!stationMode)
      for (const item of selected.filter((item) => item.included && !item.outputGroup)) {
        const name = item[key] || '';
        const entry = groups.get(name) || {
          name,
          actual: 0,
          records: 0,
          target: null,
          achievement: null,
        };
        entry.uncertain = true;
        groups.set(name, entry);
      }
    for (const entry of groups.values()) {
      entry.complete =
        !entry.uncertain &&
        !selected.some(
          (item) =>
            item[key] === entry.name &&
            (stationMode || output(item)) &&
            [
              'conflicting_source_records',
              'invalid_source_fields',
              'rejected_source_response',
            ].includes(item.reason),
        );
      entry.knownActual = entry.actual;
      if (entry.uncertain && !entry.records) entry.actual = null;
    }
    return [...groups.values()];
  };
  const details = selected.filter(
    (item) => filters.hour === undefined || item.hour === Number(filters.hour),
  );
  if (filters.sort)
    details.sort(
      (a, b) =>
        (filters.direction === 'desc' ? -1 : 1) *
        (typeof a[filters.sort] === 'number' && typeof b[filters.sort] === 'number'
          ? a[filters.sort] - b[filters.sort]
          : String(
              filters.sort === 'section'
                ? `${a.calendarDate || ''}T${a.section || ''}`
                : a[filters.sort] || '',
            ).localeCompare(
              String(
                filters.sort === 'section'
                  ? `${b.calendarDate || ''}T${b.section || ''}`
                  : b[filters.sort] || '',
              ),
              'en',
              {
                numeric: true,
              },
            )),
    );
  const cells = new Map();
  for (const item of selected) {
    if (item.hour === null) continue;
    const key = JSON.stringify([item.line, item.model, item.group, item.hour]);
    const cell = cells.get(key) || {
      line: item.line,
      model: item.model,
      group: item.group,
      hour: item.hour,
      actual: null,
      complete: true,
    };
    if (item.included) cell.actual = (cell.actual ?? 0) + item.quantity;
    if (
      [
        'conflicting_source_records',
        'invalid_source_fields',
        'unvalidated_source',
        'rejected_source_response',
      ].includes(item.reason)
    )
      cell.complete = false;
    if (item.syncState !== 'normal' && Date.parse(item.fetchedAt) < item.endAt)
      cell.complete = false;
    cells.set(key, cell);
  }
  const rows = new Map();
  for (const item of details) {
    const key = keyOf(item),
      entry = rows.get(key) || {
        ...item,
        actual: null,
        target: null,
        achievement: null,
        traceIds: [],
        sourceRecords: 0,
      };
    entry.traceIds.push(item.id);
    entry.sourceRecords++;
    if (item.included) entry.actual = (entry.actual ?? 0) + item.quantity;
    rows.set(key, entry);
  }
  const offset = Math.max(0, Number(filters.offset) || 0),
    limit = Math.min(200, Math.max(1, Number(filters.limit) || 100));
  return {
    date,
    shift,
    period: {
      startAt: windows[0]?.startAt ?? null,
      endAt: windows.at(-1)?.endAt ?? null,
      timezone: 'Asia/Bangkok',
      dateOwnership: 'shift_start_date',
    },
    available,
    filters,
    hours,
    stationHours: [...cells.values()],
    cumulative,
    workOrders: breakdown('mo'),
    models: breakdown('model'),
    stations: breakdown('group', true),
    hourlyOrders:
      filters.hour === undefined
        ? []
        : [...rows.values()].map((row) => {
            const visible = { ...row };
            delete visible.raw;
            return visible;
          }),
    traces: details.slice(offset, offset + limit),
    pagination: { offset, limit, total: details.length },
    anomalies: [
      ...anomalies,
      ...selected
        .filter((item) => item.reason && item.reason !== 'duplicate_source_record')
        .map((item) => ({
          code: item.reason,
          line: item.line,
          mo: item.mo,
          hour: item.hour,
          group: item.group,
        })),
    ],
    targetReasons,
    definitions: {
      actual:
        'Unique PASS_QTY per source line/group/MO/model/date/section; line totals use one configured output group per model.',
      target:
        'Each model receives the complete manual daily line target, allocated by production minutes and explicitly included breaks. Excluded breaks have target 0; archived reports use captured plans.',
      achievement:
        'Actual / target × 100, only for matching dates/scopes and a known positive target.',
    },
  };
}
