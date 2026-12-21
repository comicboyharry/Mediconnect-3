# MediConnect V2 — Safe Historical V1 → V2 Migration Runbook

> **Golden Rule:** **NEVER** connect to, write to, alter, or run migration scripts against the old V1 (`themediconnect.in`) production database. Always work exclusively from an **offline read-only export** (CSV/JSON) loaded into your isolated V2 Supabase database.

---

## 1. Scope & Guarantees

When migrating existing members from V1 (~1,000 members, ~20 partners) into MediConnect V2:
1. **Strict Provenance Tagging:** Every migrated row in `members`, `memberships`, `payments`, `cash_receipts`, `membership_upgrades`, and `verifications` is tagged `source = 'legacy_import'` with a unique `legacy_source_ref`.
2. **Uncertainty Transparency (`is_estimated`):** Any row missing exact timestamps, exact payment channel, or split upgrade receipts is marked `is_estimated = TRUE` so operational SLA metrics (e.g., after-hours cash checks, gateway capture latency) automatically exclude synthetic backfill artifacts while preserving lifetime revenue and active member counts.
3. **Zero Upgrade Double-Counting:** V1 Family memberships that resulted from an Individual → Family upgrade without a separate ₹500 receipt are decomposed into:
   - `49900` paise (`kind = 'new_membership'`, `plan_code = 'individual'`)
   - `50000` paise (`kind = 'upgrade'`, `method = 'cash'`, `plan_code = 'family'`) + matching `cash_receipts` + `membership_upgrades` row
   - Total = **`99900` paise** (`49900 + 50000`), ensuring `v_financial_ledger_entries` never double-counts.
4. **Rupees → Integer Paise:** All V1 rupee values are converted via `ROUND(amount_rupees * 100)::BIGINT` with pre-flight checks rejecting `<= 0` or sub-paisa fractional amounts.
5. **Card Number Collision Prevention:** Pre-flight checks abort if any imported `card_number` collides with an existing V2 record, and `seq_card_number` is fast-forwarded above all imported numeric suffixes.

---

## 2. Step-by-Step Execution Procedure

### Step 1: Offline Export from V1 (Read-Only)
1. Take an offline read-only CSV export from V1 backups/sheets (do not run live write queries on V1).
2. Normalize columns to match `stg_v1_records` in [`supabase/scripts/historical_import_template.sql`](file:///root/.t3/worktrees/mediconnect-3/t3-a19833ac-212f36f6a5a2a35c/supabase/scripts/historical_import_template.sql):
   - `legacy_record_id`, `full_name`, `email`, `phone`, `city`, `card_number`, `plan_code` (`individual` | `family`), `status` (`active` | `expired` | `suspended` | `revoked`), `start_date_raw`, `end_date_raw`, `payment_method` (`razorpay` | `cash` | `unknown`), `amount_rupees`, `was_upgraded_from_ind`, `razorpay_order_id`, `razorpay_payment_id`, `legacy_receipt_number`, `exact_timestamps_known`, `family_dependents_json`.
3. Deduplicate any duplicate emails or card numbers in the CSV prior to import.

### Step 2: Dry-Run on Staging Supabase Branch
1. Ensure migrations `001` through `004` are applied on a **Staging** V2 Supabase project.
2. Load the sanitized CSV into `stg_v1_records` inside [`supabase/scripts/historical_import_template.sql`](file:///root/.t3/worktrees/mediconnect-3/t3-a19833ac-212f36f6a5a2a35c/supabase/scripts/historical_import_template.sql).
3. To perform a non-mutating test run, change the final `COMMIT;` to `ROLLBACK;` first and verify zero exceptions on:
   - Card collision check
   - Rupees → paise integer check
   - Email / card uniqueness check
4. Run again with `COMMIT;` on Staging.

### Step 3: Post-Import Verification & Reconciliation
Execute these checks on Staging (and repeat on Production after cutover):

```sql
-- 1. Verify zero high-severity data-quality anomalies
SELECT check_code, severity, COUNT(*) AS cnt
FROM v_dq_anomalies
GROUP BY check_code, severity
ORDER BY severity, check_code;

-- 2. Reconcile imported member & membership totals
SELECT
  plan_code,
  status,
  is_estimated,
  COUNT(*) AS membership_count,
  SUM(total_collected_paise) AS total_paise
FROM memberships
WHERE source = 'legacy_import'
GROUP BY plan_code, status, is_estimated
ORDER BY plan_code, status;

-- 3. Verify zero upgrade double-counting
SELECT
  SUM(signed_amount_paise) AS net_imported_ledger_paise
FROM v_financial_ledger_entries
WHERE source = 'legacy_import';
```

### Step 4: Spot-Check & Production Cutover
1. Spot-check **20 migrated records** (10 Individual, 5 Direct Family, 5 Upgraded Family) via the V2 Partner/Receptionist QR scanner and Admin ledger UI.
2. Confirm QR verification returns `valid` for active cards and `expired` for expired cards, with `is_estimated` badge visible in Admin Analytics.
3. Take a pre-import snapshot/backup of Production V2 Supabase, run the verified import script once with `COMMIT;`, and re-run the Step 3 reconciliation queries.
4. Confirm `audit_logs` contains `LEGACY_V1_IMPORT_COMPLETED`.

---

## 3. Rollback Plan
- Because every migrated record carries `source = 'legacy_import'` and `legacy_source_ref`, **never** delete rows via `DELETE` on `payments` (blocked by immutability trigger).
- Instead, always take a Supabase point-in-time backup / `pg_dump` immediately before running the production import so you can restore cleanly to the pre-import checkpoint if an export error is discovered after `COMMIT`.
