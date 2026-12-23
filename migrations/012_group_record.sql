-- GROUPRECORD replaces StationRecord: one request per line returns every station
-- (GROUP_NAME) for one hour. Old StationRecord data and per-station jobs go.
DELETE FROM mes_snapshot_history;
DELETE FROM mes_snapshots;
DELETE FROM mes_sync_attempts;
DELETE FROM mes_sync_jobs;

-- Every line is read every five minutes. The version bump makes settings pages
-- opened before the upgrade reload instead of saving the old interval back.
UPDATE site_settings
SET value = jsonb_set(
  jsonb_set(value::jsonb, '{mes,intervals}', coalesce(value::jsonb #> '{mes,intervals}', '{}'::jsonb) || '{"station":300}'::jsonb, true),
  '{version}',
  to_jsonb(coalesce((value::jsonb->>'version')::int, 0) + 1),
  true
)::text
WHERE jsonb_typeof(value::jsonb->'mes') = 'object';
