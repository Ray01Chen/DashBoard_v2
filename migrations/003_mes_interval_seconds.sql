-- Convert legacy minutes once, preserving effective cadence and all other settings.
-- The migration ledger and explicit unit prevent conversion on subsequent starts.
WITH legacy AS (
    SELECT site_id, value::jsonb AS config
    FROM site_settings
    WHERE jsonb_typeof(value::jsonb->'mes') = 'object'
      AND COALESCE(value::jsonb#>>'{mes,intervalUnit}', 'minutes') = 'minutes'
), converted AS (
    UPDATE site_settings AS settings
    SET value = jsonb_set(
        jsonb_set(legacy.config, '{mes}',
            (legacy.config->'mes') || jsonb_build_object(
                'intervalUnit', 'seconds',
                'intervals', COALESCE(legacy.config#>'{mes,intervals}', '{}'::jsonb)
                    || jsonb_build_object('station',
                        COALESCE((legacy.config#>>'{mes,intervals,station}')::integer, 10) * 60)
            )
        ),
        '{version}', to_jsonb(COALESCE((legacy.config->>'version')::integer, 0) + 1)
    )::text
    FROM legacy
    WHERE settings.site_id = legacy.site_id
    RETURNING settings.site_id, (settings.value::jsonb->>'version')::integer AS version
)
INSERT INTO audit_log(username, action, version, created_at, site_id)
SELECT 'system', 'mes_interval_seconds_migration', version, now()::text, site_id
FROM converted;
