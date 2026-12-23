import { scheduleFor } from './production-schedules.js';
import { DEFAULT_MODEL, unitFor } from './production-models.js';
const minutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

export function clockHourTargetPlan(schedule, dailyTarget) {
  const weights = Array(24).fill(0);
  const productive = Array(24).fill(0);
  for (const slot of schedule.filter(
    (slot) =>
      slot.kind === 'production' || (slot.kind === 'break' && slot.includeTarget === true),
  )) {
    const start = minutes(slot.start),
      end = start + ((minutes(slot.end) - start + 1440) % 1440);
    for (let minute = start; minute < end; minute++) {
      weights[Math.floor((minute % 1440) / 60)]++;
      if (slot.kind === 'production') productive[Math.floor((minute % 1440) / 60)]++;
    }
  }
  const total = weights.reduce((sum, value) => sum + value, 0);
  const valid = Number.isSafeInteger(dailyTarget) && dailyTarget >= 0 && total > 0;
  const targets = weights.map((weight) =>
    valid ? Math.floor((dailyTarget * weight) / total) : null,
  );
  if (valid) {
    const rank = weights
      .map((weight, hour) => ({ hour, remainder: (dailyTarget * weight) % total }))
      .sort((a, b) => b.remainder - a.remainder || a.hour - b.hour);
    const remaining = dailyTarget - targets.reduce((sum, value) => sum + value, 0);
    for (let i = 0; i < remaining; i++) targets[rank[i].hour]++;
  }
  return weights.map((weight, hour) => ({
    hour,
    minutes: productive[hour],
    target: targets[hour],
  }));
}

/** Migrate a line default from its output station, then Pack, then its first
 * active mapping. A configured null stays unknown; saved reports are untouched. */
export function lineDailyTarget(config, line, model = DEFAULT_MODEL) {
  if (Object.hasOwn(config.lineTargetOverrides || {}, line))
    return config.lineTargetOverrides[line];
  if (config.productionUnits) return unitFor(config, { line, model })?.dailyTarget ?? null;
  if (config.lineTargets && Object.hasOwn(config.lineTargets, line))
    return config.lineTargets[line];
  const rows = (config.rows || []).filter((row) => row.active !== false && row.line === line);
  const row =
    rows.find((row) => row.id === config.monitoring?.outputSources?.[line]) ||
    rows.find((row) => /pack/i.test(row.station || '')) ||
    rows[0];
  return row?.dailyTarget ?? null;
}

/** Each model independently receives the complete manual target of its line. */
export function modelDailyTarget(config, line, model) {
  return lineDailyTarget(config, line, model);
}

/**
 * A target covers one production day across both shifts. Breaks receive an
 * allocation only when explicitly included. Largest remainders get spare units, so
 * integer rounding preserves the exact daily total, even for targets of 0 or 1.
 * Shared by the server and settings preview to keep displayed totals consistent.
 */
export function allocateDailyTarget(config, dailyTarget, line) {
  if (config.mesReporting && config.mesTargetSchedules?.[line]) {
    const hours = clockHourTargetPlan(config.mesTargetSchedules[line], dailyTarget);
    return ['day', 'night'].flatMap((shift) =>
      scheduleFor(config, line, shift).map((slot) => ({
        ...slot,
        shift,
        minutes: hours[Math.floor(minutes(slot.start) / 60)].minutes,
        target: hours[Math.floor(minutes(slot.start) / 60)].target,
      })),
    );
  }
  const slots = ['day', 'night'].flatMap((shift) =>
    scheduleFor(config, line, shift)
      .filter(
        (slot) =>
          slot.kind === 'production' || (slot.kind === 'break' && slot.includeTarget === true),
      )
      .map((slot) => ({
        ...slot,
        shift,
        minutes: (minutes(slot.end) - minutes(slot.start) + 1440) % 1440,
      })),
  );
  const totalMinutes = slots.reduce((sum, slot) => sum + slot.minutes, 0);
  if (dailyTarget == null || !totalMinutes)
    return slots.map((slot) => ({
      ...slot,
      minutes: slot.kind === 'break' ? 0 : slot.minutes,
      target: null,
    }));
  const allocated = slots.map((slot, index) => ({
    ...slot,
    index,
    target: Math.floor((dailyTarget * slot.minutes) / totalMinutes),
    remainder: (dailyTarget * slot.minutes) % totalMinutes,
  }));
  const remaining = dailyTarget - allocated.reduce((sum, slot) => sum + slot.target, 0);
  const ranked = [...allocated].sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (let index = 0; index < remaining; index++) ranked[index].target++;
  // Counting a break toward the target never turns it into productive time.
  return allocated.map((slot) => (slot.kind === 'break' ? { ...slot, minutes: 0 } : slot));
}

/** A plan is a pace derived from the preset, not a machine capacity limit.
 * Shift targets use the same integer allocation as entry; dividing the full
 * daily target by just one shift would count the daily requirement twice. */
export function plannedProduction(config, dailyTarget, line, shift = 'all') {
  const schedule = scheduleFor(config, line, 'all');
  const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
  if (
    schedule.some(
      (slot) =>
        !clock.test(slot.start) ||
        !clock.test(slot.end) ||
        (minutes(slot.end) - minutes(slot.start) + 1440) % 1440 === 0,
    )
  )
    return { target: null, hours: null, uph: null };
  // Legacy schedules can predate overlap validation. Ambiguous productive or
  // break ranges must not turn into a plausible-looking pace by double counting.
  const ranges = schedule
    .flatMap((slot) => {
      const start = minutes(slot.start),
        end = minutes(slot.end);
      return end > start
        ? [[start, end]]
        : [
            [start, 1440],
            [0, end],
          ];
    })
    .sort((a, b) => a[0] - b[0]);
  if (ranges.some((range, index) => index > 0 && range[0] < ranges[index - 1][1]))
    return { target: null, hours: null, uph: null };
  const validTarget =
    Number.isSafeInteger(dailyTarget) && dailyTarget >= 0 && dailyTarget <= 99999999;
  const slots = allocateDailyTarget(config, validTarget ? dailyTarget : null, line).filter(
    (slot) => shift === 'all' || slot.shift === shift,
  );
  const hours = slots.reduce((sum, slot) => sum + slot.minutes, 0) / 60;
  const target =
    validTarget && slots.length ? slots.reduce((sum, slot) => sum + slot.target, 0) : null;
  return { target, hours, uph: target != null && hours > 0 ? target / hours : null };
}

/** Later model discoveries inherit a known captured line plan. Mixed legacy
 * model plans, explicit clears and unknown history never borrow today's plan. */
export function capturedDailyTarget(context, unit) {
  if (context.historicalPlanUnknown) return null;
  if (Object.hasOwn(context, 'lineDailyTarget')) return context.lineDailyTarget;
  const captured = context.productionUnits?.find((item) => item.model === unit.model);
  if (captured) return captured.dailyTarget ?? null;
  const targets = new Set((context.productionUnits || []).map((item) => item.dailyTarget));
  const [target] = targets;
  return targets.size === 1 && Number.isSafeInteger(target) && target >= 0 ? target : null;
}
