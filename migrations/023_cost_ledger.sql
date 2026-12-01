-- Estimated cost of every paid API call, for growth-scaled budgets.
CREATE TABLE cost_ledger (
  id         bigserial PRIMARY KEY,
  vendor     text NOT NULL,
  cents      numeric(12,4) NOT NULL,
  what       text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX cost_ledger_month ON cost_ledger (created_at, vendor);
