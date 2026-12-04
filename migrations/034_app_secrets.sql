-- Values created by setup jobs on the server (e.g. the live Stripe webhook signing secret), so nobody copies them by hand.
-- Environment variables, when set, take precedence.
CREATE TABLE IF NOT EXISTS app_secrets (
  name        text PRIMARY KEY,
  value       text NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);
