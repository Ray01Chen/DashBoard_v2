CREATE OR REPLACE FUNCTION json_valid(value text) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN PERFORM value::json; RETURN true;
EXCEPTION WHEN invalid_text_representation THEN RETURN false; END;
$$;
CREATE TABLE IF NOT EXISTS sites (
 id serial PRIMARY KEY, site_code text NOT NULL, site_name text NOT NULL,
 is_active integer NOT NULL DEFAULT 1 CHECK(is_active IN(0,1)), created_at text NOT NULL, updated_at text NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS site_code_unique ON sites(lower(site_code));
CREATE TABLE IF NOT EXISTS users (
 username text PRIMARY KEY,salt text NOT NULL,password_hash text NOT NULL,
 id text NOT NULL UNIQUE CHECK(id<>''),system_role text NOT NULL DEFAULT 'user' CHECK(system_role IN('system_admin','user')),
 display_name text NOT NULL DEFAULT '',is_active integer NOT NULL DEFAULT 1 CHECK(is_active IN(0,1)),
 last_site_id integer REFERENCES sites(id),created_at text NOT NULL DEFAULT '',updated_at text NOT NULL DEFAULT '');
CREATE UNIQUE INDEX IF NOT EXISTS user_login ON users(lower(username));
CREATE TABLE IF NOT EXISTS sessions (
 token_hash text PRIMARY KEY,username text NOT NULL REFERENCES users(username),expires_at bigint NOT NULL,
 site_id integer REFERENCES sites(id),remember_me integer NOT NULL DEFAULT 0,site_version integer NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS session_expiration ON sessions(expires_at);
CREATE TABLE IF NOT EXISTS login_attempts(key text PRIMARY KEY,attempts integer NOT NULL,started_at bigint NOT NULL);
CREATE INDEX IF NOT EXISTS login_attempt_expiration ON login_attempts(started_at);
CREATE TABLE IF NOT EXISTS user_sites (
 user_id text NOT NULL REFERENCES users(id),site_id integer NOT NULL REFERENCES sites(id),
 role text NOT NULL CHECK(role IN('site_admin','user')),permissions text NOT NULL CHECK(json_valid(permissions)),
 created_at text NOT NULL,updated_at text NOT NULL,PRIMARY KEY(user_id,site_id));
CREATE INDEX IF NOT EXISTS site_memberships ON user_sites(site_id,user_id);
CREATE TABLE IF NOT EXISTS system_site_grants (
 user_id text NOT NULL REFERENCES users(id),site_id integer NOT NULL REFERENCES sites(id),
 permissions text NOT NULL CHECK(json_valid(permissions)),PRIMARY KEY(user_id,site_id));
CREATE TABLE IF NOT EXISTS site_rows (
 row_id serial PRIMARY KEY,site_id integer NOT NULL REFERENCES sites(id),UNIQUE(site_id,row_id));
CREATE TABLE IF NOT EXISTS site_settings (
 site_id integer PRIMARY KEY REFERENCES sites(id),value text NOT NULL CHECK(json_valid(value)));
CREATE TABLE IF NOT EXISTS production_records (
 date text NOT NULL,shift text NOT NULL CHECK(shift IN('day','night')),row_id integer NOT NULL,
 day_team text NOT NULL,night_team text NOT NULL,daily_target integer,owner text NOT NULL,
 slots text NOT NULL CHECK(json_valid(slots)),version integer NOT NULL DEFAULT 1,updated_at text NOT NULL,
 row_snapshot text,updated_by text NOT NULL DEFAULT '',defaults_snapshot text,
 site_id integer NOT NULL DEFAULT 1 REFERENCES sites(id),PRIMARY KEY(date,shift,row_id),
 FOREIGN KEY(site_id,row_id) REFERENCES site_rows(site_id,row_id));
CREATE INDEX IF NOT EXISTS site_records_scope ON production_records(site_id,date,shift,row_id);
CREATE TABLE IF NOT EXISTS production_activity (
 date text NOT NULL,shift text NOT NULL,row_id integer NOT NULL,total_actual integer NOT NULL,last_increase_at text,
 site_id integer NOT NULL DEFAULT 1 REFERENCES sites(id),PRIMARY KEY(date,shift,row_id),
 FOREIGN KEY(site_id,row_id) REFERENCES site_rows(site_id,row_id));
CREATE TABLE IF NOT EXISTS audit_log (
 id bigserial PRIMARY KEY,username text NOT NULL,action text NOT NULL,date text,shift text,row_id integer,
 version integer NOT NULL,created_at text NOT NULL,site_id integer NOT NULL DEFAULT 1 REFERENCES sites(id));
CREATE TABLE IF NOT EXISTS security_audit (
 id bigserial PRIMARY KEY,actor_id text REFERENCES users(id),site_id integer REFERENCES sites(id),
 action text NOT NULL,details text NOT NULL CHECK(json_valid(details)),created_at text NOT NULL);
CREATE INDEX IF NOT EXISTS security_audit_site ON security_audit(site_id,created_at);
CREATE TABLE IF NOT EXISTS schema_migrations (
 version text PRIMARY KEY,applied_at text NOT NULL,report_json text NOT NULL,backup_path text);
CREATE TABLE IF NOT EXISTS mes_sync_jobs (
 site_id integer NOT NULL REFERENCES sites(id),kind text NOT NULL CHECK(kind = 'station'),
 identity text NOT NULL,request jsonb NOT NULL,active boolean NOT NULL DEFAULT true,last_attempt_at timestamptz,last_success_at timestamptz,
 next_due_at timestamptz NOT NULL DEFAULT now(),lease_until timestamptz,lease_token text,last_query_date text NOT NULL DEFAULT '',
 status text NOT NULL DEFAULT 'pending',error text,PRIMARY KEY(site_id,kind,identity));
CREATE INDEX IF NOT EXISTS mes_jobs_due ON mes_sync_jobs(next_due_at);
CREATE TABLE IF NOT EXISTS mes_snapshots (
 site_id integer NOT NULL REFERENCES sites(id),kind text NOT NULL,identity text NOT NULL,query_date text NOT NULL DEFAULT '',
 payload jsonb NOT NULL,normalized jsonb,source_hash text NOT NULL,synced_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(site_id,kind,identity,query_date));
ALTER TABLE mes_sync_jobs ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT true;
ALTER TABLE mes_sync_jobs ADD COLUMN IF NOT EXISTS last_query_date text NOT NULL DEFAULT '';
ALTER TABLE mes_snapshots ADD COLUMN IF NOT EXISTS normalized jsonb;
