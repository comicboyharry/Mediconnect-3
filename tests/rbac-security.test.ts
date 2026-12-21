import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { hasPermission } from '../src/lib/rbac';
import {
  generateQrToken,
  hashPassword,
  signSessionToken,
  verifyPassword,
  verifyQrTokenFormat,
  verifySessionToken,
} from '../src/lib/crypto';
import { getDataBackend, isDevSeedAllowed, isPaymentSimulatorAllowed } from '../src/lib/env';
import {
  createDirectCashMembership,
  resetSqliteInstanceForTest,
  verifyMembershipCode,
} from '../src/lib/store/sqlite-store';
import type { SafeUser } from '../src/lib/types';

describe('MediConnect V2 — RBAC, Cryptography & Security Guards', () => {
  it('Enforces strict 6-role RBAC permission matrix', () => {
    assert.equal(hasPermission('super_admin', 'settings.manage'), true);
    assert.equal(hasPermission('super_admin', 'staff.manage'), true);
    assert.equal(hasPermission('admin', 'payments.cash_confirm'), true);
    assert.equal(hasPermission('admin', 'staff.manage'), false);
    assert.equal(hasPermission('admin', 'settings.manage'), false);
    assert.equal(hasPermission('employee', 'members.create_cash'), true);
    assert.equal(hasPermission('employee', 'payments.cash_upgrade'), true);
    assert.equal(hasPermission('employee', 'payments.reverse_refund'), false);
    assert.equal(hasPermission('employee', 'analytics.export'), false);
    assert.equal(hasPermission('receptionist', 'verify.qr'), true);
    assert.equal(hasPermission('receptionist', 'partners.create_edit'), false);
    assert.equal(hasPermission('partner', 'partner.portal'), true);
    assert.equal(hasPermission('partner', 'admin.access'), false);
    assert.equal(hasPermission('partner', 'payments.cash_upgrade'), false);
    assert.equal(hasPermission('member', 'member.portal'), true);
    assert.equal(hasPermission('member', 'admin.access'), false);
    assert.equal(hasPermission('member', 'verify.qr'), false);
  });

  it('Hashes passwords with per-user scrypt salt and signs/verifies session tokens safely', () => {
    const h1 = hashPassword('MediTest@26');
    const h2 = hashPassword('MediTest@26');
    assert.notEqual(h1, h2);
    assert.equal(verifyPassword('MediTest@26', h1), true);
    assert.equal(verifyPassword('WrongPass', h1), false);

    const tok = signSessionToken('usr_123', 60);
    assert.equal(verifySessionToken(tok)?.uid, 'usr_123');
    assert.equal(verifySessionToken(tok + 'x'), null);
    const expired = signSessionToken('usr_123', -10);
    assert.equal(verifySessionToken(expired), null);
  });

  it('Rejects forged QR HMAC signatures and masks PII for public verification', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-sec-'));
    const db = resetSqliteInstanceForTest(path.join(dir, 'test.sqlite'));
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO users (id, email, password_hash, full_name, phone, role, partner_id, is_active, is_dev_account, created_at, updated_at)
      VALUES ('usr_s', 's@test.local', ?, 'Desk', '9800000030', 'receptionist', NULL, 1, 1, ?, ?)
    `).run(hashPassword('TestPass@1'), now, now);
    const staff: SafeUser = {
      id: 'usr_s',
      email: 's@test.local',
      fullName: 'Desk',
      phone: '9800000030',
      role: 'receptionist',
      partnerId: null,
      isActive: true,
      isDevAccount: true,
      createdAt: now,
    };

    const created = createDirectCashMembership({
      staff,
      fullName: 'Ananya Sharma',
      email: 'ananya.sec@test.local',
      phone: '9826000031',
      city: 'Indore',
      planCode: 'family',
      paymentMode: 'cash_confirmed',
    });

    const token = generateQrToken(created.membership.cardNumber);
    assert.equal(verifyQrTokenFormat(token).signatureValid, true);
    assert.equal(verifyQrTokenFormat(`${created.membership.cardNumber}.DEADBEAF12345678`).signatureValid, false);

    // Forged signature MUST return invalid_signature and null card
    const badRes = verifyMembershipCode({
      code: `${created.membership.cardNumber}.0000000000000000`,
      actor: null,
      channel: 'public_verify',
    });
    assert.equal(badRes.result, 'invalid_signature');
    assert.equal(badRes.card, null);

    // Public valid scan masks full name and hides family roster
    const pubRes = verifyMembershipCode({
      code: created.membership.qrToken,
      actor: null,
      channel: 'public_verify',
    });
    assert.equal(pubRes.result, 'valid');
    assert.equal(pubRes.card?.holderName, 'Ananya S.');
    assert.equal(pubRes.card?.familyMembers, undefined);

    // Privileged staff scan receives full name
    const staffRes = verifyMembershipCode({
      code: created.membership.qrToken,
      actor: staff,
      channel: 'reception_desk',
    });
    assert.equal(staffRes.card?.holderName, 'Ananya Sharma');
  });

  it('Hard-blocks local SQLite, simulator, and dev seed in Vercel production', () => {
    const prevVercel = process.env.VERCEL_ENV;
    const prevBackend = process.env.DATA_BACKEND;
    const prevSim = process.env.ENABLE_PAYMENT_SIMULATOR;
    const prevSeed = process.env.ALLOW_DEV_SEED;
    try {
      process.env.VERCEL_ENV = 'production';
      process.env.DATA_BACKEND = 'local';
      process.env.ENABLE_PAYMENT_SIMULATOR = 'true';
      process.env.ALLOW_DEV_SEED = 'true';

      assert.throws(() => getDataBackend(), /SAFETY_BLOCK/);
      assert.equal(isPaymentSimulatorAllowed(), false);
      assert.equal(isDevSeedAllowed(), false);
    } finally {
      if (prevVercel === undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV = prevVercel;
      if (prevBackend === undefined) delete process.env.DATA_BACKEND; else process.env.DATA_BACKEND = prevBackend;
      if (prevSim === undefined) delete process.env.ENABLE_PAYMENT_SIMULATOR; else process.env.ENABLE_PAYMENT_SIMULATOR = prevSim;
      if (prevSeed === undefined) delete process.env.ALLOW_DEV_SEED; else process.env.ALLOW_DEV_SEED = prevSeed;
    }
  });
});
