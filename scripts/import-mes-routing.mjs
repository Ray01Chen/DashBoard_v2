import { readFileSync } from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { PostgresDatabase } from '../database.mjs';
import { readSpreadsheet } from '../spreadsheet.mjs';
import { routingPairs, applyLineRouting } from '../mes-routing.mjs';

const [siteArgument, file, ...flags] = process.argv.slice(2);
const siteId = Number(siteArgument);
if (
  !Number.isSafeInteger(siteId) ||
  siteId < 1 ||
  !file ||
  flags.some((flag) => !['--apply', '--create-lines', '--catalog-only'].includes(flag)) ||
  (flags.includes('--catalog-only') && flags.includes('--create-lines'))
)
  throw new Error(
    'Usage: node scripts/import-mes-routing.mjs SITE_ID FILE [--create-lines | --catalog-only] [--apply]. Without --apply, preview only. Stop the application before applying.',
  );
const pairs = routingPairs(
  readSpreadsheet(path.basename(file), readFileSync(file).toString('base64')),
);
const db = new PostgresDatabase();
try {
  db.exec('BEGIN IMMEDIATE');
  try {
    const site = db.prepare('SELECT id,site_code,is_active FROM sites WHERE id=?').get(siteId);
    if (!site || !site.is_active) throw new Error('Select an existing active site');
    const stored = db
      .prepare('SELECT value FROM site_settings WHERE site_id=? FOR UPDATE')
      .get(siteId);
    if (!stored) throw new Error('Site configuration is missing');
    const config = JSON.parse(stored.value);
    const catalogOnly = flags.includes('--catalog-only');
    const next = catalogOnly
      ? structuredClone(config)
      : applyLineRouting(config, pairs, { createLines: flags.includes('--create-lines') });
    if (catalogOnly) {
      next.stations = [
        ...new Set([...(next.stations || []), ...pairs.map(([, station]) => station)]),
      ];
      if (next.stations.length > 200) throw new Error('Routing exceeds catalog limits');
      next.mesCatalog = {
        ...next.mesCatalog,
        stations: [...next.stations],
        stationRoutes: [
          ...new Map([
            ...(next.mesCatalog?.stationRoutes || []).map((route) => [
              JSON.stringify([route.line, route.station]),
              route,
            ]),
            ...pairs.map(([line, station]) => [
              JSON.stringify([line, station]),
              { line, station },
            ]),
          ]).values(),
        ],
      };
    }
    const changed = !isDeepStrictEqual(config, next);
    if (flags.includes('--apply') && changed) {
      db.prepare(
        'INSERT INTO mes_configuration_backups(site_id,config,reason) VALUES(?,?,?)',
      ).run(
        siteId,
        JSON.stringify(config),
        catalogOnly
          ? 'Explicit station catalog import; line configuration preserved'
          : 'Explicit configured line/station routing import',
      );
      next.version++;
      db.prepare('UPDATE site_settings SET value=? WHERE site_id=?').run(
        JSON.stringify(next),
        siteId,
      );
      db.prepare(
        'INSERT INTO security_audit(actor_id,site_id,action,details,created_at) VALUES(?,?,?,?,?)',
      ).run(
        null,
        siteId,
        'mes.routing.import',
        JSON.stringify({
          source: 'maintenance-cli',
          catalogOnly,
          pairs: pairs.length,
          addedLines: next.lines.filter((line) => !config.lines.includes(line)),
          version: next.version,
        }),
        new Date().toISOString(),
      );
    }
    db.exec('COMMIT');
    console.log(
      JSON.stringify(
        {
          siteId,
          siteCode: site.site_code,
          mode: flags.includes('--apply') ? 'apply' : 'preview',
          changed,
          catalogOnly,
          lines: new Set(pairs.map(([line]) => line)).size,
          stations: new Set(pairs.map(([, group]) => group)).size,
          pairs: pairs.length,
          addedLines: next.lines.filter((line) => !config.lines.includes(line)),
        },
        null,
        2,
      ),
    );
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
} finally {
  db.close();
}
