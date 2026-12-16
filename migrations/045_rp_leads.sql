-- Readypin prospect lists from free public new-business data. Phone-only leads go to the call list, email leads to the email list.
CREATE TABLE IF NOT EXISTS rp_leads (
  id            bigserial PRIMARY KEY,
  source        text NOT NULL CHECK (source IN ('wa_lni','ct_registry')),
  source_id     text NOT NULL,
  list          text NOT NULL CHECK (list IN ('call','email')),
  business_name text NOT NULL,
  owner_name    text,
  first_name    text,
  phone         text,
  email         text,
  address       text,
  city          text,
  state         text,
  zip           text,
  kind          text,
  formed_on     date,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source, source_id)
);
CREATE INDEX IF NOT EXISTS rp_leads_list ON rp_leads (list, formed_on DESC);
ALTER TABLE rp_calls ADD COLUMN IF NOT EXISTS lead_id bigint REFERENCES rp_leads(id) ON DELETE SET NULL;
