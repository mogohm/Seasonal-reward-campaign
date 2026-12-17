-- V4 (17 Dec 2026): seven-step journey. A committed draw stays sealed until its owner taps the mystery coupon.
-- The reveal moment is presentation state, so it lives on draw_intents next to acknowledged_at; draws stay immutable.
-- Additive only. Draws whose result was already shown before this migration count as revealed.
BEGIN;
ALTER TABLE draw_intents ADD COLUMN revealed_at timestamptz;
UPDATE draw_intents SET revealed_at = acknowledged_at WHERE acknowledged_at IS NOT NULL;
ALTER TABLE draw_intents ADD CONSTRAINT draw_intents_ack_after_reveal CHECK (acknowledged_at IS NULL OR revealed_at IS NOT NULL);
COMMIT;
