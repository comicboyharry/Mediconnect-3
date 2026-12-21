import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import {
  captureVerifiedOnlineIndividualPayment,
  createDirectCashMembership,
  createPendingOnlineIndividualPayment,
  getAnalyticsSnapshot,
  markOnlinePaymentFailed,
  registerMemberUser,
  resetSqliteInstanceForTest,
  reverseOrRefundPayment,
  upgradeIndividualToFamilyByCash,
} from '../src/lib/store/sqlite-store';
import { csvEscape, buildCsv } from '../src/lib/money';
import { toIstDateKey } from '../src/lib/dates';
import { hashPassword } from '../src/lib/crypto';
import type { SafeUser } from '../src/lib/types';

function makeTempDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-bi-'));
  const db = resetSqliteInstanceForTest(path.join(dir, 'test.sqlite'));
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO users (id, email, password_hash, full_name, phone, role, partner_id, is_active, is_dev_account, created_at, updated_at)
    VALUES ('usr_admin', 'admin@test.local', ?, 'Admin', '9800000020', 'admin', NULL, 1, 1, ?, ?)
  `).run(hashPassword('TestPass@1'), now, now);
  const admin: SafeUser = {
    id: 'usr_admin',
    email: 'admin@test.local',
    fullName: 'Admin',
    phone: '9800000020',
    role: 'admin',
    partnerId: null,
    isActive: true,
    isDevAccount: true,
    createdAt: now,
  };
  return { db, admin };
}

describe('MediConnect V2 — BI Analytics & Ledger Integrity', () => {
  it('₹499 online + ₹500 cash upgrade equals EXACTLY ₹999 (never double-counted ₹1,498)', () => {
    const { admin } = makeTempDb();
    const { user } = registerMemberUser({
      fullName: 'BI Member',
      email: 'bi@test.local',
      password: 'Password123',
      phone: '9826000021',
      city: 'Indore',
    });
    createPendingOnlineIndividualPayment({ user, orderId: 'order_SIM_bi1', amountPaise: 49900, simulated: true });
    const cap = captureVerifiedOnlineIndividualPayment({
      orderId: 'order_SIM_bi1',
      paymentId: 'pay_SIM_bi1',
      actor: user,
      verifiedVia: 'checkout_verify',
    });
    upgradeIndividualToFamilyByCash({ staff: admin, membershipId: cap.membership.id, cashConfirmed: true });

    const snap = getAnalyticsSnapshot();
    assert.equal(snap.financial.onlineCollectedPaise, 49900);
    assert.equal(snap.financial.cashCollectedPaise, 50000);
    assert.equal(snap.financial.upgradeIncrementalRevenuePaise, 50000);
    assert.equal(snap.financial.grossCollectedPaise, 99900);
    assert.equal(snap.financial.netCollectedPaise, 99900);
    assert.equal(snap.financial.doubleCountCheckPassed, true);
  });

  it('Refund counter-entry subtracts from net collections without mutating original; over-refund blocked', () => {
    const { db, admin } = makeTempDb();
    const cash = createDirectCashMembership({
      staff: admin,
      fullName: 'Refund Member',
      email: 'refund@test.local',
      phone: '9826000022',
      city: 'Indore',
      planCode: 'family',
      paymentMode: 'cash_confirmed',
    });
    reverseOrRefundPayment({ staff: admin, paymentId: cash.payment.id, kind: 'refund', amountPaise: 40000, reason: 'Partial goodwill refund' });
    assert.throws(
      () => reverseOrRefundPayment({ staff: admin, paymentId: cash.payment.id, kind: 'refund', amountPaise: 70000, reason: 'Over refund attempt' }),
      /INVALID_REVERSAL_AMOUNT/
    );

    const orig = db.prepare('SELECT amount_paise, status FROM payments WHERE id = ?').get(cash.payment.id) as { amount_paise: number; status: string };
    assert.equal(orig.amount_paise, 99900);
    assert.equal(orig.status, 'captured');

    const snap = getAnalyticsSnapshot();
    assert.equal(snap.financial.grossCollectedPaise, 99900);
    assert.equal(snap.financial.refundsAndReversalsPaise, 40000);
    assert.equal(snap.financial.netCollectedPaise, 59900);
  });

  it('Excludes pending and failed payments from net collected revenue', () => {
    const { admin } = makeTempDb();
    createDirectCashMembership({
      staff: admin,
      fullName: 'Pending User',
      email: 'pend@test.local',
      phone: '9826000023',
      city: 'Indore',
      planCode: 'family',
      paymentMode: 'pending_cash',
    });
    const { user: failUser } = registerMemberUser({
      fullName: 'Fail User',
      email: 'fail@test.local',
      password: 'Password123',
      phone: '9826000024',
      city: 'Indore',
    });
    createPendingOnlineIndividualPayment({ user: failUser, orderId: 'order_SIM_fail1', amountPaise: 49900, simulated: true });
    markOnlinePaymentFailed({ orderId: 'order_SIM_fail1', reason: 'Insufficient funds' });

    const snap = getAnalyticsSnapshot();
    assert.equal(snap.financial.netCollectedPaise, 0);
    assert.equal(snap.financial.pendingAmountPaise, 99900);
    assert.equal(snap.financial.failedAmountPaise, 49900);
    assert.equal(snap.financial.paymentSuccessRatePct, 0);
  });

  it('Buckets UTC timestamps correctly at IST (Asia/Kolkata) midnight boundary', () => {
    // 2026-12-20 19:00:00 UTC = 2026-12-21 00:30:00 IST
    assert.equal(toIstDateKey('2026-12-20T19:00:00.000Z'), '2026-12-21');
    // 2026-12-20 18:29:59 UTC = 2026-12-20 23:59:59 IST
    assert.equal(toIstDateKey('2026-12-20T18:29:59.000Z'), '2026-12-20');
  });

  it('Neutralizes Excel/Sheets CSV formula injection (CWE-1236)', () => {
    assert.equal(csvEscape('=CMD|"/C calc"!A0'), `"'=CMD|""/C calc""!A0"`);
    assert.equal(csvEscape('+SUM(A1:A2)'), "'+SUM(A1:A2)");
    assert.equal(csvEscape('-2+3'), "'-2+3");
    assert.equal(csvEscape('@evil'), "'@evil");
    const csv = buildCsv(['Name', 'Amt'], [['=1+1', 499]]);
    assert.ok(csv.includes("'=1+1"));
  });
});
