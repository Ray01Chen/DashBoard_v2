import { mesModelName } from './mes-identities.mjs';
import { randomUUID } from 'node:crypto';
import { projectLineStations } from './public/line-configuration.js';

export const orderedUnion = (previous, available) => [
  ...previous.filter((name) => available.includes(name)),
  ...available.filter((name) => !previous.includes(name)),
];
/** Stations follow the API: every GROUP_NAME a line reports is marked as
 * reported (new ones are added), and once a line has reported any station, the
 * stations it never reported are removed. Returns the group id for each name.
 * Mutates `mes` (a normalized MES config). */
export function discoverLineGroups(
  mes,
  lineId,
  names,
  allocate = () => 'station-' + randomUUID(),
) {
  const line = mes.lines.find((item) => item.id === lineId);
  const ids = new Map();
  if (!line) return ids;
  for (const name of names) {
    let group = line.groups.find((item) => item.mesName === name);
    if (!group) {
      group = {
        id: allocate(),
        name,
        mesName: name,
        active: true,
        enabled: true,
        discovered: true,
        hasOutput: true,
      };
      line.groups.push(group);
    }
    group.discovered = true;
    ids.set(name, group.id);
  }
  if (ids.size) {
    line.groups = line.groups.filter((group) => group.discovered);
    pruneLineChoices(line);
  }
  return ids;
}

/** Output and detail choices follow the stations that still exist. A line whose
 * output stations all disappeared is unconfigured again (and may get a keyword default). */
export function pruneLineChoices(line) {
  const exists = (id) => line.groups.some((group) => group.id === id);
  if (Array.isArray(line.outputGroupIds)) {
    line.outputGroupIds = line.outputGroupIds.filter(exists);
    if (!line.outputGroupIds.length) delete line.outputPreset;
  }
  if (Array.isArray(line.detailGroupIds)) {
    line.detailGroupIds = line.detailGroupIds.filter(exists);
    if (!line.detailGroupIds.length) {
      delete line.detailGroupIds;
      delete line.detailPreset;
    }
  }
}

/** Catalogs describe API identities; station membership remains per line.
 * Saved production records keep their own copy of a removed mapping. */
export function deriveMesCatalog(
  config,
  sources,
  allocate = () => 'new-' + randomUUID(),
  { resetJobs = false } = {},
) {
  const next = structuredClone(config);
  sources = sources.filter((source) => source.payload?.request?.factory === config.mes.factory);
  const models = new Map();
  // Station facts establish identities independently of optional MO metadata.
  for (const source of sources.filter((item) => item.kind === 'station'))
    for (const name of source.normalized?.models ||
      (source.normalized?.sections || []).map((item) => item.model))
      if (typeof name === 'string' && name.trim()) models.set(name, { name });
  // Stations come only from GROUP_NAME values the API reported for each line.
  // A line without any API data yet keeps its list until data arrives.
  for (const line of next.mes.lines || []) {
    const reported = new Set(
      sources
        .filter(
          (source) => source.kind === 'station' && source.payload?.request?.lineId === line.id,
        )
        .map((source) => source.payload.request.groupName)
        .filter(Boolean),
    );
    if (!reported.size) continue;
    line.groups = line.groups.filter((group) => reported.has(group.mesName));
    pruneLineChoices(line);
    delete line.outputGroupId;
  }
  const groups = [
    ...new Set(
      (next.mes.lines || []).flatMap((line) => line.groups.map((group) => group.name)),
    ),
  ];
  const confirmedModel = (name) =>
    models.has(name) ? name : models.has(mesModelName(name)) ? mesModelName(name) : name;
  const existingModels = (next.models || []).map(confirmedModel);
  // Only models GROUPRECORD reports stay in the catalog; known ones keep their order.
  next.models = orderedUnion(existingModels, [...models.keys()]);
  next.stations = groups;
  next.mesCatalog = {
    ...next.mesCatalog,
    models: next.models.map((name) => models.get(name) || { name }),
    stations: next.stations,
  };
  next.productionUnits = [];
  const desired = [];
  for (const line of next.mes.lines) {
    const available = [
      ...new Set(
        (config.productionUnits || [])
          .filter((unit) => unit.line === line.name)
          .map((unit) => confirmedModel(unit.model))
          // A unit survives only while GROUPRECORD still reports its model.
          .filter((model) => models.has(model)),
      ),
    ];
    for (const source of sources.filter(
      (source) =>
        source.kind === 'station' &&
        source.payload?.request?.lineId === line.id &&
        source.normalized,
    )) {
      for (const model of source.normalized.models ||
        (source.normalized.sections || []).map((section) => section.model))
        if (models.has(model) && !available.includes(model)) available.push(model);
    }
    for (const model of available) {
      const old =
        (config.productionUnits || []).find(
          (unit) => unit.line === line.name && unit.model === model,
        ) ||
        (config.productionUnits || []).find(
          (unit) =>
            unit.line === line.name &&
            !models.has(unit.model) &&
            mesModelName(unit.model) === model,
        );
      next.productionUnits.push({
        line: line.name,
        model,
        dailyTarget: old?.dailyTarget ?? null,
        staffing: structuredClone(old?.staffing || { day: [], night: [], owners: [] }),
      });
      for (const group of line.groups) {
        const candidates = config.rows.filter(
          (row) =>
            row.line === line.name &&
            (row.station === group.name || row.station === group.mesName),
        );
        const previous =
          candidates.find((row) => row.model === model) ||
          candidates.find((row) => !models.has(row.model) && mesModelName(row.model) === model);
        desired.push({
          id: previous?.id ?? allocate(),
          plant: config.plant,
          line: line.name,
          model,
          station: group.name,
          job: resetJobs ? null : (previous?.job ?? null),
          active:
            group.active !== false &&
            group.enabled &&
            (previous?.mesUnavailable || previous?.active !== false),
          mesUnavailable: group.active === false || !group.enabled,
          hasOutput: true,
          dailyTarget: null,
          mesManaged: true,
        });
      }
    }
  }
  // Mappings GROUPRECORD no longer reports are dropped; saved production
  // records keep their own row snapshot.
  const rank = new Map(config.rows.map((row, index) => [row.id, index]));
  desired.sort((a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity) || 0);
  next.rows = desired;
  next.mes.managedCatalogs = true;
  return projectLineStations(next, allocate);
}

export const catalogSourcesSql = `SELECT kind,identity,
  jsonb_build_object('request',payload->'request') AS payload,
  CASE WHEN normalized IS NOT NULL THEN jsonb_build_object('models',
    (SELECT jsonb_agg(DISTINCT section->>'model') FROM jsonb_array_elements(COALESCE(normalized->'sections','[]'::jsonb)) section)) ELSE normalized END AS normalized,
  synced_at FROM mes_snapshots WHERE site_id=$1 AND kind='station' ORDER BY identity`;
