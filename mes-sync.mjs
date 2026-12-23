import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { databaseOptions } from './database.mjs';
import {
  normalizeMesConfig,
  mesDefaults,
  apiStations,
  applySourceKeywords,
  sourceKeywordsDue,
} from './public/mes-config.js';
import { buildProductionDefaults } from './production-defaults.mjs';
import { scheduleFor, isArchivedProductionDate } from './public/production-schedules.js';
import { mesHeaders, createMesAuthorization, MesAuthError } from './mes-auth.mjs';
import { deriveMesCatalog, catalogSourcesSql, discoverLineGroups } from './mes-catalog.mjs';
import { modelDailyTarget } from './public/production-targets.js';
import {
  stationEvents,
  requestUrl,
  sourceHash,
  detHpMapping,
  mergeStationData,
  groupRecordRows,
  hourWindow,
  dayWindows,
} from './mes-adapter.mjs';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const settleMs = 10 * 60000;

/** Hour windows to read for one line now (Thai time):
 * - the current hour (08:20 → 08:00–09:00);
 * - during the first 10 minutes of an hour, the previous hour again, so output
 *   recorded just before the boundary is not lost;
 * - up to `backfillLimit` earlier hours of the last day that were never read
 *   after they settled (restart or outage), newest first;
 * - for a manual refresh, every unsettled hour of the requested dates.
 * An hour is settled once read successfully 10 minutes after it ended. */
const thaiOffsetMs = 7 * 3600000;

export function lineWindows(
  now,
  {
    completed = new Map(),
    refreshDates = [],
    backfillHours = 24,
    backfillLimit = 3,
    backfillToday = true,
  } = {},
) {
  const current = hourWindow(now);
  const settled = (window) => (completed.get(window.key) ?? -Infinity) >= window.end + settleMs;
  const list = [current];
  const add = (window) => {
    if (!list.some((item) => item.key === window.key)) list.push(window);
  };
  if (now - current.start < settleMs) add(hourWindow(current.start - 1));
  for (const date of refreshDates)
    for (const window of dayWindows(date))
      if (window.start <= now && !settled(window)) add(window);
  // Every unread hour of today (Thai calendar day) is filled in the same run;
  // older hours within backfillHours follow, at most backfillLimit per run.
  const todayStart = Math.floor((now + thaiOffsetMs) / 86400000) * 86400000 - thaiOffsetMs;
  let backfilled = 0;
  for (let hour = 1; hour <= backfillHours; hour++) {
    const window = hourWindow(current.start - hour * 3600000);
    const today = backfillToday && window.start >= todayStart;
    if (
      (!today && backfilled >= backfillLimit) ||
      window.end + settleMs > now ||
      settled(window) ||
      list.some((item) => item.key === window.key)
    )
      continue;
    list.push(window);
    if (!today) backfilled++;
  }
  return list;
}

export function createMesSync({
  options = databaseOptions(),
  fetcher = fetch,
  baseUrl = process.env.MES_BASE_URL ||
    'https://mfg-apim-gateway-th.deltaww.com/DETMFGAPI/BP3_AE/v1/api',
  headers,
  authEnv,
  minRequestIntervalMs = fetcher === fetch
    ? Number(process.env.MES_MIN_REQUEST_INTERVAL_MS || 6500)
    : 0,
  now = () => new Date(),
  // Mocked gateways in tests keep the three-hours-per-run backfill so their
  // expected request lists stay small; the real gateway fills all of today.
  backfillToday = fetcher === fetch,
} = {}) {
  if (
    !Number.isInteger(minRequestIntervalMs) ||
    minRequestIntervalMs < 0 ||
    minRequestIntervalMs > 60000
  )
    throw new Error('Invalid MES_MIN_REQUEST_INTERVAL_MS');
  const mapping = detHpMapping;
  authEnv ??= headers === undefined ? process.env : {};
  headers ??= mesHeaders(authEnv);
  if (!headers || typeof headers !== 'object' || Array.isArray(headers))
    throw new Error('Invalid MES_HEADERS_JSON');
  const pool = new pg.Pool({
    ...options,
    options: `-c search_path=${options.schema},pg_catalog`,
    max: 5,
    connectionTimeoutMillis: 5000,
    statement_timeout: 15000,
  });
  pool.on('error', (error) => console.error('MES PostgreSQL pool:', error.code));
  const base = baseUrl.replace(/\/$/, '');
  const mappingVersion = sourceHash(mapping);
  let timer,
    running,
    shutdown,
    stopping = false;
  let requestGate = Promise.resolve(),
    nextRequestAt = 0,
    rateLimitedUntil = 0;
  const limited = (deferred = false) =>
    Object.assign(new Error('MES HTTP 429'), {
      permanent: true,
      retryAt: rateLimitedUntil,
      deferred,
    });
  async function paceRequest(jobSignal) {
    const turn = requestGate.then(async () => {
      if (Date.now() < rateLimitedUntil) throw limited(true);
      const wait = nextRequestAt - Date.now();
      if (wait > 0) await sleep(wait);
      if (abort.signal.aborted || jobSignal.aborted) throw new Error('MES request stopped');
      if (Date.now() < rateLimitedUntil) throw limited(true);
      nextRequestAt = Date.now() + Math.max(0, minRequestIntervalMs);
    });
    requestGate = turn.catch(() => {});
    await turn;
  }
  const abort = new AbortController();
  const authorization = createMesAuthorization({
    env: authEnv,
    headers,
    fetcher,
    signal: abort.signal,
  });
  function tasks(config) {
    const mes = normalizeMesConfig(config.mes, config);
    if (!mes.enabled) return [];
    // One GROUPRECORD request per line returns every station of that line.
    return mes.lines
      .filter((line) => line.enabled)
      .map((line) => ({
        kind: 'station',
        identity: line.id,
        request: {
          factory: mes.factory,
          lineId: line.id,
          lineName: line.mesName,
          mappingVersion,
        },
      }))
      .filter(
        (task, index, all) =>
          all.findIndex(
            (item) =>
              item.request.factory === task.request.factory &&
              item.request.lineName === task.request.lineName,
          ) === index,
      );
  }
  async function transaction(work) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
  // Jobs depend only on settings: unchanged settings (same revision) need no work.
  const reconciled = new Map();
  async function reconcile(siteId) {
    const head = (
      await pool.query(
        `SELECT c.revision FROM site_settings c JOIN sites s ON s.id=c.site_id WHERE c.site_id=$1 AND s.is_active=1`,
        [siteId],
      )
    ).rows[0];
    const cached = reconciled.get(siteId);
    if (head && cached?.revision === head.revision && !sourceKeywordsDue(cached.mes, now()))
      return cached.mes;
    return transaction(async (client) => {
      // Share the legacy writer lock while reading config and reconciling jobs.
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1),1)', [options.schema]);
      const site = (
        await client.query(
          `SELECT c.value,c.revision FROM site_settings c JOIN sites s ON s.id=c.site_id WHERE c.site_id=$1 AND s.is_active=1`,
          [siteId],
        )
      ).rows[0];
      const config = site ? JSON.parse(site.value) : { lines: [] };
      const mes = normalizeMesConfig(config.mes, config);
      if (site && sourceKeywordsDue(mes, now())) {
        // Default output and detail stations by keyword (08:00 Thai, or after a change).
        config.mes = applySourceKeywords(mes, now());
        config.version++;
        site.revision = (
          await client.query(
            'UPDATE site_settings SET value=$2 WHERE site_id=$1 RETURNING revision',
            [siteId, JSON.stringify(config)],
          )
        ).rows[0].revision;
      }
      const desired = tasks(config);
      for (const item of desired) {
        await client.query(
          `INSERT INTO mes_sync_jobs(site_id,kind,identity,request) VALUES($1,$2,$3,$4)
          ON CONFLICT(site_id,kind,identity) DO UPDATE SET request=excluded.request,active=true,
          next_due_at=CASE WHEN mes_sync_jobs.request<>excluded.request OR mes_sync_jobs.active=false
            THEN now() WHEN mes_sync_jobs.status IN ('error','running') OR mes_sync_jobs.refresh_pending THEN mes_sync_jobs.next_due_at
            ELSE LEAST(mes_sync_jobs.next_due_at,COALESCE(GREATEST(mes_sync_jobs.last_success_at,mes_sync_jobs.last_attempt_at),now())+($5::int*interval '1 second')) END,
          status=CASE WHEN mes_sync_jobs.request<>excluded.request THEN 'pending' ELSE mes_sync_jobs.status END,
          lease_token=CASE WHEN mes_sync_jobs.request<>excluded.request THEN NULL ELSE mes_sync_jobs.lease_token END,
          lease_until=CASE WHEN mes_sync_jobs.request<>excluded.request THEN NULL ELSE mes_sync_jobs.lease_until END`,
          [
            siteId,
            item.kind,
            item.identity,
            JSON.stringify(item.request),
            mes.intervals.station,
          ],
        );
      }
      await client.query(
        `UPDATE mes_sync_jobs SET active=false,refresh_pending=false WHERE site_id=$1
        AND NOT ((kind || ':' || identity)=ANY($2::text[]))`,
        [siteId, desired.map((item) => `${item.kind}:${item.identity}`)],
      );
      if (site) reconciled.set(siteId, { revision: site.revision, mes });
      else reconciled.delete(siteId);
      return mes;
    });
  }
  async function claim(siteId, intervals) {
    const token = randomUUID();
    // Untouched/oldest attempts precede repeated failures so one bad line cannot
    // starve the others; manual refreshes go first in their requested order.
    const result = await pool.query(
      `WITH candidates AS (
        SELECT site_id,kind,identity,next_due_at AS scheduled_at,
          status AS previous_status,error AS previous_error,last_attempt_at AS previous_attempt_at,
          last_query_date AS previous_query_date,
          CASE WHEN last_success_at IS NULL OR next_due_at<=now()-($3::int*interval '1 second')
            THEN 0 WHEN status='error' THEN 1 ELSE 2 END AS retry_priority,
          CASE WHEN refresh_pending THEN 0 ELSE 1 END AS refresh_priority,refresh_order
        FROM mes_sync_jobs
        WHERE site_id=$1 AND kind='station' AND active=true AND (lease_until IS NULL OR lease_until<now())
        AND NOT EXISTS(SELECT 1 FROM mes_sync_jobs cooling
          WHERE cooling.kind='station' AND cooling.active=true AND cooling.status='error' AND cooling.error='MES HTTP 429' AND cooling.next_due_at>now())
        AND (refresh_pending OR next_due_at<=now())
        ORDER BY refresh_priority,CASE WHEN refresh_pending THEN refresh_order END,
          retry_priority,last_attempt_at NULLS FIRST,next_due_at,identity
        LIMIT 1 FOR UPDATE SKIP LOCKED
      ), claimed AS (
        UPDATE mes_sync_jobs AS jobs SET lease_token=$2,lease_until=now()+interval '5 minutes',
          last_attempt_at=now(),status='running',error=NULL,next_due_at=now()+($3::int*interval '1 second')
        FROM candidates
        WHERE jobs.site_id=candidates.site_id AND jobs.kind=candidates.kind AND jobs.identity=candidates.identity
        RETURNING jobs.*,candidates.previous_status,candidates.previous_error,candidates.previous_attempt_at,
          candidates.previous_query_date,candidates.retry_priority,candidates.scheduled_at
      ) SELECT * FROM claimed ORDER BY retry_priority,previous_attempt_at NULLS FIRST,scheduled_at,identity`,
      [siteId, token, intervals.station],
    );
    return result.rows;
  }
  async function getJson(url, jobSignal, beforeSend) {
    let authRetried = false;
    const send = async () => {
      const requestHeaders = await authorization.headers();
      await paceRequest(jobSignal);
      await beforeSend?.();
      let response = await fetcher(url, {
        headers: requestHeaders,
        redirect: 'error',
        signal: AbortSignal.any([abort.signal, jobSignal, AbortSignal.timeout(20000)]),
      });
      if (response.status === 401 && authorization.renewable && !authRetried) {
        authRetried = true;
        await response.body?.cancel();
        authorization.invalidate(requestHeaders.authorization);
        const refreshedHeaders = await authorization.headers();
        await paceRequest(jobSignal);
        await beforeSend?.();
        response = await fetcher(url, {
          headers: refreshedHeaders,
          redirect: 'error',
          signal: AbortSignal.any([abort.signal, jobSignal, AbortSignal.timeout(20000)]),
        });
        if (response.status === 401) authorization.rejected(refreshedHeaders.authorization);
      }
      return response;
    };
    for (let attempt = 0; attempt < 3; attempt++) {
      let response;
      try {
        response = await send();
        if (response.ok) {
          const contentLength = Number(response.headers.get('content-length') || 0);
          if (contentLength > 20 * 1024 * 1024) throw new Error('MES response exceeds 20 MB');
          const chunks = [];
          let size = 0;
          for await (const chunk of response.body) {
            size += chunk.length;
            if (size > 20 * 1024 * 1024) throw new Error('MES response exceeds 20 MB');
            chunks.push(chunk);
          }
          return JSON.parse(Buffer.concat(chunks).toString('utf8'));
        }
        if (response.status === 429) {
          const retry = response.headers.get('retry-after');
          const delay =
            retry && /^\d+$/.test(retry)
              ? Number(retry) * 1000
              : Math.max(0, Date.parse(retry) - Date.now());
          rateLimitedUntil =
            Date.now() +
            Math.min(3600000, Math.max(60000, Number.isFinite(delay) ? delay : 60000));
          throw limited();
        }
        if (response.status < 500 && response.status !== 429)
          throw Object.assign(new Error(`MES HTTP ${response.status}`), { permanent: true });
      } catch (error) {
        if (error instanceof MesAuthError) throw error;
        if (error.permanent || stopping || jobSignal.aborted || attempt === 2)
          throw error.permanent ? error : new Error('MES request failed or timed out');
      } finally {
        if (response && !response.ok) await response.body?.cancel();
      }
      if (attempt === 2) throw new Error(`MES HTTP ${response?.status || 'failure'}`);
      await sleep(250 * 2 ** attempt);
    }
  }
  /** Snapshot plan context for one station, captured once per published config. */
  function planContext(config, line, group, previous, date) {
    const rows = config.rows.filter(
      (row) =>
        row.active && !row.deleted && row.line === line.name && row.station === group.name,
    );
    const captured = previous?.normalized?.context;
    const archived = isArchivedProductionDate(
      config,
      line.name,
      date.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3'),
      now().getTime(),
    );
    // Active plans follow published changes; completed days retain their
    // captured plan even when a later collection repairs missing output.
    return captured && (archived || captured.configVersion === config.version)
      ? captured
      : {
          configVersion: config.version,
          historicalPlanUnknown: archived,
          lineId: line.id,
          line: line.name,
          station: group.name,
          schedule: scheduleFor(config, line.name, 'all'),
          ...(Object.hasOwn(config.lineTargetOverrides || {}, line.name)
            ? { lineDailyTarget: config.lineTargetOverrides[line.name] }
            : {}),
          productionUnits: (config.productionUnits || [])
            .filter((unit) => unit.line === line.name)
            .map((unit) => ({
              ...unit,
              dailyTarget: modelDailyTarget(config, line.name, unit.model),
            })),
          rows,
          anchor: scheduleFor(config, line.name, 'all')[0]?.start || '00:00',
          defaults: Object.fromEntries(
            ['day', 'night'].map((shift) => {
              const values = buildProductionDefaults(config, shift);
              return [
                shift,
                Object.fromEntries(
                  rows.map((row) => [row.id, values[row.id]]).filter(([, value]) => value),
                ),
              ];
            }),
          ),
        };
  }
  async function stillCollected(job) {
    const site = (
      await pool.query(
        'SELECT c.value FROM site_settings c JOIN sites s ON s.id=c.site_id WHERE c.site_id=$1 AND s.is_active=1',
        [job.site_id],
      )
    ).rows[0];
    if (
      !site ||
      !tasks(JSON.parse(site.value)).some(
        (task) =>
          task.identity === job.identity &&
          sourceHash(task.request) === sourceHash(job.request),
      )
    )
      throw Object.assign(new Error('Station collection disabled'), {
        permanent: true,
        disabled: true,
      });
  }
  /** Merge one hour of one line into each station's daily snapshot. Returns
   * false when the job lost its lease or the line is no longer collected. */
  async function writeWindow(job, window, groups, { rebuildCatalog }) {
    return transaction(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1),1)', [options.schema]);
      const current = (
        await client.query(
          `SELECT j.*,c.value FROM mes_sync_jobs j JOIN site_settings c ON c.site_id=j.site_id
          JOIN sites s ON s.id=j.site_id WHERE j.site_id=$1 AND j.kind=$2 AND j.identity=$3 AND j.lease_token=$4 AND j.active=true AND s.is_active=1 FOR UPDATE OF j`,
          [job.site_id, job.kind, job.identity, job.lease_token],
        )
      ).rows[0];
      if (!current || sourceHash(current.request) !== sourceHash(job.request)) return false;
      const config = JSON.parse(current.value);
      const mes = normalizeMesConfig(config.mes, config);
      if (
        !mes.enabled ||
        !tasks(config).some(
          (task) =>
            task.identity === job.identity &&
            sourceHash(task.request) === sourceHash(job.request),
        )
      ) {
        await client.query(
          `UPDATE mes_sync_jobs SET active=false,refresh_pending=false,lease_token=NULL,lease_until=NULL WHERE site_id=$1 AND kind=$2 AND identity=$3`,
          [job.site_id, job.kind, job.identity],
        );
        return false;
      }
      const line = mes.lines.find((item) => item.id === job.request.lineId);
      const before = JSON.stringify([line.groups, line.outputGroupIds]);
      discoverLineGroups(mes, line.id, [...groups.keys()]);
      const discovered = JSON.stringify([line.groups, line.outputGroupIds]) !== before;
      const previousRows = new Map(
        (
          await client.query(
            `SELECT * FROM mes_snapshots WHERE site_id=$1 AND kind='station' AND query_date=$2 AND identity=ANY($3::text[])`,
            [job.site_id, window.date, line.groups.map((group) => group.id)],
          )
        ).rows.map((row) => [row.identity, row]),
      );
      const fetchedAt = now().toISOString();
      const windowStart = new Date(window.start).toISOString();
      for (const group of line.groups) {
        const fresh = groups.get(group.mesName) || [];
        const previous = previousRows.get(group.id);
        if (!fresh.length && !previous) continue;
        const request = { ...job.request, groupId: group.id, groupName: group.mesName };
        const sameRoute =
          previous &&
          ['factory', 'lineId', 'lineName', 'groupName', 'mappingVersion'].every(
            (key) => previous.payload.request?.[key] === request[key],
          );
        // The day so far: earlier hours as stored, this hour exactly as re-read.
        const dayRows = [
          ...(sameRoute
            ? (previous.payload.effectivePages || previous.payload.pages)
                .flat()
                .filter((row) => row.SECTION !== window.section)
            : []),
          ...fresh,
        ];
        const parsed = stationEvents([dayRows], mapping.station, window.date, request);
        const merged = mergeStationData(previous, [dayRows], parsed, request, fetchedAt, {
          observationWindowMs: mes.intervals.station * 2000 + 20000,
          interrupted: job.previous_status === 'error',
          replace: true,
          fresh: (item) => item.start === windowStart,
        });
        const normalized = {
          ...merged.normalized,
          context: planContext(config, line, group, previous, window.date),
        };
        await client.query(
          `INSERT INTO mes_snapshots(site_id,kind,identity,query_date,payload,normalized,source_hash) VALUES($1,'station',$2,$3,$4,$5,$6)
          ON CONFLICT(site_id,kind,identity,query_date) DO UPDATE SET payload=excluded.payload,normalized=excluded.normalized,source_hash=excluded.source_hash,synced_at=now()`,
          [
            job.site_id,
            group.id,
            window.date,
            JSON.stringify({
              request,
              pages: [dayRows],
              effectivePages: merged.effectivePages,
            }),
            JSON.stringify(normalized),
            sourceHash(merged.effectivePages),
          ],
        );
      }
      await client.query(
        // The worker clock decides when an hour is settled (see lineWindows).
        `INSERT INTO mes_sync_attempts(site_id,kind,identity,query_date,request,status,attempted_at)
        VALUES($1,$2,$3,$4,$5,'success',$6)`,
        [job.site_id, job.kind, job.identity, window.key, JSON.stringify(job.request), now()],
      );
      config.mes = mes;
      if (mes.managedCatalogs && (discovered || rebuildCatalog)) {
        const rebuilt = deriveMesCatalog(
          config,
          (await client.query(catalogSourcesSql, [job.site_id])).rows,
        );
        for (const row of rebuilt.rows.filter(
          (row) => typeof row.id === 'string' && row.id.startsWith('new-'),
        ))
          row.id = (
            await client.query('INSERT INTO site_rows(site_id) VALUES($1) RETURNING row_id', [
              job.site_id,
            ])
          ).rows[0].row_id;
        if (sourceHash(rebuilt) !== sourceHash(JSON.parse(current.value))) {
          rebuilt.version++;
          await client.query('UPDATE site_settings SET value=$2 WHERE site_id=$1', [
            job.site_id,
            JSON.stringify(rebuilt),
          ]);
        }
      } else if (discovered) {
        config.stations = apiStations(config);
        config.version++;
        await client.query('UPDATE site_settings SET value=$2 WHERE site_id=$1', [
          job.site_id,
          JSON.stringify(config),
        ]);
      }
      return true;
    });
  }
  async function completedWindows(job) {
    const rows = (
      await pool.query(
        `SELECT query_date,max(attempted_at) AS at FROM mes_sync_attempts
        WHERE site_id=$1 AND kind='station' AND identity=$2 AND status='success'
          AND attempted_at>$3::timestamptz-interval '8 days' GROUP BY query_date`,
        [job.site_id, job.identity, now()],
      )
    ).rows;
    return new Map(rows.map((row) => [row.query_date, Date.parse(row.at)]));
  }
  async function execute(job) {
    const lock = await pool.connect();
    const lockKeys = [`${options.schema}:mes:${job.site_id}`, `${job.kind}:${job.identity}`];
    const jobAbort = new AbortController();
    let payload,
      acquired = false,
      heartbeat,
      renewal = Promise.resolve();
    try {
      acquired = (
        await lock.query(
          'SELECT pg_try_advisory_lock(hashtext($1),hashtext($2)) AS acquired',
          lockKeys,
        )
      ).rows[0].acquired;
      if (!acquired) {
        await lock.query(
          `UPDATE mes_sync_jobs SET status='pending',lease_token=NULL,lease_until=NULL,
          next_due_at=now()+interval '1 minute' WHERE site_id=$1 AND kind=$2 AND identity=$3 AND lease_token=$4`,
          [job.site_id, job.kind, job.identity, job.lease_token],
        );
        return;
      }
      heartbeat = setInterval(() => {
        renewal = renewal
          .then(async () => {
            const updated = await lock.query(
              `UPDATE mes_sync_jobs SET lease_until=now()+interval '5 minutes'
            WHERE site_id=$1 AND kind=$2 AND identity=$3 AND lease_token=$4 AND active=true`,
              [job.site_id, job.kind, job.identity, job.lease_token],
            );
            if (!updated.rowCount) jobAbort.abort();
          })
          .catch(() => jobAbort.abort());
      }, 30000);
      heartbeat.unref();
      const windows = lineWindows(now().getTime(), {
        backfillToday,
        completed: await completedWindows(job),
        refreshDates: job.refresh_pending
          ? job.refresh_dates?.length
            ? job.refresh_dates
            : [job.refresh_date].filter(Boolean)
          : [],
      });
      for (const [index, window] of windows.entries()) {
        job.queryDate = window.key;
        payload = await getJson(requestUrl(base, job.request, window), jobAbort.signal, () =>
          stillCollected(job),
        );
        const groups = groupRecordRows(payload, window, job.request);
        const kept = await writeWindow(job, window, groups, {
          rebuildCatalog: index === windows.length - 1,
        });
        if (!kept) return;
      }
      await pool.query(
        `UPDATE mes_sync_jobs SET last_success_at=now(),next_due_at=now()+($5::int*interval '1 second'),status='success',
        last_query_date=$6,error=NULL,lease_token=NULL,lease_until=NULL,
        refresh_pending=CASE WHEN refresh_id IS NOT DISTINCT FROM $7::text THEN false ELSE refresh_pending END
        WHERE site_id=$1 AND kind=$2 AND identity=$3 AND lease_token=$4`,
        [
          job.site_id,
          job.kind,
          job.identity,
          job.lease_token,
          (await reconcileInterval(job.site_id)) ?? mesDefaults.intervals.station,
          windows.at(-1)?.key || job.previous_query_date || '',
          job.refresh_id,
        ],
      );
    } catch (error) {
      // A shutdown interrupts the run: release the line without reporting an API
      // failure. The cadence set when the job was claimed still applies.
      if (stopping && !error.retryAt) {
        await pool.query(
          `UPDATE mes_sync_jobs SET status='pending',lease_token=NULL,lease_until=NULL
          WHERE site_id=$1 AND kind=$2 AND identity=$3 AND lease_token=$4`,
          [job.site_id, job.kind, job.identity, job.lease_token],
        );
        return;
      }
      if (error.disabled) {
        await pool.query(
          'UPDATE mes_sync_jobs SET active=false,refresh_pending=false,lease_token=NULL,lease_until=NULL WHERE site_id=$1 AND kind=$2 AND identity=$3 AND lease_token=$4',
          [job.site_id, job.kind, job.identity, job.lease_token],
        );
        return;
      }
      if (error.deferred) {
        await pool.query(
          `UPDATE mes_sync_jobs SET status=$5,error=$6,last_attempt_at=$7,last_query_date=$8,
          next_due_at=GREATEST($9::timestamptz,$10::timestamptz),lease_token=NULL,lease_until=NULL
          WHERE site_id=$1 AND kind=$2 AND identity=$3 AND lease_token=$4`,
          [
            job.site_id,
            job.kind,
            job.identity,
            job.lease_token,
            job.previous_status === 'running' ? 'pending' : job.previous_status,
            job.previous_error,
            job.previous_attempt_at,
            job.previous_query_date,
            job.scheduled_at,
            new Date(error.retryAt).toISOString(),
          ],
        );
        return;
      }
      const reason = /^MES HTTP \d+$/.test(error.message)
        ? error.message
        : error instanceof MesAuthError
          ? error.message
          : /^(Configured|Invalid|Conflicting|Station|Missing)/.test(error.message)
            ? error.message
            : 'MES request or data validation failed';
      await pool.query(
        `UPDATE mes_sync_jobs SET status='error',error=$5,lease_token=NULL,lease_until=NULL,
        next_due_at=COALESCE($6::timestamptz,next_due_at),
        refresh_pending=CASE WHEN refresh_id IS NOT DISTINCT FROM $7::text AND $5<>'MES HTTP 429' AND NOT $8::boolean THEN false ELSE refresh_pending END,
        refresh_failed=CASE WHEN refresh_id IS NOT DISTINCT FROM $7::text AND $5<>'MES HTTP 429' AND NOT $8::boolean THEN true ELSE refresh_failed END
        WHERE site_id=$1 AND kind=$2 AND identity=$3 AND lease_token=$4`,
        [
          job.site_id,
          job.kind,
          job.identity,
          job.lease_token,
          reason,
          error.retryAt ? new Date(error.retryAt).toISOString() : null,
          job.refresh_id,
          stopping,
        ],
      );
      await pool.query(
        `INSERT INTO mes_sync_attempts(site_id,kind,identity,query_date,request,status,error,payload)
        VALUES($1,$2,$3,$4,$5,'error',$6,$7)`,
        [
          job.site_id,
          job.kind,
          job.identity,
          job.queryDate || '',
          JSON.stringify(job.request),
          reason,
          payload ? JSON.stringify({ pages: [payload] }) : null,
        ],
      );
    } finally {
      clearInterval(heartbeat);
      await renewal;
      try {
        if (acquired)
          await lock.query('SELECT pg_advisory_unlock(hashtext($1),hashtext($2))', lockKeys);
      } finally {
        lock.release();
      }
    }
  }
  async function reconcileInterval(siteId) {
    const site = (
      await pool.query('SELECT value FROM site_settings WHERE site_id=$1', [siteId])
    ).rows[0];
    if (!site) return null;
    const config = JSON.parse(site.value);
    return normalizeMesConfig(config.mes, config).intervals.station;
  }
  async function cycle() {
    await pool.query(`UPDATE mes_sync_jobs SET status='pending',lease_token=NULL,lease_until=NULL,
      next_due_at=LEAST(next_due_at,now()) WHERE active=true AND status='running'
      AND (lease_until IS NULL OR lease_until<now())`);
    // Persisted gateway cooldown applies after service restart too. A refresh
    // must not bypass Retry-After or mark every untouched task as a failed call.
    const cooldown = (
      await pool.query(`SELECT max(next_due_at) AS until FROM mes_sync_jobs
      WHERE kind='station' AND active=true AND status='error' AND error='MES HTTP 429' AND next_due_at>now()`)
    ).rows[0].until;
    rateLimitedUntil = Math.max(rateLimitedUntil, cooldown ? Date.parse(cooldown) : 0);
    if (Date.now() < rateLimitedUntil) return;
    const sites = (await pool.query('SELECT site_id FROM site_settings')).rows;
    const started = Date.now();
    let worked;
    do {
      worked = false;
      for (const { site_id: siteId } of sites) {
        if (stopping || Date.now() < rateLimitedUntil || Date.now() - started >= 60000) return;
        const mes = await reconcile(siteId);
        if (stopping) return;
        if (!mes.enabled) continue;
        const jobs = await claim(siteId, mes.intervals);
        if (jobs.length) {
          worked = true;
          for (const job of jobs) await execute(job);
        }
      }
    } while (worked);
  }
  function tick() {
    if (running || stopping) return running;
    running = cycle()
      .catch((error) => console.error('MES scheduler:', error.code || 'cycle failed'))
      .finally(() => {
        running = null;
      });
    return running;
  }
  return {
    tick,
    start() {
      timer = setInterval(tick, 1000);
      timer.unref();
      void tick();
    },
    stop() {
      if (shutdown) return shutdown;
      stopping = true;
      clearInterval(timer);
      abort.abort();
      shutdown = (async () => {
        await running;
        await pool.end();
      })();
      return shutdown;
    },
  };
}
