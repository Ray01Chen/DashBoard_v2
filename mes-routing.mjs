import { createHash } from 'node:crypto';
import { normalizeMesConfig } from './public/mes-config.js';

/** Routing has no factory column: callers must select one site before applying it. */
export function routingPairs(rows) {
  if (!Array.isArray(rows) || rows.length < 2) throw new Error('Routing contains no rows');
  const headers = rows[0].map((cell) => cell?.value);
  const lineColumn = headers.indexOf('LINE_NAME');
  const groupColumn = headers.indexOf('MES_GROUP');
  if (lineColumn < 0 || groupColumn < 0 || new Set(headers).size !== headers.length)
    throw new Error('Routing requires unique LINE_NAME and MES_GROUP headers');
  const seen = new Set();
  return rows.slice(1).map((row, index) => {
    const values = [row[lineColumn], row[groupColumn]];
    if (
      values.some(
        (cell) =>
          cell?.formula ||
          typeof cell?.value !== 'string' ||
          !cell.value.trim() ||
          cell.value !== cell.value.trim() ||
          cell.value.length > 60,
      )
    )
      throw new Error(`Invalid routing identity on row ${index + 2}`);
    const pair = values.map((cell) => cell.value);
    const key = JSON.stringify(pair);
    if (seen.has(key)) throw new Error(`Duplicate routing pair on row ${index + 2}`);
    seen.add(key);
    return pair;
  });
}

/** Add configured groups without retiring omitted groups or rewriting report rows. */
export function applyLineRouting(config, pairs, { createLines = false } = {}) {
  const next = structuredClone(config);
  const routedNames = new Set(pairs.map(([line]) => line));
  // Mark the selected routes before normalization; legacy manually configured
  // groups must survive even when they have no API discovery marker or rows.
  for (const line of next.mes?.lines || [])
    if (routedNames.has(line.mesName) || routedNames.has(line.name))
      line.groupsConfigured = true;
  next.mes = normalizeMesConfig(next.mes, next);
  const routing = new Map();
  for (const [line, group] of pairs) {
    if (!routing.has(line)) routing.set(line, []);
    routing.get(line).push(group);
  }
  const missing = [];
  for (const name of routing.keys()) {
    const matches = next.mes.lines.filter(
      (line) => line.mesName === name || line.name === name,
    );
    if (matches.length > 1) throw new Error(`Ambiguous line mapping: ${name}`);
    if (!matches.length) missing.push(name);
  }
  if (missing.length && !createLines)
    throw new Error(`Unmapped lines (explicit --create-lines required): ${missing.join(', ')}`);
  const id = (parts) =>
    'routing-' + createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 40);
  for (const name of missing) {
    next.lines.push(name);
    next.mes.lines.push({
      id: id([next.mes.factory, name]),
      name,
      mesName: name,
      enabled: true,
      stationCollectionMode: 'output',
      groups: [],
    });
  }
  for (const [name, groups] of routing) {
    const line = next.mes.lines.find((line) => line.mesName === name || line.name === name);
    line.groupsConfigured = true;
    for (const name of groups) {
      const existing = line.groups.find((group) => group.mesName === name);
      if (existing) existing.active = true;
      else
        line.groups.push({
          id: id([next.mes.factory, line.id, name]),
          name,
          mesName: name,
          active: true,
          enabled: true,
        });
    }
  }
  next.stations = [...new Set([...(next.stations || []), ...pairs.map(([, group]) => group)])];
  if (next.mesCatalog) next.mesCatalog.stations = [...next.stations];
  if (next.lines.length > 200 || next.stations.length > 200)
    throw new Error('Routing exceeds catalog limits');
  return next;
}
