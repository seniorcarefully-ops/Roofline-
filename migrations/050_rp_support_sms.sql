ALTER TABLE rp_support DROP CONSTRAINT IF EXISTS rp_support_kind_check;
ALTER TABLE rp_support ADD CONSTRAINT rp_support_kind_check CHECK (kind IN ('email','change','cancel','sms'));
