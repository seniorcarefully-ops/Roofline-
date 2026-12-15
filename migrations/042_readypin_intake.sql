-- Readypin sign-ups that start from a score report or an owner call, not a Roofline preview.
ALTER TABLE start_flows ADD COLUMN IF NOT EXISTS gscore_token text REFERENCES gscores(token) ON DELETE SET NULL;
ALTER TABLE start_flows ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'preview' CHECK (source IN ('preview','score','call'));
