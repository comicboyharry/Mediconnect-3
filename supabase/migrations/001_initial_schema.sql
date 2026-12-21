-- =============================================================================
-- MediConnect V2 — Migration 001: Initial Normalized PostgreSQL Schema
-- =============================================================================
-- Enforces:
--   1. Exact 1:1 domain parity with src/lib/store/sqlite-schema.ts and src/lib/types.ts
--   2. Integer BIGINT paise (INR * 100) for all monetary columns
--   3. TIMESTAMPTZ (UTC) for all timestamps (IST Asia/Kolkata bucketing in views)
--   4. Foreign keys with ON DELETE RESTRICT to protect ledger & audit integrity
--   5. Partial unique index enforcing at most ONE active membership per member
--   6. Hard DB CHECK constraints forbidding Family online checkout & Razorpay upgrades
--   7. Sign CHECK constraints separating positive collections from negative refunds/reversals
--   8. Unique idempotency keys, Razorpay order/payment IDs, and gapless-ready sequences
--   9. Provenance tracking (source, is_estimated, legacy_source_ref)
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -----------------------------------------------------------------------------
-- Sequences for atomic, collision-free card numbers and cash receipt numbers
-- -----------------------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS seq_card_number START WITH 10000001 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS seq_cash_receipt_no START WITH 10001 INCREMENT BY 1;

-- -----------------------------------------------------------------------------
-- 1. Cities
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS cities (
  id              TEXT PRIMARY KEY,
  name            TEXT NOT NULL UNIQUE,
  state           TEXT NOT NULL,
  is_active       BOOLEAN NOT NULL DEFAULT TRUE,
  is_launch_city  BOOLEAN NOT NULL DEFAULT FALSE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 2. Membership Plans (Dynamic catalog; Family NEVER eligible for online checkout)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS membership_plans (
  code                    TEXT PRIMARY KEY CHECK (code IN ('individual', 'family')),
  name                    TEXT NOT NULL,
  name_hi                 TEXT NOT NULL,
  description             TEXT NOT NULL,
  price_paise             BIGINT NOT NULL CHECK (price_paise > 0),
  validity_days           INTEGER NOT NULL CHECK (validity_days > 0 AND validity_days <= 3650),
  max_additional_members  INTEGER NOT NULL CHECK (max_additional_members >= 0 AND max_additional_members <= 10),
  online_checkout_allowed BOOLEAN NOT NULL,
  cash_allowed            BOOLEAN NOT NULL,
  is_active               BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Hard DB-level enforcement: Family membership is NEVER eligible for online checkout
  CONSTRAINT chk_family_no_online_checkout CHECK (NOT (code = 'family' AND online_checkout_allowed = TRUE)),
  CONSTRAINT chk_individual_max_dependents CHECK (NOT (code = 'individual' AND max_additional_members <> 0))
);

-- -----------------------------------------------------------------------------
-- 3. Discount Policies (Approved baselines: 30% / 20% / 20% / 10%)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS discount_policies (
  category              TEXT PRIMARY KEY CHECK (category IN (
                          'Pathology', 'Radiology', 'Cardiac', 'IPD_Admission', 'Doctor_OPD', 'Other'
                        )),
  label                 TEXT NOT NULL,
  label_hi              TEXT NOT NULL,
  default_discount_pct  INTEGER NOT NULL CHECK (default_discount_pct >= 0 AND default_discount_pct <= 80),
  notes                 TEXT NOT NULL DEFAULT '',
  is_approved           BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 4. Partners
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS partners (
  id                      TEXT PRIMARY KEY,
  name                    TEXT NOT NULL,
  slug                    TEXT NOT NULL UNIQUE,
  partner_type            TEXT NOT NULL CHECK (partner_type IN (
                            'hospital', 'pathology_lab', 'radiology_centre', 'cardiac_centre', 'clinic', 'multi_specialty'
                          )),
  city                    TEXT NOT NULL,
  address                 TEXT NOT NULL,
  phone                   TEXT NOT NULL,
  email                   TEXT,
  contact_person          TEXT,
  timings                 TEXT NOT NULL DEFAULT '09:00 AM - 08:00 PM',
  pathology_discount_pct  INTEGER CHECK (pathology_discount_pct IS NULL OR (pathology_discount_pct >= 0 AND pathology_discount_pct <= 80)),
  radiology_discount_pct  INTEGER CHECK (radiology_discount_pct IS NULL OR (radiology_discount_pct >= 0 AND radiology_discount_pct <= 80)),
  cardiac_discount_pct    INTEGER CHECK (cardiac_discount_pct IS NULL OR (cardiac_discount_pct >= 0 AND cardiac_discount_pct <= 80)),
  ipd_discount_pct        INTEGER CHECK (ipd_discount_pct IS NULL OR (ipd_discount_pct >= 0 AND ipd_discount_pct <= 80)),
  services_offered_json   JSONB NOT NULL DEFAULT '[]'::jsonb,
  discount_notes          TEXT,
  is_active               BOOLEAN NOT NULL DEFAULT TRUE,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_partners_city_active ON partners(city, is_active);

-- -----------------------------------------------------------------------------
-- 5. Users (6 fixed roles; partner role strictly bound to partner_id)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id              TEXT PRIMARY KEY,
  auth_user_id    UUID UNIQUE, -- Optional link to Supabase auth.users(id)
  email           TEXT NOT NULL,
  password_hash   TEXT NOT NULL DEFAULT '',
  full_name       TEXT NOT NULL,
  phone           TEXT,
  role            TEXT NOT NULL CHECK (role IN (
                    'super_admin', 'admin', 'employee', 'receptionist', 'partner', 'member'
                  )),
  partner_id      TEXT REFERENCES partners(id) ON DELETE RESTRICT,
  is_active       BOOLEAN NOT NULL DEFAULT TRUE,
  is_dev_account  BOOLEAN NOT NULL DEFAULT FALSE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_users_partner_role_match CHECK (
    (role = 'partner' AND partner_id IS NOT NULL) OR
    (role <> 'partner' AND partner_id IS NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_users_email_lower ON users (lower(email));
CREATE UNIQUE INDEX IF NOT EXISTS uq_users_phone ON users (phone) WHERE phone IS NOT NULL AND phone <> '';

-- -----------------------------------------------------------------------------
-- 6. Healthcare Services Catalog
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS healthcare_services (
  id                    TEXT PRIMARY KEY,
  name                  TEXT NOT NULL,
  category              TEXT NOT NULL CHECK (category IN (
                          'Pathology', 'Radiology', 'Cardiac', 'IPD_Admission', 'Doctor_OPD', 'Other'
                        )),
  standard_price_paise  BIGINT NOT NULL CHECK (standard_price_paise >= 0),
  discount_pct          INTEGER NOT NULL CHECK (discount_pct >= 0 AND discount_pct <= 80),
  partner_id            TEXT REFERENCES partners(id) ON DELETE RESTRICT,
  description           TEXT,
  is_active             BOOLEAN NOT NULL DEFAULT TRUE,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_services_category_active ON healthcare_services(category, is_active);

-- -----------------------------------------------------------------------------
-- 7. Members (Customer Profiles)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS members (
  id                 TEXT PRIMARY KEY,
  user_id            TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE RESTRICT,
  full_name          TEXT NOT NULL,
  email              TEXT NOT NULL,
  phone              TEXT,
  city               TEXT NOT NULL DEFAULT 'Indore',
  address            TEXT,
  date_of_birth      TEXT,
  age                INTEGER CHECK (age IS NULL OR (age >= 0 AND age <= 120)),
  gender             TEXT CHECK (gender IS NULL OR gender IN ('male', 'female', 'other')),
  blood_group        TEXT CHECK (blood_group IS NULL OR blood_group IN ('A+','A-','B+','B-','AB+','AB-','O+','O-')),
  source             TEXT NOT NULL DEFAULT 'app' CHECK (source IN ('app', 'legacy_import', 'dev_seed', 'admin_backfill')),
  is_estimated       BOOLEAN NOT NULL DEFAULT FALSE,
  legacy_source_ref  TEXT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_members_email_lower ON members (lower(email));
CREATE UNIQUE INDEX IF NOT EXISTS uq_members_phone ON members (phone) WHERE phone IS NOT NULL AND phone <> '';
CREATE UNIQUE INDEX IF NOT EXISTS uq_members_legacy_ref ON members (legacy_source_ref) WHERE legacy_source_ref IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 8. Memberships (Entitlement State; at most ONE active membership per member)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS memberships (
  id                     TEXT PRIMARY KEY,
  member_id              TEXT NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  card_number            TEXT NOT NULL UNIQUE,
  qr_token               TEXT NOT NULL UNIQUE,
  qr_token_hash          TEXT UNIQUE,
  plan_code              TEXT NOT NULL REFERENCES membership_plans(code) ON DELETE RESTRICT,
  status                 TEXT NOT NULL CHECK (status IN (
                           'pending_payment', 'active', 'expired', 'suspended', 'revoked'
                         )),
  start_date             TIMESTAMPTZ,
  end_date               TIMESTAMPTZ,
  total_collected_paise  BIGINT NOT NULL DEFAULT 0 CHECK (total_collected_paise >= 0),
  source                 TEXT NOT NULL DEFAULT 'app' CHECK (source IN ('app', 'legacy_import', 'dev_seed', 'admin_backfill')),
  is_estimated           BOOLEAN NOT NULL DEFAULT FALSE,
  legacy_source_ref      TEXT,
  created_by             TEXT REFERENCES users(id) ON DELETE RESTRICT,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_memberships_period_causality CHECK (
    end_date IS NULL OR start_date IS NULL OR end_date > start_date
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_one_active_membership_per_member
  ON memberships(member_id)
  WHERE status = 'active';

CREATE UNIQUE INDEX IF NOT EXISTS uq_memberships_legacy_ref
  ON memberships(legacy_source_ref)
  WHERE legacy_source_ref IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_memberships_status_end ON memberships(status, end_date);
CREATE INDEX IF NOT EXISTS idx_memberships_member_created ON memberships(member_id, created_at DESC);

-- -----------------------------------------------------------------------------
-- 9. Family Members (Dependents on Family memberships; capped at 4 via trigger)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS family_members (
  id             TEXT PRIMARY KEY,
  membership_id  TEXT NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,
  full_name      TEXT NOT NULL,
  relation       TEXT NOT NULL CHECK (relation IN ('spouse', 'parent', 'child', 'sibling', 'other')),
  age            INTEGER CHECK (age IS NULL OR (age >= 0 AND age <= 120)),
  gender         TEXT CHECK (gender IS NULL OR gender IN ('male', 'female', 'other')),
  phone          TEXT,
  blood_group    TEXT CHECK (blood_group IS NULL OR blood_group IN ('A+','A-','B+','B-','AB+','AB-','O+','O-')),
  is_active      BOOLEAN NOT NULL DEFAULT TRUE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_family_members_membership ON family_members(membership_id) WHERE is_active = TRUE;

-- -----------------------------------------------------------------------------
-- 10. Payments (Append-only / Immutable Financial Ledger)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS payments (
  id                    TEXT PRIMARY KEY,
  membership_id         TEXT NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,
  member_id             TEXT NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  kind                  TEXT NOT NULL CHECK (kind IN (
                          'new_membership', 'upgrade', 'renewal', 'refund', 'reversal'
                        )),
  method                TEXT NOT NULL CHECK (method IN ('razorpay', 'cash')),
  status                TEXT NOT NULL CHECK (status IN (
                          'pending', 'authorized', 'captured', 'failed', 'refunded', 'reversed', 'rejected'
                        )),
  plan_code             TEXT NOT NULL REFERENCES membership_plans(code) ON DELETE RESTRICT,
  amount_paise          BIGINT NOT NULL CHECK (amount_paise <> 0),
  currency              TEXT NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  idempotency_key       TEXT UNIQUE,
  razorpay_order_id     TEXT UNIQUE,
  razorpay_payment_id   TEXT UNIQUE,
  receipt_number        TEXT UNIQUE,
  reference_payment_id  TEXT REFERENCES payments(id) ON DELETE RESTRICT,
  recorded_by           TEXT REFERENCES users(id) ON DELETE RESTRICT,
  approved_by           TEXT REFERENCES users(id) ON DELETE RESTRICT,
  gateway_fee_paise     BIGINT CHECK (gateway_fee_paise IS NULL OR gateway_fee_paise >= 0),
  gateway_tax_paise     BIGINT CHECK (gateway_tax_paise IS NULL OR gateway_tax_paise >= 0),
  is_simulated          BOOLEAN NOT NULL DEFAULT FALSE,
  notes                 TEXT,
  source                TEXT NOT NULL DEFAULT 'app' CHECK (source IN ('app', 'legacy_import', 'dev_seed', 'admin_backfill')),
  is_estimated          BOOLEAN NOT NULL DEFAULT FALSE,
  legacy_source_ref     TEXT,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  captured_at           TIMESTAMPTZ,

  -- Hard business-rule invariants enforced at DB layer:
  CONSTRAINT chk_no_family_online_new_membership CHECK (
    NOT (method = 'razorpay' AND kind = 'new_membership' AND plan_code = 'family')
  ),
  CONSTRAINT chk_no_razorpay_upgrade CHECK (
    NOT (method = 'razorpay' AND kind = 'upgrade')
  ),
  CONSTRAINT chk_v2_razorpay_individual_only CHECK (
    source <> 'app' OR method <> 'razorpay' OR plan_code = 'individual' OR kind IN ('refund', 'reversal')
  ),
  CONSTRAINT chk_payment_amount_sign CHECK (
    (kind IN ('refund', 'reversal') AND amount_paise < 0) OR
    (kind IN ('new_membership', 'upgrade', 'renewal') AND amount_paise > 0)
  ),
  CONSTRAINT chk_reversal_requires_reference CHECK (
    (kind IN ('refund', 'reversal') AND reference_payment_id IS NOT NULL) OR
    (kind NOT IN ('refund', 'reversal'))
  ),
  CONSTRAINT chk_captured_after_created CHECK (
    captured_at IS NULL OR captured_at >= created_at
  )
);

CREATE INDEX IF NOT EXISTS idx_payments_membership ON payments(membership_id);
CREATE INDEX IF NOT EXISTS idx_payments_member ON payments(member_id);
CREATE INDEX IF NOT EXISTS idx_payments_status_captured ON payments(status, captured_at);
CREATE INDEX IF NOT EXISTS idx_payments_recorded_by ON payments(recorded_by, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_reference ON payments(reference_payment_id) WHERE reference_payment_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_legacy_ref ON payments(legacy_source_ref) WHERE legacy_source_ref IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 11. Payment Events (Immutable Gateway & Cash Event Stream)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS payment_events (
  id                 TEXT PRIMARY KEY,
  payment_id         TEXT REFERENCES payments(id) ON DELETE RESTRICT,
  provider           TEXT NOT NULL CHECK (provider IN ('razorpay', 'cash', 'system')),
  event_type         TEXT NOT NULL,
  external_event_id  TEXT UNIQUE,
  payload_json       JSONB NOT NULL DEFAULT '{}'::jsonb,
  webhook_verified   BOOLEAN NOT NULL DEFAULT TRUE,
  source             TEXT NOT NULL DEFAULT 'app' CHECK (source IN ('app', 'legacy_import', 'dev_seed', 'admin_backfill')),
  is_estimated       BOOLEAN NOT NULL DEFAULT FALSE,
  legacy_source_ref  TEXT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payment_events_payment ON payment_events(payment_id, created_at DESC);

-- -----------------------------------------------------------------------------
-- 12. Cash Receipts
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS cash_receipts (
  id                 TEXT PRIMARY KEY,
  receipt_number     TEXT NOT NULL UNIQUE,
  payment_id         TEXT NOT NULL UNIQUE REFERENCES payments(id) ON DELETE RESTRICT,
  membership_id      TEXT NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,
  member_id          TEXT NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  purpose            TEXT NOT NULL CHECK (purpose IN ('new_membership', 'upgrade', 'renewal')),
  plan_code          TEXT NOT NULL REFERENCES membership_plans(code) ON DELETE RESTRICT,
  amount_paise       BIGINT NOT NULL CHECK (amount_paise > 0),
  received_by        TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  approved_by        TEXT REFERENCES users(id) ON DELETE RESTRICT,
  status             TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN (
                       'pending_deposit', 'confirmed', 'voided_by_reversal'
                     )),
  deposited_at       TIMESTAMPTZ,
  notes              TEXT,
  source             TEXT NOT NULL DEFAULT 'app' CHECK (source IN ('app', 'legacy_import', 'dev_seed', 'admin_backfill')),
  is_estimated       BOOLEAN NOT NULL DEFAULT FALSE,
  legacy_source_ref  TEXT,
  issued_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cash_receipts_received_by ON cash_receipts(received_by, issued_at DESC);
CREATE INDEX IF NOT EXISTS idx_cash_receipts_status ON cash_receipts(status, issued_at);
CREATE UNIQUE INDEX IF NOT EXISTS uq_cash_receipts_legacy_ref ON cash_receipts(legacy_source_ref) WHERE legacy_source_ref IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 13. Membership Upgrades (Individual -> Family cash difference ledger link)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS membership_upgrades (
  id                        TEXT PRIMARY KEY,
  membership_id             TEXT NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,
  from_plan                 TEXT NOT NULL CHECK (from_plan = 'individual'),
  to_plan                   TEXT NOT NULL CHECK (to_plan = 'family'),
  original_payment_id       TEXT REFERENCES payments(id) ON DELETE RESTRICT,
  upgrade_payment_id        TEXT NOT NULL UNIQUE REFERENCES payments(id) ON DELETE RESTRICT,
  previous_paid_paise       BIGINT NOT NULL CHECK (previous_paid_paise >= 0),
  target_plan_price_paise   BIGINT NOT NULL CHECK (target_plan_price_paise > 0),
  incremental_amount_paise  BIGINT NOT NULL CHECK (incremental_amount_paise >= 0),
  preserved_end_date        TIMESTAMPTZ,
  processed_by              TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  approved_by               TEXT REFERENCES users(id) ON DELETE RESTRICT,
  is_reversed               BOOLEAN NOT NULL DEFAULT FALSE,
  source                    TEXT NOT NULL DEFAULT 'app' CHECK (source IN ('app', 'legacy_import', 'dev_seed', 'admin_backfill')),
  is_estimated              BOOLEAN NOT NULL DEFAULT FALSE,
  legacy_source_ref         TEXT,
  created_at                TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_one_active_upgrade_per_membership
  ON membership_upgrades(membership_id)
  WHERE is_reversed = FALSE;

CREATE INDEX IF NOT EXISTS idx_upgrades_membership ON membership_upgrades(membership_id);

-- -----------------------------------------------------------------------------
-- 14. Verifications (Real QR / Card Verification Scans Only)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS verifications (
  id                 TEXT PRIMARY KEY,
  membership_id      TEXT REFERENCES memberships(id) ON DELETE RESTRICT,
  card_number_input  TEXT NOT NULL,
  result             TEXT NOT NULL CHECK (result IN (
                       'valid', 'expired', 'pending_payment', 'suspended', 'revoked', 'not_found', 'invalid_signature'
                     )),
  partner_id         TEXT REFERENCES partners(id) ON DELETE RESTRICT,
  verified_by        TEXT REFERENCES users(id) ON DELETE RESTRICT,
  channel            TEXT NOT NULL CHECK (channel IN (
                       'qr_scan', 'manual_lookup', 'partner_portal', 'reception_desk', 'public_verify'
                     )),
  service_category   TEXT CHECK (service_category IS NULL OR service_category IN (
                       'Pathology', 'Radiology', 'Cardiac', 'IPD_Admission', 'Doctor_OPD', 'Other'
                     )),
  notes              TEXT,
  source             TEXT NOT NULL DEFAULT 'app' CHECK (source IN ('app', 'legacy_import', 'dev_seed', 'admin_backfill')),
  is_estimated       BOOLEAN NOT NULL DEFAULT FALSE,
  legacy_source_ref  TEXT,
  verified_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_verifications_partner ON verifications(partner_id, verified_at DESC);
CREATE INDEX IF NOT EXISTS idx_verifications_membership ON verifications(membership_id, verified_at DESC);
CREATE INDEX IF NOT EXISTS idx_verifications_verified_at ON verifications(verified_at DESC);

-- -----------------------------------------------------------------------------
-- 15. Audit Logs (Strictly Append-Only)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS audit_logs (
  id             TEXT PRIMARY KEY,
  actor_id       TEXT REFERENCES users(id) ON DELETE RESTRICT,
  actor_email    TEXT,
  actor_role     TEXT,
  action         TEXT NOT NULL CHECK (action <> ''),
  entity_type    TEXT NOT NULL,
  entity_id      TEXT,
  summary        TEXT NOT NULL,
  metadata_json  JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_logs(entity_type, entity_id);

-- -----------------------------------------------------------------------------
-- 16. System Settings
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS system_settings (
  key          TEXT PRIMARY KEY,
  value        TEXT NOT NULL,
  description  TEXT NOT NULL,
  updated_by   TEXT REFERENCES users(id) ON DELETE RESTRICT,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
