-- Team and gallery images (with captions), and 6-digit login codes for the installable app.
ALTER TABLE customer_assets DROP CONSTRAINT customer_assets_kind_check;
ALTER TABLE customer_assets ADD CONSTRAINT customer_assets_kind_check CHECK (kind IN ('photo','logo','team','gallery'));
ALTER TABLE customer_assets ADD COLUMN caption text;

ALTER TABLE login_tokens ADD COLUMN code_hash text;
ALTER TABLE login_tokens ADD COLUMN attempts int NOT NULL DEFAULT 0;
