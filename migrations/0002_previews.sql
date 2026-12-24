ALTER TABLE designs ADD COLUMN template_id TEXT;
ALTER TABLE designs ADD COLUMN region TEXT;
ALTER TABLE designs ADD COLUMN placement_json TEXT;
ALTER TABLE designs ADD COLUMN image_id TEXT;
ALTER TABLE designs ADD COLUMN customization_id TEXT;
ALTER TABLE designs ADD COLUMN mockups_json TEXT NOT NULL DEFAULT '[]';
