-- =============================================================================
-- MediConnect V2 — Migration 003: IST Analytics & Data-Quality Views (Q1-Q7)
-- =============================================================================
-- Conventions:
--   1. All monetary values are integer BIGINT paise (INR * 100).
--   2. All timestamps are bucketed in Asia/Kolkata (IST, UTC+05:30) BEFORE truncation.
--   3. Upgrades NEVER double-count: v_financial_ledger_entries aggregates payments
--      directly (49900 initial + 50000 upgrade cash = 99900), never joining
--      membership_upgrades as an additional revenue source.
--   4. Refunds and reversals are negative signed entries; Gross vs Net are distinct.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Canonical Unified Financial Ledger View (IST-bucketed)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW v_financial_ledger_entries AS
SELECT
  p.id                                                            AS ledger_entry_id,
  CASE
    WHEN p.kind IN ('refund', 'reversal') THEN p.kind
    WHEN p.method = 'razorpay'            THEN 'online_collection'
    WHEN p.kind = 'upgrade'               THEN 'cash_upgrade_collection'
    WHEN p.kind = 'renewal'               THEN 'cash_renewal_collection'
    ELSE 'cash_direct_collection'
  END                                                             AS entry_kind,
  p.method,
  p.kind,
  p.plan_code,
  p.membership_id,
  p.member_id,
  p.recorded_by                                                   AS staff_user_id,
  p.amount_paise                                                  AS signed_amount_paise,
  p.is_simulated,
  p.source,
  p.is_estimated,
  COALESCE(p.captured_at, p.created_at)                           AS occurred_at,
  (COALESCE(p.captured_at, p.created_at) AT TIME ZONE 'Asia/Kolkata')::DATE AS ist_date,
  DATE_TRUNC('month', COALESCE(p.captured_at, p.created_at) AT TIME ZONE 'Asia/Kolkata')::DATE AS ist_month
FROM payments p
WHERE p.status = 'captured';

-- -----------------------------------------------------------------------------
-- 2. Daily Financial Summary View (IST)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW v_daily_financial_summary_ist AS
SELECT
  (COALESCE(p.captured_at, p.created_at) AT TIME ZONE 'Asia/Kolkata')::DATE AS ist_date,
  p.source,
  COALESCE(SUM(p.amount_paise) FILTER (WHERE p.status = 'captured' AND p.amount_paise > 0), 0)::BIGINT
    AS gross_collected_paise,
  COALESCE(ABS(SUM(p.amount_paise) FILTER (WHERE p.status = 'captured' AND p.kind IN ('refund', 'reversal') AND p.amount_paise < 0)), 0)::BIGINT
    AS refunds_and_reversals_paise,
  COALESCE(SUM(p.amount_paise) FILTER (WHERE p.status = 'captured'), 0)::BIGINT
    AS net_collected_paise,
  COALESCE(SUM(p.amount_paise) FILTER (WHERE p.status = 'captured' AND p.method = 'razorpay' AND p.amount_paise > 0), 0)::BIGINT
    AS online_collected_paise,
  COALESCE(SUM(p.amount_paise) FILTER (WHERE p.status = 'captured' AND p.method = 'cash' AND p.amount_paise > 0), 0)::BIGINT
    AS cash_collected_paise,
  COALESCE(SUM(p.amount_paise) FILTER (WHERE p.status = 'captured' AND p.kind = 'new_membership' AND p.plan_code = 'individual'), 0)::BIGINT
    AS individual_new_revenue_paise,
  COALESCE(SUM(p.amount_paise) FILTER (WHERE p.status = 'captured' AND p.kind = 'new_membership' AND p.plan_code = 'family'), 0)::BIGINT
    AS family_new_revenue_paise,
  COALESCE(SUM(p.amount_paise) FILTER (WHERE p.status = 'captured' AND p.kind = 'upgrade'), 0)::BIGINT
    AS upgrade_incremental_revenue_paise,
  COALESCE(SUM(p.amount_paise) FILTER (WHERE p.status = 'captured' AND p.kind = 'renewal'), 0)::BIGINT
    AS renewal_revenue_paise,
  COALESCE(SUM(p.amount_paise) FILTER (WHERE p.status = 'pending' AND p.amount_paise > 0), 0)::BIGINT
    AS pending_amount_paise,
  COALESCE(SUM(p.amount_paise) FILTER (WHERE p.status = 'failed' AND p.amount_paise > 0), 0)::BIGINT
    AS failed_amount_paise,
  COUNT(*) FILTER (WHERE p.status = 'captured' AND p.kind IN ('new_membership', 'upgrade', 'renewal'))::INTEGER
    AS captured_collections_count,
  COUNT(*) FILTER (WHERE p.status = 'failed' AND p.kind IN ('new_membership', 'upgrade', 'renewal'))::INTEGER
    AS failed_attempts_count
FROM payments p
GROUP BY 1, 2
ORDER BY 1 DESC, 2;

-- -----------------------------------------------------------------------------
-- 3. Membership Status & Face Value Snapshot View (Real-time Effective Status)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW v_membership_status_summary AS
WITH active_dependents AS (
  SELECT membership_id, COUNT(*)::INTEGER AS dependent_count
  FROM family_members
  WHERE is_active = TRUE
  GROUP BY membership_id
)
SELECT
  ms.id                                                        AS membership_id,
  ms.member_id,
  ms.card_number,
  ms.plan_code,
  mp.price_paise                                               AS plan_face_value_paise,
  ms.status                                                    AS raw_status,
  CASE
    WHEN ms.status = 'active' AND ms.end_date IS NOT NULL AND ms.end_date <= now() THEN 'expired'
    ELSE ms.status
  END                                                          AS effective_status,
  ms.start_date,
  ms.end_date,
  (ms.created_at AT TIME ZONE 'Asia/Kolkata')::DATE            AS created_ist_date,
  (ms.start_date AT TIME ZONE 'Asia/Kolkata')::DATE            AS start_ist_date,
  (ms.end_date AT TIME ZONE 'Asia/Kolkata')::DATE              AS end_ist_date,
  CASE
    WHEN ms.status = 'active' AND ms.end_date > now() AND ms.end_date <= (now() + INTERVAL '30 days') THEN TRUE
    ELSE FALSE
  END                                                          AS expiring_next_30d,
  COALESCE(ad.dependent_count, 0)                              AS family_dependents_count,
  (1 + COALESCE(ad.dependent_count, 0))                        AS covered_lives_count,
  ms.total_collected_paise,
  ms.source,
  ms.is_estimated
FROM memberships ms
JOIN membership_plans mp ON mp.code = ms.plan_code
LEFT JOIN active_dependents ad ON ad.membership_id = ms.id;

-- -----------------------------------------------------------------------------
-- 4. Partner Verification Leaderboard View (IST-aware, zero fabricated savings)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW v_partner_verification_summary AS
SELECT
  p.id                                                         AS partner_id,
  p.name                                                       AS partner_name,
  p.partner_type,
  p.city,
  p.is_active,
  COUNT(v.id)::INTEGER                                         AS total_verifications,
  COUNT(v.id) FILTER (WHERE v.result = 'valid')::INTEGER       AS valid_verifications,
  COUNT(v.id) FILTER (WHERE v.result <> 'valid')::INTEGER      AS denied_or_invalid_verifications,
  COUNT(DISTINCT v.membership_id) FILTER (WHERE v.result = 'valid')::INTEGER
                                                               AS unique_valid_memberships,
  MAX(v.verified_at)                                           AS last_verified_at
FROM partners p
LEFT JOIN verifications v ON v.partner_id = p.id
GROUP BY p.id, p.name, p.partner_type, p.city, p.is_active;

-- -----------------------------------------------------------------------------
-- 5. Staff Cash Accountability View
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW v_staff_cash_accountability AS
SELECT
  u.id                                                         AS staff_id,
  u.full_name                                                  AS staff_name,
  u.role                                                       AS staff_role,
  COUNT(p.id) FILTER (WHERE p.status = 'captured' AND p.amount_paise > 0)::INTEGER
                                                               AS collections_count,
  COALESCE(SUM(p.amount_paise) FILTER (WHERE p.status = 'captured' AND p.amount_paise > 0), 0)::BIGINT
                                                               AS gross_cash_paise,
  COALESCE(ABS(SUM(p.amount_paise) FILTER (WHERE p.status = 'captured' AND p.kind IN ('refund', 'reversal') AND p.amount_paise < 0)), 0)::BIGINT
                                                               AS reversals_paise,
  COALESCE(SUM(p.amount_paise) FILTER (WHERE p.status = 'captured'), 0)::BIGINT
                                                               AS net_cash_paise,
  COALESCE(SUM(p.amount_paise) FILTER (WHERE p.status = 'pending' AND p.amount_paise > 0), 0)::BIGINT
                                                               AS pending_approval_cash_paise,
  COALESCE((
    SELECT SUM(cr.amount_paise)
    FROM cash_receipts cr
    WHERE cr.received_by = u.id AND cr.status = 'pending_deposit'
  ), 0)::BIGINT                                                AS undeposited_cash_paise
FROM users u
LEFT JOIN payments p ON p.recorded_by = u.id AND p.method = 'cash'
WHERE u.role IN ('super_admin', 'admin', 'employee', 'receptionist')
GROUP BY u.id, u.full_name, u.role;

-- =============================================================================
-- 6. DATA QUALITY & ANOMALY DETECTION VIEWS (Q1 - Q7)
-- Every row returned by v_dq_anomalies is an actionable integrity exception.
-- Zero rows = healthy ledger.
-- =============================================================================

CREATE OR REPLACE VIEW v_dq_anomalies AS
-- Q1: Upgrade double-count check or non-delta upgrade amount
SELECT
  'Q1_UPGRADE_AMOUNT_OR_DOUBLE_COUNT'::TEXT AS check_code,
  'high'::TEXT                              AS severity,
  mu.membership_id                          AS entity_id,
  'membership'::TEXT                        AS entity_type,
  'Upgrade payment (' || up.amount_paise || ' paise) mismatches incremental delta (' ||
    mu.incremental_amount_paise || ') or original payment was altered.' AS message,
  mu.created_at                             AS detected_at
FROM membership_upgrades mu
JOIN payments up ON up.id = mu.upgrade_payment_id
LEFT JOIN payments orig ON orig.id = mu.original_payment_id
WHERE mu.is_reversed = FALSE
  AND (
    up.amount_paise <> mu.incremental_amount_paise
    OR (mu.source = 'app' AND up.amount_paise <> 50000)
    OR (orig.id IS NOT NULL AND orig.method = 'razorpay' AND mu.source = 'app' AND orig.amount_paise <> 49900)
    OR EXISTS (
      SELECT 1 FROM payments p2
      WHERE p2.membership_id = mu.membership_id
        AND p2.kind = 'new_membership'
        AND p2.plan_code = 'family'
        AND p2.status = 'captured'
    )
  )

UNION ALL

-- Q2: Active membership without positive captured payment backing
SELECT
  'Q2_ACTIVE_WITHOUT_PAYMENT'::TEXT         AS check_code,
  'high'::TEXT                              AS severity,
  ms.id                                     AS entity_id,
  'membership'::TEXT                        AS entity_type,
  'Active membership ' || ms.card_number || ' has insufficient net captured payment (' ||
    COALESCE((SELECT SUM(p.amount_paise) FROM payments p WHERE p.membership_id = ms.id AND p.status = 'captured'), 0) ||
    ' paise vs plan price ' || mp.price_paise || ' paise).' AS message,
  ms.updated_at                             AS detected_at
FROM memberships ms
JOIN membership_plans mp ON mp.code = ms.plan_code
WHERE ms.status = 'active'
  AND ms.is_estimated = FALSE
  AND COALESCE((
    SELECT SUM(p.amount_paise)
    FROM payments p
    WHERE p.membership_id = ms.id AND p.status = 'captured'
  ), 0) < mp.price_paise

UNION ALL

-- Q3A: Over-refunded or over-reversed payment
SELECT
  'Q3_OVER_REFUNDED_PAYMENT'::TEXT          AS check_code,
  'high'::TEXT                              AS severity,
  orig.id                                   AS entity_id,
  'payment'::TEXT                           AS entity_type,
  'Total refunds/reversals exceed captured original payment amount (' || orig.amount_paise || ' paise).' AS message,
  MAX(rev.created_at)                       AS detected_at
FROM payments orig
JOIN payments rev ON rev.reference_payment_id = orig.id
WHERE rev.kind IN ('refund', 'reversal')
  AND rev.status = 'captured'
GROUP BY orig.id, orig.amount_paise
HAVING SUM(ABS(rev.amount_paise)) > orig.amount_paise

UNION ALL

-- Q3B: Family membership exceeding 4 active dependents cap
SELECT
  'Q3B_FAMILY_OVER_LIMIT'::TEXT             AS check_code,
  'high'::TEXT                              AS severity,
  fm.membership_id                          AS entity_id,
  'membership'::TEXT                        AS entity_type,
  'Membership has ' || COUNT(*) || ' active dependents (cap is 4).' AS message,
  MAX(fm.created_at)                        AS detected_at
FROM family_members fm
WHERE fm.is_active = TRUE
GROUP BY fm.membership_id
HAVING COUNT(*) > 4

UNION ALL

-- Q4: Duplicate captured online orders on same membership
SELECT
  'Q4_DUPLICATE_CAPTURED_ONLINE_ORDERS'::TEXT AS check_code,
  'high'::TEXT                                AS severity,
  p.membership_id                             AS entity_id,
  'membership'::TEXT                          AS entity_type,
  'Membership has ' || COUNT(*) || ' captured Razorpay new_membership payments.' AS message,
  MAX(p.captured_at)                          AS detected_at
FROM payments p
WHERE p.method = 'razorpay'
  AND p.kind = 'new_membership'
  AND p.status = 'captured'
GROUP BY p.membership_id
HAVING COUNT(*) > 1

UNION ALL

-- Q5A: Aged pending cash payments or undeposited receipts > 48h
SELECT
  'Q5A_AGED_PENDING_CASH'::TEXT             AS check_code,
  'medium'::TEXT                            AS severity,
  p.id                                      AS entity_id,
  'payment'::TEXT                           AS entity_type,
  'Cash payment pending confirmation for > 48 hours (' || p.amount_paise || ' paise).' AS message,
  p.created_at                              AS detected_at
FROM payments p
WHERE p.method = 'cash'
  AND p.status = 'pending'
  AND p.source = 'app'
  AND p.created_at < now() - INTERVAL '48 hours'

UNION ALL

-- Q5B: After-hours cash collection outside 07:00-22:00 IST (excluding estimated imports)
SELECT
  'Q5B_AFTER_HOURS_CASH'::TEXT              AS check_code,
  'low'::TEXT                               AS severity,
  cr.id                                     AS entity_id,
  'cash_receipt'::TEXT                      AS entity_type,
  'Cash receipt ' || cr.receipt_number || ' issued outside 07:00-22:00 IST.' AS message,
  cr.issued_at                              AS detected_at
FROM cash_receipts cr
WHERE cr.is_estimated = FALSE
  AND cr.source = 'app'
  AND (
    EXTRACT(HOUR FROM cr.issued_at AT TIME ZONE 'Asia/Kolkata') < 7
    OR EXTRACT(HOUR FROM cr.issued_at AT TIME ZONE 'Asia/Kolkata') >= 22
  )

UNION ALL

-- Q6: Rapid burst verification scans (>= 4 scans on same membership within 15 minutes)
SELECT
  'Q6_BURST_VERIFICATIONS'::TEXT            AS check_code,
  'medium'::TEXT                            AS severity,
  w.membership_id                           AS entity_id,
  'membership'::TEXT                        AS entity_type,
  'Membership scanned ' || w.scans_in_15m || ' times within 15 minutes.' AS message,
  w.verified_at                             AS detected_at
FROM (
  SELECT
    membership_id,
    verified_at,
    COUNT(*) OVER (
      PARTITION BY membership_id
      ORDER BY verified_at
      RANGE BETWEEN INTERVAL '15 minutes' PRECEDING AND CURRENT ROW
    ) AS scans_in_15m
  FROM verifications
  WHERE membership_id IS NOT NULL
    AND channel IN ('partner_portal', 'qr_scan')
) w
WHERE w.scans_in_15m >= 4

UNION ALL

-- Q7: Timestamp causality violations
SELECT
  'Q7A_CAPTURE_BEFORE_CREATE'::TEXT         AS check_code,
  'high'::TEXT                              AS severity,
  p.id                                      AS entity_id,
  'payment'::TEXT                           AS entity_type,
  'Payment captured_at precedes created_at.' AS message,
  p.created_at                              AS detected_at
FROM payments p
WHERE p.captured_at IS NOT NULL AND p.captured_at < p.created_at

UNION ALL

SELECT
  'Q7B_UPGRADE_BEFORE_START'::TEXT          AS check_code,
  'high'::TEXT                              AS severity,
  mu.id                                     AS entity_id,
  'membership_upgrade'::TEXT                AS entity_type,
  'Upgrade timestamp precedes membership start_date.' AS message,
  mu.created_at                             AS detected_at
FROM membership_upgrades mu
JOIN memberships ms ON ms.id = mu.membership_id
WHERE ms.start_date IS NOT NULL AND mu.created_at < ms.start_date

UNION ALL

SELECT
  'Q7C_VALID_VERIF_OUTSIDE_VALIDITY'::TEXT  AS check_code,
  'medium'::TEXT                            AS severity,
  v.id                                      AS entity_id,
  'verification'::TEXT                      AS entity_type,
  'Valid verification logged outside membership [start_date, end_date).' AS message,
  v.verified_at                             AS detected_at
FROM verifications v
JOIN memberships ms ON ms.id = v.membership_id
WHERE v.result = 'valid'
  AND ms.start_date IS NOT NULL
  AND ms.end_date IS NOT NULL
  AND (v.verified_at < ms.start_date OR v.verified_at >= ms.end_date);

-- Restrict BI views from anonymous/member/partner direct access;
-- Admin/Staff query through server routes or authenticated admin sessions.
REVOKE ALL ON v_financial_ledger_entries    FROM anon, authenticated;
REVOKE ALL ON v_daily_financial_summary_ist FROM anon, authenticated;
REVOKE ALL ON v_membership_status_summary   FROM anon, authenticated;
REVOKE ALL ON v_partner_verification_summary FROM anon, authenticated;
REVOKE ALL ON v_staff_cash_accountability   FROM anon, authenticated;
REVOKE ALL ON v_dq_anomalies                FROM anon, authenticated;

GRANT SELECT ON v_financial_ledger_entries    TO service_role;
GRANT SELECT ON v_daily_financial_summary_ist TO service_role;
GRANT SELECT ON v_membership_status_summary   TO service_role;
GRANT SELECT ON v_partner_verification_summary TO service_role;
GRANT SELECT ON v_staff_cash_accountability   TO service_role;
GRANT SELECT ON v_dq_anomalies                TO service_role;
