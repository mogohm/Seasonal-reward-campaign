-- Proposed PostgreSQL baseline, apply only to a disposable local DB after review.
-- IDs are generated securely by application; timestamps UTC timestamptz.
BEGIN;
CREATE TABLE campaigns (
 id uuid PRIMARY KEY, slug text UNIQUE NOT NULL, title text NOT NULL, theme_key text NOT NULL,
 status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','ACTIVE','PAUSED','ENDED','MAINTENANCE')),
 start_at timestamptz, end_at_exclusive timestamptz, current_terms_version text,
 reward_mode text CHECK(reward_mode IN ('GUARANTEED','ALLOW_NO_REWARD')),
 redistribution text CHECK(redistribution IN ('RENORMALIZE')),
 no_reward_weight integer CHECK(no_reward_weight >= 0), config jsonb NOT NULL DEFAULT '{}',
 config_version bigint NOT NULL DEFAULT 1, approved_at timestamptz, approved_by text,
 CHECK(end_at_exclusive IS NULL OR start_at IS NULL OR end_at_exclusive > start_at),
 CHECK(status <> 'ACTIVE' OR (start_at IS NOT NULL AND end_at_exclusive IS NOT NULL AND current_terms_version IS NOT NULL AND reward_mode IS NOT NULL AND redistribution IS NOT NULL AND approved_at IS NOT NULL AND approved_by IS NOT NULL)),
 CHECK(reward_mode IS DISTINCT FROM 'ALLOW_NO_REWARD' OR (no_reward_weight IS NOT NULL AND no_reward_weight > 0))
);
CREATE TABLE terms_versions(campaign_id uuid REFERENCES campaigns(id), version text, terms_text text NOT NULL, privacy_text text NOT NULL, published_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(campaign_id,version));
ALTER TABLE campaigns ADD CONSTRAINT fk_current_terms FOREIGN KEY(id,current_terms_version) REFERENCES terms_versions(campaign_id,version);
CREATE TABLE customers(id uuid PRIMARY KEY, brand_id text UNIQUE NOT NULL CHECK(length(trim(brand_id))>0), normalized_mobile text NOT NULL CHECK(normalized_mobile ~ '^0[689][0-9]{8}$'), source text, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE eligibilities(campaign_id uuid REFERENCES campaigns(id), customer_id uuid REFERENCES customers(id), total_chances integer NOT NULL CHECK(total_chances>=0), used_chances integer NOT NULL DEFAULT 0 CHECK(used_chances>=0), status text NOT NULL DEFAULT 'ELIGIBLE' CHECK(status IN ('ELIGIBLE','BLOCKED')), version bigint NOT NULL DEFAULT 1, PRIMARY KEY(campaign_id,customer_id), CHECK(used_chances<=total_chances));
CREATE TABLE sessions(id uuid PRIMARY KEY, token_hash text UNIQUE NOT NULL, campaign_id uuid NOT NULL REFERENCES campaigns(id), customer_id uuid REFERENCES customers(id), expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), revoked_at timestamptz, UNIQUE(id,campaign_id));
CREATE TABLE terms_acceptances(id uuid PRIMARY KEY, campaign_id uuid NOT NULL, session_id uuid NOT NULL, customer_id uuid REFERENCES customers(id), terms_version text NOT NULL, accepted_at timestamptz NOT NULL DEFAULT now(), FOREIGN KEY(campaign_id,terms_version) REFERENCES terms_versions(campaign_id,version), FOREIGN KEY(session_id,campaign_id) REFERENCES sessions(id,campaign_id));
CREATE TABLE rewards(id uuid PRIMARY KEY, campaign_id uuid NOT NULL REFERENCES campaigns(id), name text NOT NULL, display_value text NOT NULL, conditions text NOT NULL, image_path text, tier text, weight integer NOT NULL CHECK(weight>=0), stock_total integer NOT NULL CHECK(stock_total>=0), stock_remaining integer NOT NULL CHECK(stock_remaining>=0 AND stock_remaining<=stock_total), locked boolean NOT NULL DEFAULT false, active boolean NOT NULL DEFAULT false, visible boolean NOT NULL DEFAULT true, version bigint NOT NULL DEFAULT 1, UNIQUE(campaign_id,id));
CREATE TABLE draw_intents(id uuid PRIMARY KEY, campaign_id uuid NOT NULL, customer_id uuid NOT NULL, chance_no integer NOT NULL CHECK(chance_no>0), created_at timestamptz NOT NULL DEFAULT now(), acknowledged_at timestamptz, FOREIGN KEY(campaign_id,customer_id) REFERENCES eligibilities(campaign_id,customer_id), UNIQUE(campaign_id,customer_id,chance_no), UNIQUE(id,campaign_id,customer_id,chance_no));
CREATE TABLE draws(id uuid PRIMARY KEY, reference_id text UNIQUE NOT NULL, campaign_id uuid NOT NULL, customer_id uuid NOT NULL, chance_no integer NOT NULL, intent_id uuid NOT NULL UNIQUE, idempotency_key text NOT NULL, reward_id uuid, outcome text NOT NULL CHECK(outcome IN ('COUPON','NO_REWARD')), claim_status text NOT NULL CHECK(claim_status IN ('PENDING','CLAIMED','DELIVERED','CANCELLED','NOT_APPLICABLE')), config_version bigint NOT NULL, reward_snapshot jsonb NOT NULL, pool_snapshot jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), version bigint NOT NULL DEFAULT 1,
 FOREIGN KEY(intent_id,campaign_id,customer_id,chance_no) REFERENCES draw_intents(id,campaign_id,customer_id,chance_no), FOREIGN KEY(campaign_id,reward_id) REFERENCES rewards(campaign_id,id), UNIQUE(campaign_id,customer_id,chance_no), UNIQUE(campaign_id,customer_id,idempotency_key), CHECK((outcome='COUPON' AND reward_id IS NOT NULL AND claim_status <> 'NOT_APPLICABLE') OR (outcome='NO_REWARD' AND reward_id IS NULL AND claim_status='NOT_APPLICABLE')));
CREATE TABLE admin_users(id uuid PRIMARY KEY, auth_subject text UNIQUE NOT NULL, active boolean NOT NULL DEFAULT true);
CREATE TABLE admin_grants(admin_id uuid REFERENCES admin_users(id), campaign_id uuid REFERENCES campaigns(id), role text CHECK(role IN ('OWNER','OPERATION','CS','AUDITOR','EXPORTER')), PRIMARY KEY(admin_id,campaign_id,role));
CREATE TABLE claims_history(id uuid PRIMARY KEY, draw_id uuid NOT NULL REFERENCES draws(id), admin_id uuid NOT NULL REFERENCES admin_users(id), old_status text NOT NULL, new_status text NOT NULL, reason text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE import_batches(id uuid PRIMARY KEY, campaign_id uuid NOT NULL REFERENCES campaigns(id), admin_id uuid NOT NULL REFERENCES admin_users(id), checksum text NOT NULL, mapping jsonb NOT NULL, status text NOT NULL CHECK(status IN ('PREVIEW','COMMITTED','REJECTED','EXPIRED')), stats jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now(), committed_at timestamptz, expires_at timestamptz NOT NULL, UNIQUE(campaign_id,checksum));
CREATE TABLE import_files(id uuid PRIMARY KEY, batch_id uuid NOT NULL REFERENCES import_batches(id), filename text NOT NULL, file_hash text NOT NULL, row_count integer NOT NULL CHECK(row_count>=0));
-- Keep preview row PII in encrypted short-lived storage, purge after approved retention period.
CREATE TABLE audit_events(id uuid PRIMARY KEY, campaign_id uuid REFERENCES campaigns(id), admin_id uuid REFERENCES admin_users(id), action text NOT NULL, entity_type text NOT NULL, entity_id text, redacted_changes jsonb NOT NULL DEFAULT '{}', reason text, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX draws_campaign_created ON draws(campaign_id,created_at DESC);
CREATE INDEX draws_campaign_claim ON draws(campaign_id,claim_status);
CREATE INDEX customer_mobile ON customers(normalized_mobile);
CREATE INDEX acceptances_customer_version ON terms_acceptances(campaign_id,customer_id,terms_version);
CREATE INDEX audit_campaign_created ON audit_events(campaign_id,created_at DESC);
COMMIT;
-- App must enforce approved settings, current terms, immutable snapshots, admin RBAC,
-- stable intent issuance and acknowledgement, campaign lock ordering, audit and atomic transactions.
-- DDL is proposed, not a substitute for implementation / DB integration tests.
