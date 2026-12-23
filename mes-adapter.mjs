import { createHash } from 'node:crypto';

// Stored rows: GROUPRECORD rows plus the Thai calendar date (WORK_DATE) and the
// hour window (SECTION) they were requested for. Every snapshot keeps this shape.
export const detHpMapping = Object.freeze({
  station: {
    confirmed: true,
    mode: 'section-quantity',
    recordsPath: '$',
    datePath: 'WORK_DATE',
    sectionPath: 'SECTION',
    timestampPath: 'LASTDATE',
    timestampTimeZone: 'Asia/Bangkok',
    quantityPath: 'PASS_QTY',
    failPath: 'FAIL_QTY',
    repassPath: 'REPASS_QTY',
    refailPath: 'REFAIL_QTY',
    moPath: 'MO_NUMBER',
    modelPath: 'MODEL_NAME',
    linePath: 'LINE_NAME',
    groupPath: 'GROUP_NAME',
    pagination: false,
  },
});

export function bangkokDate(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
    .format(now)
    .replaceAll('-', '');
}

export function field(value, path) {
  if (path === '$') return value;
  if (typeof path !== 'string' || !path) return undefined;
  return path
    .split('.')
    .reduce(
      (current, key) =>
        current != null && Object.hasOwn(current, key) ? current[key] : undefined,
      value,
    );
}

/** A shorter response is not a deletion instruction. Keep confirmed facts by
 * business key, together with when each fact was actually observed. */
export function mergeStationData(
  previous,
  pages,
  normalized,
  request,
  fetchedAt,
  {
    observationWindowMs = 620000,
    interrupted = false,
    replace = false,
    fresh = () => true,
  } = {},
) {
  if (normalized?.mode !== 'section-quantity') return { pages, normalized };
  const sameRoute =
    previous?.normalized?.mode === normalized.mode &&
    ['factory', 'lineId', 'lineName', 'groupName', 'mappingVersion'].every(
      (key) => previous.payload.request[key] === request[key],
    );
  const records = new Map();
  const rawKey = (row) =>
    JSON.stringify([
      row.WORK_DATE,
      row.LINE_NAME,
      row.GROUP_NAME,
      row.MO_NUMBER,
      row.MODEL_NAME,
      row.SECTION,
    ]);
  // `replace`: the given rows are the complete day (one re-read hour already
  // merged in), so facts missing from them are dropped; earlier sections only
  // supply comparison history.
  const sections = new Map(),
    priorSections = new Map();
  if (sameRoute) {
    if (!replace)
      for (const row of (previous.payload.effectivePages || previous.payload.pages).flat())
        records.set(rawKey(row), row);
    for (const item of previous.normalized.sections) {
      const value = { ...item, fetchedAt: item.fetchedAt || previous.synced_at };
      priorSections.set(item.id, value);
      if (!replace) sections.set(item.id, value);
    }
  }
  // LASTDATE describes a source fact, not when two polls confirmed a change.
  // Persist the comparison clock separately so restarts cannot backdate idle
  // time to an old source timestamp or to the beginning of a shift.
  const observedAt = Date.parse(fetchedAt);
  const observations = new Map(
    (sameRoute ? previous.normalized.observations || [] : []).map((state) => [
      state.model,
      state,
    ]),
  );
  for (const model of new Set(normalized.sections.map((item) => item.model))) {
    const prior = observations.get(model);
    const continuous = prior && !interrupted && observedAt <= Date.parse(prior.expiresAt);
    const increased =
      continuous &&
      normalized.sections.some(
        (item) =>
          item.model === model &&
          item.quantity > (priorSections.get(item.id)?.quantity ?? 0) &&
          (priorSections.has(item.id) || Date.parse(item.end) > Date.parse(prior.observedAt)) &&
          Date.parse(item.start) <= observedAt,
      );
    observations.set(model, {
      model,
      queryDate: bangkokDate(
        new Date(normalized.sections.find((item) => item.model === model).start),
      ),
      observationStartedAt: continuous ? prior.observationStartedAt : fetchedAt,
      lastIncreaseAt: increased ? fetchedAt : continuous ? prior.lastIncreaseAt : null,
      comparedAt: continuous ? fetchedAt : null,
      observedAt: fetchedAt,
      expiresAt: new Date(observedAt + observationWindowMs).toISOString(),
    });
  }
  for (const row of pages.flat()) records.set(rawKey(row), row);
  for (const item of normalized.sections) {
    const prior = priorSections.get(item.id);
    // Hours that were not re-read keep when they were actually observed.
    if (prior && !fresh(item)) {
      sections.set(item.id, prior);
      continue;
    }
    const previousIncrease =
      prior?.lastIncreaseAt || (prior?.quantity > 0 ? prior.timestamp : null);
    const increased = item.quantity > (prior?.quantity ?? 0);
    const lastIncreaseAt =
      increased && (!previousIncrease || item.timestamp > previousIncrease)
        ? item.timestamp
        : previousIncrease;
    sections.set(item.id, { ...item, fetchedAt, lastIncreaseAt });
  }
  return {
    pages,
    effectivePages: [[...records.values()]],
    normalized: {
      ...normalized,
      observations: [...observations.values()],
      sections: [...sections.values()].sort(
        (a, b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id),
      ),
    },
  };
}

/** Select the persisted poll comparison for a model, independently of LASTDATE.
 * A historical repair cannot supersede the current calendar day's observation. */
export function stationObservationActivity(sources, model, now) {
  const day = bangkokDate(new Date(now));
  const states = sources
    .flatMap((source) => source.normalized.observations || [])
    .filter(
      (state) =>
        state.queryDate === day && state.model === model && Date.parse(state.observedAt) <= now,
    )
    .sort((a, b) => Date.parse(b.observedAt) - Date.parse(a.observedAt));
  return {
    observationRequired: sources.some(
      (source) => source.normalized.mode === 'section-quantity',
    ),
    ...(states[0] || {}),
  };
}

export function stationFactKey(source, id) {
  const request = source.payload?.request || source.request;
  return JSON.stringify([
    request?.factory,
    request?.lineId,
    request?.lineName,
    request?.groupName,
    source.query_date,
    id,
  ]);
}

/** Internal station IDs may change while the actual MES route stays identical.
 * Choose facts by that explicit route and observation time, preserving old
 * snapshots and genuine same-time conflicts for diagnostic review. */
export function stationFactOwners(sources) {
  const owners = new Map();
  for (const source of sources)
    for (const section of source.normalized?.sections || source.normalized?.events || []) {
      const key = stationFactKey(source, section.id);
      const at = new Date(section.fetchedAt || source.synced_at).getTime() || 0;
      const previous = owners.get(key);
      if (!previous || at > previous.at)
        owners.set(key, { source, section, at, ambiguous: false });
      else if (at === previous.at && previous.source !== source) {
        const comparable = (item) =>
          JSON.stringify({ ...item, fetchedAt: null, lastIncreaseAt: null });
        if (comparable(previous.section) !== comparable(section)) previous.ambiguous = true;
      }
    }
  return owners;
}

/** Half-hour sections are aggregates. Never assign the entire quantity to
 * LASTDATE or split it proportionally across a dashboard slot boundary. */
function stationSections(pages, mapping, queryDate, request) {
  if (
    !mapping.sectionPath ||
    !mapping.datePath ||
    !mapping.quantityPath ||
    !mapping.timestampPath ||
    !mapping.moPath ||
    !mapping.modelPath ||
    !mapping.linePath ||
    !mapping.groupPath ||
    mapping.timestampTimeZone !== 'Asia/Bangkok'
  )
    return null;
  const sections = new Map();
  const day = queryDate.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
  const dayStart = Date.parse(day + 'T00:00:00+07:00');
  const clockMinute = (clock) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));
  for (const page of pages) {
    const rows = field(page, mapping.recordsPath);
    if (!Array.isArray(rows))
      throw new Error('Configured station records path is not an array');
    for (const row of rows) {
      if (field(row, mapping.datePath) !== queryDate)
        throw new Error('Station record is outside the requested Thai date');
      const section = field(row, mapping.sectionPath);
      if (
        typeof section !== 'string' ||
        !/^([01]\d|2[0-3]):[0-5]\d-(([01]\d|2[0-3]):[0-5]\d|24:00)$/.test(section)
      )
        throw new Error('Invalid station section');
      const [from, to] = section.split('-');
      const startMinute = clockMinute(from),
        endMinute = clockMinute(to);
      const until = endMinute === 0 ? 1440 : endMinute;
      if (until - startMinute !== 60) throw new Error('Invalid station hour section');
      const line = field(row, mapping.linePath),
        group = field(row, mapping.groupPath);
      const mo = field(row, mapping.moPath),
        model = field(row, mapping.modelPath);
      if (
        [line, group, mo, model].some((value) => typeof value !== 'string' || !value.trim()) ||
        (request && (line !== request.lineName || group !== request.groupName))
      )
        throw new Error('Invalid station line, group, MO or model');
      const quantity = field(row, mapping.quantityPath);
      const quantities = { quantity };
      for (const key of ['fail', 'repass', 'refail'])
        quantities[key + 'Quantity'] = mapping[key + 'Path']
          ? field(row, mapping[key + 'Path'])
          : 0;
      if (
        Object.values(quantities).some(
          (value) => !Number.isSafeInteger(value) || value < 0 || value > 99999999,
        )
      )
        throw new Error('Invalid station section quantity');
      const stamp = field(row, mapping.timestampPath);
      if (typeof stamp !== 'string' || !/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}$/.test(stamp))
        throw new Error('Invalid station section last timestamp');
      const start = dayStart + startMinute * 60000,
        end = dayStart + until * 60000;
      // LASTDATE is the record's latest update and may fall after the hour it was
      // reported for (a 10:00 row can say 11:29); keep it within that hour.
      const reported = Date.parse(stamp.replace(' ', 'T') + '+07:00');
      if (!Number.isFinite(reported)) throw new Error('Invalid station section last timestamp');
      const timestamp = Math.min(end, Math.max(start, reported));
      const id = JSON.stringify([queryDate, line, group, mo, model, section]);
      const value = {
        id,
        start: new Date(start).toISOString(),
        end: new Date(end).toISOString(),
        timestamp: new Date(timestamp).toISOString(),
        ...quantities,
        mo,
        model,
      };
      if (sections.has(id) && JSON.stringify(sections.get(id)) !== JSON.stringify(value))
        throw new Error('Conflicting duplicate station section');
      sections.set(id, value);
    }
  }
  return {
    mode: 'section-quantity',
    sections: [...sections.values()],
    modelAliases: mapping.modelAliases || {},
  };
}

/** Sections from stored GROUPRECORD rows; null when the mapping is incomplete. */
export function stationEvents(pages, mapping, queryDate, request) {
  if (mapping?.confirmed !== true || mapping.mode !== 'section-quantity') return null;
  return stationSections(pages, mapping, queryDate, request);
}

const pad = (value) => String(value).padStart(2, '0');
const thaiClock = (ms) => {
  const shifted = new Date(ms + 7 * 3600000);
  return {
    date: `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`,
    hour: shifted.getUTCHours(),
  };
};
/** The Thai-time hour containing `ms`, e.g. 08:20 → 08:00–09:00. */
export function hourWindow(ms) {
  const start = Math.floor((ms + 7 * 3600000) / 3600000) * 3600000 - 7 * 3600000;
  const from = thaiClock(start),
    to = thaiClock(start + 3600000);
  return {
    start,
    end: start + 3600000,
    date: from.date.replaceAll('-', ''),
    key: `${from.date.replaceAll('-', '')} ${pad(from.hour)}:00`,
    section: `${pad(from.hour)}:00-${from.hour === 23 ? '24' : pad(from.hour + 1)}:00`,
    startText: `${from.date} ${pad(from.hour)}:00`,
    endText: `${to.date} ${pad(to.hour)}:00`,
  };
}
/** Every hour window of one Thai calendar date (YYYYMMDD). */
export function dayWindows(date) {
  const start = Date.parse(
    date.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3') + 'T00:00:00+07:00',
  );
  return Array.from({ length: 24 }, (_, hour) => hourWindow(start + hour * 3600000));
}

/** GROUPRECORD: one line, every station (GROUP_NAME), one hour window. */
export function requestUrl(base, request, window) {
  const part = encodeURIComponent;
  return new URL(
    `${base}/${part(request.factory)}/GROUPRECORD/LINE_NAME/${part(request.lineName)}` +
      `/START_TIME/${part(window.startText)}/END_TIME/${part(window.endText)}`,
  );
}

/** Split one GROUPRECORD response into stored rows per GROUP_NAME. */
export function groupRecordRows(payload, window, request) {
  // An hour without production answers {"RESULT":"FAIL","MESSAGE":null}.
  if (payload?.RESULT === 'FAIL' && payload.MESSAGE === null) return new Map();
  if (payload?.RESULT !== undefined && payload.RESULT !== 'OK')
    throw new Error('Invalid station result');
  const rows = payload?.MESSAGE;
  if (!Array.isArray(rows)) throw new Error('Configured station records path is not an array');
  const groups = new Map();
  for (const row of rows) {
    if (!row || typeof row !== 'object' || row.LINE_NAME !== request.lineName)
      throw new Error('Invalid station line, group, MO or model');
    const group = row.GROUP_NAME;
    if (typeof group !== 'string' || !group.trim())
      throw new Error('Invalid station line, group, MO or model');
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push({ ...row, WORK_DATE: window.date, SECTION: window.section });
  }
  return groups;
}

const canonical = (value) =>
  Array.isArray(value)
    ? value.map(canonical)
    : value && typeof value === 'object'
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, canonical(value[key])]),
        )
      : value;
export const sourceHash = (value) =>
  createHash('sha256')
    .update(JSON.stringify(canonical(value)))
    .digest('hex');
