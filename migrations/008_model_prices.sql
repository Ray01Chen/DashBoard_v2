ALTER TABLE user_sites DROP CONSTRAINT user_sites_role_check;
ALTER TABLE user_sites ADD CONSTRAINT user_sites_role_check
  CHECK (role IN ('site_admin', 'site_user', 'user'));

CREATE TABLE site_model_prices (
  site_id integer NOT NULL REFERENCES sites(id),
  model text NOT NULL,
  usd_cents bigint NOT NULL CHECK (usd_cents BETWEEN 0 AND 99999999999),
  PRIMARY KEY (site_id, model)
);
