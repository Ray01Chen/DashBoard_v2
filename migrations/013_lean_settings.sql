-- Settings stay small: every request reads them and every save writes them.

-- Snapshot history was only used to attach an unused trace id; the current
-- snapshot per station and day remains the source of truth.
DROP TABLE IF EXISTS mes_snapshot_history;

-- Retired station mappings were kept as tombstones (tens of thousands for one
-- line). Production records keep their own row snapshot, so the tombstones go.
UPDATE site_settings
SET value = jsonb_set(
  jsonb_set(
    value::jsonb,
    '{rows}',
    coalesce(
      (
        SELECT jsonb_agg(item ORDER BY position)
        FROM jsonb_array_elements(value::jsonb -> 'rows') WITH ORDINALITY AS rows(item, position)
        WHERE NOT coalesce((item ->> 'deleted')::boolean, false)
      ),
      '[]'::jsonb
    )
  ),
  '{version}',
  to_jsonb(coalesce((value::jsonb ->> 'version')::int, 0) + 1)
)::text
WHERE jsonb_typeof(value::jsonb -> 'rows') = 'array';

-- Row identities no longer referenced by settings or production data.
DELETE FROM site_rows s
WHERE NOT EXISTS (SELECT 1 FROM production_records p WHERE p.site_id = s.site_id AND p.row_id = s.row_id)
  AND NOT EXISTS (SELECT 1 FROM production_activity a WHERE a.site_id = s.site_id AND a.row_id = s.row_id)
  AND s.row_id NOT IN (
    SELECT (item ->> 'id')::int
    FROM site_settings c, jsonb_array_elements(c.value::jsonb -> 'rows') AS item
    WHERE jsonb_typeof(item -> 'id') = 'number'
  );

-- A revision lets the server reuse parsed settings until they change.
ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS revision bigint NOT NULL DEFAULT 0;
CREATE OR REPLACE FUNCTION bump_settings_revision() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.revision := OLD.revision + 1;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS site_settings_revision ON site_settings;
CREATE TRIGGER site_settings_revision BEFORE UPDATE ON site_settings
FOR EACH ROW EXECUTE FUNCTION bump_settings_revision();

-- Sync attempts are only read for the last eight days.
DELETE FROM mes_sync_attempts WHERE attempted_at < now() - interval '8 days';
