CREATE TABLE production_adjustments (
  id uuid PRIMARY KEY,
  site_id bigint NOT NULL REFERENCES sites(id),
  request_id uuid NOT NULL,
  request_json text NOT NULL,
  production_date date NOT NULL,
  line_id text NOT NULL,
  group_id text NOT NULL,
  model text NOT NULL,
  mo text NOT NULL DEFAULT '',
  start_at timestamptz NOT NULL,
  delta integer NOT NULL CHECK (delta <> 0),
  raw_at_creation integer NOT NULL CHECK (raw_at_creation >= 0),
  result_at_creation integer NOT NULL CHECK (result_at_creation >= 0),
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  voided_by text,
  voided_at timestamptz,
  UNIQUE(site_id, request_id)
);
CREATE INDEX production_adjustments_scope ON production_adjustments(site_id, production_date, line_id, start_at);

CREATE TABLE production_issues (
  id uuid PRIMARY KEY,
  site_id bigint NOT NULL REFERENCES sites(id),
  request_id uuid NOT NULL,
  request_json text NOT NULL,
  production_date date NOT NULL,
  line_id text NOT NULL,
  group_id text,
  model text,
  mo text,
  start_at timestamptz NOT NULL,
  issue_id text NOT NULL,
  preset jsonb NOT NULL,
  description text NOT NULL DEFAULT '',
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  voided_by text,
  voided_at timestamptz,
  UNIQUE(site_id, request_id, issue_id)
);
CREATE INDEX production_issues_scope ON production_issues(site_id, production_date, line_id, start_at);
