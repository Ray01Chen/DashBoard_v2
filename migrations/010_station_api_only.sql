-- StationRecord is the only MES API. Retired line/MO snapshots, jobs and attempts are removed.
DELETE FROM mes_sync_attempts WHERE kind <> 'station';
DELETE FROM mes_snapshot_history WHERE kind <> 'station';
DELETE FROM mes_snapshots WHERE kind <> 'station';
DELETE FROM mes_sync_jobs WHERE kind <> 'station';
ALTER TABLE mes_sync_jobs DROP CONSTRAINT IF EXISTS mes_sync_jobs_kind_check;
ALTER TABLE mes_sync_jobs ADD CONSTRAINT mes_sync_jobs_kind_check CHECK (kind = 'station');
ALTER TABLE mes_snapshots ADD CONSTRAINT mes_snapshots_kind_check CHECK (kind = 'station');

-- Model catalogs keep only models reported by StationRecord; historical rows keep their names.
WITH api AS (
  SELECT s.site_id, jsonb_agg(DISTINCT section->>'model') AS models
  FROM mes_snapshots s, jsonb_array_elements(COALESCE(s.normalized->'sections', '[]'::jsonb)) section
  WHERE COALESCE(section->>'model', '') <> ''
  GROUP BY s.site_id
), cleaned AS (
  SELECT settings.site_id, settings.value::jsonb AS config, api.models
  FROM site_settings settings JOIN api ON api.site_id = settings.site_id
  WHERE jsonb_typeof(settings.value::jsonb->'models') = 'array'
)
UPDATE site_settings AS settings
SET value = jsonb_set(
  CASE WHEN jsonb_typeof(cleaned.config#>'{mesCatalog,models}') = 'array'
    THEN jsonb_set(cleaned.config, '{mesCatalog,models}', COALESCE((
      SELECT jsonb_agg(item ORDER BY position) FROM jsonb_array_elements(cleaned.config#>'{mesCatalog,models}')
        WITH ORDINALITY AS entry(item, position)
      WHERE cleaned.models ? (item->>'name')), '[]'::jsonb))
    ELSE cleaned.config END,
  '{models}', COALESCE((
    SELECT jsonb_agg(name ORDER BY position) FROM jsonb_array_elements_text(cleaned.config->'models')
      WITH ORDINALITY AS entry(name, position)
    WHERE cleaned.models ? name), '[]'::jsonb)
)::text
FROM cleaned
WHERE settings.site_id = cleaned.site_id;
