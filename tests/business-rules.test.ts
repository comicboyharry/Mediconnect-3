import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import {
  addFamilyMemberForUser,
  captureVerifiedOnlineIndividualPayment,
  createDirectCashMembership,
  createPendingOnlineIndividualPayment,
  getDb,
  registerMemberUser,
  renewMembershipByCash,
  resetSqliteInstanceForTest,
  upgradeIndividualToFamilyByCash,
} from '../src/lib/store/sqlite-store';
import { computeSimulatedSignature, verifyOrderPaymentSignature } from '../src/lib/razorpay';
import { calculateUpgradeDeltaPaise } from '../src/lib/money';
import { addDaysIso, nowIso } from '../src/lib/dates';
import { hashPassword } from '../src/lib/crypto';
import type { SafeUser } from '../src/lib/types';

function makeTempDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-biz-'));
  const dbPath = path.join(dir, 'test.sqlite');
  const db = resetSqliteInstanceForTest(dbPath);
  const now = nowIso();
  db.prepare(`
    INSERT INTO users (id, email, password_hash, full_name, phone, role, partner_id, is_active, is_dev_account, created_at, updated_at)
    VALUES ('usr_staff', 'staff@test.local', ?, 'Staff Rep', '9800000010', 'employee', NULL, 1, 1, ?, ?)
  `).run(hashPassword('TestPass@1'), now, now);
  const staff: SafeUser = {
    id: 'usr_staff',
    email: 'staff@test.local',
    fullName: 'Staff Rep',
    phone: '9800000010',
    role: 'employee',
    partnerId: null,
    isActive: true,
    isDevAccount: true,
    createdAt: now,
  };
  return { db, staff };
}

describe('MediConnect V2 — Core Business & Payment Rules', () => {
  beforeEach(() => {
    delete process.env.VERCEL_ENV;
    process.env.ALLOW_LOCAL_DEV_BACKEND = 'true';
    process.env.ENABLE_PAYMENT_SIMULATOR = 'true';
  });

  it('DB CHECK blocks family online_checkout_allowed=1 and Razorpay family/upgrade rows', () => {
    const { db, staff } = makeTempDb();
    assert.throws(() => {
      db.prepare("UPDATE membership_plans SET online_checkout_allowed = 1 WHERE code = 'family'").run();
    });

    const ind = createDirectCashMembership({
      staff,
      fullName: 'Check Test',
      email: 'check@test.local',
      phone: '9826000001',
      city: 'Indore',
      planCode: 'individual',
      paymentMode: 'cash_confirmed',
    });

    assert.throws(() => {
      db.prepare(`
        INSERT INTO payments (id, membership_id, member_id, kind, method, status, plan_code, amount_paise, currency, created_at)
        VALUES ('bad_1', ?, ?, 'new_membership', 'razorpay', 'pending', 'family', 99900, 'INR', ?)
      `).run(ind.membership.id, ind.membership.memberId, nowIso());
    });

    assert.throws(() => {
      db.prepare(`
        INSERT INTO payments (id, membership_id, member_id, kind, method, status, plan_code, amount_paise, currency, created_at)
        VALUES ('bad_2', ?, ?, 'upgrade', 'razorpay', 'pending', 'family', 50000, 'INR', ?)
      `).run(ind.membership.id, ind.membership.memberId, nowIso());
    });
  });

  it('Online Individual activates only after valid signature; bad signature rejected', () => {
    makeTempDb();
    const { user } = registerMemberUser({
      fullName: 'Online User',
      email: 'online@test.local',
      password: 'Password123',
      phone: '9826000002',
      city: 'Indore',
    });

    const order = createPendingOnlineIndividualPayment({
      user,
      orderId: 'order_SIM_test01',
      amountPaise: 49900,
      simulated: true,
    });
    assert.equal(order.membership.status, 'pending_payment');
    assert.equal(order.payment.status, 'pending');

    assert.equal(
      verifyOrderPaymentSignature({
        orderId: 'order_SIM_test01',
        paymentId: 'pay_SIM_01',
        signature: 'tampered_bad_sig',
        orderIsSimulated: true,
      }),
      false
    );

    const validSig = computeSimulatedSignature('order_SIM_test01', 'pay_SIM_01');
    assert.equal(
      verifyOrderPaymentSignature({
        orderId: 'order_SIM_test01',
        paymentId: 'pay_SIM_01',
        signature: validSig,
        orderIsSimulated: true,
      }),
      true
    );

    const cap = captureVerifiedOnlineIndividualPayment({
      orderId: 'order_SIM_test01',
      paymentId: 'pay_SIM_01',
      actor: user,
      verifiedVia: 'checkout_verify',
    });
    assert.equal(cap.alreadyCaptured, false);
    assert.equal(cap.membership.status, 'active');
    assert.equal(cap.membership.planCode, 'individual');
    assert.equal(cap.membership.totalCollectedPaise, 49900);
  });

  it('Individual->Family cash upgrade charges ONLY ₹500 delta, preserves end_date and original online payment', () => {
    const { db, staff } = makeTempDb();
    const { user } = registerMemberUser({
      fullName: 'Upgrade User',
      email: 'upgrade@test.local',
      password: 'Password123',
      phone: '9826000003',
      city: 'Indore',
    });

    createPendingOnlineIndividualPayment({
      user,
      orderId: 'order_SIM_upg1',
      amountPaise: 49900,
      simulated: true,
    });
    const cap = captureVerifiedOnlineIndividualPayment({
      orderId: 'order_SIM_upg1',
      paymentId: 'pay_SIM_upg1',
      actor: user,
      verifiedVia: 'checkout_verify',
    });
    const originalEndDate = cap.membership.endDate;
    const originalPaymentId = cap.payment.id;

    // Unconfirmed cash MUST fail and leave membership untouched
    assert.throws(
      () =>
        upgradeIndividualToFamilyByCash({
          staff,
          membershipId: cap.membership.id,
          cashConfirmed: false,
        }),
      /CASH_NOT_CONFIRMED/
    );

    // Wrong amount (e.g. full ₹999 instead of ₹500 delta) MUST be rejected
    assert.throws(
      () =>
        upgradeIndividualToFamilyByCash({
          staff,
          membershipId: cap.membership.id,
          cashConfirmed: true,
          collectedAmountPaise: 99900,
        }),
      /UPGRADE_AMOUNT_MISMATCH/
    );

    const upg = upgradeIndividualToFamilyByCash({
      staff,
      membershipId: cap.membership.id,
      cashConfirmed: true,
      collectedAmountPaise: 50000,
    });

    assert.equal(upg.membership.planCode, 'family');
    assert.equal(upg.membership.endDate, originalEndDate);
    assert.equal(upg.upgrade.incrementalAmountPaise, 50000);
    assert.equal(upg.payment.amountPaise, 50000);
    assert.equal(upg.payment.method, 'cash');
    assert.equal(upg.payment.kind, 'upgrade');
    assert.notEqual(upg.payment.id, originalPaymentId);
    assert.equal(upg.membership.totalCollectedPaise, 99900);

    // Original online payment row MUST be completely untouched
    const origRow = db.prepare('SELECT method, kind, amount_paise, plan_code FROM payments WHERE id = ?').get(originalPaymentId) as Record<string, unknown>;
    assert.equal(origRow.method, 'razorpay');
    assert.equal(origRow.kind, 'new_membership');
    assert.equal(origRow.amount_paise, 49900);
    assert.equal(origRow.plan_code, 'individual');
  });

  it('Enforces family dependent cap=4, blocks Individual dependents, blocks duplicates', () => {
    const { staff } = makeTempDb();
    const { user: indUser } = registerMemberUser({
      fullName: 'Solo Member',
      email: 'solo@test.local',
      password: 'Password123',
      phone: '9826000004',
      city: 'Indore',
    });
    const indMs = createDirectCashMembership({
      staff,
      fullName: 'Solo Member',
      email: 'solo@test.local',
      phone: '9826000004',
      city: 'Indore',
      planCode: 'individual',
      paymentMode: 'cash_confirmed',
    });
    assert.throws(
      () => addFamilyMemberForUser(indUser, { fullName: 'Dep One', relation: 'spouse' }),
      /FAMILY_PLAN_REQUIRED/
    );

    // Upgrade to family
    upgradeIndividualToFamilyByCash({
      staff,
      membershipId: indMs.membership.id,
      cashConfirmed: true,
    });

    addFamilyMemberForUser(indUser, { fullName: 'Dep One', relation: 'spouse' });
    assert.throws(
      () => addFamilyMemberForUser(indUser, { fullName: 'Dep One', relation: 'spouse' }),
      /DUPLICATE_FAMILY_MEMBER/
    );
    addFamilyMemberForUser(indUser, { fullName: 'Dep Two', relation: 'child' });
    addFamilyMemberForUser(indUser, { fullName: 'Dep Three', relation: 'parent' });
    addFamilyMemberForUser(indUser, { fullName: 'Dep Four', relation: 'parent' });

    // 5th dependent MUST be blocked!
    assert.throws(
      () => addFamilyMemberForUser(indUser, { fullName: 'Dep Five', relation: 'sibling' }),
      /FAMILY_LIMIT_REACHED/
    );
  });

  it('Blocks upgrading expired membership and supports cash renewal extending validity', () => {
    const { db, staff } = makeTempDb();
    const ms = createDirectCashMembership({
      staff,
      fullName: 'Expired User',
      email: 'exp@test.local',
      phone: '9826000005',
      city: 'Indore',
      planCode: 'individual',
      paymentMode: 'cash_confirmed',
    });
    db.prepare('UPDATE memberships SET start_date = ?, end_date = ? WHERE id = ?').run(
      addDaysIso(nowIso(), -400),
      addDaysIso(nowIso(), -35),
      ms.membership.id
    );
    assert.throws(
      () => upgradeIndividualToFamilyByCash({ staff, membershipId: ms.membership.id, cashConfirmed: true }),
      /MEMBERSHIP_EXPIRED/
    );

    const renewed = renewMembershipByCash({
      staff,
      membershipId: ms.membership.id,
      paymentMode: 'cash_confirmed',
    });
    assert.equal(renewed.membership.effectiveStatus, 'active');
    assert.ok(new Date(renewed.membership.endDate!).getTime() > Date.now() + 300 * 86400000);
  });

  it('Calculates upgrade delta safely when discounted/couponed', () => {
    assert.equal(
      calculateUpgradeDeltaPaise({
        targetFamilyPricePaise: 99900,
        baseIndividualPricePaise: 49900,
        actualPaidOnIndividualPaise: 39900,
      }),
      60000
    );
    assert.equal(
      calculateUpgradeDeltaPaise({
        targetFamilyPricePaise: 99900,
        baseIndividualPricePaise: 49900,
        actualPaidOnIndividualPaise: 49900,
      }),
      50000
    );
  });
});
