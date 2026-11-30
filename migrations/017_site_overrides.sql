-- Customer-requested site changes, applied on top of the gathered facts (provenance: change request id).
ALTER TABLE prospects ADD COLUMN site_overrides jsonb NOT NULL DEFAULT '{}';
ALTER TABLE change_requests ADD COLUMN ops jsonb;
