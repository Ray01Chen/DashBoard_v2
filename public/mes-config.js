export const mesDefaults = Object.freeze({
  enabled: false,
  factory: 'DET_HP',
  intervalUnit: 'seconds',
  intervals: { station: 300 },
});
const newId = () =>
  globalThis.crypto?.randomUUID?.() ||
  `mes-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

// Existing catalogs used compact names (CD303). When the user corrects the
// list to the MES spelling (CD3-03), carry that spelling into the query too.
// An explicitly different upstream name remains independent of display text.
export function mesLineQueryName(name, previous) {
  const spelling = /^CDS?-?\d-?\d{2}$/i;
  const compact = (value) => value.replaceAll('-', '').toUpperCase();
  return previous &&
    !previous.includes('-') &&
    spelling.test(name) &&
    spelling.test(previous) &&
    compact(name) === compact(previous)
    ? name
    : (previous ?? name);
}

const keywordList = (value) =>
  Array.isArray(value)
    ? [...new Set(value.filter((item) => typeof item === 'string' && item.trim()))]
    : [];

export function normalizeMesConfig(input, config) {
  const value = input || {};
  return {
    enabled: value.enabled ?? false,
    hourly: value.hourly ?? false,
    managedCatalogs: value.managedCatalogs ?? false,
    factory: value.factory ?? mesDefaults.factory,
    intervalUnit: value.intervalUnit ?? mesDefaults.intervalUnit,
    intervals: { station: value.intervals?.station ?? mesDefaults.intervals.station },
    sourceKeywords: {
      output: keywordList(value.sourceKeywords?.output),
      detail: keywordList(value.sourceKeywords?.detail),
    },
    ...(value.keywordsApplied ? { keywordsApplied: { ...value.keywordsApplied } } : {}),
    lines: (config.lines || []).map((name) => {
      const rows = (config.rows || []).filter((row) => row.line === name && !row.deleted);
      const previous = (value.lines || []).find((line) => line.name === name) || {};
      // A line without stations starts from its saved rows; the first GROUPRECORD
      // read then keeps only the GROUP_NAME stations the API reports.
      const stations = previous.groups?.length
        ? previous.groups.map((group) => group.name)
        : [...new Set(rows.map((row) => row.station).filter(Boolean))];
      return {
        id: previous.id || newId(),
        name,
        mesName: mesLineQueryName(name, previous.mesName),
        enabled: previous.enabled ?? true,
        ...(value.enabled || previous.stationCollectionMode === 'output'
          ? { stationCollectionMode: 'output' }
          : {}),
        ...(previous.groupsConfigured ? { groupsConfigured: true } : {}),
        // Output sources are a list; a legacy single choice becomes one item.
        ...(Array.isArray(previous.outputGroupIds)
          ? { outputGroupIds: previous.outputGroupIds.filter((id) => typeof id === 'string') }
          : Object.hasOwn(previous, 'outputGroupId')
            ? { outputGroupIds: previous.outputGroupId ? [previous.outputGroupId] : [] }
            : {}),
        ...(keywordList(previous.outputPreset).length
          ? { outputPreset: keywordList(previous.outputPreset) }
          : {}),
        ...(Array.isArray(previous.detailGroupIds)
          ? { detailGroupIds: previous.detailGroupIds.filter((id) => typeof id === 'string') }
          : {}),
        ...(keywordList(previous.detailPreset).length
          ? { detailPreset: keywordList(previous.detailPreset) }
          : {}),
        groups: stations.map((station) => {
          const group = (previous.groups || []).find((item) => item.name === station) || {};
          return {
            id: group.id || newId(),
            name: station,
            active:
              previous.groupsConfigured || value.managedCatalogs || group.discovered
                ? group.active !== false
                : rows.some((row) => row.station === station && row.active),
            ...(group.discovered ? { discovered: true } : {}),
            mesName: group.mesName ?? station,
            enabled: group.enabled ?? true,
            ...(Object.hasOwn(group, 'hasOutput') ? { hasOutput: group.hasOutput } : {}),
          };
        }),
      };
    }),
  };
}

export const maxSourceKeywords = 50;

export function validMesConfig(value) {
  const text = (item) =>
    typeof item === 'string' && item.trim().length > 0 && item.length <= 120;
  const keywords = (list) =>
    list === undefined ||
    (Array.isArray(list) &&
      list.length <= maxSourceKeywords &&
      list.every((item) => typeof item === 'string' && item.trim() && item.length <= 60) &&
      new Set(list.map((item) => foldKeyword(item))).size === list.length);
  const idList = (list) =>
    list === undefined ||
    (Array.isArray(list) &&
      list.every((id) => typeof id === 'string') &&
      new Set(list).size === list.length);
  const ids = new Set();
  const identity = (id) => {
    if (typeof id !== 'string' || !/^[a-z0-9-]{1,80}$/i.test(id) || ids.has(id)) return false;
    ids.add(id);
    return true;
  };
  return (
    typeof value?.enabled === 'boolean' &&
    (value.hourly === undefined || typeof value.hourly === 'boolean') &&
    (value.managedCatalogs === undefined || typeof value.managedCatalogs === 'boolean') &&
    text(value.factory) &&
    value.intervalUnit === 'seconds' &&
    keywords(value.sourceKeywords?.output) &&
    keywords(value.sourceKeywords?.detail) &&
    ['station'].every(
      (kind) =>
        Number.isInteger(value.intervals?.[kind]) &&
        value.intervals[kind] >= 1 &&
        value.intervals[kind] <= 86400,
    ) &&
    Array.isArray(value.lines) &&
    value.lines.every(
      (line) =>
        identity(line.id) &&
        text(line.name) &&
        text(line.mesName) &&
        typeof line.enabled === 'boolean' &&
        (line.stationCollectionMode === undefined || line.stationCollectionMode === 'output') &&
        (line.groupsConfigured === undefined || typeof line.groupsConfigured === 'boolean') &&
        idList(line.outputGroupIds) &&
        idList(line.detailGroupIds) &&
        keywords(line.outputPreset) &&
        keywords(line.detailPreset) &&
        Array.isArray(line.groups) &&
        line.groups.every(
          (group) =>
            identity(group.id) &&
            text(group.name) &&
            text(group.mesName) &&
            typeof group.enabled === 'boolean',
        ),
    )
  );
}

/** Keyword matching ignores case, width and separators ("pack" finds "PACKING CDBU"). */
export const foldKeyword = (value) =>
  String(value)
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/[\s\-_./]+/g, '');

/** Groups of a line whose GROUP_NAME contains any keyword, with the keywords that matched. */
export function keywordGroups(groups, keywords) {
  const folded = keywords.map((keyword) => [keyword, foldKeyword(keyword)]);
  const matched = [];
  const used = new Set();
  for (const group of groups) {
    const name = foldKeyword(group.mesName || group.name);
    const hits = folded.filter(([, needle]) => needle && name.includes(needle));
    if (!hits.length) continue;
    matched.push(group);
    for (const [keyword] of hits) used.add(keyword);
  }
  return { groups: matched, keywords: keywords.filter((keyword) => used.has(keyword)) };
}

const thaiDayStartMs = (7 - 8) * 3600000;
/** Production day (Thai time, starting 08:00) of an instant, as YYYY-MM-DD. */
export const productionDay = (at) =>
  new Date(at.getTime() + thaiDayStartMs).toISOString().slice(0, 10);
// The keywords and the stations they are matched against: a line discovered
// after 08:00 gets its defaults without waiting for the next day.
const keywordSignature = (mes) =>
  JSON.stringify([
    mes.sourceKeywords,
    mes.lines.map((line) => [line.id, line.groups.map((group) => group.id)]),
  ]);

/** Keywords apply once per production day (08:00 Thai), and again after they
 * or the reported stations change. With no keywords and no detail defaults left
 * there is nothing to do. */
export const sourceKeywordsDue = (mes, at) =>
  Boolean(
    mes.enabled &&
    (mes.sourceKeywords.output.length ||
      mes.sourceKeywords.detail.length ||
      mes.lines.some((line) => line.detailGroupIds)) &&
    (mes.keywordsApplied?.date !== productionDay(at) ||
      mes.keywordsApplied?.signature !== keywordSignature(mes)),
  );

/** Default sources by keyword, per line (every model of a line shares them).
 * Output: only a line without output stations gets the matched stations; a
 * configured line (manual or an earlier default) is left alone. Detail stations
 * follow the keywords every time. Mutates a normalized MES config. */
export function applySourceKeywords(mes, at) {
  const { output, detail } = mes.sourceKeywords;
  for (const line of mes.lines) {
    const configured = (line.outputGroupIds || []).length > 0;
    if (!configured && output.length) {
      const match = keywordGroups(
        line.groups.filter(
          (group) => group.enabled && group.active !== false && group.hasOutput !== false,
        ),
        output,
      );
      if (match.groups.length) {
        line.outputGroupIds = match.groups.map((group) => group.id);
        line.outputPreset = match.keywords;
      }
    }
    const match = keywordGroups(
      line.groups.filter((group) => group.enabled && group.active !== false),
      detail,
    );
    if (match.groups.length) {
      line.detailGroupIds = match.groups.map((group) => group.id);
      line.detailPreset = match.keywords;
    } else {
      delete line.detailGroupIds;
      delete line.detailPreset;
    }
  }
  mes.keywordsApplied = { date: productionDay(at), signature: keywordSignature(mes) };
  return mes;
}

/** A line whose output stations were chosen explicitly (list or legacy single id). */
export const explicitOutput = (line) =>
  Array.isArray(line?.outputGroupIds) || Object.hasOwn(line || {}, 'outputGroupId');

/** Calculation sources are independent from additional detail-only collection. */
export function outputStationGroups(config, line) {
  const groups = (line?.groups || []).filter(
    (group) => group.enabled && group.active !== false && group.hasOutput !== false,
  );
  if (Array.isArray(line?.outputGroupIds))
    return groups.filter((group) => line.outputGroupIds.includes(group.id));
  if (Object.hasOwn(line || {}, 'outputGroupId'))
    return groups.filter((group) => group.id === line.outputGroupId);
  const rows = (config.rows || []).filter(
    (row) =>
      row.line === line?.name &&
      !row.deleted &&
      row.active !== false &&
      row.hasOutput !== false,
  );
  const selected = rows.filter((row) => {
    const key = JSON.stringify([row.line, row.model || 'Default']);
    const sources = config.monitoring?.unitOutputSources || {};
    const source = Object.hasOwn(sources, key)
      ? sources[key]
      : config.monitoring?.outputSources?.[row.line];
    return source === row.id;
  });
  return groups.filter((group) =>
    selected.some((row) => [group.name, group.mesName].includes(row.station)),
  );
}

/** Stations that may count toward a line's output. */
export const outputChoices = (line) =>
  (line?.groups || []).filter(
    (group) => group.enabled && group.active !== false && group.hasOutput !== false,
  );

/** Every GROUP_NAME any line reported, once each, in discovery order. */
export const apiStations = (config) => [
  ...new Set(
    (config.mes?.lines || []).flatMap((line) => line.groups.map((group) => group.name)),
  ),
];

/** One GROUPRECORD request returns every station of the line: all are collected. */
export function collectionGroups(config, line) {
  return (line?.groups || []).filter((group) => group.enabled && group.active !== false);
}

/** Apply the current scope even to historical records, without deleting history. */
export function stationInCollection(config, line, station, groupId, scope = 'collection') {
  if (line?.stationCollectionMode !== 'output') return true;
  return (
    scope === 'output' ? outputStationGroups(config, line) : collectionGroups(config, line)
  ).some(
    (group) =>
      (!groupId || group.id === groupId) &&
      (!station || [group.name, group.mesName].includes(station)),
  );
}

/** Business responses use a projection; configuration editors keep the full catalog. */
export function collectionConfig(config, scope = 'output') {
  const lines = config.mes?.lines || [];
  if (!lines.some((line) => line.stationCollectionMode === 'output')) return config;
  // Resolve each line once. Historical mappings can contain tens of thousands
  // of rows; resolving legacy output choices per row made reads quadratic.
  const outputGroups = new Map(
    lines
      .filter((line) => line.stationCollectionMode === 'output')
      .map((line) => [
        line.name,
        scope === 'collection'
          ? collectionGroups(config, line)
          : outputStationGroups(config, line),
      ]),
  );
  const visibleRow = (row) =>
    !outputGroups.has(row.line) ||
    outputGroups
      .get(row.line)
      .some((group) => !row.station || [group.name, group.mesName].includes(row.station));
  const next = {
    ...config,
    rows: (config.rows || []).filter(visibleRow),
    mes: {
      ...config.mes,
      lines: lines.map((line) => ({
        ...line,
        groups: line.groups.filter(
          (group) =>
            !outputGroups.has(line.name) ||
            outputGroups
              .get(line.name)
              .some(
                (selected) =>
                  selected.id === group.id &&
                  (!group.mesName || [selected.name, selected.mesName].includes(group.mesName)),
              ),
        ),
      })),
    },
  };
  next.stations = [
    ...new Set([
      ...next.mes.lines.flatMap((line) => line.groups.map((group) => group.name)),
      ...next.rows.filter((row) => !row.deleted).map((row) => row.station),
    ]),
  ];
  if (config.mesCatalog)
    next.mesCatalog = {
      ...config.mesCatalog,
      stations: next.stations,
      ...(config.mesCatalog.stationRoutes
        ? { stationRoutes: config.mesCatalog.stationRoutes.filter(visibleRow) }
        : {}),
    };
  next.lineAvailability = { ...config.lineAvailability };
  for (const line of lines)
    if (line.stationCollectionMode === 'output' && !outputStationGroups(config, line).length)
      next.lineAvailability[line.name] = [
        ...new Set([...(next.lineAvailability[line.name] || []), 'lineOutputNotConfigured']),
      ];
  return next;
}

export const mesMessages = {
  zh: {
    invalid: 'MES 設定無效：間隔須為 1–86400 的整數秒，名稱不可空白。',
    production: 'MES 原始產量（泰國曆日）',
    source: '資料來源',
    section: '時段',
    moNumber: '工單',
    model: '機種',
    passQty: '合格數',
    failQty: '不良數',
    repassQty: '重工合格',
    refailQty: '重工不良',
    syncedAt: '同步時間',
  },
  en: {
    invalid: 'Invalid MES settings: use 1–86400 whole seconds and nonempty names.',
    production: 'MES source quantities (Thai calendar day)',
    source: 'Source',
    section: 'Section',
    moNumber: 'MO',
    model: 'Model',
    passQty: 'Pass',
    failQty: 'Fail',
    repassQty: 'Repass',
    refailQty: 'Refail',
    syncedAt: 'Synchronized',
  },
  th: {
    invalid: 'ตั้งค่า MES ไม่ถูกต้อง ระบุจำนวนเต็ม 1–86400 วินาที และชื่อที่ไม่ว่าง',
    production: 'จำนวนผลิตจาก MES (วันปฏิทินไทย)',
    source: 'แหล่งข้อมูล',
    section: 'ช่วงเวลา',
    moNumber: 'ใบสั่งผลิต',
    model: 'รุ่น',
    passQty: 'ผ่าน',
    failQty: 'ไม่ผ่าน',
    repassQty: 'ซ่อมผ่าน',
    refailQty: 'ซ่อมไม่ผ่าน',
    syncedAt: 'เวลาซิงค์',
  },
};
