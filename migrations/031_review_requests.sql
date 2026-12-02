-- Google review requests (part of the $200 texting bundle). One request + one reminder per person, ever.
CREATE TABLE review_contacts (
  id          bigserial PRIMARY KEY,
  customer_id bigint NOT NULL REFERENCES customers(id),
  name        text,
  email       text,
  phone       text,
  source      text NOT NULL CHECK (source IN ('import','job')),
  status      text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sent','reminded','opted_out','failed','not_sent_test')),
  token       text NOT NULL UNIQUE,
  sent_at     timestamptz,
  reminded_at timestamptz,
  last_error  text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX review_contacts_email_uq ON review_contacts(customer_id, lower(email)) WHERE email IS NOT NULL;
CREATE INDEX review_contacts_queue ON review_contacts(status, created_at);
