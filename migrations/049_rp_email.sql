-- Readypin cold email: its own pause switch and wording approval, sent markers, and a replies inbox.
ALTER TABLE settings ADD COLUMN IF NOT EXISTS readypin_outreach_paused boolean NOT NULL DEFAULT true;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS readypin_email_approved text;
ALTER TABLE rp_leads ADD COLUMN IF NOT EXISTS queued_at timestamptz;
ALTER TABLE rp_leads ADD COLUMN IF NOT EXISTS email_variant text;
ALTER TABLE rp_leads ADD COLUMN IF NOT EXISTS emailed_at timestamptz;
CREATE TABLE IF NOT EXISTS rp_replies (
  id         bigserial PRIMARY KEY,
  lead_id    bigint REFERENCES rp_leads(id) ON DELETE SET NULL,
  email      text NOT NULL,
  kind       text NOT NULL CHECK (kind IN ('reply','stop','bounce','unsubscribe')),
  subject    text,
  body       text,
  provider_id text UNIQUE,
  eaccount   text,
  status     text NOT NULL DEFAULT 'open' CHECK (status IN ('open','done')),
  answer     text,
  created_at timestamptz NOT NULL DEFAULT now(),
  done_at    timestamptz
);
CREATE INDEX IF NOT EXISTS rp_replies_open ON rp_replies (status, created_at DESC);
