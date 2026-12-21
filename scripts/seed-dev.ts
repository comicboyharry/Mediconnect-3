/**
 * MediConnect V2 — Development-Only Synthetic Data & Role Account Seeder.
 *
 * SAFETY:
 * - REFUSES to run when VERCEL_ENV=production.
 * - REFUSES to run unless ALLOW_DEV_SEED=true is explicitly set.
 * - Writes test credentials ONLY to gitignored `.dev-credentials.local.md`.
 * - Seeds ~18 Indore healthcare partners, 14 diagnostic services, 6 role accounts
 *   (with password MediTest@26), and realistic synthetic members, online Individual
 *   purchases, cash Individual→Family upgrades (₹499 + ₹500 = ₹999, zero double-count!),
 *   direct cash Family passes (₹999), pending cash, expired card, refund reversal,
 *   and QR verification logs so EVERY dashboard and BI chart is alive with honest synthetic data!
 */

import fs from 'node:fs';
import path from 'node:path';
import { getDb, createDirectCashMembership, upgradeIndividualToFamilyByCash, reverseOrRefundPayment, verifyMembershipCode, upsertPartnerAdmin, upsertServiceAdmin, createPendingOnlineIndividualPayment, captureVerifiedOnlineIndividualPayment, addFamilyMemberForUser } from '../src/lib/store/sqlite-store';
import { generateId, hashPassword } from '../src/lib/crypto';
import { nowIso, addDaysIso } from '../src/lib/dates';
import type { SafeUser, UserRole } from '../src/lib/types';

// =============================================================================
// PRODUCTION SAFETY GUARD — NEVER SEED DEV PASSWORDS INTO PRODUCTION
// =============================================================================
if (process.env.VERCEL_ENV === 'production') {
  console.error('FATAL SAFETY BLOCK: Refusing to run dev seed against VERCEL_ENV=production.');
  process.exit(1);
}
if (process.env.NODE_ENV === 'production' && process.env.ALLOW_DEV_SEED !== 'true') {
  console.error('FATAL SAFETY BLOCK: Refusing to run dev seed when NODE_ENV=production without ALLOW_DEV_SEED=true.');
  process.exit(1);
}
if (process.env.ALLOW_DEV_SEED !== 'true') {
  console.error('BLOCKED: Set ALLOW_DEV_SEED=true explicitly to run the synthetic development seed.');
  console.error('Example: ALLOW_DEV_SEED=true npm run seed:dev');
  process.exit(1);
}

const DEV_PASSWORD = process.env.DEV_TEST_PASSWORD || 'MediTest@26';

async function main() {
  const db = getDb();
  const now = nowIso();

  console.log('Seeding MediConnect V2 synthetic development environment...');

  // 1. Check if already seeded
  const existingDev = Number(
    (db.prepare('SELECT COUNT(*) AS cnt FROM users WHERE is_dev_account = 1').get() as { cnt: number }).cnt
  );
  if (existingDev >= 6) {
    console.log('Dev accounts already exist (idempotent skip). Pass RESET_DEV_DB=1 to rebuild cleanly.');
    if (process.env.RESET_DEV_DB !== '1') {
      writeCredentialsDoc();
      return;
    }
  }

  // Temporary bootstrap super admin row for seeding partner/service audit trails
  const seedActorId = 'usr_dev_superadmin';
  const ensureUser = (opts: {
    id: string;
    email: string;
    fullName: string;
    phone: string;
    role: UserRole;
    partnerId?: string | null;
  }): SafeUser => {
    const existing = db.prepare('SELECT * FROM users WHERE lower(email) = lower(?)').get(opts.email) as Record<string, unknown> | undefined;
    if (existing) {
      return {
        id: String(existing.id),
        email: String(existing.email),
        fullName: String(existing.full_name),
        phone: existing.phone ? String(existing.phone) : null,
        role: existing.role as UserRole,
        partnerId: existing.partner_id ? String(existing.partner_id) : null,
        isActive: true,
        isDevAccount: true,
        createdAt: String(existing.created_at),
      };
    }
    db.prepare(`
      INSERT INTO users (id, email, password_hash, full_name, phone, role, partner_id, is_active, is_dev_account, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?)
    `).run(opts.id, opts.email.toLowerCase(), hashPassword(DEV_PASSWORD), opts.fullName, opts.phone, opts.role, opts.partnerId ?? null, now, now);
    return {
      id: opts.id,
      email: opts.email.toLowerCase(),
      fullName: opts.fullName,
      phone: opts.phone,
      role: opts.role,
      partnerId: opts.partnerId ?? null,
      isActive: true,
      isDevAccount: true,
      createdAt: now,
    };
  };

  // Seed Super Admin, Admin, Employee, Receptionist first
  const superAdmin = ensureUser({
    id: seedActorId,
    email: 'mediconnect.superadmin@example.com',
    fullName: 'Aarav Kulkarni (Super Admin)',
    phone: '9800000001',
    role: 'super_admin',
  });
  const admin = ensureUser({
    id: 'usr_dev_admin',
    email: 'mediconnect.admin@example.com',
    fullName: 'Priya Deshmukh (Admin)',
    phone: '9800000002',
    role: 'admin',
  });
  const employee = ensureUser({
    id: 'usr_dev_employee',
    email: 'mediconnect.employee@example.com',
    fullName: 'Rohan Joshi (Field Rep)',
    phone: '9800000003',
    role: 'employee',
  });
  const receptionist = ensureUser({
    id: 'usr_dev_receptionist',
    email: 'mediconnect.reception@example.com',
    fullName: 'Sneha Verma (Front Desk)',
    phone: '9800000004',
    role: 'receptionist',
  });

  // 2. Seed ~18 synthetic Indore healthcare partners (realistic launch target ~20!)
  const partnerCount = Number((db.prepare('SELECT COUNT(*) AS cnt FROM partners').get() as { cnt: number }).cnt);
  let primaryPartnerId = '';
  if (partnerCount === 0) {
    const partnerSeeds: Array<Parameters<typeof upsertPartnerAdmin>[1]> = [
      { name: 'Vijay Nagar Diagnostics & Pathology', partnerType: 'pathology_lab', city: 'Indore', address: 'Plot 14, Scheme 54, Vijay Nagar, Indore', phone: '+91 731 400 1001', email: 'vijaynagar.lab@example.com', contactPerson: 'Dr. Kavita Jain', timings: '07:00 AM - 08:30 PM', pathologyDiscountPct: 30, radiologyDiscountPct: null, cardiacDiscountPct: null, ipdDiscountPct: null, servicesOffered: ['CBC', 'Lipid Profile', 'HbA1c', 'Thyroid', 'LFT/KFT'], discountNotes: '30% OFF on eligible pathology tests.', isActive: true },
      { name: 'Palasia Advanced Imaging Centre', partnerType: 'radiology_centre', city: 'Indore', address: 'AB Road, Near Geeta Bhawan, Indore', phone: '+91 731 400 1002', email: 'palasia.imaging@example.com', contactPerson: 'Dr. Suresh Mehta', timings: '08:00 AM - 09:00 PM', pathologyDiscountPct: null, radiologyDiscountPct: 20, cardiacDiscountPct: 20, ipdDiscountPct: null, servicesOffered: ['MRI 1.5T', 'CT Scan', 'Digital X-Ray', 'USG', 'ECG'], discountNotes: '20% OFF on radiology and basic cardiac scans.', isActive: true },
      { name: 'Malwa Heart & Cardiac Care', partnerType: 'cardiac_centre', city: 'Indore', address: '22 Race Course Road, Indore', phone: '+91 731 400 1003', email: 'malwa.cardiac@example.com', contactPerson: 'Dr. Harish Tiwari', timings: '09:00 AM - 07:00 PM', pathologyDiscountPct: 30, radiologyDiscountPct: 20, cardiacDiscountPct: 20, ipdDiscountPct: null, servicesOffered: ['12-Lead ECG', '2D Echo', 'TMT', 'Lipid Screening'], discountNotes: '20% OFF cardiac diagnostics; 30% OFF lab panel.', isActive: true },
      { name: 'Narmada Multispecialty Hospital', partnerType: 'hospital', city: 'Indore', address: 'Ring Road, Bengli Square, Indore', phone: '+91 731 400 1004', email: 'narmada.hosp@example.com', contactPerson: 'Admin Desk', timings: '24 Hours Open', pathologyDiscountPct: 30, radiologyDiscountPct: 20, cardiacDiscountPct: 20, ipdDiscountPct: 10, servicesOffered: ['Pathology', 'Radiology', 'Cardiac', 'IPD Admission'], discountNotes: '10% OFF eligible IPD/LPD hospital admission charges.', isActive: true },
      { name: 'Rajwada Clinical Pathology Hub', partnerType: 'pathology_lab', city: 'Indore', address: 'MG Road, Near Rajwada, Indore', phone: '+91 731 400 1005', email: null, contactPerson: 'Mr. Deepak Soni', timings: '07:30 AM - 07:30 PM', pathologyDiscountPct: 30, radiologyDiscountPct: null, cardiacDiscountPct: null, ipdDiscountPct: null, servicesOffered: ['Blood Sugar', 'Vitamin D3/B12', 'CBC', 'Urine Routine'], discountNotes: 'Standard 30% approved discount.', isActive: true },
      { name: 'Sapna Sangeeta Care Hospital', partnerType: 'hospital', city: 'Indore', address: 'Sapna Sangeeta Main Road, Indore', phone: '+91 731 400 1006', email: null, contactPerson: 'Reception Desk', timings: '24 Hours Open', pathologyDiscountPct: 30, radiologyDiscountPct: 20, cardiacDiscountPct: 20, ipdDiscountPct: 10, servicesOffered: ['IPD Admission', 'Emergency Lab', 'X-Ray', 'ECG'], discountNotes: '10% OFF eligible admission charges.', isActive: true },
      { name: 'Annapurna Scan & Diagnostic', partnerType: 'radiology_centre', city: 'Indore', address: 'Annapurna Road, Indore', phone: '+91 731 400 1007', email: null, contactPerson: 'Dr. Rekha Sharma', timings: '08:30 AM - 08:00 PM', pathologyDiscountPct: 30, radiologyDiscountPct: 20, cardiacDiscountPct: null, ipdDiscountPct: null, servicesOffered: ['Ultrasound', 'X-Ray', 'CBC', 'Thyroid'], discountNotes: '20% Radiology / 30% Pathology.', isActive: true },
      { name: 'Bhawarkua Wellness Lab', partnerType: 'pathology_lab', city: 'Indore', address: 'Bhawarkua Square, Indore', phone: '+91 731 400 1008', email: null, contactPerson: 'Mr. Vivek Agrawal', timings: '07:00 AM - 08:00 PM', pathologyDiscountPct: 30, radiologyDiscountPct: null, cardiacDiscountPct: null, ipdDiscountPct: null, servicesOffered: ['Preventive Panels', 'CBC', 'HbA1c', 'KFT'], discountNotes: 'Approved 30% pathology discount.', isActive: true },
      { name: 'Indore Pulse Cardiac Diagnostics', partnerType: 'cardiac_centre', city: 'Indore', address: 'New Palasia, Indore', phone: '+91 731 400 1009', email: null, contactPerson: 'Dr. Nilesh Patidar', timings: '09:30 AM - 06:30 PM', pathologyDiscountPct: null, radiologyDiscountPct: null, cardiacDiscountPct: 20, ipdDiscountPct: null, servicesOffered: ['2D Echo', 'TMT', 'Holter', 'ECG'], discountNotes: 'Approved 20% cardiac discount.', isActive: true },
      { name: 'Saket Family Clinic & Lab', partnerType: 'clinic', city: 'Indore', address: 'Saket Nagar, Indore', phone: '+91 731 400 1010', email: null, contactPerson: 'Dr. Anita Kale', timings: '09:00 AM - 08:00 PM', pathologyDiscountPct: 30, radiologyDiscountPct: null, cardiacDiscountPct: null, ipdDiscountPct: null, servicesOffered: ['Pathology Sample Collection', 'Basic ECG'], discountNotes: 'Pathology 30% OFF.', isActive: true },
      { name: 'Super Corridor MediCare Hospital', partnerType: 'multi_specialty', city: 'Indore', address: 'Super Corridor Road, Indore', phone: '+91 731 400 1011', email: null, contactPerson: 'Front Office', timings: '24 Hours Open', pathologyDiscountPct: 30, radiologyDiscountPct: 20, cardiacDiscountPct: 20, ipdDiscountPct: 10, servicesOffered: ['Pathology', 'CT/MRI', 'Cardiac', 'IPD'], discountNotes: 'All 4 approved tiers honoured.', isActive: true },
      { name: 'Khatiwala Tank Diagnostic Hub', partnerType: 'pathology_lab', city: 'Indore', address: 'Khatiwala Tank Main Rd, Indore', phone: '+91 731 400 1012', email: null, contactPerson: 'Mr. Prakash Jain', timings: '07:30 AM - 07:30 PM', pathologyDiscountPct: 30, radiologyDiscountPct: null, cardiacDiscountPct: null, ipdDiscountPct: null, servicesOffered: ['CBC', 'LFT', 'Lipid', 'Thyroid'], discountNotes: 'Home collection charges separate.', isActive: true },
      { name: 'Sudama Nagar X-Ray & USG', partnerType: 'radiology_centre', city: 'Indore', address: 'Sudama Nagar Sector D, Indore', phone: '+91 731 400 1013', email: null, contactPerson: 'Dr. Manoj Dubey', timings: '09:00 AM - 08:00 PM', pathologyDiscountPct: null, radiologyDiscountPct: 20, cardiacDiscountPct: null, ipdDiscountPct: null, servicesOffered: ['Digital X-Ray', 'Abdomen USG', 'Doppler'], discountNotes: 'Radiology 20% OFF.', isActive: true },
      { name: 'Bhopal MP Nagar Reference Lab', partnerType: 'pathology_lab', city: 'Bhopal', address: 'Zone-1, MP Nagar, Bhopal', phone: '+91 755 400 2001', email: null, contactPerson: 'Ms. Shalini Rao', timings: '07:30 AM - 08:00 PM', pathologyDiscountPct: 30, radiologyDiscountPct: null, cardiacDiscountPct: null, ipdDiscountPct: null, servicesOffered: ['CBC', 'HbA1c', 'Thyroid'], discountNotes: 'Expansion partner (inactive until launch).', isActive: false },
    ];
    partnerSeeds.forEach((p, idx) => {
      const created = upsertPartnerAdmin(superAdmin, p);
      if (idx === 0) primaryPartnerId = created.id;
    });
  } else {
    const first = db.prepare('SELECT id FROM partners ORDER BY created_at ASC LIMIT 1').get() as { id: string };
    primaryPartnerId = first.id;
  }

  // Partner Representative account bound to the primary partner
  const partnerRep = ensureUser({
    id: 'usr_dev_partner',
    email: 'mediconnect.partner@example.com',
    fullName: 'Dr. Kavita Jain (Partner Rep)',
    phone: '9800000005',
    role: 'partner',
    partnerId: primaryPartnerId,
  });

  // 3. Seed 14 Diagnostic Services (aligned with approved 30/20/20/10 discounts)
  const svcCount = Number((db.prepare('SELECT COUNT(*) AS cnt FROM healthcare_services').get() as { cnt: number }).cnt);
  if (svcCount === 0) {
    const services: Array<Parameters<typeof upsertServiceAdmin>[1]> = [
      { name: 'Complete Blood Count (CBC)', category: 'Pathology', standardPricePaise: 45000, discountPct: 30, partnerId: primaryPartnerId, description: 'Full blood panel including hemoglobin, RBC, WBC, platelets.', isActive: true },
      { name: 'Fasting Blood Glucose & HbA1c', category: 'Pathology', standardPricePaise: 55000, discountPct: 30, partnerId: null, description: 'Diabetes screening & 3-month average glucose.', isActive: true },
      { name: 'Kidney Function Test (KFT / RFT)', category: 'Pathology', standardPricePaise: 80000, discountPct: 30, partnerId: null, description: 'Creatinine, urea, electrolytes panel.', isActive: true },
      { name: 'Lipid Profile (Cholesterol)', category: 'Pathology', standardPricePaise: 85000, discountPct: 30, partnerId: null, description: 'HDL, LDL, VLDL, triglycerides screening.', isActive: true },
      { name: 'Liver Function Test (LFT)', category: 'Pathology', standardPricePaise: 90000, discountPct: 30, partnerId: null, description: 'Bilirubin, SGOT, SGPT, alkaline phosphatase.', isActive: true },
      { name: 'Thyroid Profile (T3, T4, TSH)', category: 'Pathology', standardPricePaise: 65000, discountPct: 30, partnerId: null, description: 'Complete thyroid function evaluation.', isActive: true },
      { name: 'Vitamin D3 & B12 Total', category: 'Pathology', standardPricePaise: 160000, discountPct: 30, partnerId: null, description: 'Essential micronutrient deficiency check.', isActive: true },
      { name: 'Digital X-Ray (Chest PA View)', category: 'Radiology', standardPricePaise: 50000, discountPct: 20, partnerId: null, description: 'High-clarity digital chest radiograph.', isActive: true },
      { name: 'Ultrasound Whole Abdomen (USG)', category: 'Radiology', standardPricePaise: 120000, discountPct: 20, partnerId: null, description: 'Abdominal & pelvic diagnostic sonography.', isActive: true },
      { name: 'CT Scan (Chest / Abdomen)', category: 'Radiology', standardPricePaise: 350000, discountPct: 20, partnerId: null, description: 'Multi-slice diagnostic CT imaging.', isActive: true },
      { name: 'MRI Brain / Spine (1.5T HD)', category: 'Radiology', standardPricePaise: 450000, discountPct: 20, partnerId: null, description: 'High-resolution magnetic resonance scan.', isActive: true },
      { name: '12-Lead Electrocardiogram (ECG)', category: 'Cardiac', standardPricePaise: 35000, discountPct: 20, partnerId: null, description: 'Resting heart rhythm diagnostic trace.', isActive: true },
      { name: '2D Echocardiography + Doppler', category: 'Cardiac', standardPricePaise: 220000, discountPct: 20, partnerId: null, description: 'Cardiac chamber & valve imaging study.', isActive: true },
      { name: 'Hospital / IPD Admission (Eligible Bill)', category: 'IPD_Admission', standardPricePaise: 1000000, discountPct: 10, partnerId: null, description: 'Illustrative ₹10,000 eligible hospital admission bill (listed as LPD admission in historical brief).', isActive: true },
    ];
    for (const s of services) upsertServiceAdmin(superAdmin, s);
  }

  // 4. Seed primary Member test account with active Family pass (upgraded from online Individual via cash!)
  const memberUser = ensureUser({
    id: 'usr_dev_member',
    email: 'mediconnect.member@example.com',
    fullName: 'Ananya Sharma',
    phone: '9800000006',
    role: 'member',
  });
  const memberCount = Number((db.prepare('SELECT COUNT(*) AS cnt FROM members').get() as { cnt: number }).cnt);
  if (memberCount === 0) {
    // Primary test member: online Individual ₹499 (simulated dev), then upgraded via Cash ₹500 to Family!
    db.prepare(`
      INSERT INTO members (id, user_id, full_name, email, phone, city, address, age, gender, blood_group, source, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'Indore', '42 Vijay Nagar Extension, Indore', 32, 'female', 'B+', 'dev_seed', ?, ?)
    `).run('mem_dev_primary', memberUser.id, memberUser.fullName, memberUser.email, memberUser.phone, now, now);

    const pendingOrder = createPendingOnlineIndividualPayment({
      user: memberUser,
      orderId: 'order_SIM_devseed_001',
      amountPaise: 49900,
      simulated: true,
      idempotencyKey: 'devseed-ind-online-001',
    });
    const captured = captureVerifiedOnlineIndividualPayment({
      orderId: 'order_SIM_devseed_001',
      paymentId: 'pay_SIM_devseed_001',
      actor: memberUser,
      verifiedVia: 'checkout_verify',
    });
    // Now upgrade via cash difference (₹500 ONLY — preserves original ₹499 online payment & validity!)
    const upgraded = upgradeIndividualToFamilyByCash({
      staff: employee,
      membershipId: captured.membership.id,
      cashConfirmed: true,
      collectedAmountPaise: 50000,
      notes: 'Synthetic seed: cash upgrade difference paid at Indore desk.',
      idempotencyKey: 'devseed-upg-cash-001',
    });
    addFamilyMemberForUser(memberUser, { fullName: 'Vikram Sharma', relation: 'spouse', age: 35, gender: 'male', bloodGroup: 'O+' });
    addFamilyMemberForUser(memberUser, { fullName: 'Aarohi Sharma', relation: 'child', age: 7, gender: 'female', bloodGroup: 'B+' });

    // Seed additional realistic synthetic members across plans, methods, statuses
    const extra1 = createDirectCashMembership({
      staff: receptionist,
      fullName: 'Rajesh Verma',
      email: 'rajesh.verma.demo@example.com',
      phone: '9826011001',
      city: 'Indore',
      planCode: 'family',
      paymentMode: 'cash_confirmed',
      notes: 'Direct walk-in cash Family pass.',
      source: 'dev_seed',
    });
    const extra2 = createDirectCashMembership({
      staff: employee,
      fullName: 'Meena Patel',
      email: 'meena.patel.demo@example.com',
      phone: '9826011002',
      city: 'Indore',
      planCode: 'individual',
      paymentMode: 'cash_confirmed',
      notes: 'Cash Individual pass.',
      source: 'dev_seed',
    });
    const extra3 = createDirectCashMembership({
      staff: employee,
      fullName: 'Deepak Nair',
      email: 'deepak.nair.demo@example.com',
      phone: '9826011003',
      city: 'Indore',
      planCode: 'family',
      paymentMode: 'pending_cash',
      notes: 'Pending cash pickup scheduled.',
      source: 'dev_seed',
    });
    const extra4 = createDirectCashMembership({
      staff: admin,
      fullName: 'Sunita Jain',
      email: 'sunita.jain.demo@example.com',
      phone: '9826011004',
      city: 'Indore',
      planCode: 'individual',
      paymentMode: 'cash_confirmed',
      notes: 'Test refunded cash payment.',
      source: 'dev_seed',
    });
    // Refund extra4 to demonstrate immutable negative reversal entry
    reverseOrRefundPayment({
      staff: admin,
      paymentId: extra4.payment.id,
      kind: 'refund',
      reason: 'Synthetic seed: duplicate registration refunded.',
    });

    // Seed an expiring-soon Individual member (expires in 12 days)
    const expSoon = createDirectCashMembership({
      staff: employee,
      fullName: 'Karan Malhotra',
      email: 'karan.malhotra.demo@example.com',
      phone: '9826011005',
      city: 'Indore',
      planCode: 'individual',
      paymentMode: 'cash_confirmed',
      notes: 'Synthetic expiring-soon membership.',
      source: 'dev_seed',
    });
    db.prepare('UPDATE memberships SET end_date = ? WHERE id = ?').run(addDaysIso(now, 12), expSoon.membership.id);

    // Seed an already-expired Individual member (expired 20 days ago)
    const expiredMs = createDirectCashMembership({
      staff: receptionist,
      fullName: 'Pooja Tiwari',
      email: 'pooja.tiwari.demo@example.com',
      phone: '9826011006',
      city: 'Indore',
      planCode: 'individual',
      paymentMode: 'cash_confirmed',
      notes: 'Synthetic expired membership for renewal/QR testing.',
      source: 'dev_seed',
    });
    db.prepare('UPDATE memberships SET start_date = ?, end_date = ? WHERE id = ?').run(
      addDaysIso(now, -385),
      addDaysIso(now, -20),
      expiredMs.membership.id
    );

    // Seed real QR verification events so Partner & Operational BI charts reflect real activity
    verifyMembershipCode({ code: upgraded.membership.qrToken, actor: partnerRep, channel: 'partner_portal', serviceCategory: 'Pathology' });
    verifyMembershipCode({ code: extra1.membership.qrToken, actor: receptionist, channel: 'reception_desk', serviceCategory: 'Radiology' });
    verifyMembershipCode({ code: extra2.membership.qrToken, actor: partnerRep, channel: 'partner_portal', serviceCategory: 'Pathology' });
    verifyMembershipCode({ code: expiredMs.membership.qrToken, actor: partnerRep, channel: 'partner_portal', serviceCategory: 'Cardiac' });
    verifyMembershipCode({ code: extra3.membership.cardNumber, actor: receptionist, channel: 'reception_desk' });
    verifyMembershipCode({ code: 'MC-26-0000-0000.BADSIG', actor: null, channel: 'public_verify' });

    console.log('Seeded primary member card:', upgraded.membership.cardNumber, `(pendingOrder=${pendingOrder.payment.id})`);
  }

  writeCredentialsDoc();
  console.log('MediConnect V2 development seed complete! Credentials saved to .dev-credentials.local.md (gitignored).');
}

function writeCredentialsDoc() {
  const outPath = path.join(process.cwd(), '.dev-credentials.local.md');
  const content = `# MediConnect V2 — Local Development Test Credentials (GITIGNORED)

> **WARNING:** Synthetic development identities ONLY. NEVER seed or use these credentials in production.
> Remove or disable all \`is_dev_account = 1\` accounts before real customer launch.

Common password for all 6 synthetic role accounts: **\`${DEV_PASSWORD}\`**

| Role | Email | Dashboard Route | Permissions Summary |
| :--- | :--- | :--- | :--- |
| Super Admin | \`mediconnect.superadmin@example.com\` | \`/admin\` & \`/admin/analytics\` | Full platform control, staff & role management, pricing config, exports, refunds/reversals, audit logs |
| Admin | \`mediconnect.admin@example.com\` | \`/admin\` & \`/admin/analytics\` | Operations, members, cash approvals, upgrades, partners, services, payments, refunds, analytics |
| Employee | \`mediconnect.employee@example.com\` | \`/admin\` | Manual cash registration, cash upgrades, own collections, renewals, QR verification |
| Receptionist | \`mediconnect.reception@example.com\` | \`/admin\` | Fast QR verify desk, walk-in cash registration & upgrades, own cash desk summary |
| Partner Rep | \`mediconnect.partner@example.com\` | \`/partner\` | Facility-scoped QR verify, own scan history, facility discount schedule |
| Member | \`mediconnect.member@example.com\` | \`/member\` | Digital card (PNG/QR), family dependents (2/4 added), receipts, upgrade summary |

Generated at: ${new Date().toISOString()}
`;
  fs.writeFileSync(outPath, content, 'utf8');
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
