/** A missing model belongs to the migrated model, never today's first catalog item.
 * This rule also identifies old report snapshots without rewriting their history. */
import { isArchivedProductionDate } from './production-schedules.js';

export const DEFAULT_MODEL = 'Default';
/** Resolve API codes without changing explicit model aliases. */
export function mesModelName(displayName, aliases = {}) {
  if (Object.hasOwn(aliases, displayName)) return aliases[displayName];
  return /^(ECD\d+[A-Z]*)-/.exec(displayName)?.[1] || displayName;
}
export const modelOf = (row) => row?.model || DEFAULT_MODEL;
export const productionKey = (row) =>
  JSON.stringify([row?.line, row?.lineOnly ? null : modelOf(row)]);
/** A line-only selection survives dates with no model or station records. */
export function productionSelection(value) {
  try {
    const parsed = JSON.parse(value);
    if (
      Array.isArray(parsed) &&
      parsed.length === 2 &&
      typeof parsed[0] === 'string' &&
      (parsed[1] === null || typeof parsed[1] === 'string')
    )
      return { line: parsed[0], model: parsed[1], lineOnly: parsed[1] === null };
  } catch {
    /* Legacy callers may use an unencoded line name. */
  }
  return null;
}
export function matchesProductionSelection(row, value) {
  if (!value) return true;
  const selected = productionSelection(value);
  return selected
    ? row.line === selected.line && (selected.lineOnly || modelOf(row) === selected.model)
    : row.line === value;
}
export const productionLabel = (row) =>
  row.lineOnly ? row.line : `${row.line} · ${modelOf(row)}`;
/** Visible identities separate the line from the longer model. Keep the plain
 * label for native options, exports and accessible descriptions. Callers supply
 * their existing HTML escaper; neither catalog value is trusted as markup. */
export function productionIdentityMarkup(row, esc, { singleLine = false } = {}) {
  if (row.lineOnly)
    return `<span class="production-identity"><span class="production-line">${esc(row.line)}</span></span>`;
  const name = modelOf(row);
  const separator = name.indexOf('-');
  const main = separator < 0 ? name : name.slice(0, separator);
  const suffix = separator < 0 ? '' : name.slice(separator + 1);
  return `<span class="production-identity" title="${esc(productionLabel(row))}"><span class="production-line">${esc(row.line)}</span><span class="production-model${singleLine ? ' production-model-single' : ''}">${singleLine ? esc(name) : `<span class="production-model-main">${esc(main)}</span>${suffix ? `<span class="production-model-suffix">(${esc(suffix)})</span>` : ''}`}</span></span>`;
}
export const sameProduction = (a, b) => productionKey(a) === productionKey(b);

/** Prefer captured structured people: commas inside a real name are not
 * separators. Split only old combined text when no structured roster exists. */
export function personnelNames(record, role, legacy = '') {
  const people = record?.defaultsSnapshot?.personnel?.[role] || record?.personnel?.[role];
  return people
    ? people.map((person) => person.name).filter(Boolean)
    : String(legacy || '')
        .split(/[,，\n]+/)
        .map((name) => name.trim())
        .filter(Boolean);
}

/** Old mappings produce output by default. A current setting governs entry even
 * when the displayed identity comes from a saved snapshot; never rewrite it. */
export function stationHasOutput(row, config) {
  const current = config?.rows?.find((item) => item.id === row?.id);
  return (current || row)?.hasOutput !== false;
}

/** Current configuration order also governs saved snapshots. Unknown historic
 * IDs remain in their original relative order after known configured rows. */
export function orderedStationRows(config, rows) {
  const rank = new Map((config.rows || []).map((row, index) => [row.id, index]));
  return [...rows].sort(
    (a, b) =>
      (rank.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.id) ?? Number.MAX_SAFE_INTEGER),
  );
}

/** Legacy catalogs are readable by importers and older clients during migration. */
export function productionUnits(config) {
  return (
    config.productionUnits ??
    (config.lines || []).map((line) => ({
      line,
      model: DEFAULT_MODEL,
      dailyTarget: Object.hasOwn(config.lineTargets || {}, line)
        ? config.lineTargets[line]
        : null,
      staffing: (Object.hasOwn(config.lineStaffing || {}, line)
        ? config.lineStaffing[line]
        : null) || { day: [], night: [], owners: [] },
    }))
  );
}
export const unitFor = (config, row) =>
  productionUnits(config).find((unit) => sameProduction(unit, row));
/** Explicit line assignments apply to every model, including models discovered later.
 * Legacy model assignments remain readable until a manager resolves differences. */
export function staffingFor(config, row) {
  if (Object.hasOwn(config.lineStaffingOverrides || {}, row.line))
    return config.lineStaffingOverrides[row.line];
  if (!Object.hasOwn(row, 'model')) {
    const profiles = lineStaffingProfiles(config, row.line);
    return profiles.length === 1 ? profiles[0] : {};
  }
  return unitFor(config, row)?.staffing || {};
}

/** Current MES views use the line roster; archived reports retain captured names and jobs. */
export function productionPersonnel(config, unit, role, records = [], date, now = Date.now()) {
  const validName = (value) =>
    typeof value === 'string' && value.trim() && value.trim().toUpperCase() !== 'N/A';
  const directory = config.personnel || [];
  const staffing = staffingFor(config, unit.lineOnly ? { line: unit.line } : unit);
  const current = () =>
    (staffing[role] || [])
      .map((id) => directory.find((person) => person.id === id && person.active !== false))
      .filter(Boolean);
  let people;
  if (
    config.mesReporting &&
    (!date || !isArchivedProductionDate(config, unit.line, date, now)) &&
    Object.hasOwn(staffing, role)
  )
    people = current();
  else {
    const related = records.filter((record) => {
      const row = record.rowSnapshot || config.rows?.find((row) => row.id === record.rowId);
      return row && row.line === unit.line && (unit.lineOnly || sameProduction(row, unit));
    });
    const captured = related.filter((record) =>
      Array.isArray((record.defaultsSnapshot?.personnel || record.personnel)?.[role]),
    );
    people = captured.length
      ? captured.flatMap(
          (record) => (record.defaultsSnapshot?.personnel || record.personnel)[role],
        )
      : related.flatMap((record) =>
          personnelNames(
            record,
            role,
            record[role === 'day' ? 'dayTeam' : role === 'night' ? 'nightTeam' : 'owner'],
          ).map((name) => {
            const matches = directory.filter((person) => person.name === name);
            return { name, job: matches.length === 1 ? matches[0].job : null };
          }),
        );
    if (
      !captured.length &&
      !people.length &&
      (!date || !isArchivedProductionDate(config, unit.line, date, now))
    )
      people = current();
  }
  return [
    ...new Map(
      people
        .filter((person) => validName(person?.name))
        .map((person) => [
          JSON.stringify([person.name.trim(), person.job || null]),
          { ...person, name: person.name.trim() },
        ]),
    ).values(),
  ];
}

export function personnelMarkup(people, t, esc) {
  return people
    .map(
      (person) =>
        `<span class="personnel-person" title="${esc(person.name + '(' + (person.job || t('noJob')) + ')')}">${esc(person.name)}<span class="personnel-job">(${esc(person.job || t('noJob'))})</span></span>`,
    )
    .join('、');
}

export function lineStaffingProfiles(config, line) {
  const assignments = productionUnits(config)
    .filter((unit) => unit.line === line)
    .map((unit) => unit.staffing || {});
  if (!assignments.length) assignments.push(config.lineStaffing?.[line] || {});
  const profiles = new Map();
  for (const assignment of assignments) {
    const normalized = Object.fromEntries(
      ['day', 'night', 'owners'].map((role) => [
        role,
        [...new Set(assignment[role] || [])].sort(),
      ]),
    );
    profiles.set(JSON.stringify(normalized), normalized);
  }
  return [...profiles.values()];
}

/** A conflict requires an explicit profile selection; never merge or pick a model. */
export function editableLineStaffing(config, line) {
  if (!config.lines.includes(line)) return null;
  if (Object.hasOwn(config.lineStaffingOverrides || {}, line))
    return config.lineStaffingOverrides[line];
  const profiles = lineStaffingProfiles(config, line);
  if (profiles.length !== 1) return null;
  config.lineStaffingOverrides ||= {};
  Object.defineProperty(config.lineStaffingOverrides, line, {
    value: structuredClone(profiles[0]),
    enumerable: true,
    writable: true,
    configurable: true,
  });
  return config.lineStaffingOverrides[line];
}

/** Output station selection is per model. A former line-level selection maps
 * to the same job/station in another model, rather than selecting its row ID. */
export function outputSourceFor(config, unit) {
  const sources = config.monitoring?.unitOutputSources || {};
  const key = productionKey(unit);
  const rows = (config.rows || []).filter(
    (row) =>
      row.active !== false &&
      !row.deleted &&
      stationHasOutput(row) &&
      sameProduction(row, unit),
  );
  const line = config.mes?.lines?.find((line) => line.name === unit.line);
  if (line && (Array.isArray(line.outputGroupIds) || Object.hasOwn(line, 'outputGroupId'))) {
    // Single-source callers get the first chosen station; totals add them all.
    const ids = Array.isArray(line.outputGroupIds) ? line.outputGroupIds : [line.outputGroupId];
    const group = line.groups.find(
      (group) =>
        ids.includes(group.id) &&
        group.enabled &&
        group.active !== false &&
        group.hasOutput !== false,
    );
    return rows.find((row) => row.station === group?.name)?.id ?? null;
  }
  const source = Object.hasOwn(sources, key)
    ? sources[key]
    : config.monitoring?.outputSources?.[unit.line];
  // Legacy catalogs without models retain their aggregate mode. Current
  // line/model production always uses one station to avoid counting a product
  // repeatedly as it passes through several stations.
  if ((source === 'all' && !config.models) || rows.some((row) => row.id === source))
    return source;
  const former = (config.rows || []).find((row) => row.id === source);
  return (
    (
      rows.find((row) => former && row.job === former.job && row.station === former.station) ||
      rows.find((row) => /pack/i.test(row.station || '')) ||
      rows.filter((row) => row.station).at(-1) ||
      rows[0]
    )?.id ?? null
  );
}

/** One-way settings migration. Report rows and captured report defaults stay intact. */
export function upgradeProductionModels(config) {
  let changed = false;
  if (!Array.isArray(config.models)) {
    config.models = [DEFAULT_MODEL];
    changed = true;
  }
  if (!Array.isArray(config.productionUnits)) {
    config.productionUnits = productionUnits({ ...config, productionUnits: undefined }).map(
      (unit) => structuredClone(unit),
    );
    changed = true;
  }
  for (const row of config.rows || []) {
    if (!row.model) {
      row.model = DEFAULT_MODEL;
      changed = true;
    }
  }
  return changed;
}

/** A station's job set. null means every job: a legacy unassigned job or all selected. */
export const stationJobs = (row) =>
  Array.isArray(row?.jobs) && row.jobs.length ? row.jobs : row?.job ? [row.job] : null;
export const jobMatches = (row, person) => {
  const jobs = stationJobs(row);
  return !jobs || jobs.includes(person?.job);
};
