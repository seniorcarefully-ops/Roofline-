-- Facts the business states on its own website, each with an exact quote and source page.
ALTER TABLE prospects ADD COLUMN site_facts jsonb;
