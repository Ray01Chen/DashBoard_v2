import { scryptSync, timingSafeEqual } from 'node:crypto';
import { PostgresDatabase } from '../database.mjs';

const [action, username, flag, schema, ...extra] = process.argv.slice(2);
if (
  !['grant', 'revoke'].includes(action) ||
  !username ||
  flag !== '--schema' ||
  !schema ||
  extra.length
)
  throw new Error(
    'Usage: node scripts/set-finance-access.mjs grant|revoke USERNAME --schema SCHEMA',
  );

const db = new PostgresDatabase({ schema });
try {
  db.exec('BEGIN IMMEDIATE');
  const account = db
    .prepare(
      'SELECT id,username,system_role,is_active,finance_access,salt,password_hash FROM users WHERE lower(username)=lower(?)',
    )
    .get(username);
  if (!account) throw new Error('Account not found');
  const enabled = action === 'grant' ? 1 : 0;
  if (enabled && (account.system_role !== 'system_admin' || !account.is_active))
    throw new Error('Finance access requires an active system administrator');
  if (
    enabled &&
    ['manager', 'member', account.username].some((password) =>
      timingSafeEqual(
        scryptSync(password, account.salt, 64),
        Buffer.from(account.password_hash, 'hex'),
      ),
    )
  )
    throw new Error('Replace the account’s default password before granting finance access');

  const changed = account.finance_access !== enabled;
  if (changed) {
    db.prepare('UPDATE users SET finance_access=?,updated_at=? WHERE id=?').run(
      enabled,
      new Date().toISOString(),
      account.id,
    );
    db.prepare('DELETE FROM sessions WHERE username=?').run(account.username);
    db.prepare('INSERT INTO security_audit(action,details,created_at) VALUES(?,?,?)').run(
      enabled ? 'finance.grant' : 'finance.revoke',
      JSON.stringify({
        userId: account.id,
        databaseOperator: db.prepare('SELECT current_user AS name').get().name,
      }),
      new Date().toISOString(),
    );
  }
  db.exec('COMMIT');
  console.log(
    JSON.stringify({ username: account.username, schema, financeAccess: !!enabled, changed }),
  );
} catch (error) {
  db.exec('ROLLBACK');
  throw error;
} finally {
  db.close();
}
