-- Add durable, coalesced manual refresh state without changing saved snapshots.
ALTER TABLE mes_sync_jobs ADD COLUMN refresh_id text;
ALTER TABLE mes_sync_jobs ADD COLUMN refresh_date text;
ALTER TABLE mes_sync_jobs ADD COLUMN refresh_order integer;
ALTER TABLE mes_sync_jobs ADD COLUMN refresh_pending boolean NOT NULL DEFAULT false;
