CREATE TABLE mes_snapshot_history (
 id bigserial PRIMARY KEY,site_id integer NOT NULL REFERENCES sites(id),kind text NOT NULL,
 identity text NOT NULL,query_date text NOT NULL DEFAULT '',payload jsonb NOT NULL,
 normalized jsonb,source_hash text NOT NULL,synced_at timestamptz NOT NULL,
 UNIQUE(site_id,kind,identity,query_date,source_hash));
CREATE INDEX mes_history_scope ON mes_snapshot_history(site_id,query_date,kind,identity,synced_at DESC);
INSERT INTO mes_snapshot_history(site_id,kind,identity,query_date,payload,normalized,source_hash,synced_at)
 SELECT site_id,kind,identity,query_date,payload,normalized,source_hash,synced_at FROM mes_snapshots;
CREATE TABLE mes_sync_attempts (
 id bigserial PRIMARY KEY,site_id integer NOT NULL REFERENCES sites(id),kind text NOT NULL,
 identity text NOT NULL,query_date text NOT NULL DEFAULT '',request jsonb NOT NULL,
 status text NOT NULL,error text,payload jsonb,attempted_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX mes_attempts_scope ON mes_sync_attempts(site_id,query_date,kind,identity,attempted_at DESC);
CREATE TABLE mes_configuration_backups (
 id bigserial PRIMARY KEY,site_id integer NOT NULL REFERENCES sites(id),config jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),reason text NOT NULL);
