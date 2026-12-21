-- Temporary import tables keep the currently active catalog untouched
-- until the complete replacement has been loaded and validated.
CREATE TABLE catalog_items_staging (
  batch_id TEXT NOT NULL,
  library_id TEXT NOT NULL,
  source_item_id TEXT NOT NULL,
  title TEXT NOT NULL,
  media_type TEXT,
  author TEXT,
  isbn TEXT,
  description TEXT,
  cover_url TEXT,
  subjects_json TEXT NOT NULL DEFAULT '[]',
  systematik TEXT,
  raw_json TEXT NOT NULL,
  PRIMARY KEY (batch_id, library_id, source_item_id)
);

CREATE INDEX idx_catalog_items_staging_batch
  ON catalog_items_staging(batch_id, library_id);

CREATE TABLE recommendations_staging (
  batch_id TEXT NOT NULL,
  library_id TEXT NOT NULL,
  source_item_id TEXT NOT NULL,
  target_item_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  content_score REAL NOT NULL,
  final_score REAL NOT NULL,
  reasons_json TEXT NOT NULL DEFAULT '[]',
  PRIMARY KEY (batch_id, library_id, source_item_id, target_item_id),
  UNIQUE (batch_id, library_id, source_item_id, position)
);

CREATE INDEX idx_recommendations_staging_batch
  ON recommendations_staging(batch_id, library_id);

-- The CHECK constraint makes the final activation transaction fail atomically
-- if either staged row count differs from the generated manifest.
CREATE TABLE catalog_import_guard (
  batch_id TEXT PRIMARY KEY,
  valid INTEGER NOT NULL CHECK (valid = 1)
);
