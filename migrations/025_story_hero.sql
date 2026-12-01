-- Customer images can be the top (hero) background or the photo beside "Our story".
ALTER TABLE customer_assets DROP CONSTRAINT customer_assets_kind_check;
ALTER TABLE customer_assets ADD CONSTRAINT customer_assets_kind_check CHECK (kind IN ('photo','logo','team','gallery','hero','story'));
