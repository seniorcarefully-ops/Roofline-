-- Owner decision 2026-12-14 (over budget): hard stop on paid API calls. Only the owner turns it off.
ALTER TABLE settings ADD COLUMN IF NOT EXISTS spend_frozen boolean NOT NULL DEFAULT false;
UPDATE settings SET spend_frozen = true;
