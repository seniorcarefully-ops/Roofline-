-- Customers' own domains, connected to their live site.
CREATE TABLE customer_domains (
  id           bigserial PRIMARY KEY,
  customer_id  bigint NOT NULL REFERENCES customers(id),
  domain       text NOT NULL UNIQUE,            -- apex, lowercase (www handled automatically)
  render_id    text,
  status       text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','live','failed','removed')),
  last_error   text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  live_at      timestamptz
);
CREATE INDEX customer_domains_customer ON customer_domains(customer_id);
ALTER TABLE customers ADD COLUMN welcome_sent_at timestamptz;
