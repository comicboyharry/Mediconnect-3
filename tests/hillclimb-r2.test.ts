import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import {
  createDirectCashMembership,
  createPendingOnlineIndividualPayment,
  getAnalyticsSnapshot,
  registerMemberUser,
  renewMembershipByCash,
  resetSqliteInstanceForTest,
  reverseOrRefundPayment,
  updateMembershipStatusAdmin,
  verifyMembershipCode,
} from '../src/lib/store/sqlite-store';
import { checkRateLimit, resetRateLimitsForTest } from '../src/lib/rate-limit';
import { hashPassword } from '../src/lib/crypto';
import type { SafeUser } from '../src/lib/types';

function makeTempDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-r2-'));
  const db = resetSqliteInstanceForTest(path.join(dir, 'test.sqlite'));
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO users (id, email, password_hash, full_name, phone, role, partner_id, is_active, is_dev_account, created_at, updated_at)
    VALUES ('usr_adm', 'staff.r2@test.local', ?, 'Admin R2', '9800000090', 'admin', NULL, 1, 1, ?, ?)
  `).run(hashPassword('TestPass@1'), now, now);
  const admin: SafeUser = {
    id: 'usr_adm',
    email: 'staff.r2@test.local',
    fullName: 'Admin R2',
    phone: '9800000090',
    role: 'admin',
    partnerId: null,
    isActive: true,
    isDevAccount: true,
    createdAt: now,
  };
  return { db, admin };
}

describe('MediConnect V2 — Hill-Climb Round 2 Security & Parity Regressions', () => {
  it('Blocks cross-user idempotency key replay (IDOR fix)', () => {
    makeTempDb();
    const a = registerMemberUser({
      fullName: 'Alice',
      email: 'alice.r2@test.local',
      password: 'Password123',
      phone: '9826100001',
      city: 'Indore',
    }).user;
    const b = registerMemberUser({
      fullName: 'Bob',
      email: 'bob.r2@test.local',
      password: 'Password123',
      phone: '9826100002',
      city: 'Indore',
    }).user;

    createPendingOnlineIndividualPayment({
      user: a,
      orderId: 'order_SIM_alice_1',
      amountPaise: 49900,
      simulated: true,
      idempotencyKey: 'shared-guessable-key-001',
    });

    assert.throws(
      () =>
        createPendingOnlineIndividualPayment({
          user: b,
          orderId: 'order_SIM_bob_1',
          amountPaise: 49900,
          simulated: true,
          idempotencyKey: 'shared-guessable-key-001',
        }),
      /IDEMPOTENCY_KEY_CONFLICT/
    );
  });

  it('Prevents anonymous verify from spoofing partnerId or privileged channel', () => {
    const { db, admin } = makeTempDb();
    const ms = createDirectCashMembership({
      staff: admin,
      fullName: 'Verify Member',
      email: 'ver.r2@test.local',
      phone: '9826100003',
      city: 'Indore',
      planCode: 'individual',
      paymentMode: 'cash_confirmed',
    });
    const res = verifyMembershipCode({
      code: ms.membership.qrToken,
      actor: null,
      channel: 'partner_portal',
      partnerId: 'fake_partner_123',
      notes: 'spoofed note',
    });
    const row = db.prepare('SELECT partner_id, channel, notes FROM verifications WHERE id = ?').get(res.logId) as {
      partner_id: string | null;
      channel: string;
      notes: string | null;
    };
    assert.equal(row.partner_id, null);
    assert.equal(row.channel, 'public_verify');
    assert.equal(row.notes, null);
  });

  it('Blocks direct cash registration using an existing staff email', () => {
    const { admin } = makeTempDb();
    assert.throws(
      () =>
        createDirectCashMembership({
          staff: admin,
          fullName: 'Staff Spoof',
          email: 'staff.r2@test.local',
          phone: '9826100004',
          city: 'Indore',
          planCode: 'individual',
          paymentMode: 'cash_confirmed',
        }),
      /STAFF_EMAIL_CANNOT_BE_MEMBER/
    );
  });

  it('Blocks renewing suspended or revoked memberships', () => {
    const { admin } = makeTempDb();
    const ms = createDirectCashMembership({
      staff: admin,
      fullName: 'Suspended User',
      email: 'susp.r2@test.local',
      phone: '9826100005',
      city: 'Indore',
      planCode: 'individual',
      paymentMode: 'cash_confirmed',
    });
    updateMembershipStatusAdmin({ staff: admin, membershipId: ms.membership.id, status: 'suspended', reason: 'fraud check' });
    assert.throws(
      () => renewMembershipByCash({ staff: admin, membershipId: ms.membership.id, paymentMode: 'cash_confirmed' }),
      /MEMBERSHIP_SUSPENDED_OR_REVOKED/
    );
  });

  it('Full refund marks original status=refunded while keeping gross=₹999, refunds=₹999, net=₹0', () => {
    const { db, admin } = makeTempDb();
    const ms = createDirectCashMembership({
      staff: admin,
      fullName: 'Full Refund User',
      email: 'fullref.r2@test.local',
      phone: '9826100006',
      city: 'Indore',
      planCode: 'family',
      paymentMode: 'cash_confirmed',
    });
    reverseOrRefundPayment({ staff: admin, paymentId: ms.payment.id, kind: 'refund', reason: 'Full cancellation refund' });

    const orig = db.prepare('SELECT status, amount_paise FROM payments WHERE id = ?').get(ms.payment.id) as { status: string; amount_paise: number };
    assert.equal(orig.status, 'refunded');
    assert.equal(orig.amount_paise, 99900);

    const snap = getAnalyticsSnapshot();
    assert.equal(snap.financial.grossCollectedPaise, 99900);
    assert.equal(snap.financial.refundsAndReversalsPaise, 99900);
    assert.equal(snap.financial.netCollectedPaise, 0);
  });

  it('Enforces SQLite append-only immutability triggers on audit_logs & payments', () => {
    const { db, admin } = makeTempDb();
    const ms = createDirectCashMembership({
      staff: admin,
      fullName: 'Trigger User',
      email: 'trg.r2@test.local',
      phone: '9826100007',
      city: 'Indore',
      planCode: 'individual',
      paymentMode: 'cash_confirmed',
    });
    assert.throws(() => db.prepare('DELETE FROM audit_logs').run(), /AUDIT_LOGS_APPEND_ONLY/);
    assert.throws(() => db.prepare('DELETE FROM payments WHERE id = ?').run(ms.payment.id), /PAYMENTS_IMMUTABLE/);
    assert.throws(() => db.prepare('UPDATE payments SET amount_paise = 100 WHERE id = ?').run(ms.payment.id), /PAYMENTS_IMMUTABLE/);
  });

  it('Rate limiter blocks burst requests cleanly', () => {
    resetRateLimitsForTest();
    assert.equal(checkRateLimit({ key: 'ip:1', maxRequests: 2, windowMs: 10000 }).allowed, true);
    assert.equal(checkRateLimit({ key: 'ip:1', maxRequests: 2, windowMs: 10000 }).allowed, true);
    const blocked = checkRateLimit({ key: 'ip:1', maxRequests: 2, windowMs: 10000 });
    assert.equal(blocked.allowed, false);
    assert.ok(blocked.retryAfterSec >= 1);
  });

  it('Round 3: blocks activating unpaid pending_payment membership via admin status patch (F-06)', () => {
    const { admin } = makeTempDb();
    const pending = createDirectCashMembership({
      staff: admin,
      fullName: 'Unpaid Patch Test',
      email: 'unpaid.r3@test.local',
      phone: '9826100099',
      city: 'Indore',
      planCode: 'family',
      paymentMode: 'pending_cash',
    });
    assert.throws(
      () => updateMembershipStatusAdmin({ staff: admin, membershipId: pending.membership.id, status: 'active' }),
      /CANNOT_ACTIVATE_UNPAID_MEMBERSHIP/
    );
  });
});
