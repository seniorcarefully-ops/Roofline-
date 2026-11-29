-- Customer dashboard: passwordless login, sessions, change requests, referrals.
CREATE TABLE login_tokens (
  token_hash  text PRIMARY KEY,
  customer_id bigint NOT NULL REFERENCES customers(id),
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz
);
CREATE TABLE sessions (
  id_hash     text PRIMARY KEY,
  customer_id bigint NOT NULL REFERENCES customers(id),
  expires_at  timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE change_requests (
  id          bigserial PRIMARY KEY,
  customer_id bigint NOT NULL REFERENCES customers(id),
  body        text NOT NULL,
  status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','done','declined')),
  note        text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE customers ADD COLUMN referral_code text UNIQUE;
CREATE TABLE referrals (
  id                   bigserial PRIMARY KEY,
  referrer_customer_id bigint NOT NULL REFERENCES customers(id),
  referred_customer_id bigint UNIQUE REFERENCES customers(id),
  status               text NOT NULL DEFAULT 'signed_up' CHECK (status IN ('signed_up','credited','canceled')),
  created_at           timestamptz NOT NULL DEFAULT now()
);
