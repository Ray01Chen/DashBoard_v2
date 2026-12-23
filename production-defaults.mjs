import { randomUUID } from 'node:crypto';
import {
  allocateDailyTarget,
  lineDailyTarget,
  modelDailyTarget,
} from './public/production-targets.js';
import {
  modelOf,
  staffingFor,
  productionKey,
  stationHasOutput,
  upgradeProductionModels,
  jobMatches,
} from './public/production-models.js';
export { allocateDailyTarget } from './public/production-targets.js';

/**
 * Personnel and staffing are configuration, while saved production records are
 * historical snapshots. Upgrade missing directory structures and derive each
 * line preset from its legacy output-station setting, without rewriting reports.
 */
export function upgradeProductionDefaults(config) {
  let changed = false;
  if (!Array.isArray(config.personnel)) {
    config.personnel = [];
    changed = true;
  }
  for (const row of config.rows) {
    if (!Object.hasOwn(row, 'dailyTarget')) {
      row.dailyTarget = null;
      changed = true;
    }
  }
  if (!Array.isArray(config.productionUnits) && !config.lineTargets)
    config.lineTargets = Object.fromEntries(
      config.lines.map((line) => [line, lineDailyTarget(config, line)]),
    );
  changed = upgradeProductionModels(config) || changed;

  // The old staffing map could still supply teams for lines without models.
  // Keep those assignments; model-specific profiles remain on their units.
  const unmodeledAssignments = Object.entries(config.lineStaffing || {}).filter(
    ([line, staff]) =>
      config.lines.includes(line) &&
      !config.productionUnits.some((unit) => unit.line === line) &&
      !Object.hasOwn(config.lineStaffingOverrides || {}, line) &&
      ['day', 'night', 'owners'].some((role) => staff?.[role]?.length),
  );
  if (unmodeledAssignments.length)
    config.lineStaffingOverrides = {
      ...Object.fromEntries(unmodeledAssignments),
      ...config.lineStaffingOverrides,
    };
  for (const key of ['lineTargets', 'lineStaffing']) {
    if (Object.hasOwn(config, key)) {
      delete config[key];
      changed = true;
    }
  }
  return changed;
}

/** Validate references only after catalogs and row IDs have been normalized. */
export function validateProductionDefaults(data, next, previous, fail) {
  const personnel = data.personnel ?? previous.personnel ?? [];
  const lineTargets = data.lineTargetOverrides ?? previous.lineTargetOverrides ?? {};
  if (!lineTargets || typeof lineTargets !== 'object' || Array.isArray(lineTargets))
    fail(400, 'errCount');
  next.lineTargetOverrides = Object.create(null);
  for (const [line, value] of Object.entries(lineTargets)) {
    if (
      !next.lines.includes(line) ||
      (value !== null && (!Number.isSafeInteger(value) || value < 0 || value > 99999999))
    )
      fail(400, 'errCount');
    next.lineTargetOverrides[line] = value;
  }
  if (!Array.isArray(personnel) || personnel.length > 5000) fail(400, 'errPersonnel');
  const ids = new Set();
  next.personnel = personnel.map((person) => {
    if (!person || typeof person !== 'object') fail(400, 'errPersonnel');
    const id = person.id == null ? `person-${randomUUID()}` : person.id;
    if (typeof id !== 'string' || !id.trim() || id.length > 80 || ids.has(id))
      fail(400, 'errPersonnel');
    if (typeof person.name !== 'string' || !person.name.trim() || person.name.length > 200)
      fail(400, 'errPersonnel');
    if (typeof person.job !== 'string' || !person.job.trim() || person.job.length > 60)
      fail(400, 'errPersonnel');
    const active = person.active !== false;
    if (!next.jobs.includes(person.job)) fail(400, 'errPersonnel');
    ids.add(id);
    return { id, name: person.name.trim(), job: person.job, active };
  });

  // Line-level assignments are opt-in so conflicting legacy model profiles remain
  // available until a manager explicitly selects the intended shared team.
  const overrides = data.lineStaffingOverrides ?? previous.lineStaffingOverrides ?? {};
  if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides))
    fail(400, 'errStaffing');
  next.lineStaffingOverrides = Object.create(null);
  for (const [line, assignment] of Object.entries(overrides)) {
    if (
      !next.lines.includes(line) ||
      !assignment ||
      typeof assignment !== 'object' ||
      Array.isArray(assignment)
    )
      fail(400, 'errStaffing');
    if (Object.keys(assignment).some((role) => !['day', 'night', 'owners'].includes(role)))
      fail(400, 'errStaffing');
    next.lineStaffingOverrides[line] = {};
    for (const role of ['day', 'night', 'owners']) {
      const people = assignment[role] ?? [];
      if (!Array.isArray(people) || people.length > 500 || people.some((id) => !ids.has(id)))
        fail(400, 'errStaffing');
      next.lineStaffingOverrides[line][role] = [...new Set(people)];
    }
  }
  const units = data.productionUnits ?? previous.productionUnits;
  if (units === undefined && !next.models) return;
  if (!Array.isArray(units) || units.length > 2000) fail(400, 'errMapping');
  const keys = new Set();
  next.productionUnits = units.map((unit) => {
    if (!unit || !next.lines.includes(unit.line) || !next.models.includes(unit.model))
      fail(400, 'errMapping');
    const key = productionKey(unit);
    if (keys.has(key)) fail(400, 'errDuplicateMapping');
    keys.add(key);
    const dailyTarget = unit.dailyTarget ?? null;
    if (
      dailyTarget !== null &&
      (!Number.isSafeInteger(dailyTarget) || dailyTarget < 0 || dailyTarget > 99999999)
    )
      fail(400, 'errCount');
    const rawStaff = unit.staffing || {};
    if (typeof rawStaff !== 'object' || Array.isArray(rawStaff)) fail(400, 'errStaffing');
    const staffing = {};
    for (const role of ['day', 'night', 'owners']) {
      const assigned = rawStaff[role] ?? [];
      if (
        !Array.isArray(assigned) ||
        assigned.length > 500 ||
        assigned.some((id) => !ids.has(id))
      )
        fail(400, 'errStaffing');
      staffing[role] = [...new Set(assigned)];
    }
    return { line: unit.line, model: unit.model, dailyTarget, staffing };
  });
  if (next.rows.some((row) => row.active && !keys.has(productionKey(row))))
    fail(400, 'errMapping');
}

/** Derived values are safe for member accounts and never write production data. */
export function buildProductionDefaults(config, shift) {
  const people = new Map(
    (config.personnel || [])
      .filter((person) => person.active)
      .map((person) => [person.id, person]),
  );
  return Object.fromEntries(
    config.rows
      .filter((row) => row.active)
      .map((row) => {
        const staffing = staffingFor(config, row);
        const assigned = (role) =>
          (staffing[role] || []).map((id) => people.get(id)).filter(Boolean);
        const team = (role) => assigned(role).filter((person) => jobMatches(row, person));
        const snapshot = { day: team('day'), night: team('night'), owners: assigned('owners') };
        const dailyTarget = stationHasOutput(row)
          ? modelDailyTarget(config, row.line, modelOf(row))
          : null;
        const slots = allocateDailyTarget(config, dailyTarget, row.line)
          .filter((slot) => slot.shift === shift)
          .map(({ id, start, end, kind, includeTarget, target }) => ({
            id,
            start,
            end,
            kind,
            ...(kind === 'break' ? { includeTarget: includeTarget === true } : {}),
            target,
            actual: null,
            issue: '',
          }));
        return [
          row.id,
          {
            rowId: row.id,
            dayTeam: snapshot.day.map((person) => person.name).join(', '),
            nightTeam: snapshot.night.map((person) => person.name).join(', '),
            owner: snapshot.owners.map((person) => person.name).join(', '),
            sourceDailyTarget: dailyTarget,
            dailyTarget:
              dailyTarget == null ? null : slots.reduce((sum, slot) => sum + slot.target, 0),
            slots,
            personnel: snapshot,
            configVersion: config.version,
          },
        ];
      }),
  );
}
