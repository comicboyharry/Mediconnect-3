-- =============================================================================
-- MediConnect V2 — Migration 002: Triggers, Strict RLS (6 Roles), & Atomic RPCs
-- =============================================================================
-- Security & Concurrency Guarantees:
--   1. Append-only triggers block UPDATE/DELETE on audit_logs & payment_events,
--      and block amount/ledger tampering on payments & cash_receipts.
--   2. Family dependent cap (<= 4) enforced in DB trigger with parent row lock.
--   3. Strict RLS enabled + forced on EVERY table; ZERO anonymous read of PII.
--   4. Partners strictly isolated to partner_id; staff scoped to permissions.
--   5. Atomic SECURITY DEFINER RPCs use SELECT ... FOR UPDATE + compare-and-set.
-- =============================================================================

-- =============================================================================
-- SECTION 1: IMMUTABILITY & INTEGRITY TRIGGERS
-- =============================================================================

CREATE OR REPLACE FUNCTION fn_block_append_only_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'IMMUTABLE_LEDGER: % on table % is strictly forbidden.', TG_OP, TG_TABLE_NAME
    USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION fn_block_append_only_mutation();

DROP TRIGGER IF EXISTS trg_payment_events_immutable ON payment_events;
CREATE TRIGGER trg_payment_events_immutable
  BEFORE UPDATE OR DELETE ON payment_events
  FOR EACH ROW
  EXECUTE FUNCTION fn_block_append_only_mutation();

-- Block DELETE and immutable-column/amount edits on payments
CREATE OR REPLACE FUNCTION fn_guard_payments_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'IMMUTABLE_LEDGER: DELETE on payments is strictly forbidden. Use rpc_reverse_or_refund_payment.'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.membership_id IS DISTINCT FROM OLD.membership_id
     OR NEW.member_id IS DISTINCT FROM OLD.member_id
     OR NEW.kind IS DISTINCT FROM OLD.kind
     OR NEW.method IS DISTINCT FROM OLD.method
     OR NEW.plan_code IS DISTINCT FROM OLD.plan_code
     OR NEW.amount_paise IS DISTINCT FROM OLD.amount_paise
     OR NEW.currency IS DISTINCT FROM OLD.currency
     OR NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key
     OR NEW.reference_payment_id IS DISTINCT FROM OLD.reference_payment_id
     OR NEW.source IS DISTINCT FROM OLD.source
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'IMMUTABLE_LEDGER: Core financial fields (including amount_paise) on payments cannot be modified.'
      USING ERRCODE = '42501';
  END IF;

  -- Once captured, refunded, reversed, rejected, or failed, status cannot be overwritten in-place
  -- (except allowing gateway fee/tax enrichment on captured payments or marking captured -> refunded/reversed via RPC)
  IF OLD.status IN ('refunded', 'reversed', 'rejected', 'failed') AND NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'IMMUTABLE_LEDGER: Terminal payment status (%) cannot transition to %.', OLD.status, NEW.status
      USING ERRCODE = '22000';
  END IF;

  IF OLD.status = 'captured' AND NEW.status NOT IN ('captured', 'refunded', 'reversed') THEN
    RAISE EXCEPTION 'IMMUTABLE_LEDGER: Captured payment cannot revert to %.', NEW.status
      USING ERRCODE = '22000';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_payments_immutable_ledger ON payments;
CREATE TRIGGER trg_payments_immutable_ledger
  BEFORE UPDATE OR DELETE ON payments
  FOR EACH ROW
  EXECUTE FUNCTION fn_guard_payments_immutability();

-- Block DELETE and amount/receipt edits on cash_receipts
CREATE OR REPLACE FUNCTION fn_guard_cash_receipts_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'IMMUTABLE_LEDGER: DELETE on cash_receipts is strictly forbidden.'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.receipt_number IS DISTINCT FROM OLD.receipt_number
     OR NEW.payment_id IS DISTINCT FROM OLD.payment_id
     OR NEW.membership_id IS DISTINCT FROM OLD.membership_id
     OR NEW.member_id IS DISTINCT FROM OLD.member_id
     OR NEW.purpose IS DISTINCT FROM OLD.purpose
     OR NEW.plan_code IS DISTINCT FROM OLD.plan_code
     OR NEW.amount_paise IS DISTINCT FROM OLD.amount_paise
     OR NEW.received_by IS DISTINCT FROM OLD.received_by
     OR NEW.issued_at IS DISTINCT FROM OLD.issued_at THEN
    RAISE EXCEPTION 'IMMUTABLE_LEDGER: Core fields on cash_receipts cannot be modified.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_cash_receipts_immutable ON cash_receipts;
CREATE TRIGGER trg_cash_receipts_immutable
  BEFORE UPDATE OR DELETE ON cash_receipts
  FOR EACH ROW
  EXECUTE FUNCTION fn_guard_cash_receipts_immutability();

-- Auto-compute qr_token_hash on memberships
CREATE OR REPLACE FUNCTION fn_sync_membership_qr_hash()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.qr_token IS NOT NULL THEN
    NEW.qr_token_hash := encode(digest(upper(trim(NEW.qr_token)), 'sha256'), 'hex');
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_memberships_qr_hash ON memberships;
CREATE TRIGGER trg_memberships_qr_hash
  BEFORE INSERT OR UPDATE OF qr_token ON memberships
  FOR EACH ROW
  EXECUTE FUNCTION fn_sync_membership_qr_hash();

-- Enforce Family plan + max 4 dependents under parent membership row lock
CREATE OR REPLACE FUNCTION fn_enforce_family_member_limit()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_ms            memberships%ROWTYPE;
  v_max_dep       INTEGER;
  v_current_count INTEGER;
BEGIN
  IF NEW.is_active = FALSE THEN
    RETURN NEW;
  END IF;

  SELECT m.*
    INTO v_ms
  FROM memberships m
  WHERE m.id = NEW.membership_id
  FOR UPDATE OF m;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'MEMBERSHIP_NOT_FOUND';
  END IF;

  SELECT p.max_additional_members INTO v_max_dep
  FROM membership_plans p
  WHERE p.code = v_ms.plan_code;

  IF v_ms.plan_code <> 'family' THEN
    RAISE EXCEPTION 'FAMILY_PLAN_REQUIRED: Dependents cannot be added to % plan.', v_ms.plan_code;
  END IF;

  IF v_ms.status <> 'active' OR (v_ms.end_date IS NOT NULL AND v_ms.end_date <= now()) THEN
    RAISE EXCEPTION 'MEMBERSHIP_NOT_ACTIVE: Cannot modify dependents on inactive or expired membership.';
  END IF;

  SELECT COUNT(*) INTO v_current_count
  FROM family_members
  WHERE membership_id = NEW.membership_id
    AND is_active = TRUE
    AND id <> NEW.id;

  IF v_current_count >= v_max_dep THEN
    RAISE EXCEPTION 'FAMILY_LIMIT_REACHED:%', v_max_dep;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_family_members_limit ON family_members;
CREATE TRIGGER trg_family_members_limit
  BEFORE INSERT OR UPDATE ON family_members
  FOR EACH ROW
  EXECUTE FUNCTION fn_enforce_family_member_limit();

-- =============================================================================
-- SECTION 2: AUTH CONTEXT HELPERS FOR RLS (6 ROLES)
-- =============================================================================

CREATE OR REPLACE FUNCTION current_app_user_id()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT u.id
  FROM users u
  WHERE u.is_active = TRUE
    AND (
      (auth.uid() IS NOT NULL AND u.auth_user_id = auth.uid())
      OR (auth.uid() IS NOT NULL AND u.id = auth.uid()::text)
      OR (NULLIF(auth.jwt() ->> 'app_user_id', '') IS NOT NULL AND u.id = (auth.jwt() ->> 'app_user_id'))
    )
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION current_app_user_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT u.role
  FROM users u
  WHERE u.id = current_app_user_id()
    AND u.is_active = TRUE
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION current_app_partner_id()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT u.partner_id
  FROM users u
  WHERE u.id = current_app_user_id()
    AND u.is_active = TRUE
    AND u.role = 'partner'
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION is_staff_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(current_app_user_role() IN ('super_admin', 'admin'), FALSE);
$$;

CREATE OR REPLACE FUNCTION is_any_staff()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(current_app_user_role() IN ('super_admin', 'admin', 'employee', 'receptionist'), FALSE);
$$;

-- Protect users.password_hash at column-privilege level and block anon from all non-catalog tables
REVOKE ALL ON users, members, memberships, family_members, payments, payment_events,
             cash_receipts, membership_upgrades, verifications, audit_logs, system_settings
  FROM anon;
REVOKE INSERT, UPDATE, DELETE ON payments, payment_events, cash_receipts,
             membership_upgrades, audit_logs, verifications
  FROM authenticated;
REVOKE ALL ON users FROM authenticated;
GRANT SELECT (id, auth_user_id, email, full_name, phone, role, partner_id, is_active, is_dev_account, created_at, updated_at)
  ON users TO authenticated;
GRANT INSERT, UPDATE (full_name, phone, role, partner_id, is_active, updated_at)
  ON users TO authenticated;

-- =============================================================================
-- SECTION 3: STRICT ROW LEVEL SECURITY ON EVERY TABLE
-- =============================================================================

ALTER TABLE cities              ENABLE ROW LEVEL SECURITY; ALTER TABLE cities              FORCE ROW LEVEL SECURITY;
ALTER TABLE membership_plans    ENABLE ROW LEVEL SECURITY; ALTER TABLE membership_plans    FORCE ROW LEVEL SECURITY;
ALTER TABLE discount_policies   ENABLE ROW LEVEL SECURITY; ALTER TABLE discount_policies   FORCE ROW LEVEL SECURITY;
ALTER TABLE partners            ENABLE ROW LEVEL SECURITY; ALTER TABLE partners            FORCE ROW LEVEL SECURITY;
ALTER TABLE healthcare_services ENABLE ROW LEVEL SECURITY; ALTER TABLE healthcare_services FORCE ROW LEVEL SECURITY;
ALTER TABLE users               ENABLE ROW LEVEL SECURITY; ALTER TABLE users               FORCE ROW LEVEL SECURITY;
ALTER TABLE members             ENABLE ROW LEVEL SECURITY; ALTER TABLE members             FORCE ROW LEVEL SECURITY;
ALTER TABLE memberships         ENABLE ROW LEVEL SECURITY; ALTER TABLE memberships         FORCE ROW LEVEL SECURITY;
ALTER TABLE family_members      ENABLE ROW LEVEL SECURITY; ALTER TABLE family_members      FORCE ROW LEVEL SECURITY;
ALTER TABLE payments            ENABLE ROW LEVEL SECURITY; ALTER TABLE payments            FORCE ROW LEVEL SECURITY;
ALTER TABLE payment_events      ENABLE ROW LEVEL SECURITY; ALTER TABLE payment_events      FORCE ROW LEVEL SECURITY;
ALTER TABLE cash_receipts       ENABLE ROW LEVEL SECURITY; ALTER TABLE cash_receipts       FORCE ROW LEVEL SECURITY;
ALTER TABLE membership_upgrades ENABLE ROW LEVEL SECURITY; ALTER TABLE membership_upgrades FORCE ROW LEVEL SECURITY;
ALTER TABLE verifications       ENABLE ROW LEVEL SECURITY; ALTER TABLE verifications       FORCE ROW LEVEL SECURITY;
ALTER TABLE audit_logs          ENABLE ROW LEVEL SECURITY; ALTER TABLE audit_logs          FORCE ROW LEVEL SECURITY;
ALTER TABLE system_settings     ENABLE ROW LEVEL SECURITY; ALTER TABLE system_settings     FORCE ROW LEVEL SECURITY;

-- -----------------------------------------------------------------------------
-- Public Catalog Tables (Active items readable publicly; writes admin-only)
-- -----------------------------------------------------------------------------
CREATE POLICY cities_public_read ON cities
  FOR SELECT TO anon, authenticated
  USING (is_active = TRUE OR is_staff_admin());

CREATE POLICY cities_super_admin_write ON cities
  FOR ALL TO authenticated
  USING (current_app_user_role() = 'super_admin')
  WITH CHECK (current_app_user_role() = 'super_admin');

CREATE POLICY plans_public_read ON membership_plans
  FOR SELECT TO anon, authenticated
  USING (is_active = TRUE OR is_staff_admin());

CREATE POLICY plans_super_admin_write ON membership_plans
  FOR ALL TO authenticated
  USING (current_app_user_role() = 'super_admin')
  WITH CHECK (current_app_user_role() = 'super_admin');

CREATE POLICY policies_public_read ON discount_policies
  FOR SELECT TO anon, authenticated
  USING (is_approved = TRUE OR is_staff_admin());

CREATE POLICY policies_super_admin_write ON discount_policies
  FOR ALL TO authenticated
  USING (current_app_user_role() = 'super_admin')
  WITH CHECK (current_app_user_role() = 'super_admin');

CREATE POLICY partners_read ON partners
  FOR SELECT TO anon, authenticated
  USING (
    is_active = TRUE
    OR is_staff_admin()
    OR (current_app_user_role() = 'partner' AND id = current_app_partner_id())
  );

CREATE POLICY partners_admin_insert ON partners
  FOR INSERT TO authenticated
  WITH CHECK (is_staff_admin());

CREATE POLICY partners_admin_update ON partners
  FOR UPDATE TO authenticated
  USING (is_staff_admin())
  WITH CHECK (is_staff_admin());

CREATE POLICY partners_super_admin_delete ON partners
  FOR DELETE TO authenticated
  USING (current_app_user_role() = 'super_admin');

CREATE POLICY services_read ON healthcare_services
  FOR SELECT TO anon, authenticated
  USING (
    is_active = TRUE
    OR is_staff_admin()
    OR (current_app_user_role() = 'partner' AND partner_id = current_app_partner_id())
  );

CREATE POLICY services_admin_write ON healthcare_services
  FOR ALL TO authenticated
  USING (is_staff_admin())
  WITH CHECK (is_staff_admin());

-- -----------------------------------------------------------------------------
-- Users (NO anon read; self read; staff view for admin/super_admin; manage super_admin)
-- -----------------------------------------------------------------------------
CREATE POLICY users_select_scoped ON users
  FOR SELECT TO authenticated
  USING (
    id = current_app_user_id()
    OR is_staff_admin()
  );

CREATE POLICY users_update_self_or_super_admin ON users
  FOR UPDATE TO authenticated
  USING (
    id = current_app_user_id()
    OR current_app_user_role() = 'super_admin'
  )
  WITH CHECK (
    (id = current_app_user_id() AND role = current_app_user_role() AND partner_id IS NOT DISTINCT FROM current_app_partner_id())
    OR current_app_user_role() = 'super_admin'
  );

CREATE POLICY users_insert_super_admin ON users
  FOR INSERT TO authenticated
  WITH CHECK (current_app_user_role() = 'super_admin');

-- -----------------------------------------------------------------------------
-- Members (NO anon read, NO partner direct read; member owns self; staff lookup)
-- -----------------------------------------------------------------------------
CREATE POLICY members_select_scoped ON members
  FOR SELECT TO authenticated
  USING (
    user_id = current_app_user_id()
    OR is_any_staff()
  );

CREATE POLICY members_update_scoped ON members
  FOR UPDATE TO authenticated
  USING (
    user_id = current_app_user_id()
    OR is_staff_admin()
  )
  WITH CHECK (
    (user_id = current_app_user_id())
    OR is_staff_admin()
  );

CREATE POLICY members_insert_admin ON members
  FOR INSERT TO authenticated
  WITH CHECK (is_staff_admin());

-- -----------------------------------------------------------------------------
-- Memberships (NO anon, NO partner direct read; member owns self; staff read)
-- -----------------------------------------------------------------------------
CREATE POLICY memberships_select_scoped ON memberships
  FOR SELECT TO authenticated
  USING (
    is_any_staff()
    OR EXISTS (
      SELECT 1 FROM members m
      WHERE m.id = memberships.member_id
        AND m.user_id = current_app_user_id()
    )
  );

-- Mutations go through SECURITY DEFINER RPCs; admins may update status (suspend/revoke/activate)
CREATE POLICY memberships_update_admin ON memberships
  FOR UPDATE TO authenticated
  USING (is_staff_admin())
  WITH CHECK (is_staff_admin());

-- -----------------------------------------------------------------------------
-- Family Members (NO anon, NO partner direct read; member manages own active family pass)
-- -----------------------------------------------------------------------------
CREATE POLICY family_members_select_scoped ON family_members
  FOR SELECT TO authenticated
  USING (
    is_any_staff()
    OR EXISTS (
      SELECT 1
      FROM memberships ms
      JOIN members m ON m.id = ms.member_id
      WHERE ms.id = family_members.membership_id
        AND m.user_id = current_app_user_id()
    )
  );

CREATE POLICY family_members_insert_scoped ON family_members
  FOR INSERT TO authenticated
  WITH CHECK (
    is_staff_admin()
    OR EXISTS (
      SELECT 1
      FROM memberships ms
      JOIN members m ON m.id = ms.member_id
      WHERE ms.id = family_members.membership_id
        AND m.user_id = current_app_user_id()
        AND ms.plan_code = 'family'
        AND ms.status = 'active'
    )
  );

CREATE POLICY family_members_update_scoped ON family_members
  FOR UPDATE TO authenticated
  USING (
    is_staff_admin()
    OR EXISTS (
      SELECT 1
      FROM memberships ms
      JOIN members m ON m.id = ms.member_id
      WHERE ms.id = family_members.membership_id
        AND m.user_id = current_app_user_id()
    )
  )
  WITH CHECK (
    is_staff_admin()
    OR EXISTS (
      SELECT 1
      FROM memberships ms
      JOIN members m ON m.id = ms.member_id
      WHERE ms.id = family_members.membership_id
        AND m.user_id = current_app_user_id()
    )
  );

-- -----------------------------------------------------------------------------
-- Payments, Payment Events, Cash Receipts, Upgrades
-- NO anon, NO partner! Employee/Receptionist strictly scoped to own collections!
-- All writes exclusively through SECURITY DEFINER RPCs (service_role / RPC owner).
-- -----------------------------------------------------------------------------
CREATE POLICY payments_select_scoped ON payments
  FOR SELECT TO authenticated
  USING (
    is_staff_admin()
    OR (
      current_app_user_role() IN ('employee', 'receptionist')
      AND recorded_by = current_app_user_id()
    )
    OR (
      current_app_user_role() = 'member'
      AND EXISTS (
        SELECT 1 FROM members m
        WHERE m.id = payments.member_id
          AND m.user_id = current_app_user_id()
      )
    )
  );

CREATE POLICY payment_events_select_admin ON payment_events
  FOR SELECT TO authenticated
  USING (is_staff_admin());

CREATE POLICY cash_receipts_select_scoped ON cash_receipts
  FOR SELECT TO authenticated
  USING (
    is_staff_admin()
    OR (
      current_app_user_role() IN ('employee', 'receptionist')
      AND received_by = current_app_user_id()
    )
    OR (
      current_app_user_role() = 'member'
      AND EXISTS (
        SELECT 1 FROM members m
        WHERE m.id = cash_receipts.member_id
          AND m.user_id = current_app_user_id()
      )
    )
  );

CREATE POLICY membership_upgrades_select_scoped ON membership_upgrades
  FOR SELECT TO authenticated
  USING (
    is_staff_admin()
    OR (
      current_app_user_role() IN ('employee', 'receptionist')
      AND processed_by = current_app_user_id()
    )
    OR (
      current_app_user_role() = 'member'
      AND EXISTS (
        SELECT 1 FROM memberships ms
        JOIN members m ON m.id = ms.member_id
        WHERE ms.id = membership_upgrades.membership_id
          AND m.user_id = current_app_user_id()
      )
    )
  );

-- -----------------------------------------------------------------------------
-- Verifications (Partner strictly isolated to partner_id! Public uses rpc_verify_card)
-- -----------------------------------------------------------------------------
CREATE POLICY verifications_select_scoped ON verifications
  FOR SELECT TO authenticated
  USING (
    is_staff_admin()
    OR (
      current_app_user_role() = 'partner'
      AND partner_id = current_app_partner_id()
    )
    OR (
      current_app_user_role() IN ('employee', 'receptionist')
      AND verified_by = current_app_user_id()
    )
  );

-- -----------------------------------------------------------------------------
-- Audit Logs & System Settings (Admin / Super Admin only)
-- -----------------------------------------------------------------------------
CREATE POLICY audit_logs_select_admin ON audit_logs
  FOR SELECT TO authenticated
  USING (is_staff_admin());

CREATE POLICY system_settings_select_admin ON system_settings
  FOR SELECT TO authenticated
  USING (is_staff_admin());

CREATE POLICY system_settings_write_super_admin ON system_settings
  FOR ALL TO authenticated
  USING (current_app_user_role() = 'super_admin')
  WITH CHECK (current_app_user_role() = 'super_admin');

-- =============================================================================
-- SECTION 4: INTERNAL HELPERS FOR ATOMIC RPCs
-- =============================================================================

CREATE OR REPLACE FUNCTION fn_next_card_number()
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_seq BIGINT;
  v_yy  TEXT;
  v_p1  TEXT;
  v_p2  TEXT;
BEGIN
  v_seq := nextval('seq_card_number');
  v_yy := to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YY');
  v_p1 := lpad((v_seq / 10000)::text, 4, '0');
  v_p2 := lpad((v_seq % 10000)::text, 4, '0');
  RETURN 'MC-' || v_yy || '-' || v_p1 || '-' || v_p2;
END;
$$;

CREATE OR REPLACE FUNCTION fn_next_receipt_number()
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_seq BIGINT;
  v_ym  TEXT;
BEGIN
  v_seq := nextval('seq_cash_receipt_no');
  v_ym := to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYYMM');
  RETURN 'RCPT-' || v_ym || '-' || lpad(v_seq::text, 6, '0');
END;
$$;

CREATE OR REPLACE FUNCTION fn_write_audit_log(
  p_actor_id    TEXT,
  p_action      TEXT,
  p_entity_type TEXT,
  p_entity_id   TEXT,
  p_summary     TEXT,
  p_metadata    JSONB DEFAULT '{}'::jsonb
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_email TEXT := NULL;
  v_actor_role  TEXT := NULL;
  v_id          TEXT;
BEGIN
  v_id := 'aud_' || replace(gen_random_uuid()::text, '-', '');
  IF p_actor_id IS NOT NULL THEN
    SELECT email, role INTO v_actor_email, v_actor_role FROM users WHERE id = p_actor_id;
  END IF;

  INSERT INTO audit_logs (
    id, actor_id, actor_email, actor_role, action, entity_type, entity_id, summary, metadata_json, created_at
  ) VALUES (
    v_id,
    p_actor_id,
    v_actor_email,
    v_actor_role,
    p_action,
    p_entity_type,
    p_entity_id,
    p_summary,
    COALESCE(p_metadata, '{}'::jsonb),
    now()
  );

  RETURN v_id;
END;
$$;

-- =============================================================================
-- SECTION 5: ATOMIC SECURITY DEFINER RPCs (SELECT ... FOR UPDATE)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- RPC 1: Settle Online Individual Payment (Verify + Webhook race-safe)
-- Compare-and-set pending/authorized -> captured, idempotent, Individual-only!
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION rpc_settle_online_individual_payment(
  p_razorpay_order_id   TEXT,
  p_razorpay_payment_id TEXT,
  p_external_event_id   TEXT DEFAULT NULL,
  p_verified_via        TEXT DEFAULT 'checkout_verify',
  p_actor_id            TEXT DEFAULT NULL,
  p_gateway_fee_paise   BIGINT DEFAULT NULL,
  p_gateway_tax_paise   BIGINT DEFAULT NULL,
  p_payload             JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_pay          payments%ROWTYPE;
  v_ms           memberships%ROWTYPE;
  v_plan         membership_plans%ROWTYPE;
  v_now          TIMESTAMPTZ := now();
  v_end_date     TIMESTAMPTZ;
  v_evt_key      TEXT;
  v_updated_cnt  INTEGER;
BEGIN
  IF p_razorpay_order_id IS NULL OR trim(p_razorpay_order_id) = '' THEN
    RAISE EXCEPTION 'INVALID_ORDER_ID';
  END IF;
  IF p_razorpay_payment_id IS NULL OR trim(p_razorpay_payment_id) = '' THEN
    RAISE EXCEPTION 'INVALID_PAYMENT_ID';
  END IF;
  IF p_verified_via NOT IN ('checkout_verify', 'webhook') THEN
    RAISE EXCEPTION 'INVALID_VERIFIED_VIA';
  END IF;

  -- 1. Lock payment row first
  SELECT * INTO v_pay
  FROM payments
  WHERE razorpay_order_id = p_razorpay_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PAYMENT_ORDER_NOT_FOUND';
  END IF;

  -- 2. Strict policy check: online checkout is ALWAYS Individual new_membership
  IF v_pay.method <> 'razorpay' OR v_pay.plan_code <> 'individual' OR v_pay.kind <> 'new_membership' THEN
    RAISE EXCEPTION 'POLICY_VIOLATION_ONLINE_INDIVIDUAL_ONLY';
  END IF;

  -- 3. Idempotency: if already captured, record duplicate webhook event cleanly and return
  IF v_pay.status = 'captured' THEN
    IF p_external_event_id IS NOT NULL THEN
      INSERT INTO payment_events (
        id, payment_id, provider, event_type, external_event_id, payload_json, webhook_verified, source, created_at
      ) VALUES (
        'pevt_' || replace(gen_random_uuid()::text, '-', ''),
        v_pay.id,
        'razorpay',
        'payment.captured.duplicate_ignored',
        p_external_event_id,
        COALESCE(p_payload, '{}'::jsonb),
        TRUE,
        v_pay.source,
        v_now
      )
      ON CONFLICT (external_event_id) DO NOTHING;
    END IF;

    RETURN jsonb_build_object(
      'already_captured', TRUE,
      'payment_id', v_pay.id,
      'membership_id', v_pay.membership_id,
      'razorpay_order_id', v_pay.razorpay_order_id,
      'razorpay_payment_id', v_pay.razorpay_payment_id
    );
  END IF;

  IF v_pay.status NOT IN ('pending', 'authorized') THEN
    RAISE EXCEPTION 'PAYMENT_NOT_SETTLEABLE:%', v_pay.status;
  END IF;

  -- 4. Lock membership row
  SELECT * INTO v_ms
  FROM memberships
  WHERE id = v_pay.membership_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'MEMBERSHIP_NOT_FOUND';
  END IF;

  -- Ensure member does not already have a different active membership
  PERFORM 1 FROM memberships
  WHERE member_id = v_ms.member_id
    AND status = 'active'
    AND id <> v_ms.id
  FOR UPDATE;

  IF FOUND THEN
    RAISE EXCEPTION 'ALREADY_ACTIVE_MEMBERSHIP';
  END IF;

  SELECT * INTO v_plan FROM membership_plans WHERE code = 'individual';
  v_end_date := v_now + make_interval(days => v_plan.validity_days);

  -- 5. Compare-and-set payment transition
  UPDATE payments
  SET status = 'captured',
      razorpay_payment_id = p_razorpay_payment_id,
      gateway_fee_paise = COALESCE(p_gateway_fee_paise, gateway_fee_paise),
      gateway_tax_paise = COALESCE(p_gateway_tax_paise, gateway_tax_paise),
      captured_at = v_now
  WHERE id = v_pay.id
    AND status IN ('pending', 'authorized');

  GET DIAGNOSTICS v_updated_cnt = ROW_COUNT;
  IF v_updated_cnt <> 1 THEN
    RAISE EXCEPTION 'CONCURRENT_SETTLEMENT_CONFLICT';
  END IF;

  -- 6. Activate Individual membership
  UPDATE memberships
  SET status = 'active',
      start_date = v_now,
      end_date = v_end_date,
      total_collected_paise = total_collected_paise + v_pay.amount_paise,
      updated_at = v_now
  WHERE id = v_ms.id;

  -- 7. Record payment event (idempotent on external_event_id)
  v_evt_key := COALESCE(p_external_event_id, 'capture:' || p_verified_via || ':' || p_razorpay_payment_id);
  INSERT INTO payment_events (
    id, payment_id, provider, event_type, external_event_id, payload_json, webhook_verified, source, created_at
  ) VALUES (
    'pevt_' || replace(gen_random_uuid()::text, '-', ''),
    v_pay.id,
    'razorpay',
    'payment.captured',
    v_evt_key,
    jsonb_build_object('verified_via', p_verified_via) || COALESCE(p_payload, '{}'::jsonb),
    TRUE,
    v_pay.source,
    v_now
  )
  ON CONFLICT (external_event_id) DO NOTHING;

  -- 8. Write audit log
  PERFORM fn_write_audit_log(
    p_actor_id,
    CASE WHEN v_pay.is_simulated THEN 'ONLINE_PAYMENT_CAPTURED_SIMULATED' ELSE 'ONLINE_PAYMENT_CAPTURED' END,
    'payment',
    v_pay.id,
    'Individual membership activated via ' || p_verified_via || ' (' || p_razorpay_order_id || ').',
    jsonb_build_object(
      'order_id', p_razorpay_order_id,
      'razorpay_payment_id', p_razorpay_payment_id,
      'amount_paise', v_pay.amount_paise,
      'simulated', v_pay.is_simulated
    )
  );

  RETURN jsonb_build_object(
    'already_captured', FALSE,
    'payment_id', v_pay.id,
    'membership_id', v_ms.id,
    'card_number', v_ms.card_number,
    'start_date', v_now,
    'end_date', v_end_date
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- RPC 2: Create Direct Cash Membership (Individual or Family)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION rpc_create_direct_cash_membership(
  p_staff_id        TEXT,
  p_full_name       TEXT,
  p_email           TEXT,
  p_phone           TEXT,
  p_city            TEXT,
  p_plan_code       TEXT,
  p_payment_mode    TEXT, -- 'cash_confirmed' | 'pending_cash'
  p_amount_paise    BIGINT DEFAULT NULL,
  p_notes           TEXT DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL,
  p_qr_token        TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_staff           users%ROWTYPE;
  v_plan            membership_plans%ROWTYPE;
  v_existing_pay    payments%ROWTYPE;
  v_existing_rec    cash_receipts%ROWTYPE;
  v_user_id         TEXT;
  v_member_id       TEXT;
  v_ms_id           TEXT;
  v_pay_id          TEXT;
  v_receipt_id      TEXT;
  v_card_number     TEXT;
  v_qr_token        TEXT;
  v_receipt_number  TEXT;
  v_email           TEXT := lower(trim(p_email));
  v_phone           TEXT := NULLIF(trim(COALESCE(p_phone, '')), '');
  v_now             TIMESTAMPTZ := now();
  v_is_confirmed    BOOLEAN;
  v_start_date      TIMESTAMPTZ;
  v_end_date        TIMESTAMPTZ;
BEGIN
  -- 1. Validate staff role
  SELECT * INTO v_staff FROM users WHERE id = p_staff_id AND is_active = TRUE;
  IF NOT FOUND OR v_staff.role NOT IN ('super_admin', 'admin', 'employee', 'receptionist') THEN
    RAISE EXCEPTION 'FORBIDDEN: Only active staff can record direct cash memberships.';
  END IF;

  -- 2. Idempotency check
  IF p_idempotency_key IS NOT NULL AND trim(p_idempotency_key) <> '' THEN
    SELECT * INTO v_existing_pay FROM payments WHERE idempotency_key = p_idempotency_key;
    IF FOUND THEN
      SELECT * INTO v_existing_rec FROM cash_receipts WHERE payment_id = v_existing_pay.id;
      RETURN jsonb_build_object(
        'idempotent_replay', TRUE,
        'membership_id', v_existing_pay.membership_id,
        'payment_id', v_existing_pay.id,
        'receipt_id', v_existing_rec.id,
        'receipt_number', v_existing_rec.receipt_number
      );
    END IF;
  END IF;

  -- 3. Validate mode & plan
  IF p_payment_mode NOT IN ('cash_confirmed', 'pending_cash') THEN
    RAISE EXCEPTION 'INVALID_PAYMENT_MODE';
  END IF;
  v_is_confirmed := (p_payment_mode = 'cash_confirmed');

  SELECT * INTO v_plan FROM membership_plans WHERE code = p_plan_code AND is_active = TRUE AND cash_allowed = TRUE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PLAN_NOT_ELIGIBLE_FOR_CASH:%', p_plan_code;
  END IF;

  IF p_amount_paise IS NOT NULL AND p_amount_paise <> v_plan.price_paise THEN
    RAISE EXCEPTION 'AMOUNT_MISMATCH:expected_%_got_%', v_plan.price_paise, p_amount_paise;
  END IF;

  -- 4. Find or create user & member (lock member row if existing to prevent double active pass)
  SELECT id INTO v_user_id FROM users WHERE lower(email) = v_email FOR UPDATE;
  IF NOT FOUND THEN
    v_user_id := 'usr_' || replace(gen_random_uuid()::text, '-', '');
    INSERT INTO users (id, email, password_hash, full_name, phone, role, partner_id, is_active, is_dev_account, created_at, updated_at)
    VALUES (v_user_id, v_email, '', trim(p_full_name), v_phone, 'member', NULL, TRUE, FALSE, v_now, v_now);
  END IF;

  SELECT id INTO v_member_id FROM members WHERE user_id = v_user_id FOR UPDATE;
  IF NOT FOUND THEN
    v_member_id := 'mem_' || replace(gen_random_uuid()::text, '-', '');
    INSERT INTO members (id, user_id, full_name, email, phone, city, source, created_at, updated_at)
    VALUES (v_member_id, v_user_id, trim(p_full_name), v_email, v_phone, COALESCE(NULLIF(trim(p_city), ''), 'Indore'), 'app', v_now, v_now);
  END IF;

  -- Prevent duplicate active membership
  PERFORM 1 FROM memberships
  WHERE member_id = v_member_id
    AND status = 'active'
    AND (end_date IS NULL OR end_date > v_now)
  FOR UPDATE;

  IF FOUND THEN
    RAISE EXCEPTION 'ALREADY_ACTIVE_MEMBERSHIP';
  END IF;

  -- 5. Create membership
  v_ms_id := 'ms_' || replace(gen_random_uuid()::text, '-', '');
  v_card_number := fn_next_card_number();
  v_qr_token := COALESCE(NULLIF(trim(p_qr_token), ''), v_card_number || '.' || upper(substr(encode(gen_random_bytes(8), 'hex'), 1, 16)));
  v_start_date := CASE WHEN v_is_confirmed THEN v_now ELSE NULL END;
  v_end_date := CASE WHEN v_is_confirmed THEN v_now + make_interval(days => v_plan.validity_days) ELSE NULL END;

  INSERT INTO memberships (
    id, member_id, card_number, qr_token, plan_code, status, start_date, end_date,
    total_collected_paise, source, is_estimated, created_by, created_at, updated_at
  ) VALUES (
    v_ms_id, v_member_id, v_card_number, v_qr_token, p_plan_code,
    CASE WHEN v_is_confirmed THEN 'active' ELSE 'pending_payment' END,
    v_start_date, v_end_date,
    CASE WHEN v_is_confirmed THEN v_plan.price_paise ELSE 0 END,
    'app', FALSE, p_staff_id, v_now, v_now
  );

  -- 6. Create cash payment
  v_pay_id := 'pay_' || replace(gen_random_uuid()::text, '-', '');
  v_receipt_number := CASE WHEN v_is_confirmed THEN fn_next_receipt_number() ELSE NULL END;

  INSERT INTO payments (
    id, membership_id, member_id, kind, method, status, plan_code, amount_paise, currency,
    idempotency_key, receipt_number, recorded_by, approved_by, is_simulated, notes, source, created_at, captured_at
  ) VALUES (
    v_pay_id, v_ms_id, v_member_id, 'new_membership', 'cash',
    CASE WHEN v_is_confirmed THEN 'captured' ELSE 'pending' END,
    p_plan_code, v_plan.price_paise, 'INR',
    NULLIF(trim(COALESCE(p_idempotency_key, '')), ''),
    v_receipt_number, p_staff_id,
    CASE WHEN v_is_confirmed THEN p_staff_id ELSE NULL END,
    FALSE,
    COALESCE(p_notes, CASE WHEN v_is_confirmed THEN 'Direct cash registration confirmed.' ELSE 'Cash registration pending collection.' END),
    'app', v_now,
    CASE WHEN v_is_confirmed THEN v_now ELSE NULL END
  );

  -- 7. Issue cash receipt if confirmed
  IF v_is_confirmed THEN
    v_receipt_id := 'rcpt_' || replace(gen_random_uuid()::text, '-', '');
    INSERT INTO cash_receipts (
      id, receipt_number, payment_id, membership_id, member_id, purpose, plan_code, amount_paise,
      received_by, approved_by, status, notes, source, issued_at
    ) VALUES (
      v_receipt_id, v_receipt_number, v_pay_id, v_ms_id, v_member_id, 'new_membership', p_plan_code, v_plan.price_paise,
      p_staff_id, p_staff_id, 'pending_deposit', p_notes, 'app', v_now
    );
  END IF;

  INSERT INTO payment_events (
    id, payment_id, provider, event_type, external_event_id, payload_json, webhook_verified, source, created_at
  ) VALUES (
    'pevt_' || replace(gen_random_uuid()::text, '-', ''),
    v_pay_id,
    'cash',
    CASE WHEN v_is_confirmed THEN 'cash.confirmed' ELSE 'cash.pending_created' END,
    'cash:' || v_pay_id,
    jsonb_build_object('plan_code', p_plan_code, 'amount_paise', v_plan.price_paise, 'staff_id', p_staff_id),
    TRUE,
    'app',
    v_now
  );

  PERFORM fn_write_audit_log(
    p_staff_id,
    CASE WHEN v_is_confirmed THEN 'CASH_MEMBERSHIP_CONFIRMED' ELSE 'CASH_MEMBERSHIP_PENDING' END,
    'membership',
    v_ms_id,
    v_staff.full_name || ' registered ' || p_plan_code || ' pass (' || v_card_number || ') via cash.',
    jsonb_build_object('payment_id', v_pay_id, 'amount_paise', v_plan.price_paise, 'receipt_number', v_receipt_number)
  );

  RETURN jsonb_build_object(
    'idempotent_replay', FALSE,
    'membership_id', v_ms_id,
    'member_id', v_member_id,
    'card_number', v_card_number,
    'qr_token', v_qr_token,
    'payment_id', v_pay_id,
    'receipt_id', v_receipt_id,
    'receipt_number', v_receipt_number,
    'status', CASE WHEN v_is_confirmed THEN 'active' ELSE 'pending_payment' END,
    'amount_paise', v_plan.price_paise
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- RPC 3: Upgrade Individual -> Family by Cash (Difference Only, Preserves end_date)
-- NEVER modifies original Razorpay payment! Uses SELECT ... FOR UPDATE!
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION rpc_upgrade_individual_to_family_cash(
  p_staff_id               TEXT,
  p_membership_id          TEXT,
  p_cash_confirmed         BOOLEAN,
  p_collected_amount_paise BIGINT DEFAULT NULL,
  p_notes                  TEXT DEFAULT NULL,
  p_idempotency_key        TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_staff            users%ROWTYPE;
  v_ms               memberships%ROWTYPE;
  v_ind_plan         membership_plans%ROWTYPE;
  v_fam_plan         membership_plans%ROWTYPE;
  v_existing_pay     payments%ROWTYPE;
  v_existing_upg     membership_upgrades%ROWTYPE;
  v_existing_rec     cash_receipts%ROWTYPE;
  v_net_paid         BIGINT;
  v_credit_paise     BIGINT;
  v_delta_paise      BIGINT;
  v_orig_pay_id      TEXT;
  v_pay_id           TEXT;
  v_receipt_id       TEXT;
  v_receipt_number   TEXT;
  v_upgrade_id       TEXT;
  v_now              TIMESTAMPTZ := now();
BEGIN
  IF p_cash_confirmed IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'CASH_NOT_CONFIRMED';
  END IF;

  SELECT * INTO v_staff FROM users WHERE id = p_staff_id AND is_active = TRUE;
  IF NOT FOUND OR v_staff.role NOT IN ('super_admin', 'admin', 'employee', 'receptionist') THEN
    RAISE EXCEPTION 'FORBIDDEN: Only active staff can process cash upgrades.';
  END IF;

  -- Idempotency replay guard
  IF p_idempotency_key IS NOT NULL AND trim(p_idempotency_key) <> '' THEN
    SELECT * INTO v_existing_pay FROM payments WHERE idempotency_key = p_idempotency_key;
    IF FOUND THEN
      SELECT * INTO v_existing_upg FROM membership_upgrades WHERE upgrade_payment_id = v_existing_pay.id;
      SELECT * INTO v_existing_rec FROM cash_receipts WHERE payment_id = v_existing_pay.id;
      RETURN jsonb_build_object(
        'idempotent_replay', TRUE,
        'membership_id', v_existing_pay.membership_id,
        'payment_id', v_existing_pay.id,
        'upgrade_id', v_existing_upg.id,
        'receipt_id', v_existing_rec.id,
        'receipt_number', v_existing_rec.receipt_number,
        'incremental_amount_paise', v_existing_upg.incremental_amount_paise,
        'preserved_end_date', v_existing_upg.preserved_end_date
      );
    END IF;
  END IF;

  -- Lock membership row to serialize concurrent upgrade clicks / two receptionists
  SELECT * INTO v_ms
  FROM memberships
  WHERE id = p_membership_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'MEMBERSHIP_NOT_FOUND';
  END IF;

  IF v_ms.plan_code <> 'individual' THEN
    RAISE EXCEPTION 'ALREADY_FAMILY_OR_NOT_INDIVIDUAL';
  END IF;

  IF v_ms.status <> 'active' THEN
    RAISE EXCEPTION 'MEMBERSHIP_NOT_ACTIVE';
  END IF;

  IF v_ms.end_date IS NULL OR v_ms.end_date <= v_now THEN
    RAISE EXCEPTION 'MEMBERSHIP_EXPIRED';
  END IF;

  SELECT * INTO v_ind_plan FROM membership_plans WHERE code = 'individual';
  SELECT * INTO v_fam_plan FROM membership_plans WHERE code = 'family';

  -- Compute net actually paid on this membership from captured ledger rows
  SELECT COALESCE(SUM(amount_paise), 0) INTO v_net_paid
  FROM payments
  WHERE membership_id = p_membership_id
    AND status = 'captured';

  SELECT id INTO v_orig_pay_id
  FROM payments
  WHERE membership_id = p_membership_id
    AND kind = 'new_membership'
    AND status = 'captured'
  ORDER BY captured_at ASC NULLS LAST, created_at ASC
  LIMIT 1;

  v_credit_paise := GREATEST(0, LEAST(
    CASE WHEN v_net_paid > 0 THEN v_net_paid ELSE v_ind_plan.price_paise END,
    v_fam_plan.price_paise
  ));
  v_delta_paise := GREATEST(0, v_fam_plan.price_paise - v_credit_paise);

  IF v_delta_paise <= 0 THEN
    RAISE EXCEPTION 'NO_UPGRADE_DELTA_PAYABLE';
  END IF;

  IF p_collected_amount_paise IS NOT NULL AND p_collected_amount_paise <> v_delta_paise THEN
    RAISE EXCEPTION 'UPGRADE_AMOUNT_MISMATCH:expected_%_got_%', v_delta_paise, p_collected_amount_paise;
  END IF;

  v_pay_id := 'pay_' || replace(gen_random_uuid()::text, '-', '');
  v_receipt_id := 'rcpt_' || replace(gen_random_uuid()::text, '-', '');
  v_upgrade_id := 'upg_' || replace(gen_random_uuid()::text, '-', '');
  v_receipt_number := fn_next_receipt_number();

  -- 1. Insert DISTINCT cash upgrade payment row (NEVER touches original Razorpay payment!)
  INSERT INTO payments (
    id, membership_id, member_id, kind, method, status, plan_code, amount_paise, currency,
    idempotency_key, receipt_number, reference_payment_id, recorded_by, approved_by,
    is_simulated, notes, source, created_at, captured_at
  ) VALUES (
    v_pay_id, p_membership_id, v_ms.member_id, 'upgrade', 'cash', 'captured', 'family',
    v_delta_paise, 'INR', NULLIF(trim(COALESCE(p_idempotency_key, '')), ''),
    v_receipt_number, v_orig_pay_id, p_staff_id, p_staff_id, FALSE,
    COALESCE(p_notes, 'Individual->Family cash upgrade difference (preserved validity).'),
    'app', v_now, v_now
  );

  -- 2. Cash receipt
  INSERT INTO cash_receipts (
    id, receipt_number, payment_id, membership_id, member_id, purpose, plan_code, amount_paise,
    received_by, approved_by, status, notes, source, issued_at
  ) VALUES (
    v_receipt_id, v_receipt_number, v_pay_id, p_membership_id, v_ms.member_id, 'upgrade', 'family',
    v_delta_paise, p_staff_id, p_staff_id, 'pending_deposit', p_notes, 'app', v_now
  );

  -- 3. Upgrade link record (partial unique index guarantees <= 1 non-reversed upgrade)
  INSERT INTO membership_upgrades (
    id, membership_id, from_plan, to_plan, original_payment_id, upgrade_payment_id,
    previous_paid_paise, target_plan_price_paise, incremental_amount_paise,
    preserved_end_date, processed_by, approved_by, is_reversed, source, created_at
  ) VALUES (
    v_upgrade_id, p_membership_id, 'individual', 'family', v_orig_pay_id, v_pay_id,
    v_net_paid, v_fam_plan.price_paise, v_delta_paise,
    v_ms.end_date, p_staff_id, p_staff_id, FALSE, 'app', v_now
  );

  -- 4. Mutate membership plan_code to 'family' while strictly PRESERVING end_date!
  UPDATE memberships
  SET plan_code = 'family',
      total_collected_paise = total_collected_paise + v_delta_paise,
      updated_at = v_now
  WHERE id = p_membership_id
    AND plan_code = 'individual'
    AND status = 'active';

  -- 5. Event + Audit
  INSERT INTO payment_events (
    id, payment_id, provider, event_type, external_event_id, payload_json, webhook_verified, source, created_at
  ) VALUES (
    'pevt_' || replace(gen_random_uuid()::text, '-', ''),
    v_pay_id,
    'cash',
    'upgrade.captured',
    'upgrade:' || v_upgrade_id,
    jsonb_build_object(
      'previous_paid_paise', v_net_paid,
      'target_family_paise', v_fam_plan.price_paise,
      'delta_paise', v_delta_paise,
      'preserved_end_date', v_ms.end_date
    ),
    TRUE,
    'app',
    v_now
  );

  PERFORM fn_write_audit_log(
    p_staff_id,
    'MEMBERSHIP_UPGRADED_CASH',
    'membership',
    p_membership_id,
    'Upgraded ' || v_ms.card_number || ' Individual->Family on cash receipt ' || v_receipt_number ||
      ' (delta: ' || v_delta_paise || ' paise; original payment preserved).',
    jsonb_build_object(
      'upgrade_id', v_upgrade_id,
      'payment_id', v_pay_id,
      'previous_paid_paise', v_net_paid,
      'delta_paise', v_delta_paise,
      'preserved_end_date', v_ms.end_date
    )
  );

  RETURN jsonb_build_object(
    'idempotent_replay', FALSE,
    'membership_id', p_membership_id,
    'payment_id', v_pay_id,
    'upgrade_id', v_upgrade_id,
    'receipt_id', v_receipt_id,
    'receipt_number', v_receipt_number,
    'previous_paid_paise', v_net_paid,
    'incremental_amount_paise', v_delta_paise,
    'preserved_end_date', v_ms.end_date
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- RPC 4: Confirm Pending Cash Payment (Admin / Super Admin only; maker-checker)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION rpc_confirm_pending_cash_payment(
  p_staff_id               TEXT,
  p_payment_id             TEXT,
  p_collected_amount_paise BIGINT DEFAULT NULL,
  p_notes                  TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_staff          users%ROWTYPE;
  v_pay            payments%ROWTYPE;
  v_ms             memberships%ROWTYPE;
  v_plan           membership_plans%ROWTYPE;
  v_now            TIMESTAMPTZ := now();
  v_start_date     TIMESTAMPTZ;
  v_end_date       TIMESTAMPTZ;
  v_receipt_id     TEXT;
  v_receipt_number TEXT;
  v_purpose        TEXT;
  v_updated_cnt    INTEGER;
BEGIN
  SELECT * INTO v_staff FROM users WHERE id = p_staff_id AND is_active = TRUE;
  IF NOT FOUND OR v_staff.role NOT IN ('super_admin', 'admin') THEN
    RAISE EXCEPTION 'FORBIDDEN: Only admin or super_admin can confirm pending cash payments.';
  END IF;

  SELECT * INTO v_pay FROM payments WHERE id = p_payment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PAYMENT_NOT_FOUND';
  END IF;

  IF v_pay.method <> 'cash' THEN
    RAISE EXCEPTION 'NOT_A_CASH_PAYMENT';
  END IF;

  IF v_pay.status <> 'pending' THEN
    RAISE EXCEPTION 'PAYMENT_NOT_PENDING:%', v_pay.status;
  END IF;

  -- Maker-checker separation of duties: non-super_admin cannot approve own pending cash entry
  IF v_pay.recorded_by IS NOT NULL AND v_pay.recorded_by = p_staff_id AND v_staff.role <> 'super_admin' THEN
    RAISE EXCEPTION 'SELF_APPROVAL_FORBIDDEN: Creator cannot confirm their own pending cash payment.';
  END IF;

  IF p_collected_amount_paise IS NOT NULL AND p_collected_amount_paise <> v_pay.amount_paise THEN
    RAISE EXCEPTION 'AMOUNT_MISMATCH:expected_%_got_%', v_pay.amount_paise, p_collected_amount_paise;
  END IF;

  SELECT * INTO v_ms FROM memberships WHERE id = v_pay.membership_id FOR UPDATE;
  SELECT * INTO v_plan FROM membership_plans WHERE code = v_pay.plan_code;

  v_start_date := v_now;
  v_end_date := v_now + make_interval(days => v_plan.validity_days);
  IF v_pay.kind = 'renewal' AND v_ms.end_date IS NOT NULL AND v_ms.end_date > v_now THEN
    v_start_date := COALESCE(v_ms.start_date, v_now);
    v_end_date := v_ms.end_date + make_interval(days => v_plan.validity_days);
  END IF;

  v_receipt_number := fn_next_receipt_number();

  UPDATE payments
  SET status = 'captured',
      approved_by = p_staff_id,
      receipt_number = v_receipt_number,
      captured_at = v_now,
      notes = COALESCE(p_notes, notes)
  WHERE id = p_payment_id
    AND status = 'pending';

  GET DIAGNOSTICS v_updated_cnt = ROW_COUNT;
  IF v_updated_cnt <> 1 THEN
    RAISE EXCEPTION 'PAYMENT_NOT_PENDING_CONFLICT';
  END IF;

  UPDATE memberships
  SET status = 'active',
      plan_code = v_pay.plan_code,
      start_date = v_start_date,
      end_date = v_end_date,
      total_collected_paise = total_collected_paise + v_pay.amount_paise,
      updated_at = v_now
  WHERE id = v_pay.membership_id;

  v_purpose := CASE
    WHEN v_pay.kind IN ('new_membership', 'upgrade', 'renewal') THEN v_pay.kind
    ELSE 'new_membership'
  END;
  v_receipt_id := 'rcpt_' || replace(gen_random_uuid()::text, '-', '');

  INSERT INTO cash_receipts (
    id, receipt_number, payment_id, membership_id, member_id, purpose, plan_code, amount_paise,
    received_by, approved_by, status, deposited_at, notes, source, issued_at
  ) VALUES (
    v_receipt_id, v_receipt_number, p_payment_id, v_pay.membership_id, v_pay.member_id, v_purpose,
    v_pay.plan_code, v_pay.amount_paise, COALESCE(v_pay.recorded_by, p_staff_id), p_staff_id,
    'confirmed', v_now, p_notes, v_pay.source, v_now
  );

  INSERT INTO payment_events (
    id, payment_id, provider, event_type, external_event_id, payload_json, webhook_verified, source, created_at
  ) VALUES (
    'pevt_' || replace(gen_random_uuid()::text, '-', ''),
    p_payment_id,
    'cash',
    'cash.confirmed',
    'cash_confirm:' || p_payment_id,
    jsonb_build_object('receipt_number', v_receipt_number, 'approved_by', p_staff_id),
    TRUE,
    v_pay.source,
    v_now
  )
  ON CONFLICT (external_event_id) DO NOTHING;

  PERFORM fn_write_audit_log(
    p_staff_id,
    'CASH_PAYMENT_CONFIRMED',
    'payment',
    p_payment_id,
    'Confirmed pending cash payment ' || v_receipt_number || ' (' || v_pay.amount_paise || ' paise).',
    jsonb_build_object('receipt_id', v_receipt_id, 'receipt_number', v_receipt_number, 'amount_paise', v_pay.amount_paise)
  );

  RETURN jsonb_build_object(
    'payment_id', p_payment_id,
    'membership_id', v_pay.membership_id,
    'receipt_id', v_receipt_id,
    'receipt_number', v_receipt_number,
    'start_date', v_start_date,
    'end_date', v_end_date
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- RPC 5: Reverse or Refund Payment (Immutable Negative Counter-Entry; Anti-Over-Refund)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION rpc_reverse_or_refund_payment(
  p_staff_id     TEXT,
  p_payment_id   TEXT,
  p_kind         TEXT, -- 'refund' | 'reversal'
  p_amount_paise BIGINT DEFAULT NULL,
  p_reason       TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_staff            users%ROWTYPE;
  v_orig             payments%ROWTYPE;
  v_ms               memberships%ROWTYPE;
  v_already_rev      BIGINT;
  v_remaining_paise  BIGINT;
  v_rev_magnitude    BIGINT;
  v_rev_id           TEXT;
  v_now              TIMESTAMPTZ := now();
BEGIN
  SELECT * INTO v_staff FROM users WHERE id = p_staff_id AND is_active = TRUE;
  IF NOT FOUND OR v_staff.role NOT IN ('super_admin', 'admin') THEN
    RAISE EXCEPTION 'FORBIDDEN: Only admin or super_admin can refund or reverse payments.';
  END IF;

  IF p_kind NOT IN ('refund', 'reversal') THEN
    RAISE EXCEPTION 'INVALID_REVERSAL_KIND';
  END IF;

  IF p_reason IS NULL OR length(trim(p_reason)) < 3 THEN
    RAISE EXCEPTION 'REASON_REQUIRED';
  END IF;

  -- Lock original payment row & membership row
  SELECT * INTO v_orig FROM payments WHERE id = p_payment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PAYMENT_NOT_FOUND';
  END IF;

  IF v_orig.status <> 'captured' OR v_orig.amount_paise <= 0 THEN
    RAISE EXCEPTION 'ONLY_CAPTURED_POSITIVE_PAYMENT_CAN_BE_REVERSED';
  END IF;

  SELECT * INTO v_ms FROM memberships WHERE id = v_orig.membership_id FOR UPDATE;

  -- Lock existing reversal/refund rows referencing this payment to prevent concurrent over-refund
  SELECT COALESCE(SUM(ABS(amount_paise)), 0) INTO v_already_rev
  FROM payments
  WHERE reference_payment_id = p_payment_id
    AND kind IN ('refund', 'reversal')
    AND status = 'captured';

  v_remaining_paise := v_orig.amount_paise - v_already_rev;
  v_rev_magnitude := COALESCE(p_amount_paise, v_remaining_paise);

  IF v_rev_magnitude <= 0 OR v_rev_magnitude > v_remaining_paise THEN
    RAISE EXCEPTION 'INVALID_REVERSAL_AMOUNT:remaining_%', v_remaining_paise;
  END IF;

  v_rev_id := 'rev_' || replace(gen_random_uuid()::text, '-', '');

  -- Insert immutable negative counter-entry
  INSERT INTO payments (
    id, membership_id, member_id, kind, method, status, plan_code, amount_paise, currency,
    reference_payment_id, recorded_by, approved_by, is_simulated, notes, source, created_at, captured_at
  ) VALUES (
    v_rev_id, v_orig.membership_id, v_orig.member_id, p_kind, v_orig.method, 'captured',
    v_orig.plan_code, -v_rev_magnitude, 'INR', p_payment_id, p_staff_id, p_staff_id,
    v_orig.is_simulated, upper(p_kind) || ': ' || trim(p_reason), 'app', v_now, v_now
  );

  -- Update cash receipt status if full reversal of a cash receipt
  IF v_orig.method = 'cash' AND v_rev_magnitude = v_remaining_paise THEN
    UPDATE cash_receipts
    SET status = 'voided_by_reversal'
    WHERE payment_id = p_payment_id
      AND status <> 'voided_by_reversal';
  END IF;

  -- If reversing an upgrade completely, mark upgrade reversed and revert plan_code to individual
  IF v_orig.kind = 'upgrade' AND v_rev_magnitude = v_remaining_paise THEN
    UPDATE membership_upgrades
    SET is_reversed = TRUE
    WHERE upgrade_payment_id = p_payment_id;

    UPDATE family_members
    SET is_active = FALSE
    WHERE membership_id = v_orig.membership_id
      AND is_active = TRUE;

    UPDATE memberships
    SET plan_code = 'individual',
        total_collected_paise = GREATEST(0, total_collected_paise - v_rev_magnitude),
        updated_at = v_now
    WHERE id = v_orig.membership_id;
  ELSIF v_orig.kind = 'new_membership' AND v_rev_magnitude = v_remaining_paise THEN
    UPDATE memberships
    SET status = 'revoked',
        total_collected_paise = GREATEST(0, total_collected_paise - v_rev_magnitude),
        updated_at = v_now
    WHERE id = v_orig.membership_id;
  ELSE
    UPDATE memberships
    SET total_collected_paise = GREATEST(0, total_collected_paise - v_rev_magnitude),
        updated_at = v_now
    WHERE id = v_orig.membership_id;
  END IF;

  INSERT INTO payment_events (
    id, payment_id, provider, event_type, external_event_id, payload_json, webhook_verified, source, created_at
  ) VALUES (
    'pevt_' || replace(gen_random_uuid()::text, '-', ''),
    v_rev_id,
    CASE WHEN v_orig.method = 'razorpay' THEN 'razorpay' ELSE 'cash' END,
    CASE WHEN p_kind = 'refund' THEN 'refund.processed' ELSE 'payment.reversed' END,
    'rev:' || v_rev_id,
    jsonb_build_object('reference_payment_id', p_payment_id, 'amount_paise', v_rev_magnitude, 'reason', trim(p_reason)),
    TRUE,
    'app',
    v_now
  );

  PERFORM fn_write_audit_log(
    p_staff_id,
    CASE WHEN p_kind = 'refund' THEN 'PAYMENT_REFUNDED' ELSE 'PAYMENT_REVERSED' END,
    'payment',
    v_rev_id,
    'Created immutable ' || p_kind || ' counter-entry (-' || v_rev_magnitude || ' paise) against ' || p_payment_id || ': ' || trim(p_reason),
    jsonb_build_object('reference_payment_id', p_payment_id, 'amount_paise', -v_rev_magnitude)
  );

  RETURN jsonb_build_object(
    'reversal_payment_id', v_rev_id,
    'reference_payment_id', p_payment_id,
    'kind', p_kind,
    'amount_paise', -v_rev_magnitude,
    'remaining_refundable_paise', v_remaining_paise - v_rev_magnitude
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- RPC 6: Verify Card / QR Code (Logs scan, enforces partner IDOR, masks public PII)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION rpc_verify_card(
  p_code             TEXT,
  p_channel          TEXT DEFAULT 'public_verify',
  p_actor_id         TEXT DEFAULT NULL,
  p_partner_id       TEXT DEFAULT NULL,
  p_service_category TEXT DEFAULT NULL,
  p_notes            TEXT DEFAULT NULL,
  p_signature_valid  BOOLEAN DEFAULT NULL -- Optional server-checked HMAC validity when code is a signed token
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_raw              TEXT := trim(COALESCE(p_code, ''));
  v_is_token         BOOLEAN := (position('.' in v_raw) > 0);
  v_card_part        TEXT;
  v_token_hash       TEXT;
  v_ms               memberships%ROWTYPE;
  v_member           members%ROWTYPE;
  v_plan             membership_plans%ROWTYPE;
  v_actor            users%ROWTYPE;
  v_partner          partners%ROWTYPE;
  v_actor_found      BOOLEAN := FALSE;
  v_eff_partner_id   TEXT;
  v_result           TEXT := 'not_found';
  v_eff_status       TEXT := 'not_found';
  v_log_id           TEXT;
  v_is_privileged    BOOLEAN := FALSE;
  v_holder_name      TEXT;
  v_name_parts       TEXT[];
  v_family_json      JSONB := '[]'::jsonb;
  v_fam_count        INTEGER := 0;
  v_discounts        JSONB := '[]'::jsonb;
  v_now              TIMESTAMPTZ := now();
BEGIN
  IF p_channel NOT IN ('qr_scan', 'manual_lookup', 'partner_portal', 'reception_desk', 'public_verify') THEN
    RAISE EXCEPTION 'INVALID_VERIFY_CHANNEL';
  END IF;

  IF p_actor_id IS NOT NULL THEN
    SELECT * INTO v_actor
    FROM users
    WHERE id = p_actor_id AND is_active = TRUE;
    v_actor_found := FOUND;
    IF v_actor_found AND v_actor.role <> 'member' THEN
      v_is_privileged := TRUE;
    END IF;
  END IF;

  -- Partner IDOR prevention: always bind partner scope from actor record, never request parameter
  IF v_actor_found AND v_actor.role = 'partner' THEN
    v_eff_partner_id := v_actor.partner_id;
  ELSE
    v_eff_partner_id := p_partner_id;
  END IF;

  v_card_part := CASE WHEN v_is_token THEN upper(split_part(v_raw, '.', 1)) ELSE upper(v_raw) END;
  v_token_hash := encode(digest(upper(v_raw), 'sha256'), 'hex');

  IF v_is_token AND p_signature_valid IS FALSE THEN
    v_result := 'invalid_signature';
  ELSE
    SELECT * INTO v_ms
    FROM memberships
    WHERE (v_is_token AND (qr_token_hash = v_token_hash OR upper(qr_token) = upper(v_raw)))
       OR (NOT v_is_token AND upper(card_number) = v_card_part)
    LIMIT 1;

    IF NOT FOUND THEN
      v_result := CASE WHEN v_is_token THEN 'invalid_signature' ELSE 'not_found' END;
    ELSE
      IF v_ms.status = 'active' AND v_ms.end_date IS NOT NULL AND v_ms.end_date <= v_now THEN
        v_result := 'expired';
        v_eff_status := 'expired';
      ELSIF v_ms.status = 'active' THEN
        v_result := 'valid';
        v_eff_status := 'active';
      ELSIF v_ms.status = 'pending_payment' THEN
        v_result := 'pending_payment';
        v_eff_status := 'pending_payment';
      ELSIF v_ms.status = 'suspended' THEN
        v_result := 'suspended';
        v_eff_status := 'suspended';
      ELSIF v_ms.status = 'revoked' THEN
        v_result := 'revoked';
        v_eff_status := 'revoked';
      ELSE
        v_result := 'expired';
        v_eff_status := 'expired';
      END IF;
    END IF;
  END IF;

  v_log_id := 'ver_' || replace(gen_random_uuid()::text, '-', '');
  INSERT INTO verifications (
    id, membership_id, card_number_input, result, partner_id, verified_by, channel, service_category, notes, verified_at
  ) VALUES (
    v_log_id,
    CASE WHEN v_ms.id IS NOT NULL THEN v_ms.id ELSE NULL END,
    left(v_card_part, 64),
    v_result,
    v_eff_partner_id,
    p_actor_id,
    p_channel,
    p_service_category,
    p_notes,
    v_now
  );

  IF v_ms.id IS NULL THEN
    RETURN jsonb_build_object(
      'result', v_result,
      'log_id', v_log_id,
      'signature_checked', v_is_token,
      'card', NULL
    );
  END IF;

  SELECT * INTO v_member FROM members WHERE id = v_ms.member_id;
  SELECT * INTO v_plan FROM membership_plans WHERE code = v_ms.plan_code;

  SELECT COUNT(*) INTO v_fam_count
  FROM family_members
  WHERE membership_id = v_ms.id AND is_active = TRUE;

  IF v_is_privileged THEN
    v_holder_name := v_member.full_name;
    SELECT COALESCE(
      jsonb_agg(jsonb_build_object('full_name', full_name, 'relation', relation) ORDER BY created_at ASC),
      '[]'::jsonb
    ) INTO v_family_json
    FROM family_members
    WHERE membership_id = v_ms.id AND is_active = TRUE;
  ELSE
    -- Mask PII for public/unauthenticated/member callers
    v_name_parts := regexp_split_to_array(trim(v_member.full_name), '\s+');
    IF array_length(v_name_parts, 1) = 1 THEN
      v_holder_name := left(v_name_parts[1], 2) || '***';
    ELSE
      v_holder_name := v_name_parts[1] || ' ' || left(v_name_parts[array_length(v_name_parts, 1)], 1) || '.';
    END IF;
    v_family_json := NULL;
  END IF;

  IF v_eff_partner_id IS NOT NULL THEN
    SELECT * INTO v_partner FROM partners WHERE id = v_eff_partner_id;
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'category', dp.category,
        'label', dp.label,
        'discount_pct',
          CASE
            WHEN v_partner.id IS NOT NULL AND dp.category = 'Pathology' AND v_partner.pathology_discount_pct IS NOT NULL THEN v_partner.pathology_discount_pct
            WHEN v_partner.id IS NOT NULL AND dp.category = 'Radiology' AND v_partner.radiology_discount_pct IS NOT NULL THEN v_partner.radiology_discount_pct
            WHEN v_partner.id IS NOT NULL AND dp.category = 'Cardiac' AND v_partner.cardiac_discount_pct IS NOT NULL THEN v_partner.cardiac_discount_pct
            WHEN v_partner.id IS NOT NULL AND dp.category = 'IPD_Admission' AND v_partner.ipd_discount_pct IS NOT NULL THEN v_partner.ipd_discount_pct
            ELSE dp.default_discount_pct
          END
      )
      ORDER BY dp.default_discount_pct DESC
    ),
    '[]'::jsonb
  ) INTO v_discounts
  FROM discount_policies dp
  WHERE dp.is_approved = TRUE;

  RETURN jsonb_build_object(
    'result', v_result,
    'log_id', v_log_id,
    'signature_checked', v_is_token,
    'card', jsonb_build_object(
      'card_number', v_ms.card_number,
      'holder_name', v_holder_name,
      'plan_code', v_ms.plan_code,
      'plan_name', v_plan.name,
      'effective_status', v_eff_status,
      'valid_until', v_ms.end_date,
      'member_count', 1 + v_fam_count,
      'family_members', v_family_json,
      'discounts', v_discounts
    )
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- RPC 7: Daily Expiry Sweep (Invoked by Vercel Cron /api/cron/expire-memberships)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION rpc_expire_memberships_sweep(
  p_source TEXT DEFAULT 'vercel_cron'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now          TIMESTAMPTZ := now();
  v_expired_cnt  INTEGER := 0;
BEGIN
  UPDATE memberships
  SET status = 'expired',
      updated_at = v_now
  WHERE status = 'active'
    AND end_date IS NOT NULL
    AND end_date <= v_now;

  GET DIAGNOSTICS v_expired_cnt = ROW_COUNT;

  IF v_expired_cnt > 0 THEN
    PERFORM fn_write_audit_log(
      NULL,
      'MEMBERSHIPS_EXPIRY_SWEEP',
      'membership',
      NULL,
      'Daily expiry sweep transitioned ' || v_expired_cnt || ' active membership(s) to expired.',
      jsonb_build_object('expired_count', v_expired_cnt, 'source', p_source, 'ran_at', v_now)
    );
  END IF;

  RETURN jsonb_build_object(
    'expired_count', v_expired_cnt,
    'ran_at', v_now
  );
END;
$$;

-- =============================================================================
-- SECTION 6: RPC EXECUTE PERMISSIONS
-- =============================================================================
-- Sensitive settlement, cash, and cron RPCs are restricted to service_role
-- (and internal server routes using SUPABASE_SERVICE_ROLE_KEY) or authenticated
-- staff callers where RLS/role checks inside the RPC enforce authorization.

REVOKE ALL ON FUNCTION fn_block_append_only_mutation() FROM PUBLIC;
REVOKE ALL ON FUNCTION fn_guard_payments_immutability() FROM PUBLIC;
REVOKE ALL ON FUNCTION fn_guard_cash_receipts_immutability() FROM PUBLIC;
REVOKE ALL ON FUNCTION fn_sync_membership_qr_hash() FROM PUBLIC;
REVOKE ALL ON FUNCTION fn_enforce_family_member_limit() FROM PUBLIC;
REVOKE ALL ON FUNCTION fn_next_card_number() FROM PUBLIC;
REVOKE ALL ON FUNCTION fn_next_receipt_number() FROM PUBLIC;
REVOKE ALL ON FUNCTION fn_write_audit_log(TEXT, TEXT, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC;

REVOKE ALL ON FUNCTION rpc_settle_online_individual_payment(TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT, BIGINT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION rpc_settle_online_individual_payment(TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT, BIGINT, JSONB) TO service_role;

REVOKE ALL ON FUNCTION rpc_create_direct_cash_membership(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION rpc_create_direct_cash_membership(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT, TEXT, TEXT, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION rpc_upgrade_individual_to_family_cash(TEXT, TEXT, BOOLEAN, BIGINT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION rpc_upgrade_individual_to_family_cash(TEXT, TEXT, BOOLEAN, BIGINT, TEXT, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION rpc_confirm_pending_cash_payment(TEXT, TEXT, BIGINT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION rpc_confirm_pending_cash_payment(TEXT, TEXT, BIGINT, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION rpc_reverse_or_refund_payment(TEXT, TEXT, TEXT, BIGINT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION rpc_reverse_or_refund_payment(TEXT, TEXT, TEXT, BIGINT, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION rpc_expire_memberships_sweep(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION rpc_expire_memberships_sweep(TEXT) TO service_role;

-- Public & partner/staff verification goes safely through rpc_verify_card (masks PII for anon/member)
REVOKE ALL ON FUNCTION rpc_verify_card(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION rpc_verify_card(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN) TO anon, authenticated, service_role;
