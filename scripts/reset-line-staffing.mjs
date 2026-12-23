import { isDeepStrictEqual } from 'node:util';
import { PostgresDatabase } from '../database.mjs';

const [siteArgument, ...flags] = process.argv.slice(2);
const siteId = Number(siteArgument);
const restoreIndex = flags.indexOf('--restore');
const restoreId = restoreIndex < 0 ? null : Number(flags[restoreIndex + 1]);
if (
  !Number.isSafeInteger(siteId) ||
  siteId < 1 ||
  (restoreId !== null && (!Number.isSafeInteger(restoreId) || restoreId < 1)) ||
  flags.some(
    (flag, index) =>
      !(restoreIndex >= 0 && [restoreIndex, restoreIndex + 1].includes(index)) &&
      flag !== '--apply',
  )
)
  throw new Error(
    'Usage: node scripts/reset-line-staffing.mjs SITE_ID [--restore BACKUP_ID] [--apply]. Preview by default; stop the application before applying.',
  );

const db = new PostgresDatabase();
try {
  db.exec('BEGIN IMMEDIATE');
  try {
    const site = db.prepare('SELECT id,site_code,is_active FROM sites WHERE id=?').get(siteId);
    if (!site?.is_active) throw new Error('Select an existing active site');
    const stored = db
      .prepare('SELECT value FROM site_settings WHERE site_id=? FOR UPDATE')
      .get(siteId);
    if (!stored) throw new Error('Site configuration is missing');
    const before = JSON.parse(stored.value);
    const next = structuredClone(before);
    const empty = () => ({ day: [], night: [], owners: [] });
    if (restoreId !== null) {
      const backup = db
        .prepare(
          'SELECT config FROM mes_configuration_backups WHERE id=? AND site_id=? AND reason=?',
        )
        .get(restoreId, siteId, 'Explicit line staffing reset');
      if (!backup) throw new Error('A staffing-reset backup for this site is required');
      if (
        !isDeepStrictEqual(before.lines, backup.config.lines) ||
        !isDeepStrictEqual(before.personnel, backup.config.personnel) ||
        !isDeepStrictEqual(
          before.productionUnits?.map(({ line, model }) => [line, model]),
          backup.config.productionUnits?.map(({ line, model }) => [line, model]),
        )
      )
        throw new Error(
          'Line, people or API identities changed; review the backup before restoring',
        );
      const orphaned = Object.entries(backup.config.lineStaffing || {}).filter(
        ([line]) =>
          next.lines.includes(line) &&
          !backup.config.productionUnits?.some((unit) => unit.line === line),
      );
      next.lineStaffingOverrides = structuredClone({
        ...Object.fromEntries(orphaned),
        ...backup.config.lineStaffingOverrides,
      });
      for (const unit of next.productionUnits || [])
        unit.staffing = structuredClone(
          backup.config.productionUnits.find(
            (item) => item.line === unit.line && item.model === unit.model,
          ).staffing || empty(),
        );
    } else {
      const lines = [
        ...new Set([
          ...before.lines,
          ...Object.keys(before.lineStaffing || {}),
          ...Object.keys(before.lineStaffingOverrides || {}),
          ...(before.productionUnits || []).map((unit) => unit.line),
        ]),
      ];
      next.lineStaffingOverrides = Object.fromEntries(lines.map((line) => [line, empty()]));
      for (const unit of next.productionUnits || []) unit.staffing = empty();
    }
    delete next.lineStaffing;
    const changed = !isDeepStrictEqual(before, next);
    let backupId = null;
    if (flags.includes('--apply') && changed) {
      backupId = db
        .prepare(
          'INSERT INTO mes_configuration_backups(site_id,config,reason) VALUES(?,?,?) RETURNING id',
        )
        .get(
          siteId,
          JSON.stringify(before),
          restoreId === null
            ? 'Explicit line staffing reset'
            : 'Before line staffing restoration',
        ).id;
      next.version = before.version + 1;
      // Old local drafts may not restore removed assignments after maintenance.
      next.staffingResetVersion = next.version;
      db.prepare('UPDATE site_settings SET value=? WHERE site_id=?').run(
        JSON.stringify(next),
        siteId,
      );
      db.prepare(
        'INSERT INTO security_audit(actor_id,site_id,action,details,created_at) VALUES(?,?,?,?,?)',
      ).run(
        null,
        siteId,
        restoreId === null ? 'staffing.reset' : 'staffing.restore',
        JSON.stringify({
          source: 'maintenance-cli',
          backupId,
          restoreId,
          version: next.version,
          lines: before.lines.length,
        }),
        new Date().toISOString(),
      );
    }
    db.exec('COMMIT');
    console.log(
      JSON.stringify({
        siteId,
        siteCode: site.site_code,
        mode: flags.includes('--apply') ? 'apply' : 'preview',
        changed,
        backupId,
        restoreId,
        lines: before.lines.length,
        version: next.version,
      }),
    );
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
} finally {
  db.close();
}
