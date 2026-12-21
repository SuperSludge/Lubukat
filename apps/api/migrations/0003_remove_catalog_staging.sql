-- Catalog imports now write directly to catalog_items.
-- Keep recommendations_staging and catalog_import_guard for the recommender pipeline.
DROP TABLE IF EXISTS catalog_items_staging;
