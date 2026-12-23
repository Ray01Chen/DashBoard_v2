import { clockHourTargetPlan } from './public/production-targets.js';
export { mesModelName } from './public/production-models.js';
export function hourlyTargets(schedule, dailyTarget) {
  return clockHourTargetPlan(schedule, dailyTarget).map((hour) => hour.target);
}
