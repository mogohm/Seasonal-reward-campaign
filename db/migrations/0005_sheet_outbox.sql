-- Marketing review 22 Dec 2026: every committed draw is also sent to the marketing collection sheet.
-- The draw itself never waits for the sheet: it only queues one row here, in the same transaction.
-- A separate step sends queued rows and marks them SENT. Additive only.
BEGIN;
CREATE TABLE sheet_outbox(
  draw_id uuid PRIMARY KEY REFERENCES draws(id),
  campaign_id uuid NOT NULL REFERENCES campaigns(id),
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','SENT')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  CHECK ((status = 'SENT') = (sent_at IS NOT NULL))
);
CREATE INDEX sheet_outbox_pending_idx ON sheet_outbox(campaign_id, created_at) WHERE status = 'PENDING';
COMMIT;
