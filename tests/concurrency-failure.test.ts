import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import {
  captureVerifiedOnlineIndividualPayment,
  confirmPendingCashPayment,
  createDirectCashMembership,
  createPendingOnlineIndividualPayment,
  getAnalyticsSnapshot,
  registerMemberUser,
  resetSqliteInstanceForTest,
  upgradeIndividualToFamilyByCash,
} from '../src/lib/store/sqlite-store';
import { hashPassword } from '../src/lib/crypto';
import type { SafeUser } from '../src/lib/types';

function makeTempDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-conc-'));
  const db = resetSqliteInstanceForTest(path.join(dir, 'test.sqlite'));
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO users (id, email, password_hash, full_name, phone, role, partner_id, is_active, is_dev_account, created_at, updated_at)
    VALUES ('usr_adm', 'adm@test.local', ?, 'Admin', '9800000040', 'admin', NULL, 1, 1, ?, ?)
  `).run(hashPassword('TestPass@1'), now, now);
  const admin: SafeUser = {
    id: 'usr_adm',
    email: 'adm@test.local',
    fullName: 'Admin',
    phone: '9800000040',
    role: 'admin',
    partnerId: null,
    isActive: true,
    isDevAccount: true,
    createdAt: now,
  };
  return { db, admin };
}

describe('MediConnect V2 — Idempotency, Concurrency & Failure Recovery', () => {
  it('Duplicate captureVerifiedOnlineIndividualPayment calls are strictly idempotent', () => {
    makeTempDb();
    const { user } = registerMemberUser({
      fullName: 'Idem User',
      email: 'idem@test.local',
      password: 'Password123',
      phone: '9826000041',
      city: 'Indore',
    });
    createPendingOnlineIndividualPayment({ user, orderId: 'order_SIM_idem1', amountPaise: 49900, simulated: true });
    const first = captureVerifiedOnlineIndividualPayment({
      orderId: 'order_SIM_idem1',
      paymentId: 'pay_SIM_idem1',
      externalEventId: 'evt_1',
      actor: user,
      verifiedVia: 'checkout_verify',
    });
    const second = captureVerifiedOnlineIndividualPayment({
      orderId: 'order_SIM_idem1',
      paymentId: 'pay_SIM_idem1',
      externalEventId: 'evt_1',
      actor: null,
      verifiedVia: 'webhook',
    });
    assert.equal(first.alreadyCaptured, false);
    assert.equal(second.alreadyCaptured, true);
    assert.equal(second.membership.endDate, first.membership.endDate);
    assert.equal(getAnalyticsSnapshot().financial.netCollectedPaise, 49900);
  });

  it('Duplicate idempotency keys on cash registration and upgrade return existing single records', () => {
    const { admin } = makeTempDb();
    const r1 = createDirectCashMembership({
      staff: admin,
      fullName: 'Cash Idem',
      email: 'cashidem@test.local',
      phone: '9826000042',
      city: 'Indore',
      planCode: 'individual',
      paymentMode: 'cash_confirmed',
      idempotencyKey: 'idem-cash-reg-001',
    });
    const r2 = createDirectCashMembership({
      staff: admin,
      fullName: 'Cash Idem',
      email: 'cashidem@test.local',
      phone: '9826000042',
      city: 'Indore',
      planCode: 'individual',
      paymentMode: 'cash_confirmed',
      idempotencyKey: 'idem-cash-reg-001',
    });
    assert.equal(r1.payment.id, r2.payment.id);
    assert.equal(r1.membership.id, r2.membership.id);

    const u1 = upgradeIndividualToFamilyByCash({
      staff: admin,
      membershipId: r1.membership.id,
      cashConfirmed: true,
      idempotencyKey: 'idem-upg-001',
    });
    const u2 = upgradeIndividualToFamilyByCash({
      staff: admin,
      membershipId: r1.membership.id,
      cashConfirmed: true,
      idempotencyKey: 'idem-upg-001',
    });
    assert.equal(u1.payment.id, u2.payment.id);
    assert.equal(getAnalyticsSnapshot().financial.netCollectedPaise, 99900);
  });

  it('Rejects double-upgrade (without same idempotency key) and double-confirm of pending cash', () => {
    const { admin } = makeTempDb();
    const pending = createDirectCashMembership({
      staff: admin,
      fullName: 'Double Test',
      email: 'double@test.local',
      phone: '9826000043',
      city: 'Indore',
      planCode: 'individual',
      paymentMode: 'pending_cash',
    });
    confirmPendingCashPayment({ staff: admin, paymentId: pending.payment.id });
    assert.throws(
      () => confirmPendingCashPayment({ staff: admin, paymentId: pending.payment.id }),
      /PAYMENT_NOT_PENDING/
    );

    upgradeIndividualToFamilyByCash({ staff: admin, membershipId: pending.membership.id, cashConfirmed: true });
    assert.throws(
      () => upgradeIndividualToFamilyByCash({ staff: admin, membershipId: pending.membership.id, cashConfirmed: true }),
      /ALREADY_FAMILY_OR_NOT_INDIVIDUAL/
    );
  });

  it('Rolls back atomically when cash upgrade fails validation (leaves zero orphan rows)', () => {
    const { db, admin } = makeTempDb();
    const ind = createDirectCashMembership({
      staff: admin,
      fullName: 'Rollback User',
      email: 'rb@test.local',
      phone: '9826000044',
      city: 'Indore',
      planCode: 'individual',
      paymentMode: 'cash_confirmed',
    });
    assert.throws(() =>
      upgradeIndividualToFamilyByCash({
        staff: admin,
        membershipId: ind.membership.id,
        cashConfirmed: true,
        collectedAmountPaise: 12345, // mismatched!
      })
    );
    const upgCnt = Number((db.prepare('SELECT COUNT(*) AS cnt FROM membership_upgrades').get() as { cnt: number }).cnt);
    const rcptCnt = Number((db.prepare('SELECT COUNT(*) AS cnt FROM cash_receipts').get() as { cnt: number }).cnt);
    assert.equal(upgCnt, 0);
    assert.equal(rcptCnt, 1); // only original registration receipt
  });
});
