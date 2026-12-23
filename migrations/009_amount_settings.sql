-- Amount settings restart from an empty list; models now come from the live configuration.
DELETE FROM site_model_prices;

-- "Amount settings and view" is one grant: pricing.view folds into pricing.manage.
UPDATE user_sites SET permissions = (
  SELECT COALESCE(json_agg(DISTINCT CASE WHEN p = 'pricing.view' THEN 'pricing.manage' ELSE p END), '[]'::json)::text
  FROM json_array_elements_text(permissions::json) p
) WHERE permissions LIKE '%pricing.view%';
UPDATE system_site_grants SET permissions = (
  SELECT COALESCE(json_agg(DISTINCT CASE WHEN p = 'pricing.view' THEN 'pricing.manage' ELSE p END), '[]'::json)::text
  FROM json_array_elements_text(permissions::json) p
) WHERE permissions LIKE '%pricing.view%';
