-- Readypin "build and send": every site link the owner approved and sent, by email or text, to whom, and how it went.
CREATE TABLE IF NOT EXISTS rp_sends (
  id         bigserial PRIMARY KEY,
  flow_id    bigint NOT NULL REFERENCES start_flows(id) ON DELETE CASCADE,
  lead_id    bigint REFERENCES rp_leads(id) ON DELETE SET NULL,
  channel    text NOT NULL CHECK (channel IN ('email','sms')),
  to_addr    text NOT NULL,
  body       text NOT NULL,
  status     text NOT NULL CHECK (status IN ('sent','failed','blocked')),
  error      text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rp_sends_flow ON rp_sends (flow_id);
ALTER TABLE rp_leads ADD COLUMN IF NOT EXISTS flow_id bigint REFERENCES start_flows(id) ON DELETE SET NULL;
