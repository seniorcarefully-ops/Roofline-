-- Readypin "get on Google Maps" flow (owner decision 2026-12-11): approve site -> details survey -> save card ($0) -> Google verification -> first charge.
CREATE TABLE IF NOT EXISTS start_flows (
  id bigserial PRIMARY KEY,
  prospect_id bigint NOT NULL UNIQUE REFERENCES prospects(id),
  token text NOT NULL UNIQUE,
  step text NOT NULL DEFAULT 'site' CHECK (step IN ('site','details','card','verify','live','closed')),
  rounds jsonb NOT NULL DEFAULT '[]',
  rounds_day date,
  rounds_today integer NOT NULL DEFAULT 0,
  approved_round integer, approved_style integer, approved_look jsonb, approved_at timestamptz,
  prefill jsonb NOT NULL DEFAULT '{}',
  answers jsonb NOT NULL DEFAULT '{}',
  consent_text text, consent_at timestamptz, consent_ip text,
  details_confirmed_at timestamptz,
  stripe_customer_id text, setup_session_id text, payment_method_id text, livemode boolean, card_saved_at timestamptz,
  gbp_status text NOT NULL DEFAULT 'not_started'
    CHECK (gbp_status IN ('not_started','waiting_api_access','existing_needs_access','created','verification_pending','verified','failed')),
  gbp_location_id text, verification_method text, owner_says_done_at timestamptz, verified_at timestamptz,
  subscription_id text, charge_state text NOT NULL DEFAULT 'none' CHECK (charge_state IN ('none','pending','charged','failed')),
  charge_error text, charged_at timestamptz,
  reminders_sent integer NOT NULL DEFAULT 0, last_reminder_at timestamptz, stuck_alerted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
