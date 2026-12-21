# MediConnect V2 — Independent Architecture & Security Critique

**Verdict (spec-based):** The design has the right instincts (integer paise, atomic RPCs, idempotent webhook, negative counter-entries). The danger is in the seams: dual-backend semantic drift, “atomic” flows that are only atomic inside one layer, and business-rule math that is underspecified. At 1k/20 scale, correctness beats cleverness.

## 1) Top 10 subtle bugs, race conditions, security holes, or accounting traps

1. **Verify + webhook double-settlement race (online payments).** Client-side `verify` handler and Razorpay webhook both mark a payment captured and activate/renew membership. Without a single DB-enforced state transition, you get duplicate membership extensions, double audit entries, or “captured but not activated” splits. *Trap:* doing “check then update” in app code. *Fix:* one atomic RPC `settle_payment(provider_order_id, provider_payment_id, source, amount_paise, ...)` that `INSERT ... ON CONFLICT DO NOTHING` on an idempotency key and applies a compare-and-set transition `pending -> captured` exactly once.

2. **Order/payment amount & plan binding tampering.** HMAC verifies Razorpay’s signature, not your business intent unless you bind it. If the server creates an order for ₹49900 but does not persist and later enforce `{order_id, member_id, plan_code='individual', amount_paise, currency, coupon_id, status}` before settlement, a reused/foreign order or mismatched amount can activate the wrong entitlement. *Trap:* trusting client-submitted plan/coupon on verify. *Fix:* settle only against the stored order record; reject any amount/plan/currency mismatch.

3. **Upgrade math is underspecified and easy to mis-account (coupon/renewal/expired).** Spec says “difference only ₹999-₹499=₹500, preserving remaining validity.” Bugs:
   - **Coupon trap:** original individual bought at ₹399 (coupon) but upgrade charges ₹500 difference from list price => overcharge / accounting mismatch. Decide and encode: difference is `max(0, family_list - individual_list)` *or* `max(0, family_list - amount_actually_paid)`; never compute ad hoc.
   - **Expired upgrade trap:** preserving remaining validity on an expired individual extends value for free or creates a negative/zero remaining period. Upgrades must require `membership.status='active' AND now() < ends_at`.
   - **Renewal vs upgrade confusion:** an “upgrade” near expiry can be booked as renewal (new period) or upgrade (same period) differently across SQLite/Supabase. Define a state machine: renewal creates a new membership period; upgrade mutates plan for the current active period only.

4. **Concurrent cash upgrades / double-click / two receptionists.** Two staff submit Individual→Family upgrade simultaneously. Both read “plan=individual”, both insert upgrade/payment rows, both collect ₹500 (or one collects cash, one retries), membership ends up “family” but ledger has duplicate +₹500 entries. *Trap:* no row lock and no uniqueness guard on active-upgrade intent. *Fix:* `SELECT id, plan_code, status, ends_at FROM memberships WHERE id=$1 FOR UPDATE` inside the RPC; reject unless current plan is exactly `individual` and active; enforce a partial unique constraint preventing two non-reversed upgrades for the same membership period/plan transition.

5. **QR enumeration / PII leak.** If QR encodes a sequential member/membership ID or a guessable token, anyone can enumerate valid codes and hit a lookup endpoint that returns PII (name, phone, plan, expiry). *Trap:* “QR is just an ID.” *Fix:* QR payload is an opaque random token (>=128-bit, e.g. 16-byte CSPRNG base64url) stored hashed (`sha256`) server-side; lookup endpoint returns minimal fields needed for verification, requires staff/partner auth + rate limit + audit log; never expose raw member IDs. Separate “public verify” (valid/invalid + first name initial) from authenticated detail view.

6. **Partner IDOR (horizontal privilege escalation).** Partner-facing endpoints that accept `partner_id`, `member_id`, or `redemption_id` from the client and only check “role=partner” allow a partner to read/redeem against another partner’s data. *Trap:* filtering in UI only. *Fix:* derive partner scope from the authenticated session (`session.partner_id`), never from request body/query; in Supabase, RLS policies `USING (partner_id = auth.jwt()->>'partner_id')`; in SQLite adapter, every query includes `WHERE partner_id = ?` from session. Add tests for “partner A cannot read partner B”.

7. **Staff self-approval / maker-checker fraud (cash & reversals).** The same receptionist/employee can create a cash receipt, mark it approved, issue a reversal, or approve their own adjustment, enabling fake collections and quiet voids. *Trap:* “staff role can do cash operations.” *Fix:* enforce separation of duties: `created_by != approved_by` for cash receipts/reversals/adjustments; only `admin/super_admin` can approve/reverse; immutable audit log records actor, before/after, reason. DB CHECK/trigger or RPC guard, not UI-only.

8. **SQLite/Supabase semantic drift (the silent killer).** The two adapters will “pass tests” but behave differently:
   - SQLite has dynamic typing; Postgres enforces types. `"50000"` vs `50000` slips through in SQLite.
   - `NULL` uniqueness differs (Postgres allows multiple NULLs in unique columns; SQLite matches in newer versions but behavior is easy to misuse).
   - Time math differs (`datetime('now')` vs `now()/timestamptz`, localtime surprises).
   - Partial unique indexes / `FOR UPDATE` / `SECURITY DEFINER` semantics don’t exist the same way in SQLite.
   - Transaction/error behavior differs (busy locks, SQLITE_BUSY, serialization errors).
   *Result:* a cash-upgrade or webhook path works locally and corrupts/blocks in prod.

9. **Serverless runtime trap (SQLite + in-memory assumptions).** Node 24 `node:sqlite` on Vercel serverless is ephemeral, per-instance, and not shared across lambdas; concurrent requests may hit different instances with different filesystems. Any accidental prod fallback to SQLite, any rate-limit/idempotency cache in process memory, or any “check then write” without DB constraint causes split-brain. Also Vercel can run on edge/runtime configs that don’t support `node:sqlite`. *Fix:* hard fail at boot when `VERCEL`/prod env is set unless Supabase config is present; no filesystem writes in prod; all idempotency/rate limits in Postgres.

10. **Cookie/CSRF/session pitfalls in the dev auth path.** HMAC HttpOnly cookie auth is easy to get subtly wrong:
    - No CSRF protection on state-changing POSTs (SameSite lax still allows some top-level navigations; cookies are sent). Use `SameSite=Strict/Lax` appropriately + CSRF token/double-submit for mutations.
    - Cookie not bound to session version => logout/password/role change doesn’t invalidate old cookies.
    - Weak/rotated-without-version secret handling breaks verification or allows forged sessions.
    - Missing `Secure`, `HttpOnly`, short TTL, and no server-side session revocation list.
    - Role baked into cookie without revalidation allows stale-privilege use after demotion.

## 2) Exact PostgreSQL constraints, partial unique indexes, CHECKs, and locking rules

Assumptions: `memberships` has one current row per member period; payments are immutable ledger rows; amounts are integer paise.

```sql
-- ENUMs (or CHECKs; enums are fine at this scale)
CREATE TYPE role_code AS ENUM ('super_admin','admin','employee','receptionist','partner','member');
CREATE TYPE plan_code AS ENUM ('individual','family');
CREATE TYPE membership_status AS ENUM ('pending','active','expired','cancelled');
CREATE TYPE payment_status AS ENUM ('created','authorized','captured','failed','refunded','voided');
CREATE TYPE payment_kind AS ENUM ('purchase','renewal','upgrade','refund','reversal','adjustment');
CREATE TYPE payment_source AS ENUM ('razorpay','cash','system');

-- MEMBERS / AUTHZ
ALTER TABLE members
  ADD CONSTRAINT members_role_chk CHECK (role IN ('super_admin','admin','employee','receptionist','partner','member')),
  ADD CONSTRAINT members_partner_fk_match CHECK ((role = 'partner' AND partner_id IS NOT NULL) OR (role <> 'partner' AND partner_id IS NULL));

CREATE UNIQUE INDEX uq_members_phone ON members (phone) WHERE phone IS NOT NULL;
CREATE UNIQUE INDEX uq_members_email_lower ON members (lower(email)) WHERE email IS NOT NULL;

-- MEMBERSHIPS
ALTER TABLE memberships
  ADD CONSTRAINT memberships_amount_paise_chk CHECK (price_paise IN (49900, 99900) OR price_paise >= 0),
  ADD CONSTRAINT memberships_period_chk CHECK (ends_at > starts_at),
  ADD CONSTRAINT memberships_plan_price_chk CHECK (
    (plan_code = 'individual' AND price_paise = 49900) OR
    (plan_code = 'family' AND price_paise = 99900) OR
    (status <> 'active') -- allow legacy/imported rows only if explicitly inactive; tighten as needed
  );

-- At most one active membership per member.
CREATE UNIQUE INDEX uq_memberships_one_active_per_member
  ON memberships (member_id)
  WHERE status = 'active';

-- Prevent duplicate active rows by period identity if you model periods separately.
CREATE INDEX ix_memberships_member_ends_at ON memberships (member_id, ends_at DESC);

-- PAYMENTS (immutable ledger)
ALTER TABLE payments
  ADD CONSTRAINT payments_amount_nonzero_chk CHECK (amount_paise <> 0),
  ADD CONSTRAINT payments_currency_chk CHECK (currency = 'INR'),
  ADD CONSTRAINT payments_source_kind_chk CHECK (
    (source = 'razorpay' AND kind IN ('purchase','renewal','refund')) OR
    (source = 'cash' AND kind IN ('purchase','renewal','upgrade','reversal','adjustment')) OR
    (source = 'system' AND kind IN ('adjustment','reversal','refund'))
  ),
  ADD CONSTRAINT payments_razorpay_fields_chk CHECK (
    (source = 'razorpay' AND provider_order_id IS NOT NULL) OR
    (source <> 'razorpay')
  ),
  ADD CONSTRAINT payments_refund_negative_chk CHECK (
    (kind IN ('refund','reversal') AND amount_paise < 0) OR
    (kind NOT IN ('refund','reversal') AND amount_paise > 0)
  );

-- Idempotency: one settlement per provider order.
CREATE UNIQUE INDEX uq_payments_provider_order
  ON payments (provider_order_id)
  WHERE provider_order_id IS NOT NULL;

-- If you store captures separately, also unique on capture/payment id.
CREATE UNIQUE INDEX uq_payments_provider_payment
  ON payments (provider_payment_id)
  WHERE provider_payment_id IS NOT NULL;

-- Webhook/event idempotency (separate table recommended).
CREATE TABLE IF NOT EXISTS payment_events (
  id bigint generated always as identity primary key,
  provider text not null,
  event_id text not null,
  provider_order_id text,
  payload_hash bytea not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  status text not null,
  UNIQUE (provider, event_id)
);

-- CASH RECEIPTS
ALTER TABLE cash_receipts
  ADD CONSTRAINT cash_receipts_amount_chk CHECK (amount_paise > 0),
  ADD CONSTRAINT cash_receipts_no_self_approval_chk CHECK (approved_by IS NULL OR approved_by <> created_by);

-- Receipt number must be gapless-auditable or at least unique; do not generate from MAX()+1 in app code.
CREATE UNIQUE INDEX uq_cash_receipts_number ON cash_receipts (receipt_no);
CREATE UNIQUE INDEX uq_cash_receipts_payment ON cash_receipts (payment_id);

-- MEMBERSHIP UPGRADES
ALTER TABLE membership_upgrades
  ADD CONSTRAINT upgrades_plan_direction_chk CHECK (from_plan = 'individual' AND to_plan = 'family'),
  ADD CONSTRAINT upgrades_amount_chk CHECK (amount_paise = 50000), -- diff only; adjust if coupons/business rule differs
  ADD CONSTRAINT upgrades_no_self_approval_chk CHECK (approved_by IS NULL OR approved_by <> created_by),
  ADD CONSTRAINT upgrades_actor_chk CHECK (created_by IS NOT NULL);

-- Only one non-reversed upgrade per membership (or per active period).
CREATE UNIQUE INDEX uq_membership_upgrades_one_active
  ON membership_upgrades (membership_id)
  WHERE reversed_at IS NULL;

-- QR TOKENS
CREATE TABLE IF NOT EXISTS qr_tokens (
  id bigint generated always as identity primary key,
  member_id uuid not null references members(id),
  token_hash bytea not null unique,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
CREATE UNIQUE INDEX uq_qr_one_active_per_member ON qr_tokens (member_id) WHERE active;

-- AUDIT LOGS (append-only)
ALTER TABLE audit_logs
  ADD CONSTRAINT audit_logs_actor_chk CHECK (actor_id IS NOT NULL),
  ADD CONSTRAINT audit_logs_action_chk CHECK (action <> '');

-- Reversals: immutable negative counter-entry linked to original.
ALTER TABLE payments
  ADD CONSTRAINT payments_reversal_ref_chk CHECK (
    (kind IN ('refund','reversal') AND reverses_payment_id IS NOT NULL) OR
    (kind NOT IN ('refund','reversal') AND reverses_payment_id IS NULL)
  );
CREATE UNIQUE INDEX uq_payments_one_reversal_per_original
  ON payments (reverses_payment_id, kind)
  WHERE reverses_payment_id IS NOT NULL AND kind IN ('refund','reversal');
```

### Locking rules (inside `SECURITY DEFINER` RPCs, single transaction)

```sql
-- 1) Online settlement / renewal / upgrade: lock the membership row first.
SELECT id, member_id, plan_code, status, starts_at, ends_at
FROM memberships
WHERE id = $membership_id
FOR UPDATE;

-- 2) Lock the payment/order row by idempotency key.
SELECT id, status, amount_paise, plan_code, member_id
FROM payments
WHERE provider_order_id = $order_id
FOR UPDATE;

-- 3) Apply compare-and-set, never blind update.
UPDATE payments
SET status = 'captured', provider_payment_id = $payment_id, captured_at = now()
WHERE id = $id AND status IN ('created','authorized'); -- check rowcount

-- 4) Cash upgrade RPC (all in one tx):
--    a) SELECT membership FOR UPDATE
--    b) verify status='active', ends_at > now(), plan_code='individual'
--    c) INSERT payment(kind='upgrade', source='cash', amount_paise=50000) with unique idempotency key
--    d) INSERT cash_receipt
--    e) INSERT membership_upgrade
--    f) UPDATE memberships SET plan_code='family', price_paise=99900 WHERE id=... AND plan_code='individual'
--    g) INSERT audit_log
-- If any step affects 0 rows, RAISE EXCEPTION and roll back.

-- 5) Coupon redemption: lock coupon row.
SELECT id, active, remaining_uses, expires_at
FROM coupons
WHERE code = $code
FOR UPDATE;
-- then increment uses atomically with CHECK (remaining_uses >= 0).

-- 6) Never lock in app memory. Never "read then write" across two requests.
-- 7) Use SERIALIZABLE only if needed; READ COMMITTED + FOR UPDATE + unique/CAS is enough here.
```

**Rule of thumb:** every money/entitlement mutation = one DB transaction, one idempotency key, one locked owner row, one compare-and-set write.

## 3) Anti-drift contract tests between SQLite and Supabase adapters

Run the **same test suite** against both adapters behind a single repository interface. No adapter-specific assertions except error mapping.

1. **State-machine contract (table-driven).**
   - Given `(plan, status, ends_at, action, role, amount)` assert same result/error code for: purchase, renewal, cash direct individual, cash direct family, upgrade individual->family, upgrade on expired, upgrade on family, duplicate upgrade, reversal.
   - Explicit cases: expired+upgrade => rejected; active individual+upgrade => `plan=family`, `ends_at` unchanged; active family+upgrade => rejected.

2. **Idempotency contract.**
   - Same webhook event delivered twice => exactly one captured payment, one membership effect, one audit event.
   - Same verify call twice => same outcome, no second extension.
   - Same cash-upgrade idempotency key retried => same receipt/upgrade row, no duplicate ledger rows.

3. **Concurrency contract.** (Supabase: real parallel txns; SQLite: parallel connections/serialized busy timeout.)
   - Two concurrent upgrades on same active individual => exactly one succeeds, one clean conflict error, net +₹500 once.
   - Two concurrent coupon redemptions with `remaining_uses=1` => one success.
   - Two concurrent cash receipt creations with same receipt number/idempotency key => one success.

4. **Ledger invariant contract.**
   - For every membership: `sum(payments.amount_paise for non-voided)` equals expected plan totals minus reversals.
   - Reversal creates negative row; original row unchanged; totals net to zero for voided receipt.
   - No row with `kind=reversal/refund` has positive amount; no positive-kind row has negative amount.
   - Double-entry-like invariant: every cash receipt has exactly one matching payment row and one audit row.

5. **Authorization/IDOR contract.**
   - Partner A token cannot read/redeem partner B resources (by id, by listing, by QR lookup).
   - Receptionist cannot approve own cash receipt/reversal.
   - Member cannot call staff/admin RPCs.
   - Expired/demoted session cannot perform privileged action.

6. **Data-type & boundary contract.**
   - Paise stored/returned as integers (`49900`, not `499.00`, not `"49900"`).
   - Reject float/string/NaN/negative/overflow amounts.
   - Currency must be INR; unknown plan/kind/status rejected.
   - Timestamp boundaries: `ends_at == now()` is expired (pick one rule and assert).

7. **QR/security contract.**
   - Token generation is unguessable (length/entropy check) and only hash stored.
   - Lookup with unknown/revoked token returns same generic “not found/invalid” (no oracle).
   - Rate limit/audit emitted on lookup attempts.

8. **Failure/rollback contract.**
   - Force failure after inserting payment but before membership update => no partial state in either adapter.
   - Simulated provider signature mismatch => no settlement, no activation.
   - SQLite `BUSY`/Supabase serialization conflict maps to same retryable “conflict” error code.

9. **Migration/schema parity contract.**
   - A schema manifest test asserts both adapters expose required columns, unique keys, and CHECK-equivalent validations.
   - Golden SQL fixtures (seed + operations + expected final snapshot) run identically.

10. **Observability/audit contract.**
   - Every money/entitlement mutation emits an audit record with actor, action, entity, before/after, reason, idempotency key.
   - Audit rows are append-only (update/delete denied by policy/adapter).

## 4) Over-engineering to trim (for 1,000 members / 20 partners)

- **Drop dual-backend runtime ambition; keep one source of truth.** For 1k users, run Supabase in dev too (local Supabase/branch DB). Keep SQLite only as a thin test double or fixture store *if* it pays for itself; otherwise it’s a correctness tax. Two SQL engines = two bug surfaces.
- **Don’t build a full CQRS/event-sourcing ledger.** You need append-only `payments` + `audit_logs` + a few status fields, not Kafka-style event streams, projections, or sagas.
- **No microservices / background worker fleet.** Vercel functions + Supabase RPCs + one webhook endpoint are enough. A queue is only needed if a real job exists (receipts PDF/email); even then use a managed cron/queue, not custom infra.
- **No premature caching layer (Redis).** 1k members means Postgres can answer everything directly. Cache only if measured. In-memory caches are actively harmful on serverless.
- **No elaborate RBAC framework.** Six fixed roles can be a static permission map in code + Postgres enums/RLS policies. Skip policy engines, attribute-based rules, or role builders.
- **No generic “workflow engine” for memberships.** Membership lifecycle is a small explicit state machine (pending/active/expired/cancelled; individual->family upgrade). Encode it as RPCs with guards.
- **Don’t over-normalize coupons/analytics now.** If coupons are simple, one table with code, amount/percent, expiry, max uses is enough. Defer segmentation, stacked promos, referral graphs.
- **Skip custom crypto/auth ceremony.** On prod use Supabase Auth. The SQLite/HMAC cookie path should be minimal dev-only auth, not a second full auth product (no homemade refresh-token rotation, no complex session store) unless required.
- **No multi-region/HA theatrics.** Single Supabase project, daily backups, PITR enabled. That’s the right ops level.
- **Trim UI/admin surface.** One admin screen for cash collection + receipt + upgrade + reversal reason is better than many partial flows that bypass invariants.

**Keep the boring essentials:** DB constraints, idempotency keys, row locks, audit log, RLS, rate limits on QR/verify endpoints, typed money in paise, and a tiny contract-test suite. That’s what prevents real losses.