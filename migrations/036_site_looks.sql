-- No-repeat rule (owner 2026-12-08): a purchased site's look and photos are not reused within a radius.
ALTER TABLE prospects ADD COLUMN IF NOT EXISTS lat double precision, ADD COLUMN IF NOT EXISTS lng double precision;
CREATE TABLE IF NOT EXISTS site_looks (
  prospect_id bigint PRIMARY KEY REFERENCES prospects(id),
  lat double precision,
  lng double precision,
  layout text NOT NULL,
  font text NOT NULL,
  accent text NOT NULL,
  photos text[] NOT NULL DEFAULT '{}',
  locked_at timestamptz NOT NULL DEFAULT now()
);
