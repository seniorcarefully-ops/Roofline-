-- Undo: what the site looked like before a request, and any images it added.
ALTER TABLE change_requests ADD COLUMN before_overrides jsonb;
ALTER TABLE change_requests ADD COLUMN added_assets text[];
ALTER TABLE change_requests DROP CONSTRAINT change_requests_status_check;
ALTER TABLE change_requests ADD CONSTRAINT change_requests_status_check CHECK (status IN ('open','in_progress','done','declined','undone'));
