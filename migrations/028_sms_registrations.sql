-- Business details each texting customer gives us for US carrier (A2P 10DLC) registration.
-- status: ready = details complete, waiting to be submitted; submitted/approved/rejected come from the carrier process.
CREATE TABLE sms_registrations (
  customer_id bigint PRIMARY KEY REFERENCES customers(id),
  details     jsonb NOT NULL DEFAULT '{}',
  status      text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','ready','submitted','approved','rejected')),
  last_error  text,
  updated_at  timestamptz NOT NULL DEFAULT now()
);
