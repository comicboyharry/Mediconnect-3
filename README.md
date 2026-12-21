# MediConnect V2

Independent, rebuilt healthcare membership and partner-benefits platform for India (launch city: **Indore**).

- **Individual Membership:** ₹499/year (1 primary member) — online Razorpay checkout & cash-assisted.
- **Family Membership:** ₹999/year (1 primary + up to 4 dependents) — **cash-assisted only** (direct cash registration or cash upgrade paying only the ₹500 difference while preserving remaining validity).
- **Approved Partner Discounts:** Pathology **30%**, Radiology **20%**, Cardiac **20%**, Hospital/IPD Admission (listed as LPD in historical brief) **10%**.

> **Note:** MediConnect is a healthcare membership discount platform — not health insurance, medical diagnosis, appointment booking, referral commissions, or cashback.

## Quick Start (Local Credential-Free Development)

```bash
npm install
cp .env.example .env.local
ALLOW_DEV_SEED=true npm run seed:dev   # Creates synthetic data + 6 role accounts (.dev-credentials.local.md)
npm run dev                            # Starts on http://localhost:3000
```

## Verification Commands

```bash
npm run typecheck      # Strict TypeScript check
npm test               # Automated business rules, BI, RBAC & concurrency tests
npm run cleanup:dev    # Pre-launch check for synthetic/dev accounts
npm run build          # Production Next.js build verification
```

## Multi-Agent Engineering & Documentation

All specifications, architecture critiques, database migrations, credential checklists, and recursive hill-climbing assessments live under:
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
- [`docs/UX_BRAND_SPEC.md`](docs/UX_BRAND_SPEC.md)
- [`docs/BI_METRICS.md`](docs/BI_METRICS.md)
- [`docs/QA_FAILURE_MATRIX.md`](docs/QA_FAILURE_MATRIX.md)
- [`docs/CREDENTIAL_SETUP.md`](docs/CREDENTIAL_SETUP.md)
- [`docs/HISTORICAL_MIGRATION.md`](docs/HISTORICAL_MIGRATION.md)
- [`docs/BUSINESS_DISCREPANCIES.md`](docs/BUSINESS_DISCREPANCIES.md)
- [`docs/QUALITY_SCORECARD.md`](docs/QUALITY_SCORECARD.md)
- [`supabase/migrations/`](supabase/migrations/) — Fresh Supabase PostgreSQL schema, RLS, atomic RPCs, and analytics views.

## Production Safety

- `DATA_BACKEND=local` (Node 24 SQLite), `ENABLE_PAYMENT_SIMULATOR`, and `ALLOW_DEV_SEED` are **hard-blocked** in `VERCEL_ENV=production`.
- Remove or disable all development accounts (`is_dev_account = 1`) before launching to real customers.
- Test credentials are stored strictly in gitignored `.dev-credentials.local.md`.
