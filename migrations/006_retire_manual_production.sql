-- Preserve old settings bytes outside the runtime read path.
DO $$
BEGIN
  IF to_regclass('app_settings') IS NOT NULL THEN
    INSERT INTO site_settings (site_id, value)
    SELECT site_id, value FROM app_settings ON CONFLICT (site_id) DO NOTHING;
    ALTER TABLE app_settings RENAME TO archived_app_settings;
  END IF;
  IF to_regclass('import_previews') IS NOT NULL THEN
    ALTER TABLE import_previews RENAME TO archived_import_previews;
  END IF;
END;
$$;

-- User identities, passwords, memberships and sessions remain intact.
ALTER TABLE users DROP COLUMN IF EXISTS role;

UPDATE user_sites AS membership
SET permissions = (
  SELECT COALESCE(json_agg(grant_code ORDER BY first_seen), '[]'::json)::text
  FROM (
    SELECT CASE WHEN code = 'production.write' THEN 'issues.write' ELSE code END AS grant_code,
           min(position) AS first_seen
    FROM json_array_elements_text(membership.permissions::json)
         WITH ORDINALITY AS grants(code, position)
    WHERE code <> 'data.import'
    GROUP BY 1
  ) AS current_grants
)
WHERE membership.permissions::jsonb ?| ARRAY['production.write', 'data.import'];
