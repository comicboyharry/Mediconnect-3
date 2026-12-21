# MediConnect V2 — Fresh Production Credential & Infrastructure Setup Guide

> **Core Isolation Rule:** MediConnect V2 **must** run on a completely fresh Supabase project, an independent Razorpay account, and an independent Vercel project. **Never** connect V2 to V1 (`themediconnect.in`) credentials, databases, or webhook endpoints.

---

## 1. Fresh Supabase Project (Production Database & Auth)

1. **Create a new Supabase project** (recommended region: **Mumbai `ap-south-1`**) dedicated exclusively to MediConnect V2 Production.
2. **Store the database password** securely in the team password vault.
3. **Apply migrations in exact order** using the Supabase CLI or SQL Editor:
   - [`supabase/migrations/001_initial_schema.sql`](file:///root/.t3/worktrees/mediconnect-3/t3-a19833ac-212f36f6a5a2a35c/supabase/migrations/001_initial_schema.sql) — Normalized schema, `BIGINT` paise, `TIMESTAMPTZ`, `ON DELETE RESTRICT`, partial unique indexes, hard DB `CHECK`s.
   - [`supabase/migrations/002_rls_and_rpcs.sql`](file:///root/.t3/worktrees/mediconnect-3/t3-a19833ac-212f36f6a5a2a35c/supabase/migrations/002_rls_and_rpcs.sql) — Append-only ledger triggers, strict 6-role RLS (`FORCE ROW LEVEL SECURITY`), and atomic `SECURITY DEFINER` RPCs with `SELECT ... FOR UPDATE`.
   - [`supabase/migrations/003_analytics_views.sql`](file:///root/.t3/worktrees/mediconnect-3/t3-a19833ac-212f36f6a5a2a35c/supabase/migrations/003_analytics_views.sql) — IST (`Asia/Kolkata`) BI views and `v_dq_anomalies` (`Q1`–`Q7`).
   - [`supabase/migrations/004_seed_catalog.sql`](file:///root/.t3/worktrees/mediconnect-3/t3-a19833ac-212f36f6a5a2a35c/supabase/migrations/004_seed_catalog.sql) — Production-safe catalog only (Individual ₹499 online+cash, Family ₹999 cash-only, Indore launch city, 4 approved discount policies `30/20/20/10`).
4. **Verify Auth Configuration** in Supabase Dashboard → *Authentication*:
   - Set **Site URL** to `https://<your-v2-domain>`.
   - Add exact **Redirect URLs** (`https://<your-v2-domain>/**`).
   - Configure a production SMTP / SMS OTP provider (do not rely on Supabase's default rate-limited email sender).
   - Disable anonymous sign-ins (`enable_anonymous_sign_ins = false`).
5. **Verify RLS & Ledger Immutability**:
   - Confirm `anon` cannot `SELECT` from `users`, `members`, `memberships`, `family_members`, `payments`, `payment_events`, `cash_receipts`, `membership_upgrades`, `verifications`, `audit_logs`, or `system_settings`.
   - Confirm `UPDATE`/`DELETE` on `audit_logs` and `payment_events` raises `IMMUTABLE_LEDGER`.
6. **Collect Credentials** (from *Project Settings → API*):
   - `NEXT_PUBLIC_SUPABASE_URL` *(public)*
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` *(public)*
   - `SUPABASE_SERVICE_ROLE_KEY` *(server-only secret — NEVER prefix with `NEXT_PUBLIC_`)*

---

## 2. Independent Razorpay Account & Webhook Secret

> **Policy Invariant:** Online Razorpay checkout is strictly permitted **only** for **Individual (`₹499`)** memberships. Family memberships (`₹999`) and Individual → Family upgrades (`₹500` difference) are strictly cash-only and blocked at API and DB levels.

1. **Provision an independent Razorpay account** under the verified legal entity (separate from any V1 gateway keys).
2. **Complete Live KYC** — ensure published pages for **Terms & Conditions**, **Privacy Policy**, **Refund Policy**, **Contact Details**, and **CIN/GSTIN** (see [`docs/BUSINESS_DISCREPANCIES.md`](file:///root/.t3/worktrees/mediconnect-3/t3-a19833ac-212f36f6a5a2a35c/docs/BUSINESS_DISCREPANCIES.md)) are live on your production domain.
3. **Separate Test vs Live Keys**:
   - **Preview / Staging:** Use `rzp_test_*` keys (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `NEXT_PUBLIC_RAZORPAY_KEY_ID`).
   - **Production:** Switch to `rzp_live_*` keys only after staging sign-off.
4. **Create Production Webhook** (*Razorpay Dashboard → Account & Settings → Webhooks*):
   - **Webhook URL:** `https://<your-v2-domain>/api/payments/razorpay/webhook`
   - **Secret:** Generate a dedicated high-entropy secret (`openssl rand -hex 32`) and save as `RAZORPAY_WEBHOOK_SECRET` (must be distinct from `RAZORPAY_KEY_SECRET` and distinct from test webhook secrets).
   - **Active Events (minimum required):**
     - `payment.captured`
     - `order.paid`
     - `payment.failed`
     - `refund.processed`

---

## 3. Independent Vercel Project, Secrets & Daily Expiry Cron

1. **Create a dedicated Vercel project** connected only to the V2 release branch (separate from any V1 deployment).
2. **Generate independent cryptographic secrets** locally:
   ```bash
   # Run once per secret — store in Vercel Production Environment Variables
   openssl rand -hex 32   # -> SESSION_SECRET
   openssl rand -hex 32   # -> QR_SIGNING_SECRET
   openssl rand -hex 32   # -> CRON_SECRET
   ```
3. **Set Production Environment Variables in Vercel** (verify zero trailing newlines/spaces):
   - `NEXT_PUBLIC_APP_URL` = `https://<your-v2-domain>`
   - `DATA_BACKEND` = `supabase`
   - `NEXT_PUBLIC_SUPABASE_URL` = `<prod-supabase-url>`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` = `<prod-anon-key>`
   - `SUPABASE_SERVICE_ROLE_KEY` = `<prod-service-role-key>`
   - `NEXT_PUBLIC_RAZORPAY_KEY_ID` = `rzp_live_...`
   - `RAZORPAY_KEY_ID` = `rzp_live_...`
   - `RAZORPAY_KEY_SECRET` = `<live-razorpay-secret>`
   - `RAZORPAY_WEBHOOK_SECRET` = `<live-webhook-secret>`
   - `SESSION_SECRET` = `<32-byte-hex>`
   - `QR_SIGNING_SECRET` = `<32-byte-hex>`
   - `CRON_SECRET` = `<32-byte-hex>`
   - **Mandatory Production Safety Off-Switches:**
     - `ALLOW_DEV_SEED` = `false` *(or unset)*
     - `ENABLE_PAYMENT_SIMULATOR` = `false` *(or unset)*
4. **Daily Membership Expiry Cron (`vercel.json`)**:
   - [`vercel.json`](file:///root/.t3/worktrees/mediconnect-3/t3-a19833ac-212f36f6a5a2a35c/vercel.json) schedules `/api/cron/expire-memberships` at `35 18 * * *` UTC (**`00:05 IST` daily**).
   - Vercel automatically passes `Authorization: Bearer <CRON_SECRET>`. The endpoint must reject unauthenticated calls with `401` and invoke `rpc_expire_memberships_sweep('vercel_cron')`.

---

## 4. Pre-Launch Dev Account Purge & Cutover Checklist

Before opening public DNS or running paid traffic:

- [ ] **Verify `0` dev accounts in production DB:**
  ```sql
  SELECT id, email, role, is_dev_account
  FROM users
  WHERE is_dev_account = TRUE
     OR email ILIKE '%@example.com'
     OR email ILIKE '%@test%';
  ```
  *(Must return `0` rows before launch!)*
- [ ] **Verify `0` simulated or test payments in production DB:**
  ```sql
  SELECT COUNT(*) FROM payments WHERE is_simulated = TRUE OR source = 'dev_seed';
  ```
  *(Must be `0`!)*
- [ ] **Create real production `super_admin` user** using a corporate email and strong password (enable MFA).
- [ ] **Verify dev endpoints are blocked in production:**
  - Confirm `ALLOW_DEV_SEED` and `ENABLE_PAYMENT_SIMULATOR` are `false`/unset in Vercel.
  - Verify `isPaymentSimulatorAllowed()` returns `false` on `VERCEL_ENV=production`.
- [ ] **Run Live ₹499 (or ₹1 test SKU) End-to-End Smoke Test:**
  - Complete one real Razorpay Individual checkout, verify `payments.status = 'captured'`, verify `memberships.status = 'active'`, verify QR scan works, then issue a real refund via Razorpay + `rpc_reverse_or_refund_payment` and confirm `v_dq_anomalies` returns `0` rows.
