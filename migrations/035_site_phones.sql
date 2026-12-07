-- Phone numbers published on the business's own website (10 digits, most used first). Compared with the Google listing.
ALTER TABLE prospects ADD COLUMN IF NOT EXISTS site_phones text[];
