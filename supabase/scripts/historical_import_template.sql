-- =============================================================================
-- MediConnect V2 — Historical V1 -> V2 Idempotent Import Template
-- =============================================================================
-- SAFETY RULES:
--   1. NEVER run against or connect to the legacy V1 production database.
--   2. Export V1 data offline (CSV/JSON) and load into the temporary staging
--      tables below on a STAGING Supabase branch first, then Production V2.
--   3. Every imported row is tagged source = 'legacy_import', with
--      legacy_source_ref and is_estimated preserved for BI transparency.
--   4. Legacy Individual -> Family upgrades without split receipts are cleanly
--      decomposed into 49900 (initial) + 50000 (cash upgrade) = 99900 total,
--      guaranteeing ZERO double-counting in v_financial_ledger_entries.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 0. Pre-flight Environment Guard (Must be V2 schema with seeded plans)
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM membership_plans WHERE code = 'individual' AND price_paise = 49900)
     OR NOT EXISTS (SELECT 1 FROM membership_plans WHERE code = 'family' AND price_paise = 99900) THEN
    RAISE EXCEPTION 'ABORT: Target database does not appear to be an initialized MediConnect V2 schema (missing 001..004 migrations).';
  END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- 1. Staging Table for Offline V1 Export (Populate via \copy or INSERT)
-- -----------------------------------------------------------------------------
CREATE TEMP TABLE stg_v1_records (
  legacy_record_id          TEXT NOT NULL PRIMARY KEY, -- Unique V1 row/user/card ID
  full_name                 TEXT NOT NULL,
  email                     TEXT NOT NULL,
  phone                     TEXT,
  city                      TEXT DEFAULT 'Indore',
  card_number               TEXT NOT NULL,             -- Existing V1 card number
  plan_code                 TEXT NOT NULL CHECK (plan_code IN ('individual', 'family')),
  status                    TEXT NOT NULL CHECK (status IN ('active', 'expired', 'suspended', 'revoked')),
  start_date_raw            TEXT,                      -- ISO timestamp or 'YYYY-MM-DD'
  end_date_raw              TEXT,                      -- ISO timestamp or 'YYYY-MM-DD'
  payment_method            TEXT NOT NULL CHECK (payment_method IN ('razorpay', 'cash', 'unknown')),
  amount_rupees             NUMERIC(12, 2) NOT NULL,   -- V1 rupees (converted to integer paise below!)
  was_upgraded_from_ind     BOOLEAN NOT NULL DEFAULT FALSE,
  razorpay_order_id         TEXT,
  razorpay_payment_id       TEXT,
  legacy_receipt_number     TEXT,
  exact_timestamps_known    BOOLEAN NOT NULL DEFAULT FALSE,
  family_dependents_json    JSONB NOT NULL DEFAULT '[]'::jsonb -- [{full_name, relation, age, gender}]
) ON COMMIT DROP;

-- Example placeholder (DO NOT leave synthetic rows in real runs; load V1 CSV via \copy):
-- \copy stg_v1_records FROM '/path/to/v1_export_sanitized.csv' WITH (FORMAT csv, HEADER true);

-- -----------------------------------------------------------------------------
-- 2. Staging Validation Checks (Rupees->Paise, Card Collisions, Email/Phone Dups)
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_collision_cnt  INTEGER;
  v_bad_amt_cnt    INTEGER;
  v_dup_card_cnt   INTEGER;
  v_dup_email_cnt  INTEGER;
BEGIN
  -- 2a. Check card number collisions against existing non-legacy V2 memberships
  SELECT COUNT(*) INTO v_collision_cnt
  FROM stg_v1_records s
  JOIN memberships m ON upper(m.card_number) = upper(trim(s.card_number))
  WHERE m.source <> 'legacy_import';

  IF v_collision_cnt > 0 THEN
    RAISE EXCEPTION 'CARD_COLLISION_DETECTED: % V1 card_number(s) collide with existing non-legacy V2 memberships.', v_collision_cnt;
  END IF;

  -- 2b. Check duplicate card numbers within staging batch
  SELECT COUNT(*) INTO v_dup_card_cnt
  FROM (
    SELECT upper(trim(card_number))
    FROM stg_v1_records
    GROUP BY upper(trim(card_number))
    HAVING COUNT(*) > 1
  ) t;

  IF v_dup_card_cnt > 0 THEN
    RAISE EXCEPTION 'STAGING_DUPLICATE_CARD_NUMBERS: % duplicate card_number(s) in V1 export.', v_dup_card_cnt;
  END IF;

  -- 2c. Check duplicate emails within staging batch
  SELECT COUNT(*) INTO v_dup_email_cnt
  FROM (
    SELECT lower(trim(email))
    FROM stg_v1_records
    GROUP BY lower(trim(email))
    HAVING COUNT(*) > 1
  ) t;

  IF v_dup_email_cnt > 0 THEN
    RAISE EXCEPTION 'STAGING_DUPLICATE_EMAILS: % duplicate email(s) in V1 export. Deduplicate before import.', v_dup_email_cnt;
  END IF;

  -- 2d. Verify rupees -> integer paise conversion (exact integer paise, > 0, no sub-paisa fractions)
  SELECT COUNT(*) INTO v_bad_amt_cnt
  FROM stg_v1_records
  WHERE amount_rupees <= 0
     OR (amount_rupees * 100) <> ROUND(amount_rupees * 100);

  IF v_bad_amt_cnt > 0 THEN
    RAISE EXCEPTION 'INVALID_RUPEE_AMOUNT: % staging row(s) have <= 0 or sub-paisa fractional amounts.', v_bad_amt_cnt;
  END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- 3. Ensure System Migration Actor Exists (Non-login system account for audit/receipts)
-- -----------------------------------------------------------------------------
INSERT INTO users (
  id, email, password_hash, full_name, phone, role, partner_id, is_active, is_dev_account, created_at, updated_at
) VALUES (
  'usr_system_legacy_import',
  'legacy-import-bot@internal.mediconnect.local',
  '',
  'Legacy V1 Migration System',
  NULL,
  'super_admin',
  NULL,
  FALSE, -- Disabled for interactive login!
  FALSE,
  now(),
  now()
)
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 4. Normalized Import CTE / Loop (Idempotent via legacy_source_ref)
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  r                   RECORD;
  v_user_id           TEXT;
  v_member_id         TEXT;
  v_ms_id             TEXT;
  v_pay_init_id       TEXT;
  v_pay_upg_id        TEXT;
  v_rcpt_id           TEXT;
  v_upg_id            TEXT;
  v_dep               JSONB;
  v_amount_paise      BIGINT;
  v_start_ts          TIMESTAMPTZ;
  v_end_ts            TIMESTAMPTZ;
  v_is_est            BOOLEAN;
  v_method            TEXT;
  v_qr_token          TEXT;
  v_rcpt_no           TEXT;
  v_imported_count    INTEGER := 0;
BEGIN
  FOR r IN SELECT * FROM stg_v1_records ORDER BY legacy_record_id LOOP
    -- Skip if already imported
    IF EXISTS (SELECT 1 FROM memberships WHERE legacy_source_ref = 'v1_ms:' || r.legacy_record_id) THEN
      CONTINUE;
    END IF;

    v_amount_paise := ROUND(r.amount_rupees * 100)::BIGINT;
    v_is_est := (NOT r.exact_timestamps_known) OR (r.payment_method = 'unknown') OR r.was_upgraded_from_ind;
    v_method := CASE WHEN r.payment_method = 'razorpay' THEN 'razorpay' ELSE 'cash' END;

    -- Parse timestamps safely: date-only strings normalize to Noon IST (12:00:00+05:30)
    v_start_ts := CASE
      WHEN r.start_date_raw IS NULL OR trim(r.start_date_raw) = '' THEN now()
      WHEN r.start_date_raw ~ '^\d{4}-\d{2}-\d{2}$' THEN (r.start_date_raw || ' 12:00:00+05:30')::timestamptz
      ELSE r.start_date_raw::timestamptz
    END;

    v_end_ts := CASE
      WHEN r.end_date_raw IS NULL OR trim(r.end_date_raw) = '' THEN v_start_ts + INTERVAL '365 days'
      WHEN r.end_date_raw ~ '^\d{4}-\d{2}-\d{2}$' THEN (r.end_date_raw || ' 12:00:00+05:30')::timestamptz
      ELSE r.end_date_raw::timestamptz
    END;

    -- 4a. User (find by email or create)
    SELECT id INTO v_user_id FROM users WHERE lower(email) = lower(trim(r.email));
    IF NOT FOUND THEN
      v_user_id := 'usr_' || replace(gen_random_uuid()::text, '-', '');
      INSERT INTO users (
        id, email, password_hash, full_name, phone, role, partner_id, is_active, is_dev_account, created_at, updated_at
      ) VALUES (
        v_user_id, lower(trim(r.email)), '', trim(r.full_name), NULLIF(trim(COALESCE(r.phone, '')), ''),
        'member', NULL, TRUE, FALSE, v_start_ts, now()
      );
    END IF;

    -- 4b. Member
    SELECT id INTO v_member_id FROM members WHERE user_id = v_user_id;
    IF NOT FOUND THEN
      v_member_id := 'mem_' || replace(gen_random_uuid()::text, '-', '');
      INSERT INTO members (
        id, user_id, full_name, email, phone, city, source, is_estimated, legacy_source_ref, created_at, updated_at
      ) VALUES (
        v_member_id, v_user_id, trim(r.full_name), lower(trim(r.email)),
        NULLIF(trim(COALESCE(r.phone, '')), ''), COALESCE(NULLIF(trim(r.city), ''), 'Indore'),
        'legacy_import', v_is_est, 'v1_mem:' || r.legacy_record_id, v_start_ts, now()
      );
    END IF;

    -- 4c. Membership
    v_ms_id := 'ms_' || replace(gen_random_uuid()::text, '-', '');
    v_qr_token := upper(trim(r.card_number)) || '.' || upper(substr(encode(gen_random_bytes(8), 'hex'), 1, 16));

    INSERT INTO memberships (
      id, member_id, card_number, qr_token, plan_code, status, start_date, end_date,
      total_collected_paise, source, is_estimated, legacy_source_ref, created_by, created_at, updated_at
    ) VALUES (
      v_ms_id, v_member_id, upper(trim(r.card_number)), v_qr_token, r.plan_code, r.status,
      v_start_ts, v_end_ts, v_amount_paise, 'legacy_import', v_is_est,
      'v1_ms:' || r.legacy_record_id, 'usr_system_legacy_import', v_start_ts, now()
    );

    -- 4d. Payments & Upgrade Split
    IF r.was_upgraded_from_ind AND r.plan_code = 'family' THEN
      -- Split legacy Family upgrade cleanly into 49900 initial + 50000 incremental cash upgrade
      v_pay_init_id := 'pay_' || replace(gen_random_uuid()::text, '-', '');
      INSERT INTO payments (
        id, membership_id, member_id, kind, method, status, plan_code, amount_paise, currency,
        razorpay_order_id, razorpay_payment_id, recorded_by, is_simulated, notes,
        source, is_estimated, legacy_source_ref, created_at, captured_at
      ) VALUES (
        v_pay_init_id, v_ms_id, v_member_id, 'new_membership', v_method, 'captured', 'individual',
        49900, 'INR', NULLIF(trim(COALESCE(r.razorpay_order_id, '')), ''),
        NULLIF(trim(COALESCE(r.razorpay_payment_id, '')), ''), 'usr_system_legacy_import', FALSE,
        'Legacy V1 Individual portion of upgraded Family membership.',
        'legacy_import', TRUE, 'v1_pay_init:' || r.legacy_record_id, v_start_ts, v_start_ts
      );

      v_pay_upg_id := 'pay_' || replace(gen_random_uuid()::text, '-', '');
      v_rcpt_no := COALESCE(NULLIF(trim(COALESCE(r.legacy_receipt_number, '')), ''), 'V1-UPG-' || r.legacy_record_id);

      INSERT INTO payments (
        id, membership_id, member_id, kind, method, status, plan_code, amount_paise, currency,
        receipt_number, reference_payment_id, recorded_by, approved_by, is_simulated, notes,
        source, is_estimated, legacy_source_ref, created_at, captured_at
      ) VALUES (
        v_pay_upg_id, v_ms_id, v_member_id, 'upgrade', 'cash', 'captured', 'family',
        50000, 'INR', v_rcpt_no, v_pay_init_id, 'usr_system_legacy_import', 'usr_system_legacy_import',
        FALSE, 'Legacy V1 Family upgrade incremental difference (split 49900+50000).',
        'legacy_import', TRUE, 'v1_pay_upg:' || r.legacy_record_id, v_start_ts, v_start_ts
      );

      v_rcpt_id := 'rcpt_' || replace(gen_random_uuid()::text, '-', '');
      INSERT INTO cash_receipts (
        id, receipt_number, payment_id, membership_id, member_id, purpose, plan_code, amount_paise,
        received_by, approved_by, status, deposited_at, notes, source, is_estimated, legacy_source_ref, issued_at
      ) VALUES (
        v_rcpt_id, v_rcpt_no, v_pay_upg_id, v_ms_id, v_member_id, 'upgrade', 'family', 50000,
        'usr_system_legacy_import', 'usr_system_legacy_import', 'confirmed', v_start_ts,
        'Legacy V1 synthetic upgrade receipt.', 'legacy_import', TRUE, 'v1_rcpt_upg:' || r.legacy_record_id, v_start_ts
      );

      v_upg_id := 'upg_' || replace(gen_random_uuid()::text, '-', '');
      INSERT INTO membership_upgrades (
        id, membership_id, from_plan, to_plan, original_payment_id, upgrade_payment_id,
        previous_paid_paise, target_plan_price_paise, incremental_amount_paise, preserved_end_date,
        processed_by, approved_by, is_reversed, source, is_estimated, legacy_source_ref, created_at
      ) VALUES (
        v_upg_id, v_ms_id, 'individual', 'family', v_pay_init_id, v_pay_upg_id,
        49900, 99900, 50000, v_end_ts, 'usr_system_legacy_import', 'usr_system_legacy_import',
        FALSE, 'legacy_import', TRUE, 'v1_upg:' || r.legacy_record_id, v_start_ts
      );
    ELSE
      -- Single non-upgraded V1 payment row
      v_pay_init_id := 'pay_' || replace(gen_random_uuid()::text, '-', '');
      v_rcpt_no := CASE WHEN v_method = 'cash'
        THEN COALESCE(NULLIF(trim(COALESCE(r.legacy_receipt_number, '')), ''), 'V1-CASH-' || r.legacy_record_id)
        ELSE NULL
      END;

      INSERT INTO payments (
        id, membership_id, member_id, kind, method, status, plan_code, amount_paise, currency,
        razorpay_order_id, razorpay_payment_id, receipt_number, recorded_by, approved_by,
        is_simulated, notes, source, is_estimated, legacy_source_ref, created_at, captured_at
      ) VALUES (
        v_pay_init_id, v_ms_id, v_member_id, 'new_membership', v_method, 'captured', r.plan_code,
        v_amount_paise, 'INR',
        CASE WHEN v_method = 'razorpay' THEN NULLIF(trim(COALESCE(r.razorpay_order_id, '')), '') ELSE NULL END,
        CASE WHEN v_method = 'razorpay' THEN NULLIF(trim(COALESCE(r.razorpay_payment_id, '')), '') ELSE NULL END,
        v_rcpt_no, 'usr_system_legacy_import', 'usr_system_legacy_import',
        FALSE, 'Legacy V1 imported payment.', 'legacy_import', v_is_est,
        'v1_pay:' || r.legacy_record_id, v_start_ts, v_start_ts
      );

      IF v_method = 'cash' THEN
        v_rcpt_id := 'rcpt_' || replace(gen_random_uuid()::text, '-', '');
        INSERT INTO cash_receipts (
          id, receipt_number, payment_id, membership_id, member_id, purpose, plan_code, amount_paise,
          received_by, approved_by, status, deposited_at, notes, source, is_estimated, legacy_source_ref, issued_at
        ) VALUES (
          v_rcpt_id, v_rcpt_no, v_pay_init_id, v_ms_id, v_member_id, 'new_membership', r.plan_code, v_amount_paise,
          'usr_system_legacy_import', 'usr_system_legacy_import', 'confirmed', v_start_ts,
          'Legacy V1 imported cash receipt.', 'legacy_import', v_is_est, 'v1_rcpt:' || r.legacy_record_id, v_start_ts
        );
      END IF;
    END IF;

    -- 4e. Family Dependents (max 4, only for active family memberships)
    IF r.plan_code = 'family' AND r.status = 'active' AND jsonb_array_length(r.family_dependents_json) > 0 THEN
      FOR v_dep IN SELECT * FROM jsonb_array_elements(r.family_dependents_json) LIMIT 4 LOOP
        INSERT INTO family_members (
          id, membership_id, full_name, relation, age, gender, is_active, created_at
        ) VALUES (
          'fam_' || replace(gen_random_uuid()::text, '-', ''),
          v_ms_id,
          trim(v_dep ->> 'full_name'),
          COALESCE(v_dep ->> 'relation', 'other'),
          NULLIF(v_dep ->> 'age', '')::INTEGER,
          NULLIF(v_dep ->> 'gender', ''),
          TRUE,
          v_start_ts
        );
      END LOOP;
    END IF;

    v_imported_count := v_imported_count + 1;
  END LOOP;

  IF v_imported_count > 0 THEN
    PERFORM fn_write_audit_log(
      'usr_system_legacy_import',
      'LEGACY_V1_IMPORT_COMPLETED',
      'system',
      NULL,
      'Imported ' || v_imported_count || ' V1 historical membership record(s) with source=legacy_import.',
      jsonb_build_object('imported_count', v_imported_count)
    );
  END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. Advance Sequences Above Any Imported Numeric Card/Receipt Suffixes
-- -----------------------------------------------------------------------------
SELECT setval(
  'seq_card_number',
  GREATEST(
    (SELECT last_value FROM seq_card_number),
    COALESCE((
      SELECT MAX((regexp_replace(card_number, '\D', '', 'g'))::BIGINT)
      FROM memberships
      WHERE regexp_replace(card_number, '\D', '', 'g') ~ '^\d{1,12}$'
    ), 10000001) + 1000
  )
);

-- -----------------------------------------------------------------------------
-- 6. Post-Import Integrity Check (Must return 0 high-severity rows!)
-- -----------------------------------------------------------------------------
SELECT check_code, severity, COUNT(*) AS anomaly_count
FROM v_dq_anomalies
GROUP BY check_code, severity;

COMMIT;
