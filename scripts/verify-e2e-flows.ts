/**
 * MediConnect V2 — Live HTTP End-to-End Verification Script.
 * Verifies real Next.js server routes, cookie auth, all 6 role dashboards,
 * RBAC denials, online-only-Individual block, QR PII masking, BI analytics,
 * CSV export, and cron authentication.
 *
 * Usage:
 *   npm run start  (in another process, or passed via BASE_URL)
 *   BASE_URL=http://127.0.0.1:3099 npm run verify:e2e
 */

import assert from 'node:assert/strict';

const BASE = (process.env.BASE_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '');
const DEV_PASS = process.env.DEV_TEST_PASSWORD || 'MediTest@26';

async function req(path: string, init?: RequestInit, cookie?: string) {
  const headers = new Headers(init?.headers || {});
  if (cookie) headers.set('Cookie', cookie);
  if (init?.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(`${BASE}${path}`, { ...init, headers, redirect: 'manual' });
  const setCookie = res.headers.get('set-cookie')?.split(';')[0] || '';
  const text = await res.text();
  let json: Record<string, unknown> | null = null;
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    json = null;
  }
  return { status: res.status, text, json, setCookie, headers: res.headers };
}

async function login(email: string): Promise<string> {
  const r = await req('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password: DEV_PASS }),
  });
  assert.equal(r.status, 200, `Login failed for ${email}: ${r.status} ${r.text}`);
  assert.ok(r.setCookie.startsWith('mc_v2_session='), `Missing session cookie for ${email}`);
  return r.setCookie;
}

async function run() {
  let passed = 0;
  const check = async (name: string, fn: () => Promise<void>) => {
    await fn();
    passed++;
    console.log(`  PASS  ${name}`);
  };

  console.log(`=== MediConnect V2 Live E2E Verification (${BASE}) ===`);

  await check('Health endpoint reports ok=true', async () => {
    const r = await req('/api/health');
    assert.equal(r.status, 200);
    assert.equal(r.json?.ok, true);
  });

  await check('Public HTML pages return 200', async () => {
    for (const p of ['/', '/plans', '/partners', '/verify', '/auth', '/privacy', '/terms', '/member', '/partner', '/admin', '/admin/analytics']) {
      const r = await req(p);
      assert.equal(r.status, 200, `${p} returned ${r.status}`);
    }
  });

  await check('Public catalog returns live partners (honest count, zero 500+ hardcode)', async () => {
    const r = await req('/api/public/catalog');
    assert.equal(r.status, 200);
    const activeCount = Number(r.json?.activePartnerCount || 0);
    assert.ok(activeCount >= 10 && activeCount < 50, `Unexpected activePartnerCount=${activeCount}`);
    const plans = r.json?.plans as Array<{ code: string; onlineCheckoutAllowed: boolean }>;
    const fam = plans.find((p) => p.code === 'family');
    assert.equal(fam?.onlineCheckoutAllowed, false);
  });

  await check('Unauthenticated protected endpoints return 401', async () => {
    for (const p of ['/api/member', '/api/admin/overview', '/api/admin/analytics', '/api/partner/facility']) {
      const r = await req(p);
      assert.equal(r.status, 401, `${p} should be 401, got ${r.status}`);
    }
    const cron = await req('/api/cron/expire-memberships', { method: 'POST' });
    assert.equal(cron.status, 401, `Cron without secret should be 401, got ${cron.status}`);
  });

  const memberCookie = await login('mediconnect.member@example.com');
  const partnerCookie = await login('mediconnect.partner@example.com');
  const recepCookie = await login('mediconnect.reception@example.com');
  const empCookie = await login('mediconnect.employee@example.com');
  const adminCookie = await login('mediconnect.admin@example.com');
  const superCookie = await login('mediconnect.superadmin@example.com');

  await check('Member can access portal & is blocked from online Family & staff APIs', async () => {
    const m = await req('/api/member', undefined, memberCookie);
    assert.equal(m.status, 200);
    const ms = m.json?.membership as { planCode: string; qrToken: string; familyMembers: unknown[] } | null;
    assert.ok(ms, 'Primary dev member should have active membership');
    assert.equal(ms.planCode, 'family');
    assert.equal(ms.familyMembers.length, 2);

    const famTry = await req('/api/payments/razorpay/create-order', {
      method: 'POST',
      body: JSON.stringify({ planCode: 'family' }),
    }, memberCookie);
    assert.equal(famTry.status, 403);
    assert.equal(famTry.json?.code, 'FAMILY_PLAN_CASH_ONLY');

    assert.equal((await req('/api/admin/overview', undefined, memberCookie)).status, 403);
    assert.equal((await req('/api/partner/facility', undefined, memberCookie)).status, 403);
    assert.equal((await req('/api/payments/cash/upgrade', { method: 'POST', body: '{}' }, memberCookie)).status, 403);

    // Public QR verify masks member name and rejects forged signature
    const pubVer = await req('/api/verify', {
      method: 'POST',
      body: JSON.stringify({ code: ms.qrToken, channel: 'public_verify' }),
    });
    assert.equal(pubVer.status, 200);
    assert.equal(pubVer.json?.result, 'valid');
    const card = pubVer.json?.card as { holderName: string; familyMembers?: unknown[] };
    assert.equal(card.holderName, 'Ananya S.');
    assert.equal(card.familyMembers, undefined);

    const forged = await req('/api/verify', {
      method: 'POST',
      body: JSON.stringify({ code: `${ms.qrToken.split('.')[0]}.DEADBEEFDEADBEEF`, channel: 'public_verify' }),
    });
    assert.equal(forged.json?.result, 'invalid_signature');
  });

  await check('Partner rep scoped to own facility & blocked from admin/cash APIs', async () => {
    const p = await req('/api/partner/facility', undefined, partnerCookie);
    assert.equal(p.status, 200);
    assert.ok(p.json?.partner);
    assert.equal((await req('/api/admin/overview', undefined, partnerCookie)).status, 403);
    assert.equal((await req('/api/payments/cash/register', { method: 'POST', body: '{}' }, partnerCookie)).status, 403);
  });

  await check('Receptionist & Employee have ops access but blocked from BI/export/refunds/staff', async () => {
    for (const c of [recepCookie, empCookie]) {
      assert.equal((await req('/api/admin/overview', undefined, c)).status, 200);
      assert.equal((await req('/api/admin/analytics', undefined, c)).status, 403);
      assert.equal((await req('/api/admin/export?type=payments', undefined, c)).status, 403);
      assert.equal((await req('/api/payments/cash/reverse', { method: 'POST', body: '{}' }, c)).status, 403);
      assert.equal((await req('/api/admin/staff', undefined, c)).status, 403);
    }
  });

  await check('Admin accesses BI/export but blocked from settings & staff creation', async () => {
    assert.equal((await req('/api/admin/overview', undefined, adminCookie)).status, 200);
    assert.equal((await req('/api/admin/analytics', undefined, adminCookie)).status, 200);
    assert.equal((await req('/api/admin/settings', undefined, adminCookie)).status, 403);
    assert.equal((await req('/api/admin/staff', { method: 'POST', body: '{}' }, adminCookie)).status, 403);
  });

  await check('Super Admin accesses all dashboards, BI double-count check passes, CSV export works', async () => {
    const ov = await req('/api/admin/overview', undefined, superCookie);
    assert.equal(ov.status, 200);

    const bi = await req('/api/admin/analytics', undefined, superCookie);
    assert.equal(bi.status, 200);
    const fin = bi.json?.financial as { doubleCountCheckPassed: boolean; netCollectedPaise: number; upgradeIncrementalRevenuePaise: number };
    assert.equal(fin.doubleCountCheckPassed, true);
    assert.ok(fin.netCollectedPaise > 0);
    assert.equal(fin.upgradeIncrementalRevenuePaise, 50000);

    const st = await req('/api/admin/settings', undefined, superCookie);
    assert.equal(st.status, 200);

    const csv = await req('/api/admin/export?type=payments', undefined, superCookie);
    assert.equal(csv.status, 200);
    assert.ok(csv.headers.get('content-type')?.includes('text/csv'));
    assert.ok(csv.text.includes('Payment ID'));
  });

  console.log(`\nALL ${passed} E2E CHECKS PASSED!`);
}

run().catch((err) => {
  console.error('E2E VERIFICATION FAILED:', err);
  process.exit(1);
});
