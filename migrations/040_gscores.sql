-- Google profile score reports (public score page, audits, existing-business audits).
CREATE TABLE IF NOT EXISTS gscores (
  id bigserial PRIMARY KEY,
  token text NOT NULL UNIQUE,
  place_id text NOT NULL,
  prospect_id bigint REFERENCES prospects(id),
  score int,
  report jsonb NOT NULL,
  claim_name text, claim_email text, claim_phone text, claim_consent text, claim_ip text, claimed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS gscores_place ON gscores(place_id, created_at DESC);
CREATE INDEX IF NOT EXISTS gscores_prospect ON gscores(prospect_id);
