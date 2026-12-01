-- Free included domain: registered by us at Porkbun, owned by the customer (transfer on request).
ALTER TABLE customer_domains ADD COLUMN registered_by_us boolean NOT NULL DEFAULT false;
ALTER TABLE customer_domains ADD COLUMN cost_cents integer;
ALTER TABLE customer_domains ADD COLUMN registered_at timestamptz;
