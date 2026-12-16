-- Readypin cold calls: one row per call. Interested calls link to the sign-up they created and record the text we sent.
CREATE TABLE IF NOT EXISTS rp_calls (
  id            bigserial PRIMARY KEY,
  business_name text NOT NULL,
  phone         text NOT NULL,
  place_id      text,
  outcome       text NOT NULL CHECK (outcome IN ('no_answer','voicemail','not_interested','call_back','interested')),
  note          text,
  callback_at   timestamptz,
  prospect_id   bigint REFERENCES prospects(id) ON DELETE SET NULL,
  flow_id       bigint REFERENCES start_flows(id) ON DELETE SET NULL,
  sms_status    text CHECK (sms_status IN ('sent','not_set_up','failed','no_consent')),
  sms_error     text,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rp_calls_time ON rp_calls (created_at DESC);
