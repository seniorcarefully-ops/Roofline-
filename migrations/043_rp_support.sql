-- Readypin support inbox: every customer email, change request and cancellation that needs a person.
CREATE TABLE IF NOT EXISTS rp_support (
  id          bigserial PRIMARY KEY,
  kind        text NOT NULL CHECK (kind IN ('email','change','cancel')),
  prospect_id bigint REFERENCES prospects(id) ON DELETE SET NULL,
  from_addr   text,
  subject     text,
  body        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  done_at     timestamptz,
  done_note   text
);
CREATE INDEX IF NOT EXISTS rp_support_open ON rp_support (created_at) WHERE done_at IS NULL;
