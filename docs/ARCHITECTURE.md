# MediConnect V2 — System Architecture

MediConnect V2 is a rebuilt healthcare membership and partner-benefits platform targeting ~1,000 members and ~20 verified healthcare partners at launch (Indore, multi-city ready).

## High-Level Architecture

```mermaid
flowchart LR
  Public["Public Site\n(/, /plans, /partners, /verify)"] --> API["Next.js 15 App Router API\n(Zod + RBAC + HMAC)"]
  Member["Member Portal\n(/member + PNG/QR Card)"] --> API
  Partner["Partner Portal\n(/partner, facility-scoped)"] --> API
  Staff["Operations Console\n(/admin, 4 staff roles)"] --> API
  BI["Owner BI Analytics\n(/admin/analytics)"] --> API

  API --> RZP["Razorpay REST API\n(Individual ONLY online)"]
  API --> Store{"Data Adapter\n(env.ts guard)"}
  Store -->|"Production\n(DATA_BACKEND=supabase)"| Supa["Fresh Supabase PostgreSQL\nRLS + SECURITY DEFINER RPCs"]
  Store -->|"Local Dev / CI\n(Blocked in Vercel prod)"| Sqlite["Node 24 node:sqlite\nACID WAL Ledger"]
```

## Non-Negotiable Business & Integrity Invariants

1. **Online Payment Strictly Individual Only**
   - Enforced at **3 layers**:
     1. UI: `/plans` and `OnlineIndividualCheckoutModal` expose online checkout exclusively for Individual (`₹499/yr` from DB).
     2. API: `POST /api/payments/razorpay/create-order` and `/verify` reject any non-`individual` plan with `HTTP 403 FAMILY_PLAN_CASH_ONLY` and record an audit log entry.
     3. DB: `CHECK (NOT (code = 'family' AND online_checkout_allowed = 1))`, `CHECK (NOT (method = 'razorpay' AND kind = 'new_membership' AND plan_code = 'family'))`, `CHECK (NOT (method = 'razorpay' AND kind = 'upgrade'))`.
2. **Individual → Family Upgrade via Cash Difference Only**
   - Atomic transaction checks active, unexpired `individual` status, computes `delta = family_price - net_paid_on_individual` (e.g. `₹999 - ₹499 = ₹500`), requires explicit `cashConfirmed = true`, inserts a **distinct** `payments` row (`kind='upgrade'`, `method='cash'`), issues a `cash_receipt`, records `membership_upgrades`, updates `memberships.plan_code='family'` while **preserving `end_date`**, and emits an audit log.
   - Original online Razorpay payment is **never overwritten**. Analytics count only the incremental cash delta (`doubleCountCheckPassed`).
3. **Immutable Integer-Paise Financial Ledger**
   - All money stored as integer paise (`49900`, `99900`, `50000`).
   - Refunds/reversals are append-only negative counter-entries referencing `reference_payment_id`. Over-refunds are rejected.
4. **Role-Based Access Control (6 Roles)**
   - Single source of truth in `src/lib/rbac.ts` mirrored by Supabase RLS in `supabase/migrations/002_rls_and_rpcs.sql`.
   - Zero hardcoded admin emails anywhere.
5. **Production Safety Switches**
   - `VERCEL_ENV=production` hard-blocks SQLite `local` backend, dev-only payment simulator, and dev seed scripts (`scripts/seed-dev.ts`).
   - Development test credentials live strictly in gitignored `.dev-credentials.local.md`.

## Key Documentation Index

- [UX_BRAND_SPEC.md](UX_BRAND_SPEC.md) — IA, tokens, mobile-first UX flows, EN/HI microcopy.
- [BI_METRICS.md](BI_METRICS.md) — Complete canonical metric dictionary, IST rules, `Q1`–`Q7` anomaly SQL.
- [QA_FAILURE_MATRIX.md](QA_FAILURE_MATRIX.md) — All 17 failure scenarios, role matrix, launch checklist.
- [BUSINESS_DISCREPANCIES.md](BUSINESS_DISCREPANCIES.md) — V1 vs approved terms discrepancies & open owner decisions.
- [CREDENTIAL_SETUP.md](CREDENTIAL_SETUP.md) — Fresh Supabase, Razorpay & Vercel provisioning guide.
- [HISTORICAL_MIGRATION.md](HISTORICAL_MIGRATION.md) — Safe V1→V2 migration plan (read-only reference, never modifies V1).
- [QUALITY_SCORECARD.md](QUALITY_SCORECARD.md) — Recursive hill-climbing evaluations (0–10).
