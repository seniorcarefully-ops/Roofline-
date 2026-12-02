-- Owner (Micah) login for the pipeline page: emailed one-time links to OWNER_EMAIL only.
CREATE TABLE owner_tokens (token_hash text PRIMARY KEY, expires_at timestamptz NOT NULL, used_at timestamptz);
CREATE TABLE owner_sessions (id_hash text PRIMARY KEY, expires_at timestamptz NOT NULL);
