import { requestSiteId } from './site-access.mjs';
import { normalizeMesConfig, stationInCollection } from './public/mes-config.js';
import { scheduleFor } from './public/production-schedules.js';
import {
  bangkokDate,
  stationFactKey,
  stationFactOwners,
  stationObservationActivity,
} from './mes-adapter.mjs';
import { mesAuthentication } from './mes-auth.mjs';

/** Only fixed status codes cross the HTTP boundary; retained diagnostic strings
 * must never echo a credential from an older worker or upstream response. */
export function publicMesError(value) {
  if (!value) return null;
  return /^MES (?:HTTP|OAuth token HTTP) \d{3}$/.test(value) ? value : 'request_failed';
}

export function mesStatus(db, config, now = Date.now()) {
  const mes = normalizeMesConfig(config.mes, config);
  const jobs = db
    .prepare(
      "SELECT * FROM mes_sync_jobs WHERE site_id=? AND kind='station' AND active=true ORDER BY identity",
    )
    .all(requestSiteId());
  return {
    enabled: mes.enabled,
    intervals: mes.intervals,
    intervalUnit: mes.intervalUnit,
    authentication: mesAuthentication(),
    jobs: jobs.map((job) => {
      const line = mes.lines.find((line) => line.id === job.request.lineId);
      const last = job.last_success_at ? Date.parse(job.last_success_at) : 0;
      return {
        kind: job.kind,
        identity: job.identity,
        line: line?.name || job.request.lineName || '',
        // One job per line reads every station of the line.
        station: '',
        label: line?.name || job.request.lineName || '',
        last_attempt_at: job.last_attempt_at,
        last_success_at: job.last_success_at,
        next_due_at: job.next_due_at,
        status:
          job.refresh_pending && !['running', 'error'].includes(job.status)
            ? 'pending'
            : job.status,
        refreshPending: job.refresh_pending,
        refreshId: job.refresh_id,
        error: publicMesError(job.error),
        stale:
          job.refresh_pending ||
          !last ||
          now - last > mes.intervals[job.kind] * 1000 ||
          job.status === 'error' ||
          job.status === 'pending',
      };
    }),
  };
}

export function mesProduction(db, config, date) {
  const snapshots = db
    .prepare(
      `SELECT kind,identity,query_date,normalized,synced_at,
      jsonb_build_object('request',payload->'request') AS payload FROM mes_snapshots
      WHERE site_id=? AND kind='station' AND query_date=?`,
    )
    .all(requestSiteId(), date.replaceAll('-', ''));
  const mes = normalizeMesConfig(config.mes, config);
  const queryDate = date.replaceAll('-', '');
  const owners = stationFactOwners(snapshots.filter((source) => source.kind === 'station'));
  return {
    date,
    hourly: mes.hourly,
    stations: snapshots
      .filter(
        (source) =>
          source.kind === 'station' &&
          source.query_date === queryDate &&
          source.normalized?.mode === 'section-quantity' &&
          source.payload.request.factory === mes.factory &&
          stationInCollection(
            config,
            mes.lines.find(
              (line) =>
                line.id === source.payload.request.lineId ||
                line.mesName === source.payload.request.lineName,
            ),
            source.payload.request.groupName,
          ),
      )
      .map((source) => {
        const sections = source.normalized.sections.filter(
          (item) => owners.get(stationFactKey(source, item.id))?.source === source,
        );
        const context = source.normalized.context;
        const line = mes.lines.find((line) => line.id === context?.lineId);
        const group = line?.groups.find((group) => group.id === source.identity);
        return {
          line: line?.name || context?.line || source.payload.request.lineName,
          station: group?.name || context?.station || source.payload.request.groupName,
          mesLine: source.payload.request.lineName,
          mesGroup: source.payload.request.groupName,
          syncedAt: source.synced_at,
          sections,
          passQty: sections.reduce((sum, item) => sum + item.quantity, 0),
        };
      }),
  };
}

/** Project confirmed MES snapshots into the existing read model. Manual
 * records stay untouched, and only slots fully covered by source snapshots get
 * a number. A partial midnight dataset never becomes an apparent zero.
 */
export function projectMesOutput(db, config, date, shift, records, defaults, now = Date.now()) {
  const mes = normalizeMesConfig(config.mes, config);
  const nextDate = new Date(Date.parse(date + 'T00:00:00Z') + 86400000)
    .toISOString()
    .slice(0, 10)
    .replaceAll('-', '');
  const queryDate = date.replaceAll('-', '');
  const snapshots = db
    .prepare(
      `SELECT * FROM mes_snapshots WHERE site_id=? AND kind='station' AND query_date IN(?,?)`,
    )
    .all(requestSiteId(), queryDate, nextDate);
  const owners = stationFactOwners(snapshots);
  for (const source of snapshots)
    if (source.normalized?.sections)
      source.normalized.sections = source.normalized.sections.filter(
        (item) => owners.get(stationFactKey(source, item.id))?.source === source,
      );
  const result = new Map(
    records
      .filter((record) => {
        const row = record.rowSnapshot || config.rows.find((row) => row.id === record.rowId);
        return (
          !row ||
          stationInCollection(
            config,
            mes.lines.find((line) => line.name === row.line),
            row.station,
            undefined,
            'output',
          )
        );
      })
      .map((record) => [record.rowId, record]),
  );
  const minute = (clock) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));
  const historical = queryDate < bangkokDate(new Date(now));
  // Saved source context keeps archived MES reports available after a catalog
  // deletion or a synchronization switch is turned off.
  for (const source of snapshots) {
    const context = source.normalized?.context;
    if (!context) continue;
    let line = mes.lines.find(
      (line) =>
        line.id === context.lineId ||
        line.name === context.line ||
        line.mesName === source.payload.request.lineName,
    );
    if (
      !stationInCollection(config, line, source.payload.request.groupName, undefined, 'output')
    )
      continue;
    if (!line) {
      line = {
        id: context.lineId,
        name: context.line,
        mesName: source.payload.request.lineName,
        enabled: false,
        groups: [],
      };
      mes.lines.push(line);
    }
    if (!line.groups.some((group) => group.id === source.identity))
      line.groups.push({
        id: source.identity,
        name: context.station,
        mesName: source.payload.request.groupName,
        enabled: false,
        active: false,
      });
  }
  for (const line of mes.lines) {
    for (const group of line.groups) {
      if (!stationInCollection(config, line, group.mesName, group.id, 'output')) continue;
      const sources = snapshots.filter(
        (snapshot) =>
          snapshot.identity === group.id &&
          snapshot.normalized &&
          (historical ||
            (snapshot.payload.request.factory === mes.factory &&
              snapshot.payload.request.lineName === line.mesName &&
              snapshot.payload.request.groupName === group.mesName)),
      );
      if (
        !sources.length &&
        (historical ||
          !mes.enabled ||
          !line.enabled ||
          !group.enabled ||
          group.active === false)
      )
        continue;
      const context = (sources.find((source) => source.query_date === queryDate) || sources[0])
        ?.normalized?.context;
      const configuredRows = config.rows.filter(
        (row) =>
          row.active && !row.deleted && row.line === line.name && row.station === group.name,
      );
      const rows =
        historical && context
          ? context.rows
          : configuredRows.length
            ? configuredRows
            : context?.rows || [];
      const anchor =
        historical && context
          ? context.anchor
          : scheduleFor(config, line.name, 'all')[0]?.start || context?.anchor || '00:00';
      for (const row of rows) {
        const existing = result.get(row.id),
          fallback =
            (historical ? context?.defaults?.[shift]?.[row.id] : null) ||
            defaults[row.id] ||
            context?.defaults?.[shift]?.[row.id];
        if (!existing && !fallback) continue;
        const base =
          historical && context?.defaults?.[shift]?.[row.id]
            ? { ...fallback, rowId: row.id, version: existing?.version || 0 }
            : existing || { ...fallback, rowId: row.id, version: 0 };
        const ambiguousModel = new Set(rows.map((item) => item.model || 'Default')).size > 1;
        const slots = base.slots.map((slot) => {
          const start =
            Date.parse(date + 'T00:00:00+07:00') +
            (slot.start < anchor ? 86400000 : 0) +
            minute(slot.start) * 60000;
          const end = start + ((minute(slot.end) - minute(slot.start) + 1440) % 1440) * 60000;
          const relevant = sources.filter((source) => {
            const dayStart = Date.parse(
              source.query_date.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3') +
                'T00:00:00+07:00',
            );
            return start < dayStart + 86400000 && end > dayStart;
          });
          const covered =
            start < now &&
            relevant.length > 0 &&
            (() => {
              let cursor = start;
              const until = Math.min(end, now);
              for (const source of [...relevant].sort((a, b) =>
                a.query_date.localeCompare(b.query_date),
              )) {
                const dayStart = Date.parse(
                  source.query_date.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3') +
                    'T00:00:00+07:00',
                );
                if (cursor < dayStart) return false;
                const last = Math.min(dayStart + 86400000, Date.parse(source.synced_at));
                if (cursor < last) cursor = last;
              }
              // An in-progress slot shows the last successful snapshot; completed
              // slots need a snapshot taken after the slot ended.
              return end > now ? cursor > start : cursor >= until;
            })();
          const events = relevant.flatMap(
            (source) => source.normalized.sections || source.normalized.events,
          );
          const aliases = Object.assign(
            {},
            ...relevant.map((source) => source.normalized.modelAliases || {}),
          );
          const rowModel = aliases[row.model] || row.model || 'Default';
          const modelKnown =
            (!ambiguousModel || events.every((event) => !!event.model)) &&
            rows.filter((item) => (aliases[item.model] || item.model || 'Default') === rowModel)
              .length === 1;
          const matchesModel = (event) => !event.model || event.model === rowModel;
          const selected = events.filter(matchesModel);
          const crossesBoundary = selected.some(
            (item) =>
              item.start &&
              item.quantity > 0 &&
              Date.parse(item.start) < end &&
              Date.parse(item.end) > start &&
              (Date.parse(item.start) < start || Date.parse(item.end) > end),
          );
          const actual =
            covered && modelKnown && !crossesBoundary
              ? selected
                  .filter((event) => {
                    if (event.start)
                      return Date.parse(event.start) >= start && Date.parse(event.end) <= end;
                    const time = Date.parse(event.timestamp);
                    return time >= start && time < end;
                  })
                  .reduce((sum, event) => sum + event.quantity, 0)
              : null;
          return {
            ...slot,
            actual,
            mesSource: true,
            mesBoundaryMismatch: crossesBoundary,
            lineShared: false,
          };
        });
        const windows = slots.map((slot) => {
          const start =
            Date.parse(date + 'T00:00:00+07:00') +
            (slot.start < anchor ? 86400000 : 0) +
            minute(slot.start) * 60000;
          return [
            start,
            start + ((minute(slot.end) - minute(slot.start) + 1440) % 1440) * 60000,
          ];
        });
        const lastIncreaseAt =
          sources
            .flatMap((source) => source.normalized.sections || source.normalized.events)
            .filter(
              (event) =>
                event.quantity > 0 &&
                (!event.model ||
                  event.model ===
                    (Object.assign(
                      {},
                      ...sources.map((source) => source.normalized.modelAliases || {}),
                    )[row.model] ||
                      row.model ||
                      'Default')) &&
                windows.some(
                  ([start, end]) =>
                    Date.parse(event.timestamp) >= start && Date.parse(event.timestamp) < end,
                ),
            )
            .map((event) => event.lastIncreaseAt ?? event.timestamp)
            .sort()
            .at(-1) || null;
        result.set(row.id, {
          ...base,
          slots,
          source: 'MES',
          rowSnapshot: row,
          activity: {
            lastIncreaseAt,
            ...stationObservationActivity(sources, row.model, now),
            totalActual: slots.reduce((sum, slot) => sum + (slot.actual ?? 0), 0),
          },
          updatedAt:
            sources
              .map((s) => s.synced_at)
              .sort()
              .at(-1) || null,
        });
      }
    }
  }
  return [...result.values()];
}
