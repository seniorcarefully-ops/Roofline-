-- Photos and logos customers upload in their dashboard. Stored in Postgres (Render disks are ephemeral).
CREATE TABLE customer_assets (
  id          bigserial PRIMARY KEY,
  customer_id bigint NOT NULL REFERENCES customers(id),
  kind        text NOT NULL CHECK (kind IN ('photo','logo')),
  key         text NOT NULL UNIQUE,          -- random public id used in URLs
  mime        text NOT NULL CHECK (mime IN ('image/jpeg','image/png','image/webp')),
  bytes       bytea NOT NULL,
  width       int,
  height      int,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX customer_assets_customer ON customer_assets(customer_id, kind, created_at);
