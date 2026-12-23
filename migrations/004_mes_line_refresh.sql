-- Keep a production-day refresh durable when it spans two MES calendar dates.
ALTER TABLE mes_sync_jobs ADD COLUMN refresh_dates jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE mes_sync_jobs ADD COLUMN refresh_failed boolean NOT NULL DEFAULT false;
ALTER TABLE mes_sync_jobs ADD CONSTRAINT mes_refresh_dates_array
  CHECK (jsonb_typeof(refresh_dates) = 'array');
