import { randomUUID } from 'node:crypto';
import { requestSiteId, accessError } from './site-access.mjs';
import { normalizeMesConfig } from './public/mes-config.js';
import { mesReportHours, productionDate } from './public/production-schedules.js';

/** Call inside the writer transaction. Repeated clicks join the active request. */
export function queueMesRefresh(
  db,
  config,
  date,
  { line: selectedLine, shift = 'all', now = Date.now() } = {},
) {
  const siteId = requestSiteId();
  if (selectedLine !== undefined && !config.lines.includes(selectedLine))
    throw accessError(400, 'errScope');
  const mes = normalizeMesConfig(config.mes, config);
  const seen = new Set();
  const desired = [];
  if (mes.enabled)
    for (const [index, name] of config.lines.entries()) {
      const line = mes.lines.find((item) => item.name === name && item.enabled);
      if (!line || (selectedLine !== undefined && name !== selectedLine)) continue;
      const dates =
        selectedLine === undefined
          ? [date.replaceAll('-', '')]
          : [
              ...new Set(
                mesReportHours(config, name, date, shift)
                  .map((slot) => slot.calendarDate)
                  .filter((day) => day <= productionDate(now))
                  .map((day) => day.replaceAll('-', '')),
              ),
            ].sort();
      if (!dates.length) continue;
      // One GROUPRECORD job per line refreshes every station of that line.
      const key = JSON.stringify([mes.factory, line.mesName]);
      if (seen.has(key)) continue;
      seen.add(key);
      desired.push({ kind: 'station', identity: line.id, order: index, line, dates });
    }
  const pending = db
    .prepare(
      "SELECT identity,refresh_id,refresh_date,refresh_dates FROM mes_sync_jobs WHERE site_id=? AND kind='station' AND active=true AND refresh_pending=true ORDER BY refresh_order",
    )
    .all(siteId)
    .filter((job) => desired.some((route) => route.identity === job.identity));
  const coversDates = (job, dates) =>
    dates.every((date) =>
      (job.refresh_dates.length ? job.refresh_dates : [job.refresh_date]).includes(date),
    );
  if (
    pending.some(
      (job) =>
        job.refresh_id !== pending[0].refresh_id ||
        !coversDates(job, desired.find((route) => route.identity === job.identity).dates),
    )
  )
    throw accessError(409, 'errMesRefreshBusy');
  const id = pending[0]?.refresh_id || randomUUID();
  let queued = 0;
  for (const route of desired) {
    const existing = db
      .prepare(
        "SELECT refresh_id,refresh_date,refresh_dates FROM mes_sync_jobs WHERE site_id=? AND kind='station' AND identity=?",
      )
      .get(siteId, route.identity);
    if (pending.length && existing?.refresh_id === id && coversDates(existing, route.dates))
      continue;
    queued += db
      .prepare(
        `INSERT INTO mes_sync_jobs(site_id,kind,identity,request,refresh_id,refresh_date,refresh_order,refresh_pending,refresh_dates,refresh_failed)
              VALUES(?,?,?,?,?,?,?,true,?,false) ON CONFLICT(site_id,kind,identity) DO UPDATE SET
                refresh_id=excluded.refresh_id,refresh_date=excluded.refresh_date,
                refresh_order=excluded.refresh_order,refresh_pending=true,active=true,
                refresh_dates=excluded.refresh_dates,refresh_failed=false`,
      )
      .run(
        siteId,
        route.kind,
        route.identity,
        JSON.stringify({
          factory: mes.factory,
          lineId: route.line.id,
          lineName: route.line.mesName,
        }),
        id,
        route.dates[0],
        route.order,
        JSON.stringify(route.dates),
      ).changes;
  }
  return {
    status: pending.length ? 'running' : queued ? 'queued' : 'idle',
    id: queued || pending.length ? id : null,
    date: date.replaceAll('-', ''),
    queued,
    ...(selectedLine === undefined ? {} : { line: selectedLine, shift }),
  };
}

export function mesRefreshState(db, id, line) {
  return db
    .prepare(
      `SELECT count(*)::int AS total,
    count(*) FILTER (WHERE active=true AND refresh_pending=true)::int AS pending,
    count(*) FILTER (WHERE refresh_failed=true OR (refresh_pending=false AND status='error'))::int AS failed
    FROM mes_sync_jobs WHERE site_id=? AND kind='station' AND refresh_id=? AND (?::text IS NULL OR request->>'lineId'=?)`,
    )
    .get(requestSiteId(), id, line?.id || null, line?.id || null);
}
