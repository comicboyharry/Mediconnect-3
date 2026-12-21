# MediConnect V2 — Security, Payment Integrity & Reliability Review

**Reviewer:** Redmi / OpenCode test sub-agent  
**Scope:** `src/lib/*`, `src/app/api/**`, SQLite schema & analytics, `docs/QA_FAILURE_MATRIX.md`  
**Constraint:** read-only review of `src/`; all executable assertions live in isolated SQLite tests under `tests/`. No production database or `.data/mediconnect-dev.sqlite` was touched.  
**Test run:** `npm test` → **40 tests, 39 pass, 0 fail, 0 cancelled, 0 skipped, 1 todo** (todo = **F-01**, an intentionally tracked real defect; Node reports the assertion detail but exits successfully because it is marked `todo`). See `tests/*.test.ts`.

---

## 0. Executive Summary

| Severity | Count | Themes |
| :--- | :---: | :--- |
| **Critical / High** | 8 | Failed-payment false capture, employee self-approval of cash/upgrades, non-revoking refunds, unauthenticated/HMAC-bypassable QR verify, production guard/secrets bypass, admin free activation, multi-order online double capture, bulk RBAC data leak |
| **Medium** | 5 | Analytics plan-filter mismatch & date crash, idempotency not payload-bound + gateway orphan orders, expired-membership unique-index failure/orphan pending, renewal state/plan-switch/idempotency gaps, DB invariant gaps |
| **Low / Hardening** | 4 | Expired dependent removal, reject/staff/session/CSRF/rate-limit/error-leakage issues |

The core accounting invariants that were explicitly requested **do hold** in the tested paths: ₹499 + ₹500 upgrade = ₹99900 exact with `doubleCountCheckPassed === true`, refunds use immutable counter-entries and block over-refund, pending/failed rows are excluded from collections, IST boundary bucketing works, CSV formula injection is neutralised, DB CHECKs block online Family and Razorpay upgrade rows, cash rules (₹499/₹999, ₹500 delta, preserved `end_date`, family cap 4, expiry guards, renewal extension) pass, scrypt/session/QR HMAC tamper checks pass, transactions roll back with zero orphans, and `VERCEL_ENV=production` hard-blocks local SQLite/simulator/dev-seed/gateway fallback.

The serious gaps are in the **seams**: non-Vercel production environments bypass the Vercel guards, cash workflows allow the same employee/receptionist to record and approve, refunds never revoke or call Razorpay, the QR lookup path can be hit without the signature, and several status transitions can grant or extend entitlements without payment.

---

## 1. Findings (line-numbered)

### F-01 — Critical — Failed online payment is reported as `alreadyCaptured: true` without activation; failed order leaves orphaned pending membership
**Location:** `src/lib/store/sqlite-store.ts:953-995` (guard only handles `captured` at 953; `UPDATE ... WHERE id = ? AND status IN ('pending','authorized')` at 981-987; unconditional `alreadyCaptured: true` fallback at 989-995); `src/lib/store/sqlite-store.ts:1041-1067` (`markOnlinePaymentFailed` updates only `payments.status`, never membership); `src/app/api/payments/razorpay/verify/route.ts:59-74` and `src/app/api/payments/razorpay/webhook/route.ts:41-50` return the misleading result.

**Evidence:** `tests/concurrency-failure.test.ts` contains a real failing assertion tracked as `todo` (`A failed online payment must never return alreadyCaptured:true without activation`). After `markOnlinePaymentFailed`, calling `captureVerifiedOnlineIndividualPayment` runs the `UPDATE` with 0 changed rows and returns `{ alreadyCaptured: true, payment: { status: 'failed' }, membership: { effectiveStatus: 'pending_payment' } }`.

**Impact:** Client verify/webhook callers see a success-shaped idempotent response while the customer paid and no card became active; retries are silently swallowed; the pending membership is never expired or cleaned up and can be silently reused later. This is both a financial-reconciliation and customer-entitlement defect.

**Fix:** Make state transitions explicit (`pending`/`authorized` → `captured` only); for `failed`/`rejected`, throw `PAYMENT_STATUS_INVALID:<status>` (HTTP 409/400) rather than returning `alreadyCaptured`. On `payment.failed`, mark/close the pending membership or schedule it for sweep, and surface the failure to operations.

---

### F-02 — Critical — Employee/receptionist can bypass maker-checker and self-approve cash registrations, upgrades, and renewals
**Location:** `src/lib/rbac.ts:96-116` (employee and receptionist have `members.create_cash`, `members.create_pending`, `payments.cash_upgrade`); `src/lib/validation.ts:70-80` (`cashRegisterSchema` accepts `paymentMode: 'cash_confirmed'` from the same caller); `src/app/api/payments/cash/register/route.ts:7-24` (only checks `members.create_cash`); `src/app/api/payments/cash/upgrade/route.ts:7-24` (only checks `payments.cash_upgrade`); `src/lib/store/sqlite-store.ts:1168-1219` (confirmed registration inserts `recorded_by = approved_by = staff.id` at 1211-1214 and activates membership at 1186); `src/lib/store/sqlite-store.ts:1386-1405` (upgrade inserts `recorded_by` and `approved_by` both `params.staff.id` at 1400-1401); `src/lib/store/sqlite-store.ts:1700-1718` (renewal does the same at 1713-1714); `src/lib/store/sqlite-store.ts:1534-1542` (`confirmPendingCashPayment` sets `approved_by` with no check that approver differs from `recorded_by`).

**Impact:** A receptionist/employee can walk in a customer, choose `cash_confirmed` (or `payments.cash_upgrade` with `cashConfirmed: true`), issue an active card and a cash receipt with zero independent approval. An admin can also create a pending payment and confirm their own entry. This directly violates the role matrix (`docs/QA_FAILURE_MATRIX.md`, Section 1.2) requiring cash final approval to be admin/super_admin-only and the separation-of-duties intent in the architecture critique (`docs/reviews/envb-opencode-arch-critique.md`, item 7). Cash fraud, inflated collections, and audit-trail deniability follow.

**Fix:** For `employee`/`receptionist`, force `pending_cash` (reject `cash_confirmed` at route/store level); require `recorded_by != approved_by` in `confirmPendingCashPayment` and in DB trigger/CHECK; do not let `payments.cash_upgrade` self-approve either; enforce route permissions from the same matrix; add regression tests that employee cannot create a confirmed receipt or self-approve.

---

### F-03 — Critical — Refunds/reversals do not revoke or downgrade entitlement, never call Razorpay, and have no idempotency
**Location:** `src/lib/store/sqlite-store.ts:1614-1679` (only inserts a negative ledger row at 1640-1660 and decrements `memberships.total_collected_paise` at 1662-1666; no membership/plan mutation, no Razorpay API call, no request idempotency key); `src/lib/store/sqlite-store.ts:1354-1357` / `1534-1553` / `1725-1734` (membership stays active/renewed after refund); `src/lib/store/sqlite-store.ts:1629-1636` (over-refund guard); `src/lib/store/sqlite-schema.ts:147-176` (no CHECK requiring `reference_payment_id` or linking reversal to original status); `src/app/api/payments/cash/reverse/route.ts:6-24` (permission exists, but no gateway or workflow hook).

**Evidence:** `tests/analytics-integrity.test.ts` confirms the ledger counter-entry is negative, original is untouched, and over-refund is rejected. The review found that after a **full** refund/reversal of the only payment, `memberships.status` remains `active` and `effectiveStatus` remains `active`; a fully refunded upgrade also leaves `plan_code = 'family'`. Retrying the same refund after a timeout creates another counter-entry up to the remaining balance because there is no idempotency key.

**Impact:** A refunded customer keeps a free active pass (or Family entitlement after refunding the ₹500 upgrade); financial ledger shows negative revenue while access remains granted. Online refunds are recorded only as local rows and never reach Razorpay, guaranteeing bank-vs-book divergence. Duplicate submit/retry can double-refund until remaining reaches zero. This fails `docs/QA_FAILURE_MATRIX.md` FT-08 (“revokes/downgrades associated card/upgrade if unpaid”) and creates real financial loss.

**Fix:** Require an idempotency key unique on the ledger; for online payments call Razorpay Refund API and reconcile via `refund.processed` webhook; for cash require documented physical refund process; on full net refund of a membership, revoke/expire it; on refund of an upgrade payment, downgrade Family→Individual or align entitlement with net paid; add DB CHECK that `kind IN ('refund','reversal')` requires a non-null `reference_payment_id`; expose refund/reversal only to admin/super_admin with mandatory reason (already permissioned) and independent second approver if required.

---

### F-04 — Critical — QR verification misses RBAC/rate limit; raw card numbers bypass HMAC; client can spoof channel/partner
**Location:**  
- `src/app/api/verify/route.ts:6-26` calls `getCurrentUser()` only and never calls `requireAuth()` or `requirePermission('verify.qr')`; no rate limiting.  
- `src/lib/validation.ts:114-120` accepts all `channel` values and arbitrary `partnerId` from the request body.  
- `src/lib/store/sqlite-store.ts:1805-1815`: if input has no `.`, `parsed = { cardNumber: raw, signatureValid: false }`; lookup succeeds; rejection only happens when `isToken && !signatureValid` (line 1814), so **an unsigned raw card number returns `result: 'valid'`**.  
- `src/lib/store/sqlite-store.ts:1834-1851`: `effectivePartnerId` trusts `params.partnerId` for any non-partner caller; `channel` is logged verbatim; attacker can poison audit/analytics and influence partner-specific discount output (`1858-1869`).  
- `src/lib/store/sqlite-store.ts:1871-1895`: public response returns exact `cardNumber`, `planCode`, `validUntil`, `memberCount`, discounts; masking only covers names/family list. `isPrivileged` at 1872 treats every non-member authenticated actor (including partner) as privileged and returns full name + dependent details; optionally confirm partner policy.  
- `src/lib/crypto.ts:149-153`: card numbers are `MC-YY-XXXX-XXXX` from two 4-digit random blocks (~26 bits); combined with unauthenticated/no-rate-limited lookup this is enumerable.  
- `src/lib/crypto.ts:93-117`: QR HMAC is truncated to 16 hex chars (64-bit) and `verifyQrTokenFormat` uses `cleaned.split('.')` / destructuring, accepting extra dot segments (`CARD.SIG.GARBAGE`) instead of requiring exactly two segments.

**Impact:** Unauthenticated callers and `member` accounts can invoke verification despite the role matrix (`member` → 403, unauthenticated → 401); they can enumerate cards without presenting the HMAC signature; staff channels/partner attribution are spoofable; verification analytics and per-partner scans are forgeable; full card numbers are returned. HMAC tamper detection only holds when the attacker chooses to send a dot-bearing token; the raw-number path bypasses it entirely.

**Evidence:** `tests/rbac-security.test.ts` proves forged `.sig` tokens produce `invalid_signature` and public masking hides names; it also demonstrates `verifyQrTokenFormat` accepts normal tokens. The uncovered bypass is the no-dot path and the missing route permission check.

**Fix:** Require `verify.qr` permission for staff/partner; if a public QR endpoint is required, keep it separate, rate-limited, and accept only canonical signed tokens (reject any `.` count ≠ 2); do not perform raw card-number lookup for public callers; derive `partnerId` and `channel` from the session for authenticated callers and reject client-supplied identity fields; increase QR MAC to ≥128 bits; return only `valid`/status plus minimal initials for public; cap/rate-limit verification attempts per IP/card; log only sanitized input.

---

### F-05 — Critical/High — Production guards only cover Vercel; non-Vercel production uses public fallback secrets and permits SQLite/simulator
**Location:** `src/lib/env.ts:8-18` (`isVercelProduction` checks only `VERCEL_ENV === 'production'`; `isStrictProduction` is defined but unused anywhere in `src/`), `src/lib/env.ts:37-44` (`DATA_BACKEND=local` blocked only when `isVercelProduction()`), `src/lib/env.ts:66-70` (simulator returns true when `ENABLE_PAYMENT_SIMULATOR === 'true' || !isRazorpayConfigured()`, so missing keys auto-enable it even if explicitly false/unset), `src/lib/env.ts:73-76` (dev seed allowed when `NODE_ENV=production` and `ALLOW_DEV_SEED=true` outside Vercel), `src/lib/crypto.ts:12-28` (hardcoded dev session/QR secrets only rejected when `isVercelProduction()`), `src/lib/razorpay.ts:81-84` (simulated signature fallback `SESSION_SECRET || 'mediconnect-v2-sim-dev-secret'`), `src/lib/store/sqlite-store.ts:63-66` (SQLite refusal only for Vercel production), `src/lib/env.ts:102` (`isProduction` only Vercel).

**Impact:** A Docker/VPS production deployment with `NODE_ENV=production` but not `VERCEL_ENV=production`:
- runs SQLite (containers/ephemeral storage, concurrency/locking issues) and allows `ALLOW_LOCAL_DEV_BACKEND=true` / auto local fallback;
- uses the repository-published constants for session HMAC and QR HMAC, allowing forged sessions and QR tokens;
- can auto-enable the payment simulator whenever Razorpay keys are absent, even if the simulator flag is not set or set false;
- can enable dev seeding with `ALLOW_DEV_SEED=true` despite `NODE_ENV=production`.

**Evidence:** `tests/rbac-security.test.ts` verifies the Vercel path thoroughly (`VERCEL_ENV=production` blocks local/SQLite/simulator/dev-seed/fallback and requires secrets). It does not cover non-Vercel `NODE_ENV=production`, which is the bypass.

**Fix:** Use `isStrictProduction()` consistently (or hard-require `NODE_ENV=production` to imply strict production); refuse simulator in any production mode unless an explicit local-development flag + test environment is present; never auto-enable simulator merely because keys are absent (require `ENABLE_PAYMENT_SIMULATOR === 'true'` **and** non-production); make crypto secret helpers fail closed for production or use a single generated runtime secret only in dev; enforce a minimum secret length/entropy; add tests for `NODE_ENV=production` without `VERCEL_ENV`.

---

### F-06 — Critical — Admin status endpoint can activate an unpaid pending membership with null dates (free lifetime pass)
**Location:** `src/app/api/admin/members/[id]/route.ts:6-31` (`status` enum includes `'active'`, callable with `members.suspend`), `src/lib/store/sqlite-store.ts:1921-1942` (`UPDATE memberships SET status = ?` with no state-machine validation, no payment check, no date initialization), `src/lib/store/sqlite-store.ts:348-349` / `src/lib/dates.ts:65-68` (`isExpired(null)` returns false, so `active` with null `end_date` reports `effectiveStatus: 'active'` indefinitely), `src/lib/store/sqlite-store.ts:1925` (`reason` optional and only in audit text).

**Impact:** An admin can flip any `pending_payment` (or `suspended`/`revoked`/`expired`) membership to `active` without a captured payment, issuing a permanent free card; alternatively can reinstate suspended/revoked cards with no dual control or required reason. Breaks payment enforcement and audit defensibility.

**Fix:** Implement an explicit transition table: `pending_payment` cannot become `active` without a captured payment and valid `start_date`/`end_date`; `active` requires a non-null `end_date` or defined lifetime policy; require a reason for suspension/revocation/reinstatement; separate “reinstate” from “activate”; add admin-action tests including audit metadata and rejection of unpaid activation.

---

### F-07 — High — Multiple pending online orders can each be captured, double-charging and resetting/extending membership validity
**Location:** `src/lib/store/sqlite-store.ts:843-921` (`createPendingOnlineIndividualPayment` checks active membership only at 853-858; reuses one `pending_payment` membership at 872-876 but creates a new `payments` row every time an idempotency key is absent/changed; no one-pending-order constraint), `src/lib/store/sqlite-store.ts:931-1005` (`captureVerifiedOnlineIndividualPayment` validates only `payRow.plan_code`/`kind` and `payments.status`, never checks that the membership is already active or that the order belongs to a fresh intent; `UPDATE memberships` at 997-1005 resets `start_date`/`end_date` to `now + validityDays` and adds `amount_paise` again).

**Impact:** A member can create multiple pending orders for the same Individual membership (e.g., repeated create-order calls without idempotency key, or multiple tabs/retries), pay two of them, and have both captured by verify/webhook. The second capture adds another ₹499 collection, resets the 365-day window from the second capture time, and writes another capture event. This creates duplicate revenue and unintended membership extension. Webhook capture does not verify the payment amount against the order/plan either (amount comes from stored row; still multiple orders are the issue).

**Fix:** Enforce a unique partial index on one pending online payment per membership (or reuse the open order deterministically); reject capture if the target membership is already active due to a different payment; bind each capture to the expected order amount/currency/plan and a single membership period; test two distinct pending orders and assert the second capture is rejected/idempotent, never reactivating or double-counting.

---

### F-08 — High — `/api/admin/overview` leaks full member/QR data to roles without `members.view_all`
**Location:** `src/app/api/admin/overview/route.ts:19-60` requires only `admin.access` (line 20); returns `members: listMembersAdmin({ search, limit: 250 })` at line 31 unconditionally; `buildMembershipSummary` (`src/lib/store/sqlite-store.ts:369-396`) includes `qrToken`, member email/phone/city, `createdBy`, family count and family dependents; includes all partners/services including inactive at lines 38-39; employees/receptionists have `admin.access` but only `members.view_lookup` and no `members.view_all` (`src/lib/rbac.ts:96-116`).

**Impact:** Any employee or receptionist session can dump up to 250 member profiles with emails, phones, cities, family members, and the actual `qrToken` values. That is a bulk PII and credential-material disclosure far beyond lookup scope; combined with F-04 the tokens/numbers enable verification abuse. QA matrix specifies receptionist should be scoped; `members.view_all` is not honored in this response.

**Fix:** Only return full member list when `hasPermission(user.role, 'members.view_all')`; for lookup-only roles require a search term and return a narrow projection (no `qrToken`, no family list, masked contact); gate inactive partner/service data by corresponding permissions; add a route-level RBAC test for employee/receptionist/partner/member.

---

### F-09 — Medium — Analytics plan filter misreports upgraded Family revenue (₹500 vs ₹999) and invalid date query crashes
**Location:** `src/lib/store/sqlite-analytics.ts:73-80` filters memberships by `plan_code`; `169-174` filters payments by `p.plan_code === planFilter`, which excludes the original Individual ₹499 payment (`plan_code='individual'`) when filtering `family` while keeping the ₹500 upgrade row (`plan_code='family'`); `321-341` upgrade counts query is not scoped by city/plan filters; `588-604` `totalRegisteredMembers` is derived from filtered membership rows; verifications/partners query at `356-444` ignores city/plan; `25-36` date validation is regex-only (`/^\d{4}-\d{2}-\d{2}$/`) so `from=2026-99-99` passes and `istDayStartUtcIso` (`src/lib/dates.ts:28-38`) calls `toISOString()` on an invalid Date, throwing and returning HTTP 500 via `src/app/api/admin/analytics/route.ts:18-21`.

**Evidence:** `tests/analytics-integrity.test.ts` confirms the unfiltered ₹499 + ₹500 = ₹99900, `doubleCountCheckPassed === true`, refund subtraction, pending/failed exclusion, IST `2026-12-20T19:00:00Z → 2026-12-21`, and CSV neutralisation. The filtered/upgrade-regression tests reveal the inconsistent plan-filter semantics and invalid-date crash path.

**Impact:** A Family-plan report shows ₹500 for an upgraded member instead of ₹999, and total registered/active counts change based on plan filter; city/plan filters are inconsistently applied to upgrades and verifications; malformed admin query parameters produce unhandled 500s (log noise/availability annoyance). Undermines financial reporting trust.

**Fix:** Compute revenue attribution by membership/payment lineage rather than filtering each row by its own `plan_code` (e.g., include all captured rows for membership IDs in scope or define documented attribution rules); apply filters consistently across upgrade/verification/partner queries; validate real calendar dates (round-trip parse or reject month/day ranges) before bucketing; add filtered-revenue and invalid-date tests.

---

### F-10 — Medium — Idempotency keys are not payload- or actor-scoped; create-order creates orphan gateway orders and mismatched response
**Location:** `src/app/api/payments/razorpay/create-order/route.ts:66-82` calls Razorpay's external `createRazorpayOrder` **before** `createPendingOnlineIndividualPayment` checks idempotency (store `843-921`, check at `860-867`); response pairs the new external `orderId` with the pre-existing `created.payment.id`/`membershipId`; error path `100-115` returns raw `err.message`; `src/lib/store/sqlite-store.ts:1088-1117` cash register returns an existing payment for any caller/payload sharing the key without verifying kind/amount/plan/member; `src/lib/store/sqlite-store.ts:1295-1339` upgrade looks up an existing key with no `kind`, `membershipId`, or payload check and then dereferences `upg.id` at line 1310 (TypeError if the key belongs to a non-upgrade row); `src/lib/store/sqlite-store.ts:860-867` checks idempotency after the active-membership guard (853-858); schema only stores a bare `idempotency_key UNIQUE` text column (`sqlite-schema.ts:157`), no request hash.

**Impact:** A retry with the same key can create extra Razorpay orders (orphaned external orders) and return an `orderId` that does not match the stored payment/membership; a key reuse with a changed payload silently returns the original success rather than 409, violating FT-15 (“mismatched payload returns 409/422”); a staff member or user can probe/guess another transfer's key and receive its membership/payment/receipt payload; non-upgrade key reuse triggers a 500 TypeError; raw DB errors leak to clients.

**Fix:** Persist an `idempotency_keys` record with `(scope, key)` unique, `request_hash`, status and response; reserve/check it **before** calling Razorpay; return 409 on hash mismatch; scope to authenticated user/route and bind returned order/payment IDs; validate existing row kind/membership before reconstructing upgrade response; normalize error handling so only safe codes are returned.

---

### F-11 — Medium — Expired memberships remain `status='active'` and collide with the partial unique index; failed/pending online intents are never swept
**Location:** `src/lib/store/sqlite-schema.ts:130-132` (`idx_one_active_membership_per_member ON memberships(member_id) WHERE status = 'active'`, no `end_date` predicate); `src/lib/store/sqlite-store.ts:1160-1166` allows a new cash registration when the existing active row is expired (`isExpired`), then the insert of a new active membership at `1175-1194` hits the unique index → SQLite constraint `500`; `src/lib/store/sqlite-store.ts:649-662` gives effective expiry but never persists status transition; `src/lib/store/sqlite-store.ts:1041-1067` failed online leaves `pending_payment` membership; no scheduler/cron/sweep exists under `src/`.

**Impact:** A legitimate expired member cannot be registered again via cash (unhandled constraint error) or cleanly re-enter online flow while the expired `active` row exists; expired rows remain counted as `active` in raw DB queries unless every consumer applies `isExpired`; abandoned/failed online memberships accumulate forever, inflating pending counts and causing ID collisions/reuse. This fails QA FT-01/FT-04/FT-06 expectations of expiry sweep and clean re-registration.

**Fix:** Add a scheduled job or lazy transition that marks expired memberships `expired`; alter the partial unique index to active-and-unexpired semantics (or use explicit period rows and expire on renewal); on failed/abandoned online orders expire the pending membership/order; verify re-registration after expiry with a test; use conflict-safe error mapping to 409 rather than raw 500.

---

### F-12 — Medium — Renewals lack idempotency, allow plan switches outside upgrade accounting, and can reactivate suspended/revoked cards
**Location:** `src/lib/store/sqlite-store.ts:1681-1775` (`renewMembershipByCash` has no idempotency key; accepts `planCode` at 1693-1694; inserts a new payment every call at `1700-1718`; updates `status='active'`, `plan_code=target`, retains old `start_date` and computes `newEnd` from existing `end_date` at `1725-1734`; no guard for `suspended`/`revoked`/`pending_payment`); `src/app/api/admin/members/[id]/renew/route.ts:10-29` permits any `members.renew` holder (employee has it) and passes through raw errors; `src/lib/validation.ts:108-112` accepts both plans; `confirmPendingCashPayment` (`sqlite-store.ts:1529-1553`) similarly applies a pending renewal with no idempotency/approval separation.

**Impact:** Double-click/network retry extends validity twice and records two ₹999/₹499 payments with two receipts; an individual member can be switched to Family for the full ₹999 renewal price without any `membership_upgrades` row, breaking the ₹500-delta invariant and upgrade ledger/double-count checks; a suspended/revoked membership can be reactivated by any renew call without separate reinstatement approval; start date remains old for family switch, producing inconsistent periods.

**Fix:** Add idempotency key + payload hash to renewals; block plan switching via renewal (route it through explicit upgrade workflow with delta calculation); define allowed states/reinstatement rules; require admin approval for reactivating suspended/revoked; validate resulting dates for both confirmed and pending renewals; add tests for duplicate renewal, plan-switch rejection, and suspended/revoked renewal.

---

### F-13 — Medium — Database schema lacks business invariants that tests currently rely on application code for
**Location:** `src/lib/store/sqlite-schema.ts:68-81` (`users.email` case-sensitive UNIQUE; no phone uniqueness), `96-111` (`members.email`/phone no normalized uniqueness), `134-145` (`family_members` no cap/duplicate/cross-plan triggers), `147-176` (`payments`: CHECKs only block razorpay new-family (170), razorpay upgrade (171), and sign of amount (172-175); a Razorpay Family `renewal` row is allowed; no CHECK binding amount to plan/entitlement, no allowed-status-transition trigger, no requirement that refund/reversal reference a captured positive payment, no uniqueness preventing two upgrades per membership); `20-34` plans have no constraint that individual price ≤ family price; `src/lib/store/sqlite-store.ts:1119-1123` `createDirectCashMembership` ignores `plan.cashAllowed`/`plan.isActive`; `src/lib/store/sqlite-store.ts:2260-2293` pricing update accepts cross-plan inversion with no validation; `src/lib/store/sqlite-store.ts:693-707` family cap/duplicate checks are app-only and duplicate only matches lower(name)+relation, not phone/DOB (QA FT-07); `src/lib/store/sqlite-store.ts:499-551` registration checks email only, never phone uniqueness (QA FT-15).

**Impact:** Any direct SQL, migration/import, or future backend/race can insert invalid states the tests assume impossible: online family renewal, negative/overpaid member amounts, two upgrades on one membership, refund without reference, duplicate accounts by phone/casing, fifth family member, or inverted pricing causing `NO_UPGRADE_DELTA_PAYABLE`; cash can be accepted for disabled plans. Production reliability currently depends on app-level checks that can be bypassed by alternative entry points.

**Fix:** Add normalized unique indexes (`lower(email)`, normalized phone) and CHECK/triggers for payment kind/method/plan/amount constraints, allowed status transitions, refund reference requirement, one upgrade per membership/period, family cap/duplicate enforcement, and plan price ordering (`individual < family`); validate `cashAllowed`/`isActive` in `createDirectCashMembership` and pricing updates; add DB-level constraint tests.

---

### F-14 — Low/Medium — Expired/suspended dependent removal not blocked; reject/status/session/admin hardening gaps
**Location & evidence:**  
- `src/lib/store/sqlite-store.ts:750-779` (`removeFamilyMemberForUser`) never checks membership status/expiry; `src/app/api/member/family/[id]/route.ts:6-23` only calls `requireAuth`. QA FT-06(C) expects expired dependent mutation rejected. A member can remove dependents from expired/suspended/revoked cards (the cap/audit/entitlement state still changes).  
- `src/lib/store/sqlite-store.ts:1594-1609` (`rejectPendingCashPayment`) checks only status `pending`, not `method='cash'`; leaves membership in `pending_payment`; stores rejection reason only as free text in `notes` instead of structured audit metadata.  
- `src/app/api/admin/staff/[id]/route.ts:6-10` permits setting role to `member`; `src/lib/store/sqlite-store.ts:2160-2187` blocks only self-deactivation (`CANNOT_DEACTIVATE_SELF`), allowing self-demotion and deactivation/demotion of the last super_admin (no invariant preserving an active super_admin). `rbac.ts` also gives `admin` fewer permissions than the QA matrix’s admin column for partner delete/system settings; decide whether intentional least privilege or mismatch.  
- `src/app/api/auth/login/route.ts:7-37` has no rate-limit/lockout; `src/lib/store/sqlite-store.ts:488-497` creates a timing distinction between unknown email and wrong password (unknown skips scrypt); `src/lib/auth.ts:73-92` uses `SameSite=Lax` HttpOnly cookie with `Secure` only when `isVercelProduction()` (line 78), no CSRF token/origin check on mutations; `src/app/api/auth/logout/route.ts:4-8` only clears the cookie; `src/lib/crypto.ts:59-90` stateless 7-day token has no session version/revocation, so a stolen token remains usable after logout (role/isActive are re-read from DB at `src/lib/auth.ts:68`, which mitigates stale role but not stolen-token revocation).  
- `src/app/api/health/route.ts:1-32` and `src/app/api/public/catalog/route.ts:15-25` expose integration status flags (simulator active, backend state, config booleans) unauthenticated (minor info disclosure). Error paths such as `src/app/api/payments/razorpay/create-order/route.ts:100-115`, `src/app/api/admin/members/[id]/renew/route.ts:27-29`, and `src/app/api/admin/staff/[id]/route.ts:29-30` pass internal error messages/codes directly to clients.

**Impact:** Low-to-moderate: state mutations on expired cards contradict QA contract; auth endpoints are brute-forceable/DoSable via synchronous scrypt and lack cookie revocation/CSRF hardening; last-super-admin loss can lock out administration; internal error strings leak implementation details.

**Fix:** Add membership active/unexpired guard to dependent removal; require method cash and close/annotate membership on reject; block last-super-admin removal/demotion and self-demotion, validate role transitions; add login/register rate limiting and constant-ish auth path, CSRF tokens/origin checks for state-changing requests, session version/jti revocation on logout/password/role change, Secure cookies in all production modes; reduce public integration status fields; map internal errors to stable public codes.

---

## 2. Test Coverage Evidence (`npm test`)

Command: `npm test` (`node --import tsx --test tests/*.test.ts`) on **Node v24.23.0**, isolated temp SQLite via `resetSqliteInstanceForTest(tmpPath)`. No `.data/mediconnect-dev.sqlite` access.

- **`tests/business-rules.test.ts`** — DB CHECK blocks online Family and Razorpay Family/upgrade; verified online Individual activation; bad signature rejection leaves pending; direct cash ₹499/₹999; wrong amount rejection; ₹500 upgrade delta preserves `end_date` and original online payment; `cashConfirmed=false` rejection; wrong upgrade amount; family cap 4 + Individual blocked + duplicate blocked; expired blocked; cash renewal extends exactly 365 days. **All pass.**
- **`tests/analytics-integrity.test.ts`** — ₹499 + ₹500 = ₹99900 exact, never ₹1498, `doubleCountCheckPassed === true`; immutable refund counter-entry + over-refund block; pending/failed excluded; IST `2026-12-20T19:00:00Z` buckets to `2026-12-21`; CSV formula neutralization; money helpers. **All pass.**
- **`tests/rbac-security.test.ts`** — exhaustive 6 roles × 30 permissions; unknown/undefined denied; member/partner denied cash/payment/reversal; QR HMAC token valid/forged/tampered `invalid_signature`; public verify masks PII and hides family while privileged sees full; scrypt random-salt hash/verify; session expiry/tamper/wrong-secret; `VERCEL_ENV=production` hard-block suite; `DATA_BACKEND=supabase` fail-fast; dev simulator behavior. **All pass.**
- **`tests/concurrency-failure.test.ts`** — duplicate idempotency cash register/upgrade; duplicate capture `alreadyCaptured:true` without double revenue/date reset; double-confirm rejected; double-upgrade `ALREADY_FAMILY_OR_NOT_INDIVIDUAL`; partial-failure rollback zero orphans (register and upgrade); invalid status transitions; refund/reversal guard. **All pass; one `todo` assertion for F-01.**

---

## 3. Priority Fix Order

1. **F-01 / F-07** — stop false captures and multi-order double capture; make payment state transitions strict.
2. **F-02 / F-06 / F-12** — close free-activation and self-approval paths (maker-checker, status state machine, renewal guards).
3. **F-03** — refunds must revoke/downgrade and integrate Razorpay + idempotency.
4. **F-04 / F-08** — enforce `verify.qr`/`members.view_all`/bulk-data RBAC; stop raw-number HMAC bypass and spoofed channel/partner.
5. **F-05** — apply production guards to all production deployments and remove secret/simulator fallbacks.
6. **F-09 / F-10 / F-11 / F-13** — analytics filter/date correctness, idempotency hashing, expiry sweep/unique index, DB constraints.
7. **F-14** — hardening items before launch.
