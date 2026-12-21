-- Persist the feature-level scores and overlap details used by the recommender.
ALTER TABLE recommendations ADD COLUMN match_json TEXT NOT NULL DEFAULT '{}';
ALTER TABLE recommendations_staging ADD COLUMN match_json TEXT NOT NULL DEFAULT '{}';
