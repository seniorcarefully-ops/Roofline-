-- Where a customer's website leads go (editable in the dashboard), and the leads themselves.
ALTER TABLE customers ADD COLUMN lead_email text;
ALTER TABLE customers ADD COLUMN lead_phone text;

CREATE TABLE leads (
  id            bigserial PRIMARY KEY,
  prospect_id   bigint NOT NULL REFERENCES prospects(id),
  customer_id   bigint REFERENCES customers(id),
  service       text,
  name          text NOT NULL,
  phone         text NOT NULL,
  zip           text,
  message       text,
  page_url      text,
  consent_text  text NOT NULL,          -- exact wording shown under the form
  ip_hash       text,
  email_to      text,
  email_status  text NOT NULL DEFAULT 'pending' CHECK (email_status IN ('pending','sent','failed','no_recipient')),
  email_id      text,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX leads_prospect ON leads(prospect_id, created_at DESC);
