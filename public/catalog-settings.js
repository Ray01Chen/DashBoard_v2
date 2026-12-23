import { productionUnits, productionKey, modelOf } from './production-models.js';

/** Historical rows remain server-owned and are preserved when omitted on save. */
export function configurationSavePayload(config) {
  const payload = { ...config, rows: config.rows.filter((row) => !row.deleted) };
  delete payload.pendingLineStations;
  return payload;
}

const sameValue = (left, right) => {
  if (left === right) return true;
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false;
  if (Array.isArray(left) !== Array.isArray(right)) return false;
  const keys = Object.keys(left);
  return (
    keys.length === Object.keys(right).length &&
    keys.every((key) => Object.hasOwn(right, key) && sameValue(left[key], right[key]))
  );
};

/** Rebase only edited fields onto fresh settings. The server still checks its
 * version atomically; overlapping edits, deletions and conflicting order changes
 * fail without changing the draft. API discoveries keep their stable identities.
 */
export function mergeConfigurationChanges(baseline, draft, latest) {
  const conflict = () => {
    const error = new Error('Overlapping configuration changes');
    error.code = 'errConfigConflict';
    throw error;
  };
  if (baseline.version < (latest.staffingResetVersion || 0)) return conflict();
  const identity = (value, field) => {
    if (typeof value === 'string') return value;
    if (value && typeof value === 'object') {
      if (field === 'productionUnits') return productionKey(value);
      if (Object.hasOwn(value, 'id')) return value.id;
    }
    return undefined;
  };
  function merge(before, edited, current, field) {
    if (sameValue(edited, before) || sameValue(edited, current)) return current;
    if (sameValue(current, before)) return edited;
    if ([before, edited, current].every((value) => Array.isArray(value))) {
      const arrays = [before, edited, current];
      const keys = arrays.map((values) => values.map((value) => identity(value, field)));
      if (keys.some((ids) => ids.includes(undefined) || new Set(ids).size !== ids.length))
        return conflict();
      const maps = arrays.map(
        (values, index) =>
          new Map(values.map((value, position) => [keys[index][position], value])),
      );
      const merged = new Map();
      for (const id of new Set(keys.flat())) {
        const value = merge(maps[0].get(id), maps[1].get(id), maps[2].get(id), field);
        if (value !== undefined) merged.set(id, value);
      }
      // Compare only surviving original identities; additions do not imply a
      // reorder. Two different reorders need an explicit user decision.
      const common = new Set(
        keys[0].filter((id) => keys[1].includes(id) && keys[2].includes(id)),
      );
      const order = keys.map((ids) => ids.filter((id) => common.has(id)));
      if (
        !sameValue(order[1], order[0]) &&
        !sameValue(order[2], order[0]) &&
        !sameValue(order[1], order[2])
      )
        return conflict();
      const preferred = sameValue(order[1], order[0]) ? [keys[2], keys[1]] : [keys[1], keys[2]];
      return [...new Set(preferred.flat())]
        .filter((id) => merged.has(id))
        .map((id) => merged.get(id));
    }
    if (
      (before === undefined ||
        (before && typeof before === 'object' && !Array.isArray(before))) &&
      [edited, current].every(
        (value) => value && typeof value === 'object' && !Array.isArray(value),
      )
    ) {
      before ||= {};
      return Object.fromEntries(
        [...new Set([...Object.keys(before), ...Object.keys(edited), ...Object.keys(current)])]
          .map((key) => [key, merge(before[key], edited[key], current[key], key)])
          .filter(([, value]) => value !== undefined),
      );
    }
    return conflict();
  }
  const before = configurationSavePayload(baseline);
  const edited = configurationSavePayload(draft);
  const current = configurationSavePayload(latest);
  // Version is a concurrency token, not an editable setting.
  before.version = edited.version = current.version;
  return structuredClone(merge(before, edited, current, 'config'));
}

// Stations are API GROUP_NAME values and are never renamed or removed here.
const fields = { lines: 'line', models: 'model', jobs: 'job' };
const matches = (row, catalog, value) =>
  (catalog === 'models' ? modelOf(row) : row[fields[catalog]]) === value;

export function catalogImpact(config, catalog, value) {
  return {
    mappings: config.rows.filter((row) => row.active && matches(row, catalog, value)).length,
    people:
      catalog === 'jobs' ? (config.personnel || []).filter((p) => p.job === value).length : 0,
    units: ['lines', 'models'].includes(catalog)
      ? productionUnits(config).filter((unit) => matches(unit, catalog, value)).length
      : 0,
  };
}

/** Rename live configuration references together. Saved report snapshots are
 * stored separately and never receive a catalog rename or deletion. */
export function renameCatalogItem(config, catalog, old, name) {
  if (
    !fields[catalog] ||
    !name.trim() ||
    name.length > 60 ||
    config[catalog].some(
      (item) => item !== old && item.toLocaleLowerCase() === name.toLocaleLowerCase(),
    )
  )
    return false;
  const index = config[catalog].indexOf(old);
  if (index < 0) return false;
  config[catalog][index] = name;
  if (catalog === 'lines')
    for (const line of config.mes?.lines || []) if (line.name === old) line.name = name;
  for (const row of config.rows) if (matches(row, catalog, old)) row[fields[catalog]] = name;
  if (['lines', 'models'].includes(catalog))
    for (const unit of config.productionUnits || [])
      if (matches(unit, catalog, old)) unit[fields[catalog]] = name;
  if (catalog === 'jobs')
    for (const person of config.personnel || []) if (person.job === old) person.job = name;
  if (catalog === 'jobs')
    for (const row of config.rows)
      if (row.jobs) row.jobs = row.jobs.map((job) => (job === old ? name : job));
  if (['lines', 'models'].includes(catalog) && config.monitoring?.unitOutputSources) {
    config.monitoring.unitOutputSources = Object.fromEntries(
      Object.entries(config.monitoring.unitOutputSources).map(([key, source]) => {
        const [line, model] = JSON.parse(key);
        const unit = { line, model };
        if (matches(unit, catalog, old)) unit[fields[catalog]] = name;
        return [productionKey(unit), source];
      }),
    );
  }
  if (catalog === 'lines') {
    for (const group of config.monitoring?.groups || [])
      group.lines = group.lines.map((line) => (line === old ? name : line));
    for (const map of [
      config.lineTargets,
      config.lineTargetOverrides,
      config.lineStaffing,
      config.lineStaffingOverrides,
      config.lineSchedules,
      config.monitoring?.outputSources,
    ]) {
      if (!map || !Object.hasOwn(map, old) || name === old) continue;
      Object.defineProperty(map, name, {
        value: map[old],
        enumerable: true,
        writable: true,
        configurable: true,
      });
      delete map[old];
    }
  }
  return true;
}

/** Delete directory entries and unlink their IDs from every current team and
 * owner list. Production snapshots are separate and remain historical facts. */
export function removePersonnel(config, ids) {
  const removed = new Set(ids);
  config.personnel = (config.personnel || []).filter((person) => !removed.has(person.id));
  for (const staffing of [
    ...Object.values(config.lineStaffing || {}),
    ...Object.values(config.lineStaffingOverrides || {}),
    ...productionUnits(config).map((unit) => unit.staffing || {}),
  ]) {
    for (const role of ['day', 'night', 'owners'])
      staffing[role] = (staffing[role] || []).filter((id) => !removed.has(id));
  }
}

/** Remove current mappings and, for a job, its people and assignments together.
 * Historical mapping IDs and saved report snapshots remain separate. */
/** Move a catalog entry to the position of another; the array order is the site order. */
export function moveCatalogItem(values, from, to) {
  const source = values.indexOf(from),
    target = values.indexOf(to);
  if (source < 0 || target < 0 || source === target) return;
  values.splice(target, 0, ...values.splice(source, 1));
}
export function removeCatalogItem(config, catalog, value) {
  if (!fields[catalog] || !config[catalog]?.includes(value)) return false;
  for (const row of config.rows)
    if (matches(row, catalog, value)) Object.assign(row, { active: false, deleted: true });
  if (['lines', 'models'].includes(catalog))
    config.productionUnits = productionUnits(config).filter(
      (unit) => !matches(unit, catalog, value),
    );
  if (catalog === 'jobs') {
    for (const row of config.rows.filter((row) => !row.deleted)) {
      if (row.job === value) row.job = null;
      if (row.jobs) {
        row.jobs = row.jobs.filter((job) => job !== value);
        // One remaining job is a single assignment; none means every job.
        if (row.jobs.length === 1) row.job = row.jobs[0];
        if (row.jobs.length <= 1) delete row.jobs;
      }
    }
    removePersonnel(
      config,
      (config.personnel || [])
        .filter((person) => person.job === value)
        .map((person) => person.id),
    );
  }
  config[catalog] = config[catalog].filter((item) => item !== value);
  if (config.monitoring?.unitOutputSources) {
    const keys = new Set(productionUnits(config).map(productionKey));
    config.monitoring.unitOutputSources = Object.fromEntries(
      Object.entries(config.monitoring.unitOutputSources).filter(([key]) => keys.has(key)),
    );
  }
  if (catalog === 'lines') {
    for (const group of config.monitoring?.groups || [])
      group.lines = group.lines.filter((line) => line !== value);
    for (const map of [
      config.lineTargets,
      config.lineTargetOverrides,
      config.lineStaffing,
      config.lineStaffingOverrides,
      config.lineSchedules,
      config.monitoring?.outputSources,
    ])
      if (map) delete map[value];
  }
  return true;
}
