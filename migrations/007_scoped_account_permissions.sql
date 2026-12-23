ALTER TABLE users ADD COLUMN IF NOT EXISTS finance_access integer NOT NULL DEFAULT 0
  CHECK (finance_access = 0 OR (finance_access = 1 AND system_role = 'system_admin' AND is_active = 1));

CREATE TABLE IF NOT EXISTS system_site_grants (
  user_id text NOT NULL REFERENCES users(id),
  site_id integer NOT NULL REFERENCES sites(id),
  permissions text NOT NULL CHECK (json_valid(permissions)),
  PRIMARY KEY (user_id, site_id)
);

-- Existing administrators previously had all business permissions implicitly.
UPDATE user_sites
SET permissions = '["production.read","issues.write","data.export","settings.manage","users.manage"]'
WHERE role = 'site_admin';

INSERT INTO system_site_grants (user_id, site_id, permissions)
SELECT users.id, sites.id, '["production.read","issues.write","data.export","settings.manage","users.manage"]'
FROM users CROSS JOIN sites
WHERE users.system_role = 'system_admin'
ON CONFLICT (user_id, site_id) DO NOTHING;
