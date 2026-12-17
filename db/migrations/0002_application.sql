-- Application additions on top of the reviewed baseline (0001). Additive only.
BEGIN;
ALTER TABLE campaigns ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE rewards ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE eligibilities ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE draws ADD COLUMN gift_no smallint;
ALTER TABLE terms_versions ADD COLUMN published_by uuid;

-- Admin authentication (local credential provider; see docs/07-implementation-decisions.md).
ALTER TABLE admin_users ADD COLUMN display_name text;
ALTER TABLE admin_users ADD COLUMN platform_admin boolean NOT NULL DEFAULT false;
ALTER TABLE admin_users ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
CREATE TABLE admin_credentials(admin_id uuid PRIMARY KEY REFERENCES admin_users(id), password_hash text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE admin_sessions(id uuid PRIMARY KEY, token_hash text UNIQUE NOT NULL, admin_id uuid NOT NULL REFERENCES admin_users(id), expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), revoked_at timestamptz);

-- Audit context.
ALTER TABLE audit_events ADD COLUMN actor_roles text;
ALTER TABLE audit_events ADD COLUMN request_id text;
CREATE INDEX audit_admin_created ON audit_events(admin_id, created_at DESC);

-- Short-lived import preview rows (contain PII; purged after commit/expiry).
CREATE TABLE import_rows(
 batch_id uuid NOT NULL REFERENCES import_batches(id) ON DELETE CASCADE, seq integer NOT NULL,
 file_index integer NOT NULL, row_no integer NOT NULL,
 brand_id text, mobile_raw text, normalized_mobile text, chances integer, chances_raw text,
 status text NOT NULL CHECK(status IN ('NEW','UNCHANGED','DUPLICATE','INVALID','CONFLICT','IMPORTED')),
 reasons jsonb NOT NULL DEFAULT '[]', PRIMARY KEY(batch_id, seq));
ALTER TABLE import_batches ADD COLUMN preview_version bigint NOT NULL DEFAULT 1;

-- Shared (non process-memory) fixed-window rate limiter. Buckets are keyed hashes, never raw identifiers.
CREATE TABLE rate_limits(bucket text NOT NULL, window_start timestamptz NOT NULL, hits integer NOT NULL, PRIMARY KEY(bucket, window_start));

CREATE INDEX draws_customer ON draws(campaign_id, customer_id, chance_no);
CREATE INDEX sessions_expires ON sessions(expires_at);
CREATE INDEX eligibilities_customer ON eligibilities(customer_id);

-- Defence in depth: published terms and committed draw facts are immutable.
CREATE FUNCTION forbid_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'immutable row in %', TG_TABLE_NAME USING ERRCODE = 'restrict_violation'; END $$;
CREATE TRIGGER terms_versions_immutable BEFORE UPDATE OR DELETE ON terms_versions FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE FUNCTION draws_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'draws cannot be deleted' USING ERRCODE = 'restrict_violation'; END IF;
 IF (NEW.reference_id, NEW.campaign_id, NEW.customer_id, NEW.chance_no, NEW.intent_id, NEW.idempotency_key, NEW.outcome, NEW.config_version, NEW.reward_snapshot, NEW.pool_snapshot, NEW.created_at)
    IS DISTINCT FROM (OLD.reference_id, OLD.campaign_id, OLD.customer_id, OLD.chance_no, OLD.intent_id, OLD.idempotency_key, OLD.outcome, OLD.config_version, OLD.reward_snapshot, OLD.pool_snapshot, OLD.created_at)
    OR NEW.reward_id IS DISTINCT FROM OLD.reward_id THEN
  RAISE EXCEPTION 'committed draw facts are immutable' USING ERRCODE = 'restrict_violation';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER draws_immutable BEFORE UPDATE OR DELETE ON draws FOR EACH ROW EXECUTE FUNCTION draws_guard();
CREATE TRIGGER audit_immutable BEFORE UPDATE OR DELETE ON audit_events FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER claims_history_immutable BEFORE UPDATE OR DELETE ON claims_history FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
COMMIT;
