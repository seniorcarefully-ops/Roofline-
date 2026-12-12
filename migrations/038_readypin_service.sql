-- Readypin $99 plan is a subscription service too (owner decision 2026-12-11).
ALTER TABLE subscriptions DROP CONSTRAINT IF EXISTS subscriptions_service_check;
ALTER TABLE subscriptions ADD CONSTRAINT subscriptions_service_check CHECK (service IN ('website','sms','marketing','readypin'));
