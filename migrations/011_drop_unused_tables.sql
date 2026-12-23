-- Tables nothing reads or writes any more: archived legacy settings and import
-- previews, retired MO order tracking, retired manual adjustments and the
-- legacy revision counters. Their data is removed with them.
DROP TABLE IF EXISTS archived_app_settings;
DROP TABLE IF EXISTS archived_import_previews;
DROP TABLE IF EXISTS mes_line_orders;
DROP TABLE IF EXISTS mes_station_orders;
DROP TABLE IF EXISTS production_adjustments;
DROP TABLE IF EXISTS record_revisions;
