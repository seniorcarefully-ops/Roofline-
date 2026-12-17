-- Readypin leads: is the business already on Google? null = not checked yet. Only false shows on the lists.
ALTER TABLE rp_leads ADD COLUMN IF NOT EXISTS on_google boolean;
ALTER TABLE rp_leads ADD COLUMN IF NOT EXISTS google_match text;
ALTER TABLE rp_leads ADD COLUMN IF NOT EXISTS google_checked_at timestamptz;
