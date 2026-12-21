# MediConnect V2 — Business Intelligence & Analytics Specification

**Scope:** Canonical data model, paise-exact metric dictionary, IST time-bucketing, RBAC & CSV export governance, Owner Analytics UI hierarchy, anomaly/data-quality SQL checks, and V1 migration rules for MediConnect V2 (~1,000 members, ~20 partners).

**Core Invariants:**
1. **Currency:** All monetary amounts are stored and aggregated in **integer paise** (`BIGINT`, INR × 100). Formatting to `₹` happens strictly in the presentation layer.
2. **Timezone:** All timestamps are stored as UTC `TIMESTAMPTZ` and bucketed in **`Asia/Kolkata` (IST, UTC+05:30)** using explicit timezone conversion before truncation.
3. **Immutability:** Financial rows (`payments`, `payment_events`, `cash_receipts`) are append-only/status-tracked; refunds and cash voids are recorded as explicit counter-entries, never `DELETE`s or in-place amount overwrites.
4. **Upgrade Accounting:** An Individual-to-Family upgrade (`₹499 → ₹999`) is **cash-only** for the **incremental `50000` paise (`₹500`)**. The original online `payments` row (`49900` paise) is never mutated.

---

## 1. Canonical Event & Fact Model

### 1.1 Pricing & Role Constants
| Constant / Enum | Values |
|---|---|
| `plan_code` | `'INDIVIDUAL'` (`49900` paise), `'FAMILY'` (`99900` paise), max covered lives: `1` vs `5` (`1 primary + up to 4 dependents`) |
| `record_source` | `'v2_native'`, `'legacy_import'`, `'admin_backfill'` |
| `analytics_role` | `'super_admin'`, `'admin'`, `'employee'`, `'receptionist'`, `'partner'` |

### 1.2 Core Tables

#### `memberships` (Current State + Lifecycle Snapshot)
Tracks the membership contract. Never stores raw collected totals directly as the source of financial truth—financial truth lives in the ledger.
```sql
CREATE TABLE memberships (
  id                    UUID PRIMARY KEY,
  member_code           TEXT NOT NULL UNIQUE, -- human-facing card/QR ID
  primary_user_id       UUID NOT NULL,
  plan_code             TEXT NOT NULL CHECK (plan_code IN ('INDIVIDUAL', 'FAMILY')),
  face_value_paise      BIGINT NOT NULL CHECK (
                          (plan_code = 'INDIVIDUAL' AND face_value_paise = 49900) OR
                          (plan_code = 'FAMILY'     AND face_value_paise = 99900)
                        ),
  acquisition_channel   TEXT NOT NULL CHECK (acquisition_channel IN ('online_razorpay', 'direct_cash', 'legacy_import')),
  status                TEXT NOT NULL CHECK (status IN (
                          'pending_payment', 'active', 'expired', 'cancelled', 'refunded'
                        )),
  covered_lives_count   SMALLINT NOT NULL CHECK (
                          (plan_code = 'INDIVIDUAL' AND covered_lives_count = 1) OR
                          (plan_code = 'FAMILY'     AND covered_lives_count BETWEEN 1 AND 5)
                        ),
  registered_by_user_id UUID NULL,       -- staff/employee/receptionist; NULL for self-serve online
  starts_at             TIMESTAMPTZ NULL, -- NULL until activated
  expires_at            TIMESTAMPTZ NULL, -- starts_at + INTERVAL '1 year'
  cancelled_at          TIMESTAMPTZ NULL,
  source                TEXT NOT NULL DEFAULT 'v2_native' CHECK (source IN ('v2_native', 'legacy_import', 'admin_backfill')),
  is_estimated          BOOLEAN NOT NULL DEFAULT FALSE,
  legacy_source_ref     TEXT NULL,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

#### `payments` (Online Razorpay Checkout Orders & Settlement State — Individual Plan Only for V2 Native)
One row per online payment attempt/order. Original `amount_paise` (`49900`) is **immutable** once created.
```sql
CREATE TABLE payments (
  id                    UUID PRIMARY KEY,
  membership_id         UUID NOT NULL REFERENCES memberships(id),
  idempotency_key       TEXT NOT NULL UNIQUE,
  gateway               TEXT NOT NULL DEFAULT 'razorpay' CHECK (gateway IN ('razorpay', 'legacy_gateway')),
  razorpay_order_id     TEXT UNIQUE,
  razorpay_payment_id   TEXT UNIQUE,
  plan_code             TEXT NOT NULL CHECK (
                          (source = 'v2_native' AND plan_code = 'INDIVIDUAL') OR
                          (source <> 'v2_native')
                        ),
  amount_paise          BIGINT NOT NULL CHECK (amount_paise > 0), -- 49900 for v2_native
  gateway_fee_paise     BIGINT NULL CHECK (gateway_fee_paise >= 0),
  gateway_tax_paise     BIGINT NULL CHECK (gateway_tax_paise >= 0),
  status                TEXT NOT NULL CHECK (status IN (
                          'created', 'authorized', 'captured', 'failed', 'partially_refunded', 'refunded'
                        )),
  failure_reason_code   TEXT NULL,
  authorized_at         TIMESTAMPTZ NULL,
  captured_at           TIMESTAMPTZ NULL, -- canonical revenue recognition timestamp for online
  failed_at             TIMESTAMPTZ NULL,
  source                TEXT NOT NULL DEFAULT 'v2_native' CHECK (source IN ('v2_native', 'legacy_import', 'admin_backfill')),
  is_estimated          BOOLEAN NOT NULL DEFAULT FALSE,
  legacy_source_ref     TEXT NULL,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

#### `payment_events` (Immutable Online Gateway Event & Refund/Dispute Counter-Entry Log)
Captures every webhook/API state transition and **online refunds/chargebacks**. Online refund amounts live here as positive `refund_amount_paise` rows with `event_type IN ('refund_processed', 'chargeback_lost')` (represented negatively in the canonical ledger view).
```sql
CREATE TABLE payment_events (
  id                    UUID PRIMARY KEY,
  payment_id            UUID NOT NULL REFERENCES payments(id),
  gateway_event_id      TEXT UNIQUE, -- Razorpay webhook x-razorpay-event-id or refund_id
  event_type            TEXT NOT NULL CHECK (event_type IN (
                          'order_created', 'payment_authorized', 'payment_captured',
                          'payment_failed', 'refund_initiated', 'refund_processed',
                          'refund_failed', 'chargeback_created', 'chargeback_lost', 'chargeback_won'
                        )),
  amount_paise          BIGINT NOT NULL CHECK (amount_paise >= 0),
  raw_status            TEXT NOT NULL,
  webhook_verified      BOOLEAN NOT NULL DEFAULT TRUE,
  occurred_at           TIMESTAMPTZ NOT NULL, -- gateway event timestamp
  received_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  source                TEXT NOT NULL DEFAULT 'v2_native',
  is_estimated          BOOLEAN NOT NULL DEFAULT FALSE
);
-- Note: raw webhook JSON payloads (signatures, headers, cards/UPI tokens) MUST NOT be stored here
-- or MUST live in an encrypted/restricted table inaccessible to BI queries.
```

#### `cash_receipts` (Immutable Cash Ledger: Direct Registrations, Upgrades, and Cash Reversals)
Every physical rupee collected or returned at a desk/field visits creates a row. Reversals are counter-entries (`entry_type = 'reversal'`, negative `amount_paise`, referencing `reverses_receipt_id`).
```sql
CREATE TABLE cash_receipts (
  id                    UUID PRIMARY KEY,
  receipt_number        TEXT NOT NULL UNIQUE,
  membership_id         UUID NOT NULL REFERENCES memberships(id),
  collected_by_user_id  UUID NOT NULL, -- employee or receptionist
  receipt_purpose       TEXT NOT NULL CHECK (receipt_purpose IN (
                          'direct_individual', 'direct_family', 'upgrade_individual_to_family', 'cash_reversal'
                        )),
  entry_type            TEXT NOT NULL CHECK (entry_type IN ('collection', 'reversal')),
  reverses_receipt_id   UUID NULL REFERENCES cash_receipts(id),
  amount_paise          BIGINT NOT NULL CHECK (
                          (entry_type = 'collection' AND amount_paise > 0) OR
                          (entry_type = 'reversal'   AND amount_paise < 0 AND reverses_receipt_id IS NOT NULL)
                        ),
  status                TEXT NOT NULL CHECK (status IN ('pending_deposit', 'confirmed', 'voided_by_reversal', 'failed_validation')),
  collected_at          TIMESTAMPTZ NOT NULL, -- canonical IST business timestamp
  deposited_at          TIMESTAMPTZ NULL,     -- when staff handed cash to admin/bank
  source                TEXT NOT NULL DEFAULT 'v2_native',
  is_estimated          BOOLEAN NOT NULL DEFAULT FALSE,
  legacy_source_ref     TEXT NULL,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_upgrade_cash_amount CHECK (
    source <> 'v2_native' OR receipt_purpose <> 'upgrade_individual_to_family' OR amount_paise = 50000
  ),
  CONSTRAINT chk_direct_cash_amount CHECK (
    source <> 'v2_native' OR
    (receipt_purpose = 'direct_individual' AND amount_paise = 49900) OR
    (receipt_purpose = 'direct_family'     AND amount_paise = 99900) OR
    receipt_purpose IN ('upgrade_individual_to_family', 'cash_reversal')
  )
);
```

#### `membership_upgrades` (Structural Upgrade Fact — Never Double-Counted)
Records the transition of a membership from `INDIVIDUAL` to `FAMILY`. Points to the incremental `cash_receipt_id` (`50000` paise) and optionally the original `prior_payment_id` or `prior_cash_receipt_id`.
```sql
CREATE TABLE membership_upgrades (
  id                     UUID PRIMARY KEY,
  membership_id          UUID NOT NULL UNIQUE REFERENCES memberships(id), -- at most 1 Ind->Fam upgrade per annual cycle
  from_plan_code         TEXT NOT NULL CHECK (from_plan_code = 'INDIVIDUAL'),
  to_plan_code           TEXT NOT NULL CHECK (to_plan_code = 'FAMILY'),
  prior_face_value_paise BIGINT NOT NULL DEFAULT 49900,
  new_face_value_paise   BIGINT NOT NULL DEFAULT 99900,
  incremental_due_paise  BIGINT NOT NULL DEFAULT 50000 CHECK (incremental_due_paise = new_face_value_paise - prior_face_value_paise),
  cash_receipt_id        UUID NOT NULL UNIQUE REFERENCES cash_receipts(id),
  processed_by_user_id   UUID NOT NULL,
  status                 TEXT NOT NULL CHECK (status IN ('completed', 'reversed')),
  upgraded_at            TIMESTAMPTZ NOT NULL,
  source                 TEXT NOT NULL DEFAULT 'v2_native',
  is_estimated           BOOLEAN NOT NULL DEFAULT FALSE,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

#### `verifications` (Partner & Desk Member Benefit Checks)
Records actual physical/QR/ID scans at partner facilities or reception desks. **Only recorded verification events exist—no inferred discounts or fabricated savings.**
```sql
CREATE TABLE verifications (
  id                    UUID PRIMARY KEY,
  membership_id         UUID NULL REFERENCES memberships(id), -- NULL if invalid/unknown card code scanned
  scanned_code          TEXT NOT NULL,
  partner_id            UUID NULL,     -- NULL if receptionist desk check
  facility_id           UUID NULL,
  verified_by_user_id   UUID NOT NULL, -- partner user or receptionist
  verifier_channel      TEXT NOT NULL CHECK (verifier_channel IN ('partner_portal', 'reception_desk')),
  outcome               TEXT NOT NULL CHECK (outcome IN (
                          'valid_active', 'denied_expired', 'denied_pending',
                          'denied_cancelled', 'denied_not_found', 'denied_dependent_mismatch'
                        )),
  verified_at           TIMESTAMPTZ NOT NULL,
  source                TEXT NOT NULL DEFAULT 'v2_native',
  is_estimated          BOOLEAN NOT NULL DEFAULT FALSE,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

#### `audit_logs` (Operational & Security Governance Ledger)
```sql
CREATE TABLE audit_logs (
  id              UUID PRIMARY KEY,
  actor_user_id   UUID NOT NULL,
  actor_role      TEXT NOT NULL CHECK (actor_role IN ('super_admin', 'admin', 'employee', 'receptionist', 'partner', 'system')),
  action_type     TEXT NOT NULL, -- e.g. 'cash_receipt.create', 'cash_receipt.reverse', 'membership.upgrade', 'export.csv', 'payment.refund_trigger'
  entity_type     TEXT NOT NULL,
  entity_id       UUID NULL,
  outcome         TEXT NOT NULL CHECK (outcome IN ('success', 'failure', 'denied')),
  metadata_json   JSONB NOT NULL DEFAULT '{}'::jsonb, -- strictly scrubbed of PII secrets/keys
  occurred_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

### 1.3 Canonical Unified Financial Ledger View (`v_financial_ledger_entries`)
All financial BI queries **MUST** aggregate over this view rather than joining `payments`, `cash_receipts`, and `membership_upgrades` ad hoc. This structurally guarantees **zero double-counting** of upgrades or online payment events.

```sql
CREATE OR REPLACE VIEW v_financial_ledger_entries AS
-- 1. Online Gross Collections (Razorpay captured payments; never overwritten by upgrades)
SELECT
  p.id                                    AS ledger_entry_id,
  'online_collection'::TEXT               AS entry_kind,
  'online_razorpay'::TEXT                 AS channel,
  p.membership_id,
  m.registered_by_user_id                 AS staff_user_id,
  p.amount_paise                          AS signed_amount_paise, -- +49900
  p.captured_at                           AS occurred_at,
  (p.captured_at AT TIME ZONE 'Asia/Kolkata')::DATE AS ist_date,
  DATE_TRUNC('month', p.captured_at AT TIME ZONE 'Asia/Kolkata')::DATE AS ist_month,
  p.source,
  p.is_estimated
FROM payments p
JOIN memberships m ON m.id = p.membership_id
WHERE p.status IN ('captured', 'partially_refunded', 'refunded')
  AND p.captured_at IS NOT NULL

UNION ALL

-- 2. Online Refunds & Lost Chargebacks (Negative counter-entries from payment_events)
SELECT
  pe.id                                   AS ledger_entry_id,
  CASE pe.event_type
    WHEN 'refund_processed' THEN 'online_refund'
    WHEN 'chargeback_lost'  THEN 'online_chargeback'
  END                                     AS entry_kind,
  'online_razorpay'::TEXT                 AS channel,
  p.membership_id,
  m.registered_by_user_id                 AS staff_user_id,
  -pe.amount_paise                        AS signed_amount_paise, -- negative
  pe.occurred_at                          AS occurred_at,
  (pe.occurred_at AT TIME ZONE 'Asia/Kolkata')::DATE AS ist_date,
  DATE_TRUNC('month', pe.occurred_at AT TIME ZONE 'Asia/Kolkata')::DATE AS ist_month,
  pe.source,
  pe.is_estimated
FROM payment_events pe
JOIN payments p ON p.id = pe.payment_id
JOIN memberships m ON m.id = p.membership_id
WHERE pe.event_type IN ('refund_processed', 'chargeback_lost')

UNION ALL

-- 3. Cash Collections & Cash Reversals (Direct Cash + Incremental ₹500 Upgrade Cash + Negative Reversals)
-- NOTE: membership_upgrades is NEVER unioned separately; its ₹500 cash lives here via cash_receipts.
SELECT
  cr.id                                   AS ledger_entry_id,
  CASE
    WHEN cr.entry_type = 'reversal' THEN 'cash_reversal'
    WHEN cr.receipt_purpose = 'upgrade_individual_to_family' THEN 'cash_upgrade_collection'
    ELSE 'cash_direct_collection'
  END                                     AS entry_kind,
  'cash'::TEXT                            AS channel,
  cr.membership_id,
  cr.collected_by_user_id                 AS staff_user_id,
  cr.amount_paise                         AS signed_amount_paise, -- +49900 / +99900 / +50000 / negative reversal
  cr.collected_at                         AS occurred_at,
  (cr.collected_at AT TIME ZONE 'Asia/Kolkata')::DATE AS ist_date,
  DATE_TRUNC('month', cr.collected_at AT TIME ZONE 'Asia/Kolkata')::DATE AS ist_month,
  cr.source,
  cr.is_estimated
FROM cash_receipts cr
WHERE cr.status IN ('pending_deposit', 'confirmed', 'voided_by_reversal');
-- Note: voided_by_reversal original row stays +X and its reversal counter-entry row adds -X, netting to 0!
```

### 1.4 Role-Based Access Control (RBAC) Enforcement Matrix
| Role | Scope Filter Applied at Query / API Layer | Restricted / Masked Fields |
|---|---|---|
| `super_admin` | Unrestricted across all tenants, staff, and partners | None (still exclude raw payment gateway secrets from BI views) |
| `admin` | Unrestricted business & ops metrics | Razorpay API keys, webhook HMAC secrets, raw gateway tokens |
| `employee` | `WHERE staff_user_id = :current_user_id` (own registrations, own cash receipts, own upgrades) | Other employees' numbers, company-wide P&L, partner metrics, gateway failure logs |
| `receptionist` | `WHERE ist_date = (now() AT TIME ZONE 'Asia/Kolkata')::DATE` AND (`collected_by_user_id = :current_user_id` OR `verified_by_user_id = :current_user_id`) | Historical multi-day financials, online Razorpay metrics, other staff cash |
| `partner` | `WHERE partner_id = :current_partner_id` on `verifications` only | All financial/revenue tables, member phone/email PII, other partners' counts |

---

## 2. Formal Metric Dictionary

All formulas evaluate over a requested IST period `[P_start_ist, P_end_ist)` converted to UTC (`TIMESTAMPTZ`), or as of `P_as_of_ist` for snapshot/stock metrics.

### 2.1 Membership Metrics (16 Metrics)

| Metric Key | Business Definition | Source Table(s) | Exact Formula (in paise / count) | Included Statuses | Excluded Statuses | Upgrade & Refund Treatment | Double-Count Guard |
|---|---|---|---|---|---|---|---|
| `mem_total_registered` | Cumulative memberships created (excluding abandoned unpaid drafts) | `memberships` | `COUNT(DISTINCT id)` | `active`, `expired`, `cancelled`, `refunded` | `pending_payment` | Upgraded member stays 1 membership row | `DISTINCT memberships.id` |
| `mem_active_count` | Currently valid memberships as of `P_as_of_ist` | `memberships` | `COUNT(DISTINCT id) WHERE status = 'active' AND starts_at <= :as_of AND expires_at > :as_of` | `active` | `pending_payment`, `expired`, `cancelled`, `refunded` | Counted once under current `plan_code` (`FAMILY` post-upgrade) | `DISTINCT memberships.id` |
| `mem_active_individual` | Active Individual (`₹499`) memberships | `memberships` | `COUNT(DISTINCT id) WHERE plan_code = 'INDIVIDUAL' AND status = 'active' AND expires_at > :as_of` | `active` | `pending_payment`, `expired`, `cancelled`, `refunded` | Removed from Individual upon completed upgrade | Mutual exclusion via `plan_code` |
| `mem_active_family` | Active Family (`₹999`) memberships | `memberships` | `COUNT(DISTINCT id) WHERE plan_code = 'FAMILY' AND status = 'active' AND expires_at > :as_of` | `active` | `pending_payment`, `expired`, `cancelled`, `refunded` | Included once post-upgrade | `UNIQUE(membership_id)` on `membership_upgrades` |
| `mem_covered_lives_active` | Total active beneficiaries (primary + dependents) | `memberships` | `COALESCE(SUM(covered_lives_count), 0)` | `active` (with `expires_at > :as_of`) | `pending_payment`, `expired`, `cancelled`, `refunded` | Increases from `1` to `1..5` after upgrade | Sum over `memberships` rows, max `5` checked by constraint |
| `mem_new_registrations_period` | New paid memberships activated in period | `memberships` | `COUNT(DISTINCT id) WHERE starts_at >= :utc_start AND starts_at < :utc_end` | `active`, `expired`, `cancelled`, `refunded` | `pending_payment` | Upgrade does NOT create a new registration (`starts_at` unchanged) | `starts_at` reflects initial activation only |
| `mem_new_online_individual` | New registrations via Razorpay in period | `memberships` | `COUNT(DISTINCT id) WHERE acquisition_channel = 'online_razorpay' AND starts_at >= :utc_start AND starts_at < :utc_end` | `active`, `expired`, `cancelled`, `refunded` | `pending_payment` | Remains tagged `'online_razorpay'` even if later upgraded by cash | Single `acquisition_channel` per `membership_id` |
| `mem_new_direct_cash` | New registrations paid directly in cash (Ind or Fam) | `memberships` | `COUNT(DISTINCT id) WHERE acquisition_channel = 'direct_cash' AND starts_at >= :utc_start AND starts_at < :utc_end` | `active`, `expired`, `cancelled`, `refunded` | `pending_payment` | Cash upgrade does not alter `acquisition_channel` | Filtered by `acquisition_channel = 'direct_cash'` |
| `mem_upgrades_period` | Individual-to-Family cash upgrades completed in period | `membership_upgrades` | `COUNT(DISTINCT id) WHERE upgraded_at >= :utc_start AND upgraded_at < :utc_end` | `completed` | `reversed` | Reversed upgrades excluded from completed count | `UNIQUE(membership_id)` in `membership_upgrades` |
| `mem_upgrade_conversion_rate` | Share of eligible Individual base that upgraded to Family | `memberships`, `membership_upgrades` | `ROUND(100.0 * COUNT(DISTINCT mu.id) / NULLIF(COUNT(DISTINCT m.id), 0), 2)` where `m` had initial `INDIVIDUAL` | `mu.status = 'completed'`; `m.status IN ('active','expired')` | `pending_payment`, `refunded`, `mu.status = 'reversed'` | Reversed upgrade drops from numerator | Denominator counts all ever-Individual non-refunded cohorts (`acquisition_channel = 'online_razorpay'` or `direct_individual`) |
| `mem_pending_payment_count` | Unpaid / abandoned checkout registrations | `memberships` | `COUNT(DISTINCT id) WHERE status = 'pending_payment' AND created_at >= :utc_start AND created_at < :utc_end` | `pending_payment` | `active`, `expired`, `cancelled`, `refunded` | N/A (cannot upgrade pending membership) | Mutually exclusive `status` |
| `mem_expired_count` | Memberships expired (not renewed) as of `P_as_of_ist` | `memberships` | `COUNT(DISTINCT id) WHERE (status = 'expired' OR (status = 'active' AND expires_at <= :as_of))` | `expired` (or past `expires_at`) | `pending_payment`, `cancelled`, `refunded` | Evaluated on final plan | `DISTINCT memberships.id` |
| `mem_cancelled_refunded_count` | Terminated memberships via cancellation or refund | `memberships` | `COUNT(DISTINCT id) WHERE status IN ('cancelled', 'refunded') AND COALESCE(cancelled_at, created_at) >= :utc_start AND < :utc_end` | `cancelled`, `refunded` | `pending_payment`, `active`, `expired` | If refunded post-upgrade, counted once | `DISTINCT memberships.id` |
| `mem_expiring_next_30d` | Active memberships expiring in `(as_of, as_of + 30d]` IST | `memberships` | `COUNT(DISTINCT id) WHERE status = 'active' AND expires_at > :as_of AND expires_at <= :as_of + INTERVAL '30 days'` | `active` | `pending_payment`, `expired`, `cancelled`, `refunded` | Uses current active `plan_code` | `DISTINCT memberships.id` |
| `mem_net_active_change` | Net change in active pool over period | `memberships` | `mem_new_registrations_period - COUNT(DISTINCT id WHERE expired/cancelled/refunded in period)` | `active` inflows minus churned outflows | `pending_payment` | Upgrades are plan-mix shifts, 0 net member change | Upgrades excluded from both inflow & outflow |
| `mem_family_share_pct` | Family plan share of active memberships | `memberships` | `ROUND(100.0 * mem_active_family / NULLIF(mem_active_count, 0), 2)` | `active` | `pending_payment`, `expired`, `cancelled`, `refunded` | Upgraded memberships move into numerator | Same active denominator |

---

### 2.2 Financial Metrics (16 Metrics — Strictly Separating Collected, Face Value, Pending, Failed, Refunds, Net, and Projections)

| Metric Key | Business Definition | Source Table(s) | Exact Formula (in paise) | Included Statuses | Excluded Statuses | Upgrade & Refund Treatment | Double-Count Guard |
|---|---|---|---|---|---|---|---|
| `fin_gross_collected_paise` | **Collected Revenue (Gross):** Actual money received (Online + Direct Cash + Upgrade Cash) before refunds | `v_financial_ledger_entries` | `COALESCE(SUM(signed_amount_paise) FILTER (WHERE entry_kind IN ('online_collection','cash_direct_collection','cash_upgrade_collection')), 0)` | `captured`/`partially_refunded`/`refunded` (online); `pending_deposit`/`confirmed`/`voided_by_reversal` (cash collection leg) | `created`, `authorized`, `failed`, `failed_validation`; counter-entry legs | Upgrade adds **only `+50000`** (`cash_upgrade_collection`); refunds do NOT reduce gross (see Net) | Sourced strictly from `v_financial_ledger_entries`; `membership_upgrades` never summed directly |
| `fin_online_gross_paise` | Gross online Razorpay captured revenue | `v_financial_ledger_entries` | `COALESCE(SUM(signed_amount_paise) FILTER (WHERE entry_kind = 'online_collection'), 0)` | `captured`, `partially_refunded`, `refunded` | `created`, `authorized`, `failed` | Original `49900` stays here even after cash upgrade | `payments.id` appears once; `payment_captured` events are NOT summed |
| `fin_cash_gross_paise` | Gross physical cash collected (Direct + Upgrades) | `v_financial_ledger_entries` | `COALESCE(SUM(signed_amount_paise) FILTER (WHERE entry_kind IN ('cash_direct_collection','cash_upgrade_collection')), 0)` | `pending_deposit`, `confirmed`, `voided_by_reversal` (collection rows) | `failed_validation`, `reversal` rows | Includes `+50000` upgrade cash; original `voided` row included in gross, offset in reversals | `cash_receipts.entry_type = 'collection'` only |
| `fin_cash_direct_paise` | Gross cash from direct Ind (`49900`) & Fam (`99900`) signups | `v_financial_ledger_entries` | `COALESCE(SUM(signed_amount_paise) FILTER (WHERE entry_kind = 'cash_direct_collection'), 0)` | `pending_deposit`, `confirmed`, `voided_by_reversal` | `upgrade_individual_to_family`, `reversal`, `failed_validation` | Upgrades excluded | Filtered by `entry_kind = 'cash_direct_collection'` |
| `fin_cash_upgrade_paise` | Gross incremental cash from Ind→Fam upgrades | `v_financial_ledger_entries` | `COALESCE(SUM(signed_amount_paise) FILTER (WHERE entry_kind = 'cash_upgrade_collection'), 0)` | `pending_deposit`, `confirmed`, `voided_by_reversal` | `reversed` counted in `fin_refunds_reversals_paise` | **Strictly `50000` paise per upgrade** | Checked by DB constraint `amount_paise = 50000` |
| `fin_refunds_reversals_paise` | **Refunds & Reversals:** Magnitude (positive paise) of online refunds, chargebacks, and cash reversals | `v_financial_ledger_entries` | `COALESCE(ABS(SUM(signed_amount_paise) FILTER (WHERE entry_kind IN ('online_refund','online_chargeback','cash_reversal'))), 0)` | `refund_processed`, `chargeback_lost`, `cash_receipts.entry_type = 'reversal'` | `refund_initiated`, `refund_failed`, `chargeback_won` | Cash reversal of an upgrade subtracts `50000`; online refund subtracts `<= 49900` | Unique `gateway_event_id` and `reverses_receipt_id` |
| `fin_net_collected_paise` | **Net Collections:** True realized cash + online inflows after all refunds & reversals | `v_financial_ledger_entries` | `COALESCE(SUM(signed_amount_paise), 0)` | All ledger entries in `v_financial_ledger_entries` | `created`, `authorized`, `failed`, `refund_initiated`, `refund_failed`, `failed_validation` | Initial `49900` + Upgrade `50000` = `99900`; Refund `-X` nets against collection | Algebraic sum of signed positive collections & negative counter-entries |
| `fin_cash_deposited_paise` | Cash physically reconciled/handed over by staff | `cash_receipts` | `COALESCE(SUM(amount_paise) FILTER (WHERE status = 'confirmed' AND deposited_at IS NOT NULL), 0)` | `confirmed` (both collections and reversals reconciled) | `pending_deposit`, `failed_validation` | Reversal reduces net deposited if reconciled | Distinct `cash_receipts.id` |
| `fin_cash_pending_deposit_paise` | Cash collected by staff not yet handed over/deposited | `cash_receipts` | `COALESCE(SUM(amount_paise) FILTER (WHERE status = 'pending_deposit'), 0)` | `pending_deposit` | `confirmed`, `failed_validation` | Includes un-deposited upgrade cash | Filtered by `status = 'pending_deposit'` |
| `fin_active_face_value_paise` | **Membership Face Value:** Annualized contract value of currently active memberships (NOT cash flow!) | `memberships` | `COALESCE(SUM(face_value_paise) FILTER (WHERE status = 'active' AND expires_at > :as_of), 0)` | `active` | `pending_payment`, `expired`, `cancelled`, `refunded` | Upgraded active membership carries `99900` face value once (replaces `49900`) | Summed on `memberships` only—never combined with `fin_net_collected_paise` |
| `fin_pending_payments_paise` | **Pending:** Unsettled online orders (`created`/`authorized`) + unconfirmed pending memberships | `payments` | `COALESCE(SUM(amount_paise) FILTER (WHERE status IN ('created','authorized')), 0)` | `created`, `authorized` | `captured`, `failed`, `refunded`, `partially_refunded` | N/A | Distinct `payments.id`; excludes expired orders > 24h if labeled `pending_live` |
| `fin_failed_payments_paise` | **Failed:** Attempted online payment value never collected | `payments` | `COALESCE(SUM(amount_paise) FILTER (WHERE status = 'failed'), 0)` | `failed` | `created`, `authorized`, `captured`, `refunded` | N/A | Distinct `payments.id` (also expose `fin_failed_unique_memberships_paise` deduplicated by `membership_id` to separate retry attempts) |
| `fin_gateway_fees_paise` | Razorpay MDR + GST on captured payments (where reported) | `payments` | `COALESCE(SUM(COALESCE(gateway_fee_paise,0) + COALESCE(gateway_tax_paise,0)) FILTER (WHERE status IN ('captured','partially_refunded','refunded')), 0)` | `captured`, `partially_refunded`, `refunded` | `created`, `authorized`, `failed` | Cash has `0` gateway fee | `NULL` fees flagged in data quality (`dq_missing_gateway_fee`) |
| `fin_net_settlement_paise` | Net collections after Razorpay fees & taxes | `v_financial_ledger_entries`, `payments` | `fin_net_collected_paise - fin_gateway_fees_paise` | Same as Net Collected | Same as Net Collected | Upgrade `50000` has `0` gateway fee | Computed from canonical net minus fee |
| `fin_arpm_paise` | Average Net Revenue Per Paid Membership | `v_financial_ledger_entries`, `memberships` | `ROUND(fin_net_collected_paise::NUMERIC / NULLIF(COUNT(DISTINCT membership_id) FILTER (WHERE signed_amount_paise > 0), 0))::BIGINT` | Paid memberships in period | `pending_payment` | Upgraded member in same period contributes `49900 + 50000 = 99900` over `1` `membership_id` | Denominator uses `DISTINCT membership_id` |
| `fin_projected_arr_paise` | **Projection:** Estimated next-12-month run-rate from active pool (explicitly non-GAAP projection) | `memberships` | `ROUND(SUM(face_value_paise * :assumed_renewal_rate) FILTER (WHERE status = 'active' AND expires_at > :as_of))::BIGINT` (default `:assumed_renewal_rate = 1.00` for contracted face run-rate or trailing empirical renewal rate) | `active` | `pending_payment`, `expired`, `cancelled`, `refunded` | Uses upgraded `99900` face value | Tagged `is_projection = TRUE` in UI; never summed into cash metrics |

> **Critical Guardrail:** `fin_projected_30d_renewal_paise` can similarly be defined as `SUM(face_value_paise) FILTER (WHERE status = 'active' AND expires_at > :as_of AND expires_at <= :as_of + INTERVAL '30 days')` — strictly labeled **"30-Day Expiring Renewal Pipeline (Uncollected)"**.

---

### 2.3 Partner Metrics (10 Metrics — Strictly Trustworthy Recorded Events Only; Zero Fabricated Savings/Utilization)

| Metric Key | Business Definition | Source Table(s) | Exact Formula (in paise / count) | Included Statuses | Excluded Statuses | Upgrade & Refund Treatment | Double-Count Guard |
|---|---|---|---|---|---|---|---|
| `prt_total_verifications` | Total recorded verification scans at partner facilities | `verifications` | `COUNT(DISTINCT id) WHERE verifier_channel = 'partner_portal'` | All `outcome` values | `verifier_channel = 'reception_desk'` | Recorded under current membership state | `DISTINCT verifications.id` |
| `prt_valid_verifications` | Successful active-member verifications at partners | `verifications` | `COUNT(DISTINCT id) WHERE verifier_channel = 'partner_portal' AND outcome = 'valid_active'` | `valid_active` | All `denied_*` outcomes | Valid for primary or registered family dependents post-upgrade | `DISTINCT verifications.id` |
| `prt_denied_verifications` | Rejected scans (expired, pending, cancelled, unknown) | `verifications` | `COUNT(DISTINCT id) WHERE verifier_channel = 'partner_portal' AND outcome LIKE 'denied_%'` | `denied_*` | `valid_active` | Denied if membership is `refunded`/`cancelled` | `DISTINCT verifications.id` |
| `prt_verification_pass_rate_pct` | Percentage of partner scans returning `valid_active` | `verifications` | `ROUND(100.0 * prt_valid_verifications / NULLIF(prt_total_verifications, 0), 2)` | All partner scans | Receptionist desk scans | N/A | Same denominator/numerator scope |
| `prt_unique_members_verified` | Distinct memberships verified (`valid_active`) at partners | `verifications` | `COUNT(DISTINCT membership_id) WHERE verifier_channel = 'partner_portal' AND outcome = 'valid_active'` | `valid_active` | `denied_*` (`membership_id` may be NULL) | Family membership counted as 1 unique membership | `DISTINCT membership_id` |
| `prt_active_partners_count` | Distinct partners with `>= 1` recorded verification in period | `verifications` | `COUNT(DISTINCT partner_id) WHERE verifier_channel = 'partner_portal' AND partner_id IS NOT NULL` | All partner outcomes | `partner_id IS NULL` | N/A | `DISTINCT partner_id` |
| `prt_zero_activity_partners` | Onboarded active partners with `0` scans in period | `partners`, `verifications` | `COUNT(DISTINCT p.id) WHERE p.status = 'active' AND NOT EXISTS (SELECT 1 FROM verifications v WHERE v.partner_id = p.id AND v.verified_at >= :utc_start AND v.verified_at < :utc_end)` | `partners.status = 'active'` | Inactive/suspended partners | N/A | `NOT EXISTS` anti-join |
| `prt_repeat_visit_memberships` | Memberships verified `>= 2` times across distinct IST days | `verifications` | `COUNT(*) FROM (SELECT membership_id FROM verifications WHERE verifier_channel='partner_portal' AND outcome='valid_active' GROUP BY membership_id HAVING COUNT(DISTINCT (verified_at AT TIME ZONE 'Asia/Kolkata')::DATE) >= 2) t` | `valid_active` | `denied_*`, same-day duplicate scans | Distinct IST dates prevent accidental double-tap inflation | `DISTINCT ist_date >= 2` |
| `prt_mean_verif_per_active_partner` | Mean recorded scans per active partner | `verifications` | `ROUND(prt_total_verifications::NUMERIC / NULLIF(prt_active_partners_count, 0), 2)` | All partner outcomes | Desk scans | N/A | Uses `prt_active_partners_count` |
| `prt_concentration_top3_pct` | Share of valid partner verifications from top 3 partners | `verifications` | `ROUND(100.0 * SUM(cnt) FILTER (WHERE rnk <= 3) / NULLIF(SUM(cnt), 0), 2)` | `valid_active` | `denied_*`, desk scans | N/A | Window `DENSE_RANK`/`ROW_NUMBER` over `partner_id` |

> **Explicit Non-Fabrication Rule:** MediConnect V2 does **not** record partner clinic invoice amounts or member out-of-pocket savings. Therefore, metrics like `estimated_member_savings_paise` or `partner_claim_value_paise` are **prohibited** until a verified `partner_claims` ledger exists.

---

### 2.4 Operational & Data-Quality Metrics (12 Metrics)

| Metric Key | Business Definition | Source Table(s) | Exact Formula (in paise / count) | Included Statuses | Excluded Statuses | Upgrade & Refund Treatment | Double-Count Guard |
|---|---|---|---|---|---|---|---|
| `ops_cash_by_employee_paise` | Net cash collected per staff member in period | `v_financial_ledger_entries` | `COALESCE(SUM(signed_amount_paise) FILTER (WHERE channel = 'cash'), 0) GROUP BY staff_user_id` | `pending_deposit`, `confirmed`, `voided_by_reversal`, `reversal` | `failed_validation`, `online_razorpay` | Staff receives `+50000` credit for upgrade; reversal deducts from `staff_user_id` | Grouped by `cash_receipts.collected_by_user_id` |
| `ops_unhanded_cash_by_employee_paise` | Cash still held by employee awaiting deposit | `cash_receipts` | `COALESCE(SUM(amount_paise) FILTER (WHERE status = 'pending_deposit'), 0) GROUP BY collected_by_user_id` | `pending_deposit` | `confirmed`, `failed_validation` | Includes un-deposited upgrades | Distinct `cash_receipts.id` |
| `ops_registrations_by_employee` | New paid memberships registered per staff member | `memberships` | `COUNT(DISTINCT id) WHERE registered_by_user_id IS NOT NULL GROUP BY registered_by_user_id` | `active`, `expired`, `cancelled`, `refunded` | `pending_payment`, self-serve (`NULL`) | Upgrades do NOT increment registration count | `registered_by_user_id` set at creation only |
| `ops_upgrades_by_employee` | Completed Ind→Fam upgrades processed per staff | `membership_upgrades` | `COUNT(DISTINCT id) WHERE status = 'completed' GROUP BY processed_by_user_id` | `completed` | `reversed` | Reversed upgrades excluded | `UNIQUE(membership_id)` |
| `ops_reception_today_desk_verif` | Today's IST desk verifications by receptionist | `verifications` | `COUNT(DISTINCT id) WHERE verifier_channel = 'reception_desk' AND (verified_at AT TIME ZONE 'Asia/Kolkata')::DATE = (now() AT TIME ZONE 'Asia/Kolkata')::DATE` | All outcomes | `partner_portal` | N/A | Scoped to `verified_by_user_id` for `receptionist` role |
| `ops_payment_failure_rate_pct` | Share of online payment attempts ending in `failed` | `payments` | `ROUND(100.0 * COUNT(DISTINCT id) FILTER (WHERE status = 'failed') / NULLIF(COUNT(DISTINCT id) FILTER (WHERE status <> 'created'), 0), 2)` | `authorized`, `captured`, `failed`, `refunded`, `partially_refunded` | `created` (abandoned before checkout submit), `legacy_import` | N/A | Exclude `legacy_import` (`source = 'v2_native'` only) |
| `ops_median_capture_latency_sec` | Median seconds from online order creation to capture | `payments` | `PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (captured_at - created_at)))` | `captured`, `partially_refunded`, `refunded` (`source='v2_native'`, `is_estimated=FALSE`) | `legacy_import`, `is_estimated=TRUE`, `created`/`failed` | N/A | Excludes estimated timestamps |
| `ops_cash_reversal_rate_pct` | % of cash receipts subsequently voided by reversal | `cash_receipts` | `ROUND(100.0 * COUNT(DISTINCT id) FILTER (WHERE status = 'voided_by_reversal') / NULLIF(COUNT(DISTINCT id) FILTER (WHERE entry_type = 'collection'), 0), 2)` | `entry_type = 'collection'` | `entry_type = 'reversal'`, `failed_validation` | Covers both direct & upgrade cash voids | Numerator counts voided collection receipts, not reversal rows |
| `ops_after_hours_cash_count` | Cash receipts recorded outside 07:00–22:00 IST | `cash_receipts` | `COUNT(DISTINCT id) WHERE entry_type = 'collection' AND is_estimated = FALSE AND (EXTRACT(HOUR FROM collected_at AT TIME ZONE 'Asia/Kolkata') < 7 OR >= 22)` | `pending_deposit`, `confirmed`, `voided_by_reversal` | `is_estimated = TRUE`, `legacy_import` | Applies to direct & upgrade cash | Excludes `legacy_import` midnight timestamps |
| `ops_webhook_failure_count` | Unverified or failed payment/refund webhook ops | `payment_events`, `audit_logs` | `COUNT(*) FROM payment_events WHERE webhook_verified = FALSE OR event_type = 'refund_failed'` | Unverified / `refund_failed` | Verified standard events | N/A | Distinct `payment_events.id` |
| `ops_admin_sensitive_actions` | Count of high-risk staff/admin actions | `audit_logs` | `COUNT(DISTINCT id) WHERE action_type IN ('cash_receipt.reverse','payment.refund_trigger','export.csv','membership.manual_override')` | `success`, `failure`, `denied` | Read-only queries | N/A | Distinct `audit_logs.id` |
| `ops_data_quality_exceptions` | Count of open integrity anomalies (Section 4.2) | Anomaly Views | Sum of rows across Anomaly Queries `Q1..Q7` | Open violations | `legacy_import` flags where expected | Catches any `<> 50000` upgrade or double-count | Deduplicated per `(check_code, entity_id)` |

---

## 3. Timezone (IST), Period Comparison, & CSV Export Governance

### 3.1 IST (`Asia/Kolkata`) Day & Month Bucketing Rules
1. **Never truncate UTC first:** `DATE_TRUNC('day', created_at)` groups by UTC day, shifting 00:00–05:29 IST into the previous calendar day.
2. **Canonical IST Day & Month Expressions:**
   ```sql
   -- Day bucket (DATE in IST)
   (occurred_at AT TIME ZONE 'Asia/Kolkata')::DATE AS ist_date

   -- Month bucket (First day of IST month as DATE)
   DATE_TRUNC('month', occurred_at AT TIME ZONE 'Asia/Kolkata')::DATE AS ist_month
   ```
3. **Sargable Index-Friendly Range Filters:** Convert the user's selected IST dates `[start_date_ist, end_date_ist]` (inclusive UI dates) into half-open UTC bounds `[utc_start, utc_end)` so B-tree indexes on `occurred_at` / `captured_at` / `collected_at` are used:
   ```sql
   WHERE occurred_at >= (:start_date_ist::TIMESTAMP AT TIME ZONE 'Asia/Kolkata')
     AND occurred_at <  ((:end_date_ist::DATE + 1)::TIMESTAMP AT TIME ZONE 'Asia/Kolkata')
   ```
4. **Canonical Timestamp by Domain:**
   - Online collection: `payments.captured_at` (never `created_at` or `updated_at`)
   - Online refund/chargeback: `payment_events.occurred_at`
   - Cash collection/reversal: `cash_receipts.collected_at`
   - Upgrade count: `membership_upgrades.upgraded_at`
   - Registration cohort: `memberships.starts_at`
   - Verification: `verifications.verified_at`

### 3.2 Period-over-Period (PoP / MoM) Comparison Logic
1. **Symmetric Calendar Comparison (MoM / MTD):**
   - When viewing **completed month** `M` (e.g., Nov 1–30 IST), compare against full **prior month** `M-1` (Oct 1–31 IST).
   - When viewing **in-progress Month-to-Date (MTD)** (e.g., Dec 1–21 11:32 IST), compare against **Prior-MTD capped at the exact same day-of-month & time-of-day** in `M-1` (`Nov 1 – Nov 21 11:32 IST`), clamping to the last day of `M-1` when `day_of_month > days_in(M-1)` (e.g., Mar 31 MTD → Feb 28/29 full month).
   - **Rule:** Never compare partial MTD (e.g., 21 days) against a full 30-day prior month.
2. **Rolling Window PoP:** For `Last N Days` (7d, 30d, 90d ending today IST inclusive), compare `[D - N + 1, D + 1)` against `[D - 2N + 1, D - N + 1)`.
3. **Delta & Zero-Denominator Rules:**
   - Always compute **both** `abs_delta = current_val - prior_val` and `pct_delta`:
     ```sql
     CASE
       WHEN prior_val IS NULL OR prior_val = 0 THEN NULL -- Render as "N/A (0 base)" in UI
       ELSE ROUND(100.0 * (current_val - prior_val) / ABS(prior_val), 1)
     END
     ```
   - For rate metrics (e.g., `mem_upgrade_conversion_rate`), report **percentage-point delta (`pp`)** (`current_pct - prior_pct`), never relative `%` of a `%`.

### 3.3 CSV Export Governance

1. **Role-Scoped Export Matrix:**
   | Role | Allowed CSV Exports | Mandatory Row Filter | PII & Column Policy |
   |---|---|---|---|
   | `super_admin` | Financial Ledger, Memberships, Upgrades, Cash Reconciliation, Verifications, Audit Logs | None | Full member name; phone masked (`******1234`) unless explicit `pii_unmasked` permission; **zero** Razorpay keys/secrets |
   | `admin` | Financial Ledger, Memberships, Upgrades, Cash Reconciliation, Verifications | None | Same as `super_admin`, no `audit_logs` secret/auth metadata |
   | `employee` | Own Cash Receipts, Own Registrations/Upgrades | `staff_user_id = :current_user_id` | Member name + masked phone (`******1234`); no email/address; no other staff rows |
   | `receptionist` | Today's IST Desk Cash & Today's Desk Verifications only | `ist_date = today_ist AND staff_user_id = :current_user_id` | Member code + first name + last-4 phone; **blocked** from historical multi-day export |
   | `partner` | Own Facility Verifications only | `partner_id = :current_partner_id` | `verified_at_ist`, `member_code`, `plan_code`, `outcome`; **zero** phone/email/financial amounts |

2. **Formula-Injection (CSV Injection / CWE-1236) Sanitization:**
   Every string cell MUST pass through this exact sanitizer **before** RFC 4180 quoting:
   ```text
   1. Normalize NULL -> ""
   2. Strip non-printable ASCII control chars except space; collapse \r\n inside fields to single space
   3. Check trimmed-start value: if regex ^[\s\x00-\x1f]*[=+\-@\t\r] matches (e.g. "=CMD()", " +1+1", "@SUM", "-499", "\t=1"):
      Prepend a single apostrophe: "'" + original_value
   4. Always wrap fields containing ",", '"', "'", or whitespace in double-quotes with internal '"' escaped as '""'
   5. Export numeric money columns in BOTH explicit columns: `amount_paise` (integer) and `amount_inr` (decimal string e.g. `499.00`) — never prefix `₹` inside numeric cells
   6. Emit UTF-8 with BOM (`\xEF\xBB\xBF`) only if Excel compatibility is enabled, ensuring step 3 still guards the cell content
   7. Log every export in `audit_logs` (`action_type = 'export.csv'`, `export_type`, `date_range_ist`, `row_count`, `role`)
   ```

---

## 4. Owner Analytics Page Hierarchy & Anomaly Detection SQL

### 4.1 Recommended Layout Hierarchy (`super_admin` / `admin`)
Designed for ~1,000 members and ~20 partners—high signal density, zero chart spam (no pie charts, no 3D gauges, no dual-axis traps).

1. **Global Sticky Bar:**
   - IST Date Range Picker (`Today`, `7D`, `MTD`, `Last Month`, `90D`, `Custom IST`), PoP toggle (`vs Prior Period`), Data Source Filter (`All`, `V2 Native Only` — excludes `legacy_import` when auditing V2 ops), Export CSV button.
2. **Band 1 — Primary Executive KPI Strip (5 Cards, strict separation of Cash vs Value):**
   1. **Net Collected Revenue (`₹`)** — `fin_net_collected_paise` + PoP delta + sub-caption: `Gross ₹X − Refunds ₹Y`.
   2. **Active Memberships** — `mem_active_count` + sub-caption: `Ind: A | Fam: B | Covered Lives: C`.
   3. **Ind → Fam Upgrades** — `mem_upgrades_period` (`fin_cash_upgrade_paise` incremental cash) + `mem_upgrade_conversion_rate`.
   4. **Active Membership Face Value (`₹`)** — `fin_active_face_value_paise` (explicitly badged `Annualized Book Value ≠ Cash Flow`).
   5. **Data Quality & Cash Alerts** — `ops_data_quality_exceptions` + `fin_cash_pending_deposit_paise` (red badge if > 0).
3. **Band 2 — Revenue & Growth Trajectory (2-Column 70/30 Split):**
   - **Left (70%):** *Stacked Daily/Weekly Net Collections Bar Chart (IST)* — series: `Online Individual (₹499)`, `Direct Cash (Ind/Fam)`, `Cash Upgrade Incremental (₹500)`, with negative bars below zero line for `Refunds & Reversals`. (Cleanly visualizes why upgrades add only `₹500`.)
   - **Right (30%):** *Payment Funnel & Leakage Card* — `Initiated/Pending (₹)` vs `Failed Attempts (₹)` vs `Captured (₹)` + `Collection Realization %` + `30-Day Expiring Renewal Pipeline (Projected)`.
4. **Band 3 — Membership & Partner Health (2-Column 50/50 Split):**
   - **Left:** *Membership Waterfall / Cohort Mix* — `New Online Ind`, `New Cash Ind`, `New Cash Fam`, `Upgrades (Ind→Fam)`, `Expired/Cancelled`.
   - **Right:** *Partner Verification Leaderboard (Ranked Horizontal Bar Table)* — Top partners by `prt_valid_verifications`, showing `Pass Rate %`, `Unique Members`, and a collapsible list of `Zero-Activity Partners` (actionable partner engagement list for ~20 partners).
5. **Band 4 — Staff Cash Accountability & Exception Inbox (Full Width Table):**
   - **Staff Cash Table:** `Employee`, `Registrations`, `Upgrades`, `Gross Cash (₹)`, `Reversals (₹)`, `Net Cash (₹)`, `Pending Deposit (₹)`.
   - **Anomaly / Data-Quality Alert Strip:** Live results from Queries `Q1–Q7` below with deep-links to the offending `membership_id` / `receipt_number`.

---

### 4.2 Data Quality & Anomaly Detection SQL Queries

All queries below return rows that represent **actionable exceptions** (0 rows = healthy).

#### `Q1`: Upgrade Double-Count or Wrong Incremental Amount Guard
Detects any `v2_native` upgrade whose cash receipt is not `50000` paise, or where an online payment was illegally mutated above `49900`, or where a Family membership has both a `direct_family` receipt and an upgrade.
```sql
SELECT
  'Q1_UPGRADE_AMOUNT_OR_DOUBLE_COUNT' AS check_code,
  mu.membership_id,
  mu.id                             AS upgrade_id,
  cr.amount_paise                   AS upgrade_cash_paise,
  p.amount_paise                    AS online_payment_paise
FROM membership_upgrades mu
JOIN cash_receipts cr ON cr.id = mu.cash_receipt_id
LEFT JOIN payments p ON p.membership_id = mu.membership_id AND p.status IN ('captured','partially_refunded','refunded')
WHERE mu.source = 'v2_native'
  AND (
    cr.amount_paise <> 50000
    OR (p.id IS NOT NULL AND p.amount_paise <> 49900)
    OR EXISTS (
      SELECT 1 FROM cash_receipts cr2
      WHERE cr2.membership_id = mu.membership_id
        AND cr2.receipt_purpose = 'direct_family'
        AND cr2.status <> 'failed_validation'
    )
  );
```

#### `Q2`: Active Memberships Without Sufficient Settled Financial Backing
Catches active memberships whose net settled ledger inflows do not match their `face_value_paise` (excluding `legacy_import` if marked `is_estimated`).
```sql
WITH net_by_mem AS (
  SELECT membership_id, COALESCE(SUM(signed_amount_paise), 0) AS net_paise
  FROM v_financial_ledger_entries
  GROUP BY membership_id
)
SELECT
  'Q2_ACTIVE_UNDERFUNDED_OR_OVERFUNDED' AS check_code,
  m.id                                  AS membership_id,
  m.member_code,
  m.plan_code,
  m.face_value_paise,
  COALESCE(n.net_paise, 0)              AS ledger_net_paise
FROM memberships m
LEFT JOIN net_by_mem n ON n.membership_id = m.id
WHERE m.status = 'active'
  AND m.is_estimated = FALSE
  AND COALESCE(n.net_paise, 0) <> m.face_value_paise;
```

#### `Q3`: Over-Refunded Online Payments or Orphaned Cash Reversals
```sql
-- Over-refunded online payments
SELECT
  'Q3A_OVER_REFUNDED_ONLINE' AS check_code,
  p.id                       AS payment_id,
  p.membership_id,
  p.amount_paise             AS captured_paise,
  COALESCE(SUM(pe.amount_paise), 0) AS total_refunded_paise
FROM payments p
JOIN payment_events pe ON pe.payment_id = p.id
WHERE pe.event_type IN ('refund_processed', 'chargeback_lost')
GROUP BY p.id, p.membership_id, p.amount_paise
HAVING COALESCE(SUM(pe.amount_paise), 0) > p.amount_paise

UNION ALL

-- Cash reversals whose magnitude exceeds original receipt or original wasn't marked voided
SELECT
  'Q3B_CASH_REVERSAL_MISMATCH' AS check_code,
  rev.id                       AS payment_id,
  rev.membership_id,
  orig.amount_paise            AS captured_paise,
  ABS(rev.amount_paise)        AS total_refunded_paise
FROM cash_receipts rev
JOIN cash_receipts orig ON orig.id = rev.reverses_receipt_id
WHERE rev.entry_type = 'reversal'
  AND (ABS(rev.amount_paise) <> orig.amount_paise OR orig.status <> 'voided_by_reversal');
```

#### `Q4`: Duplicate Captured Online Payments for the Same Membership
```sql
SELECT
  'Q4_DUPLICATE_ONLINE_CAPTURE' AS check_code,
  membership_id,
  COUNT(*)                      AS captured_count,
  SUM(amount_paise)             AS total_captured_paise
FROM payments
WHERE status IN ('captured', 'partially_refunded', 'refunded')
GROUP BY membership_id
HAVING COUNT(*) > 1;
```

#### `Q5`: Staff Cash Anomalies (Aged Undeposited Cash > 48h IST & After-Hours Cash Receipts)
```sql
-- Aged undeposited cash > 48 hours
SELECT
  'Q5A_AGED_UNDEPOSITED_CASH' AS check_code,
  cr.id                       AS receipt_id,
  cr.collected_by_user_id,
  cr.amount_paise,
  cr.collected_at
FROM cash_receipts cr
WHERE cr.status = 'pending_deposit'
  AND cr.source = 'v2_native'
  AND cr.collected_at < now() - INTERVAL '48 hours'

UNION ALL

-- After-hours cash receipts (before 07:00 or >= 22:00 IST)
SELECT
  'Q5B_AFTER_HOURS_CASH'      AS check_code,
  cr.id                       AS receipt_id,
  cr.collected_by_user_id,
  cr.amount_paise,
  cr.collected_at
FROM cash_receipts cr
WHERE cr.entry_type = 'collection'
  AND cr.is_estimated = FALSE
  AND (
    EXTRACT(HOUR FROM cr.collected_at AT TIME ZONE 'Asia/Kolkata') < 7
    OR EXTRACT(HOUR FROM cr.collected_at AT TIME ZONE 'Asia/Kolkata') >= 22
  );
```

#### `Q6`: Verification Abuse / Rapid Burst Scans on Same Membership
Flags any membership scanned `>= 4` times within 15 minutes across partner portals (possible card sharing or scanner loop).
```sql
WITH windowed AS (
  SELECT
    id,
    membership_id,
    partner_id,
    verified_at,
    COUNT(*) OVER (
      PARTITION BY membership_id
      ORDER BY verified_at
      RANGE BETWEEN INTERVAL '15 minutes' PRECEDING AND CURRENT ROW
    ) AS scans_in_15m
  FROM verifications
  WHERE membership_id IS NOT NULL
    AND verifier_channel = 'partner_portal'
)
SELECT
  'Q6_BURST_VERIFICATIONS' AS check_code,
  membership_id,
  partner_id,
  verified_at,
  scans_in_15m
FROM windowed
WHERE scans_in_15m >= 4;
```

#### `Q7`: Timestamp Causality Violations
```sql
SELECT 'Q7A_CAPTURE_BEFORE_CREATE' AS check_code, id AS entity_id, created_at AS t1, captured_at AS t2
FROM payments WHERE captured_at IS NOT NULL AND captured_at < created_at
UNION ALL
SELECT 'Q7B_UPGRADE_BEFORE_START', mu.id, m.starts_at, mu.upgraded_at
FROM membership_upgrades mu JOIN memberships m ON m.id = mu.membership_id
WHERE m.starts_at IS NOT NULL AND mu.upgraded_at < m.starts_at
UNION ALL
SELECT 'Q7C_VALID_VERIF_OUTSIDE_VALIDITY', v.id, m.starts_at, v.verified_at
FROM verifications v JOIN memberships m ON m.id = v.membership_id
WHERE v.outcome = 'valid_active'
  AND (v.verified_at < m.starts_at OR v.verified_at >= m.expires_at);
```

---

## 5. Historical V1 Migration Compatibility Notes

1. **Mandatory Provenance Tagging:**
   - Every migrated row in `memberships`, `payments`, `payment_events`, `cash_receipts`, `membership_upgrades`, and `verifications` MUST set `source = 'legacy_import'` and populate `legacy_source_ref` (e.g., `'v1_sheet_row:412'` or `'v1_pg_txn:pay_xyz'`).
   - Set `is_estimated = TRUE` whenever **any** of the following lacks exact precision:
     - Timestamp was only a calendar date (`YYYY-MM-DD`) in V1 → backfill as `YYYY-MM-DD 12:00:00+05:30` (noon IST, avoiding accidental midnight UTC/IST boundary flips), and flag `is_estimated = TRUE`.
     - Historical payment channel (cash vs online) or staff collector (`collected_by_user_id`) was missing/consolidated into a system migration user → flag `is_estimated = TRUE`.
     - V1 upgrade lacked a separate `₹500` receipt and only recorded final `₹999` → synthesize one `49900` initial payment/cash row + one `50000` upgrade `cash_receipt` + `membership_upgrades` row so the V2 ledger invariant (`49900 + 50000 = 99900`) holds without double-counting, and mark **both** synthetic rows `source = 'legacy_import', is_estimated = TRUE`.
2. **BI & Operational Exclusions for `legacy_import` / `is_estimated`:**
   - **Included in:** `mem_active_count`, `mem_total_registered`, `fin_gross_collected_paise`, `fin_net_collected_paise`, `fin_active_face_value_paise` (with a UI pill showing `"Includes X% legacy/estimated records"` when `is_estimated = TRUE` rows fall in the selected range).
   - **Excluded from:**
     - `ops_payment_failure_rate_pct` and `ops_median_capture_latency_sec` (filter `source = 'v2_native' AND is_estimated = FALSE`).
     - `ops_after_hours_cash_count` and `Q5` staff cash SLA alerts (filter `is_estimated = FALSE`).
     - Employee accountability tables (`ops_cash_by_employee_paise`) when `collected_by_user_id` is the synthetic `migration_system_user`.
3. **V2 Native Guardrail:** Once V2 goes live, application-level DB roles must enforce `source = 'v2_native'` for all standard API writes; `'legacy_import'` is allowed only by the one-time migration job, and `'admin_backfill'` requires `super_admin` + `audit_logs` entry.