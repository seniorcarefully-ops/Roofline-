-- Settings for the AI missed-call texting add-on (what it may say, prices policy, owner name).
CREATE TABLE sms_profiles (
  customer_id bigint PRIMARY KEY REFERENCES customers(id),
  profile     jsonb NOT NULL DEFAULT '{}',
  updated_at  timestamptz NOT NULL DEFAULT now()
);
