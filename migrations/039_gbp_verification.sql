-- Instant verification: Google's code is entered on our page (owner decision 2026-12-12).
ALTER TABLE start_flows ADD COLUMN IF NOT EXISTS verification_name text,
  ADD COLUMN IF NOT EXISTS code_tries integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS code_resends integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS owner_invited_at timestamptz;
CREATE INDEX IF NOT EXISTS start_flows_location_idx ON start_flows(gbp_location_id);
