-- N8TH Secret Santa brief (20 Dec 2026). Additive only; existing campaigns behave exactly as before.
--  * customers.nickname      : second identifier the brief verifies together with the phone (case-sensitive).
--  * rewards.available_from / available_until / daily_cap : a prize can be released on given days and spread over days.
--  * redistribution TO_NO_REWARD : the weight of a prize that is not available right now goes to "no reward",
--    so the configured win rates stay absolute instead of being renormalised onto the other prizes.
BEGIN;
ALTER TABLE customers ADD COLUMN nickname text CHECK (nickname IS NULL OR (length(nickname) BETWEEN 1 AND 64));
CREATE INDEX customers_nickname_idx ON customers(nickname) WHERE nickname IS NOT NULL;
ALTER TABLE import_rows ADD COLUMN nickname text;
ALTER TABLE rewards ADD COLUMN available_from timestamptz;
ALTER TABLE rewards ADD COLUMN available_until timestamptz;
ALTER TABLE rewards ADD COLUMN daily_cap integer CHECK (daily_cap IS NULL OR daily_cap > 0);
ALTER TABLE rewards ADD CONSTRAINT rewards_window_order CHECK (available_from IS NULL OR available_until IS NULL OR available_until > available_from);
ALTER TABLE campaigns DROP CONSTRAINT campaigns_redistribution_check;
ALTER TABLE campaigns ADD CONSTRAINT campaigns_redistribution_check CHECK (redistribution IN ('RENORMALIZE','TO_NO_REWARD'));
ALTER TABLE campaigns ADD CONSTRAINT campaigns_to_no_reward_needs_mode CHECK (redistribution IS DISTINCT FROM 'TO_NO_REWARD' OR reward_mode = 'ALLOW_NO_REWARD');
COMMIT;
