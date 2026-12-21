/**
 * MediConnect V2 — Normalized ACID SQLite Schema (1:1 parity with Supabase PostgreSQL migrations).
 * Enforces foreign keys, integer-paise checks, unique constraints, and immutable ledger semantics.
 */

export const SQLITE_SCHEMA_SQL = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;

CREATE TABLE IF NOT EXISTS cities (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  state TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  is_launch_city INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS membership_plans (
  code TEXT PRIMARY KEY CHECK (code IN ('individual', 'family')),
  name TEXT NOT NULL,
  name_hi TEXT NOT NULL,
  description TEXT NOT NULL,
  price_paise INTEGER NOT NULL CHECK (price_paise > 0),
  validity_days INTEGER NOT NULL CHECK (validity_days > 0 AND validity_days <= 3650),
  max_additional_members INTEGER NOT NULL CHECK (max_additional_members >= 0 AND max_additional_members <= 10),
  online_checkout_allowed INTEGER NOT NULL CHECK (online_checkout_allowed IN (0, 1)),
  cash_allowed INTEGER NOT NULL CHECK (cash_allowed IN (0, 1)),
  is_active INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL,
  -- Hard DB-level enforcement: Family membership is NEVER eligible for online checkout
  CHECK (NOT (code = 'family' AND online_checkout_allowed = 1))
);

CREATE TABLE IF NOT EXISTS discount_policies (
  category TEXT PRIMARY KEY CHECK (category IN ('Pathology', 'Radiology', 'Cardiac', 'IPD_Admission', 'Doctor_OPD', 'Other')),
  label TEXT NOT NULL,
  label_hi TEXT NOT NULL,
  default_discount_pct INTEGER NOT NULL CHECK (default_discount_pct >= 0 AND default_discount_pct <= 80),
  notes TEXT NOT NULL DEFAULT '',
  is_approved INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS partners (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  partner_type TEXT NOT NULL CHECK (partner_type IN ('hospital', 'pathology_lab', 'radiology_centre', 'cardiac_centre', 'clinic', 'multi_specialty')),
  city TEXT NOT NULL,
  address TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT,
  contact_person TEXT,
  timings TEXT NOT NULL DEFAULT '09:00 AM - 08:00 PM',
  pathology_discount_pct INTEGER CHECK (pathology_discount_pct IS NULL OR (pathology_discount_pct >= 0 AND pathology_discount_pct <= 80)),
  radiology_discount_pct INTEGER CHECK (radiology_discount_pct IS NULL OR (radiology_discount_pct >= 0 AND radiology_discount_pct <= 80)),
  cardiac_discount_pct INTEGER CHECK (cardiac_discount_pct IS NULL OR (cardiac_discount_pct >= 0 AND cardiac_discount_pct <= 80)),
  ipd_discount_pct INTEGER CHECK (ipd_discount_pct IS NULL OR (ipd_discount_pct >= 0 AND ipd_discount_pct <= 80)),
  services_offered_json TEXT NOT NULL DEFAULT '[]',
  discount_notes TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  phone TEXT,
  role TEXT NOT NULL CHECK (role IN ('super_admin', 'admin', 'employee', 'receptionist', 'partner', 'member')),
  partner_id TEXT REFERENCES partners(id) ON DELETE SET NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  is_dev_account INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (role != 'partner' OR partner_id IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS healthcare_services (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('Pathology', 'Radiology', 'Cardiac', 'IPD_Admission', 'Doctor_OPD', 'Other')),
  standard_price_paise INTEGER NOT NULL CHECK (standard_price_paise >= 0),
  discount_pct INTEGER NOT NULL CHECK (discount_pct >= 0 AND discount_pct <= 80),
  partner_id TEXT REFERENCES partners(id) ON DELETE SET NULL,
  description TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS members (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE RESTRICT,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT,
  city TEXT NOT NULL DEFAULT 'Indore',
  address TEXT,
  date_of_birth TEXT,
  age INTEGER CHECK (age IS NULL OR (age >= 0 AND age <= 120)),
  gender TEXT CHECK (gender IS NULL OR gender IN ('male', 'female', 'other')),
  blood_group TEXT CHECK (blood_group IS NULL OR blood_group IN ('A+','A-','B+','B-','AB+','AB-','O+','O-')),
  source TEXT NOT NULL DEFAULT 'app' CHECK (source IN ('app', 'legacy_import', 'dev_seed')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS memberships (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  card_number TEXT NOT NULL UNIQUE,
  qr_token TEXT NOT NULL UNIQUE,
  plan_code TEXT NOT NULL REFERENCES membership_plans(code),
  status TEXT NOT NULL CHECK (status IN ('pending_payment', 'active', 'expired', 'suspended', 'revoked')),
  start_date TEXT,
  end_date TEXT,
  total_collected_paise INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'app' CHECK (source IN ('app', 'legacy_import', 'dev_seed')),
  is_estimated INTEGER NOT NULL DEFAULT 0,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_one_active_membership_per_member
  ON memberships(member_id)
  WHERE status = 'active';

CREATE TABLE IF NOT EXISTS family_members (
  id TEXT PRIMARY KEY,
  membership_id TEXT NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,
  full_name TEXT NOT NULL,
  relation TEXT NOT NULL CHECK (relation IN ('spouse', 'parent', 'child', 'sibling', 'other')),
  age INTEGER CHECK (age IS NULL OR (age >= 0 AND age <= 120)),
  gender TEXT CHECK (gender IS NULL OR gender IN ('male', 'female', 'other')),
  phone TEXT,
  blood_group TEXT CHECK (blood_group IS NULL OR blood_group IN ('A+','A-','B+','B-','AB+','AB-','O+','O-')),
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  membership_id TEXT NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,
  member_id TEXT NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  kind TEXT NOT NULL CHECK (kind IN ('new_membership', 'upgrade', 'renewal', 'refund', 'reversal')),
  method TEXT NOT NULL CHECK (method IN ('razorpay', 'cash')),
  status TEXT NOT NULL CHECK (status IN ('pending', 'authorized', 'captured', 'failed', 'refunded', 'reversed', 'rejected')),
  plan_code TEXT NOT NULL REFERENCES membership_plans(code),
  amount_paise INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  idempotency_key TEXT UNIQUE,
  razorpay_order_id TEXT UNIQUE,
  razorpay_payment_id TEXT UNIQUE,
  receipt_number TEXT UNIQUE,
  reference_payment_id TEXT REFERENCES payments(id) ON DELETE RESTRICT,
  recorded_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  approved_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  is_simulated INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  source TEXT NOT NULL DEFAULT 'app' CHECK (source IN ('app', 'legacy_import', 'dev_seed')),
  created_at TEXT NOT NULL,
  captured_at TEXT,
  -- Business rule invariants enforced right inside the database:
  CHECK (NOT (method = 'razorpay' AND kind = 'new_membership' AND plan_code = 'family')),
  CHECK (NOT (method = 'razorpay' AND kind = 'upgrade')),
  CHECK (
    (kind IN ('refund', 'reversal') AND amount_paise < 0) OR
    (kind IN ('new_membership', 'upgrade', 'renewal') AND amount_paise > 0)
  )
);

CREATE INDEX IF NOT EXISTS idx_payments_membership ON payments(membership_id);
CREATE INDEX IF NOT EXISTS idx_payments_member ON payments(member_id);
CREATE INDEX IF NOT EXISTS idx_payments_status_captured ON payments(status, captured_at);

CREATE TABLE IF NOT EXISTS payment_events (
  id TEXT PRIMARY KEY,
  payment_id TEXT REFERENCES payments(id) ON DELETE SET NULL,
  provider TEXT NOT NULL CHECK (provider IN ('razorpay', 'cash', 'system')),
  event_type TEXT NOT NULL,
  external_event_id TEXT UNIQUE,
  payload_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cash_receipts (
  id TEXT PRIMARY KEY,
  receipt_number TEXT NOT NULL UNIQUE,
  payment_id TEXT NOT NULL UNIQUE REFERENCES payments(id) ON DELETE RESTRICT,
  membership_id TEXT NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,
  member_id TEXT NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  purpose TEXT NOT NULL CHECK (purpose IN ('new_membership', 'upgrade', 'renewal')),
  plan_code TEXT NOT NULL REFERENCES membership_plans(code),
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  received_by TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  notes TEXT,
  issued_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS membership_upgrades (
  id TEXT PRIMARY KEY,
  membership_id TEXT NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,
  from_plan TEXT NOT NULL CHECK (from_plan = 'individual'),
  to_plan TEXT NOT NULL CHECK (to_plan = 'family'),
  original_payment_id TEXT REFERENCES payments(id) ON DELETE RESTRICT,
  upgrade_payment_id TEXT NOT NULL UNIQUE REFERENCES payments(id) ON DELETE RESTRICT,
  previous_paid_paise INTEGER NOT NULL CHECK (previous_paid_paise >= 0),
  target_plan_price_paise INTEGER NOT NULL CHECK (target_plan_price_paise > 0),
  incremental_amount_paise INTEGER NOT NULL CHECK (incremental_amount_paise >= 0),
  preserved_end_date TEXT,
  processed_by TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_upgrades_membership ON membership_upgrades(membership_id);

CREATE TABLE IF NOT EXISTS verifications (
  id TEXT PRIMARY KEY,
  membership_id TEXT REFERENCES memberships(id) ON DELETE SET NULL,
  card_number_input TEXT NOT NULL,
  result TEXT NOT NULL CHECK (result IN ('valid', 'expired', 'pending_payment', 'suspended', 'revoked', 'not_found', 'invalid_signature')),
  partner_id TEXT REFERENCES partners(id) ON DELETE SET NULL,
  verified_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  channel TEXT NOT NULL CHECK (channel IN ('qr_scan', 'manual_lookup', 'partner_portal', 'reception_desk', 'public_verify')),
  service_category TEXT CHECK (service_category IS NULL OR service_category IN ('Pathology', 'Radiology', 'Cardiac', 'IPD_Admission', 'Doctor_OPD', 'Other')),
  notes TEXT,
  verified_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_verifications_partner ON verifications(partner_id, verified_at);
CREATE INDEX IF NOT EXISTS idx_verifications_membership ON verifications(membership_id, verified_at);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  actor_email TEXT,
  actor_role TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  summary TEXT NOT NULL,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);

CREATE TABLE IF NOT EXISTS system_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  description TEXT NOT NULL,
  updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL
);

-- =============================================================================
-- Append-only & immutability triggers (parity with Postgres 002_rls_and_rpcs.sql)
-- =============================================================================
CREATE TRIGGER IF NOT EXISTS trg_audit_logs_no_update
BEFORE UPDATE ON audit_logs
BEGIN
  SELECT RAISE(ABORT, 'AUDIT_LOGS_APPEND_ONLY: UPDATE forbidden');
END;

CREATE TRIGGER IF NOT EXISTS trg_audit_logs_no_delete
BEFORE DELETE ON audit_logs
BEGIN
  SELECT RAISE(ABORT, 'AUDIT_LOGS_APPEND_ONLY: DELETE forbidden');
END;

CREATE TRIGGER IF NOT EXISTS trg_payment_events_no_update
BEFORE UPDATE ON payment_events
BEGIN
  SELECT RAISE(ABORT, 'PAYMENT_EVENTS_APPEND_ONLY: UPDATE forbidden');
END;

CREATE TRIGGER IF NOT EXISTS trg_payment_events_no_delete
BEFORE DELETE ON payment_events
BEGIN
  SELECT RAISE(ABORT, 'PAYMENT_EVENTS_APPEND_ONLY: DELETE forbidden');
END;

CREATE TRIGGER IF NOT EXISTS trg_payments_no_delete
BEFORE DELETE ON payments
BEGIN
  SELECT RAISE(ABORT, 'PAYMENTS_IMMUTABLE: DELETE forbidden — post refund/reversal counter-entry');
END;

CREATE TRIGGER IF NOT EXISTS trg_payments_no_amount_edit
BEFORE UPDATE OF amount_paise, method, kind, plan_code, member_id, membership_id ON payments
BEGIN
  SELECT RAISE(ABORT, 'PAYMENTS_IMMUTABLE: Core ledger fields cannot be overwritten');
END;

CREATE TRIGGER IF NOT EXISTS trg_cash_receipts_no_update
BEFORE UPDATE ON cash_receipts
BEGIN
  SELECT RAISE(ABORT, 'CASH_RECEIPTS_IMMUTABLE: UPDATE forbidden');
END;

CREATE TRIGGER IF NOT EXISTS trg_cash_receipts_no_delete
BEFORE DELETE ON cash_receipts
BEGIN
  SELECT RAISE(ABORT, 'CASH_RECEIPTS_IMMUTABLE: DELETE forbidden');
END;

CREATE TRIGGER IF NOT EXISTS trg_family_cap_insert
BEFORE INSERT ON family_members
WHEN NEW.is_active = 1
BEGIN
  SELECT CASE
    WHEN (SELECT COUNT(*) FROM family_members WHERE membership_id = NEW.membership_id AND is_active = 1) >= 4
    THEN RAISE(ABORT, 'FAMILY_LIMIT_REACHED: Maximum 4 active dependents allowed')
  END;
END;
`;
