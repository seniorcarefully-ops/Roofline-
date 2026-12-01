-- Google PageSpeed (mobile) results: the prospect's current site and our new preview.
ALTER TABLE prospects ADD COLUMN page_speed jsonb;
ALTER TABLE previews ADD COLUMN page_speed jsonb;
