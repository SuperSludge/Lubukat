PRAGMA foreign_keys = ON;

CREATE TABLE libraries (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  catalog_provider TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1))
);

INSERT INTO libraries (id, name, catalog_provider, enabled)
VALUES ('ludesch', 'Bücherei Ludesch', 'litterare', 1);

CREATE TABLE catalog_items (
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
  PRIMARY KEY (library_id, source_item_id),
  FOREIGN KEY (library_id) REFERENCES libraries(id)
);

CREATE INDEX idx_catalog_title ON catalog_items(library_id, title);
CREATE INDEX idx_catalog_isbn ON catalog_items(library_id, isbn);
CREATE INDEX idx_catalog_media_type ON catalog_items(library_id, media_type);

CREATE TABLE recommendations (
  library_id TEXT NOT NULL,
  source_item_id TEXT NOT NULL,
  target_item_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  content_score REAL NOT NULL,
  final_score REAL NOT NULL,
  reasons_json TEXT NOT NULL DEFAULT '[]',
  PRIMARY KEY (library_id, source_item_id, target_item_id),
  UNIQUE (library_id, source_item_id, position),
  FOREIGN KEY (library_id, source_item_id) REFERENCES catalog_items(library_id, source_item_id),
  FOREIGN KEY (library_id, target_item_id) REFERENCES catalog_items(library_id, source_item_id)
);
CREATE INDEX idx_recommendations_source ON recommendations(library_id, source_item_id, position);
