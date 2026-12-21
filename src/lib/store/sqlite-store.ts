/**
 * MediConnect V2 — ACID SQLite Store (Node 24 built-in `node:sqlite`).
 * Full parity with Supabase PostgreSQL RPCs & RLS rules for credential-free local dev/testing.
 * Hard-blocked in Vercel production by `src/lib/env.ts` and `src/lib/store/index.ts`.
 */

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { SQLITE_SCHEMA_SQL } from './sqlite-schema';
import { computeAnalyticsSnapshot } from './sqlite-analytics';
import type {
  AnalyticsFilter,
  AnalyticsSnapshot,
  AuditLog,
  CashReceipt,
  City,
  DiscountPolicy,
  FamilyMember,
  HealthcareService,
  MemberProfile,
  Membership,
  MembershipPlan,
  MembershipSummary,
  MembershipUpgrade,
  Partner,
  PaymentKind,
  PaymentMethod,
  PaymentRecord,
  PaymentStatus,
  PlanCode,
  RecordSource,
  SafeUser,
  ServiceCategory,
  SystemSetting,
  UserRole,
  VerificationLog,
  VerificationResult,
} from '../types';
import {
  generateCardNumber,
  generateId,
  generateQrToken,
  generateReceiptNumber,
  hashPassword,
  verifyPassword,
  verifyQrTokenFormat,
} from '../crypto';
import { addDaysIso, daysUntil, isExpired, nowIso } from '../dates';
import { calculateUpgradeDeltaPaise } from '../money';
import { isVercelProduction } from '../env';

const globalForSqlite = globalThis as unknown as {
  __mcSqliteDb?: DatabaseSync;
  __mcSqlitePath?: string;
};

export function getSqliteDbPath(): string {
  if (process.env.SQLITE_DB_PATH) return process.env.SQLITE_DB_PATH;
  return path.join(process.cwd(), '.data', 'mediconnect-dev.sqlite');
}

export function getDb(): DatabaseSync {
  if (isVercelProduction()) {
    throw new Error('SAFETY_BLOCK: SQLite store cannot be initialized in Vercel production.');
  }
  const dbPath = getSqliteDbPath();
  if (globalForSqlite.__mcSqliteDb && globalForSqlite.__mcSqlitePath === dbPath) {
    return globalForSqlite.__mcSqliteDb;
  }
  const dir = path.dirname(dbPath);
  if (dbPath !== ':memory:' && !fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec(SQLITE_SCHEMA_SQL);
  ensureCoreCatalogSeeded(db);
  globalForSqlite.__mcSqliteDb = db;
  globalForSqlite.__mcSqlitePath = dbPath;
  return db;
}

export function resetSqliteInstanceForTest(customPath?: string): DatabaseSync {
  if (globalForSqlite.__mcSqliteDb) {
    try {
      globalForSqlite.__mcSqliteDb.close();
    } catch {
      // ignore
    }
    globalForSqlite.__mcSqliteDb = undefined;
    globalForSqlite.__mcSqlitePath = undefined;
  }
  if (customPath) {
    process.env.SQLITE_DB_PATH = customPath;
  }
  return getDb();
}

function runInTx<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE TRANSACTION');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback error
    }
    throw err;
  }
}

function ensureCoreCatalogSeeded(db: DatabaseSync): void {
  const now = nowIso();
  const planCount = Number((db.prepare('SELECT COUNT(*) AS cnt FROM membership_plans').get() as { cnt: number }).cnt);
  if (planCount === 0) {
    const insPlan = db.prepare(`
      INSERT INTO membership_plans (
        code, name, name_hi, description, price_paise, validity_days,
        max_additional_members, online_checkout_allowed, cash_allowed, is_active, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `);
    insPlan.run(
      'individual',
      'Individual Membership',
      'इंडिविजुअल सदस्यता',
      'Annual healthcare discount pass for 1 primary member across participating MediConnect partners.',
      49900,
      365,
      0,
      1,
      1,
      now
    );
    insPlan.run(
      'family',
      'Family Membership',
      'फैमिली सदस्यता',
      'Annual healthcare discount pass covering 1 primary member plus up to 4 additional family members (5 total). Available via cash-assisted onboarding or cash upgrade.',
      99900,
      365,
      4,
      0, // HARD RULE: Family checkout is NEVER online
      1,
      now
    );
  }

  const cityCount = Number((db.prepare('SELECT COUNT(*) AS cnt FROM cities').get() as { cnt: number }).cnt);
  if (cityCount === 0) {
    const insCity = db.prepare(
      'INSERT INTO cities (id, name, state, is_active, is_launch_city, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    );
    insCity.run('city_indore', 'Indore', 'Madhya Pradesh', 1, 1, now);
    insCity.run('city_bhopal', 'Bhopal', 'Madhya Pradesh', 1, 0, now);
    insCity.run('city_ujjain', 'Ujjain', 'Madhya Pradesh', 1, 0, now);
  }

  const policyCount = Number((db.prepare('SELECT COUNT(*) AS cnt FROM discount_policies').get() as { cnt: number }).cnt);
  if (policyCount === 0) {
    const insPol = db.prepare(`
      INSERT INTO discount_policies (category, label, label_hi, default_discount_pct, notes, is_approved, updated_at)
      VALUES (?, ?, ?, ?, ?, 1, ?)
    `);
    insPol.run('Pathology', 'Pathology Lab Tests', 'पैथोलॉजी जांच', 30, 'Approved baseline discount on eligible pathology tests.', now);
    insPol.run('Radiology', 'Radiology & Imaging', 'रेडियोलॉजी एवं इमेजिंग', 20, 'Approved baseline discount on X-Ray, CT, MRI, USG.', now);
    insPol.run('Cardiac', 'Cardiac Diagnostics', 'हृदय जांच', 20, 'Approved baseline discount on ECG, 2D Echo, TMT.', now);
    insPol.run('IPD_Admission', 'Hospital / IPD Admission (listed as LPD)', 'अस्पताल भर्ती (IPD/LPD)', 10, 'Approved baseline discount on eligible hospital admission bills. Terminology confirmation tracked in BUSINESS_DISCREPANCIES.md.', now);
  }

  const settingCount = Number((db.prepare('SELECT COUNT(*) AS cnt FROM system_settings').get() as { cnt: number }).cnt);
  if (settingCount === 0) {
    const insSet = db.prepare(
      'INSERT INTO system_settings (key, value, description, updated_by, updated_at) VALUES (?, ?, ?, NULL, ?)'
    );
    insSet.run('upgrade_validity_policy', 'preserve_remaining', 'Keep existing Individual expiry date when upgrading to Family via cash.', now);
    insSet.run('renewal_grace_days', '15', 'Days after expiry during which renewal is highlighted as grace-window.', now);
    insSet.run('launch_city', 'Indore', 'Primary active launch city for public directory.', now);
    insSet.run('target_member_goal', '1000', 'Initial 4-month member launch target.', now);
    insSet.run('target_partner_goal', '20', 'Initial partner onboarding target.', now);
    insSet.run('gst_note', 'Pending CA/business confirmation (displayed transparently in Terms).', 'GST/tax classification note.', now);
  }
}

function mapUser(row: Record<string, unknown>): SafeUser {
  return {
    id: String(row.id),
    email: String(row.email),
    fullName: String(row.full_name),
    phone: row.phone ? String(row.phone) : null,
    role: row.role as UserRole,
    partnerId: row.partner_id ? String(row.partner_id) : null,
    isActive: Number(row.is_active) === 1,
    isDevAccount: Number(row.is_dev_account) === 1,
    createdAt: String(row.created_at),
  };
}

function mapPlan(row: Record<string, unknown>): MembershipPlan {
  return {
    code: row.code as PlanCode,
    name: String(row.name),
    nameHi: String(row.name_hi),
    description: String(row.description),
    pricePaise: Number(row.price_paise),
    validityDays: Number(row.validity_days),
    maxAdditionalMembers: Number(row.max_additional_members),
    onlineCheckoutAllowed: Number(row.online_checkout_allowed) === 1,
    cashAllowed: Number(row.cash_allowed) === 1,
    isActive: Number(row.is_active) === 1,
    updatedAt: String(row.updated_at),
  };
}

function mapPartner(row: Record<string, unknown>): Partner {
  return {
    id: String(row.id),
    name: String(row.name),
    slug: String(row.slug),
    partnerType: row.partner_type as Partner['partnerType'],
    city: String(row.city),
    address: String(row.address),
    phone: String(row.phone),
    email: row.email ? String(row.email) : null,
    contactPerson: row.contact_person ? String(row.contact_person) : null,
    timings: String(row.timings),
    pathologyDiscountPct: row.pathology_discount_pct !== null ? Number(row.pathology_discount_pct) : null,
    radiologyDiscountPct: row.radiology_discount_pct !== null ? Number(row.radiology_discount_pct) : null,
    cardiacDiscountPct: row.cardiac_discount_pct !== null ? Number(row.cardiac_discount_pct) : null,
    ipdDiscountPct: row.ipd_discount_pct !== null ? Number(row.ipd_discount_pct) : null,
    servicesOffered: (() => {
      try {
        return JSON.parse(String(row.services_offered_json || '[]')) as string[];
      } catch {
        return [];
      }
    })(),
    discountNotes: row.discount_notes ? String(row.discount_notes) : null,
    isActive: Number(row.is_active) === 1,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapService(row: Record<string, unknown>): HealthcareService {
  return {
    id: String(row.id),
    name: String(row.name),
    category: row.category as ServiceCategory,
    standardPricePaise: Number(row.standard_price_paise),
    discountPct: Number(row.discount_pct),
    partnerId: row.partner_id ? String(row.partner_id) : null,
    description: row.description ? String(row.description) : null,
    isActive: Number(row.is_active) === 1,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapPayment(row: Record<string, unknown>): PaymentRecord {
  return {
    id: String(row.id),
    membershipId: String(row.membership_id),
    memberId: String(row.member_id),
    kind: row.kind as PaymentKind,
    method: row.method as PaymentMethod,
    status: row.status as PaymentStatus,
    planCode: row.plan_code as PlanCode,
    amountPaise: Number(row.amount_paise),
    currency: 'INR',
    idempotencyKey: row.idempotency_key ? String(row.idempotency_key) : null,
    razorpayOrderId: row.razorpay_order_id ? String(row.razorpay_order_id) : null,
    razorpayPaymentId: row.razorpay_payment_id ? String(row.razorpay_payment_id) : null,
    receiptNumber: row.receipt_number ? String(row.receipt_number) : null,
    referencePaymentId: row.reference_payment_id ? String(row.reference_payment_id) : null,
    recordedBy: row.recorded_by ? String(row.recorded_by) : null,
    recordedByName: row.recorded_by_name ? String(row.recorded_by_name) : null,
    approvedBy: row.approved_by ? String(row.approved_by) : null,
    approvedByName: row.approved_by_name ? String(row.approved_by_name) : null,
    isSimulated: Number(row.is_simulated) === 1,
    notes: row.notes ? String(row.notes) : null,
    source: row.source as RecordSource,
    createdAt: String(row.created_at),
    capturedAt: row.captured_at ? String(row.captured_at) : null,
    memberName: row.member_name ? String(row.member_name) : undefined,
    memberEmail: row.member_email ? String(row.member_email) : undefined,
    cardNumber: row.card_number ? String(row.card_number) : undefined,
  };
}

function writeAudit(
  db: DatabaseSync,
  actor: SafeUser | null,
  action: string,
  entityType: string,
  entityId: string | null,
  summary: string,
  metadata: Record<string, unknown> = {}
): void {
  db.prepare(`
    INSERT INTO audit_logs (id, actor_id, actor_email, actor_role, action, entity_type, entity_id, summary, metadata_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    generateId('aud'),
    actor?.id ?? null,
    actor?.email ?? null,
    actor?.role ?? null,
    action,
    entityType,
    entityId,
    summary,
    JSON.stringify(metadata),
    nowIso()
  );
}

function buildMembershipSummary(db: DatabaseSync, membershipRow: Record<string, unknown>): MembershipSummary {
  const plans = listPlans();
  const indPlan = plans.find((p) => p.code === 'individual')!;
  const famPlan = plans.find((p) => p.code === 'family')!;
  const thisPlan = plans.find((p) => p.code === membershipRow.plan_code) || indPlan;

  const memberRow = db
    .prepare('SELECT full_name, email, phone, city FROM members WHERE id = ?')
    .get(String(membershipRow.member_id)) as Record<string, unknown>;

  const famRows = db
    .prepare('SELECT * FROM family_members WHERE membership_id = ? AND is_active = 1 ORDER BY created_at ASC')
    .all(String(membershipRow.id)) as Array<Record<string, unknown>>;

  const familyMembers: FamilyMember[] = famRows.map((f) => ({
    id: String(f.id),
    membershipId: String(f.membership_id),
    fullName: String(f.full_name),
    relation: f.relation as FamilyMember['relation'],
    age: f.age !== null ? Number(f.age) : null,
    gender: (f.gender as FamilyMember['gender']) ?? null,
    phone: f.phone ? String(f.phone) : null,
    bloodGroup: f.blood_group ? String(f.blood_group) : null,
    isActive: Number(f.is_active) === 1,
    createdAt: String(f.created_at),
  }));

  const rawStatus = String(membershipRow.status) as Membership['status'];
  const endDate = membershipRow.end_date ? String(membershipRow.end_date) : null;
  const effStatus: Membership['status'] =
    rawStatus === 'active' && isExpired(endDate) ? 'expired' : rawStatus;

  const netPaidRow = db
    .prepare(
      `SELECT COALESCE(SUM(amount_paise), 0) AS net_paid
       FROM payments
       WHERE membership_id = ? AND status IN ('captured', 'refunded', 'reversed')`
    )
    .get(String(membershipRow.id)) as { net_paid: number };
  const netPaid = Number(netPaidRow.net_paid);

  const eligibleForCashUpgrade = membershipRow.plan_code === 'individual' && effStatus === 'active';
  const upgradePayablePaise = eligibleForCashUpgrade
    ? calculateUpgradeDeltaPaise({
        targetFamilyPricePaise: famPlan.pricePaise,
        baseIndividualPricePaise: indPlan.pricePaise,
        actualPaidOnIndividualPaise: netPaid,
      })
    : null;

  return {
    id: String(membershipRow.id),
    memberId: String(membershipRow.member_id),
    cardNumber: String(membershipRow.card_number),
    qrToken: String(membershipRow.qr_token),
    planCode: membershipRow.plan_code as PlanCode,
    status: rawStatus,
    startDate: membershipRow.start_date ? String(membershipRow.start_date) : null,
    endDate,
    totalCollectedPaise: netPaid,
    source: membershipRow.source as RecordSource,
    isEstimated: Number(membershipRow.is_estimated) === 1,
    createdBy: membershipRow.created_by ? String(membershipRow.created_by) : null,
    createdAt: String(membershipRow.created_at),
    updatedAt: String(membershipRow.updated_at),
    memberName: String(memberRow.full_name),
    memberEmail: String(memberRow.email),
    memberPhone: memberRow.phone ? String(memberRow.phone) : null,
    memberCity: String(memberRow.city),
    planName: thisPlan.name,
    maxAdditionalMembers: thisPlan.maxAdditionalMembers,
    familyCount: familyMembers.length,
    familyMembers,
    daysRemaining: effStatus === 'active' ? daysUntil(endDate) : null,
    effectiveStatus: effStatus,
    eligibleForCashUpgrade,
    upgradePayablePaise,
  };
}

// =============================================================================
// PUBLIC CATALOG
// =============================================================================

export function listCities(): City[] {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM cities WHERE is_active = 1 ORDER BY is_launch_city DESC, name ASC').all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    state: String(r.state),
    isActive: Number(r.is_active) === 1,
    isLaunchCity: Number(r.is_launch_city) === 1,
  }));
}

export function listPlans(): MembershipPlan[] {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM membership_plans ORDER BY price_paise ASC').all() as Array<Record<string, unknown>>;
  return rows.map(mapPlan);
}

export function getPlan(code: PlanCode): MembershipPlan {
  const db = getDb();
  const row = db.prepare('SELECT * FROM membership_plans WHERE code = ?').get(code) as Record<string, unknown> | undefined;
  if (!row) throw new Error(`PLAN_NOT_FOUND:${code}`);
  return mapPlan(row);
}

export function listDiscountPolicies(): DiscountPolicy[] {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM discount_policies ORDER BY default_discount_pct DESC').all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    category: r.category as ServiceCategory,
    label: String(r.label),
    labelHi: String(r.label_hi),
    defaultDiscountPct: Number(r.default_discount_pct),
    notes: String(r.notes),
    isApproved: Number(r.is_approved) === 1,
  }));
}

export function listPartners(opts?: { includeInactive?: boolean; city?: string; type?: string; search?: string }): Partner[] {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM partners ORDER BY is_active DESC, name ASC').all() as Array<Record<string, unknown>>;
  return rows
    .map(mapPartner)
    .filter((p) => {
      if (!opts?.includeInactive && !p.isActive) return false;
      if (opts?.city && opts.city !== 'all' && p.city.toLowerCase() !== opts.city.toLowerCase()) return false;
      if (opts?.type && opts.type !== 'all' && p.partnerType !== opts.type) return false;
      if (opts?.search) {
        const q = opts.search.toLowerCase();
        const hay = `${p.name} ${p.address} ${p.city} ${p.servicesOffered.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
}

export function getPartnerById(id: string): Partner | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM partners WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  return row ? mapPartner(row) : null;
}

export function listServices(opts?: { includeInactive?: boolean; category?: string; partnerId?: string }): HealthcareService[] {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM healthcare_services ORDER BY category ASC, name ASC').all() as Array<Record<string, unknown>>;
  return rows
    .map(mapService)
    .filter((s) => {
      if (!opts?.includeInactive && !s.isActive) return false;
      if (opts?.category && opts.category !== 'all' && s.category !== opts.category) return false;
      if (opts?.partnerId && s.partnerId !== opts.partnerId) return false;
      return true;
    });
}

// =============================================================================
// USERS & AUTH
// =============================================================================

export function getUserById(id: string): SafeUser | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  return row ? mapUser(row) : null;
}

export function authenticateUser(email: string, password: string): SafeUser | null {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM users WHERE lower(email) = lower(?)')
    .get(email.trim()) as Record<string, unknown> | undefined;
  if (!row) return null;
  if (Number(row.is_active) !== 1) return null;
  if (!verifyPassword(password, String(row.password_hash))) return null;
  return mapUser(row);
}

export function registerMemberUser(params: {
  fullName: string;
  email: string;
  password: string;
  phone: string;
  city: string;
  source?: RecordSource;
}): { user: SafeUser; member: MemberProfile } {
  const db = getDb();
  return runInTx(db, () => {
    const email = params.email.trim().toLowerCase();
    const existing = db.prepare('SELECT id FROM users WHERE lower(email) = lower(?)').get(email);
    if (existing) throw new Error('EMAIL_ALREADY_EXISTS');

    const now = nowIso();
    const userId = generateId('usr');
    const memberId = generateId('mem');
    const source = params.source ?? 'app';

    db.prepare(`
      INSERT INTO users (id, email, password_hash, full_name, phone, role, partner_id, is_active, is_dev_account, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'member', NULL, 1, 0, ?, ?)
    `).run(userId, email, hashPassword(params.password), params.fullName.trim(), params.phone, now, now);

    db.prepare(`
      INSERT INTO members (id, user_id, full_name, email, phone, city, source, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(memberId, userId, params.fullName.trim(), email, params.phone, params.city.trim(), source, now, now);

    const user = getUserById(userId)!;
    writeAudit(db, user, 'MEMBER_REGISTERED', 'member', memberId, `New customer account registered: ${email}`);

    const memberRow = db.prepare('SELECT * FROM members WHERE id = ?').get(memberId) as Record<string, unknown>;
    return {
      user,
      member: {
        id: String(memberRow.id),
        userId: String(memberRow.user_id),
        fullName: String(memberRow.full_name),
        email: String(memberRow.email),
        phone: memberRow.phone ? String(memberRow.phone) : null,
        city: String(memberRow.city),
        address: null,
        dateOfBirth: null,
        age: null,
        gender: null,
        bloodGroup: null,
        source,
        createdAt: now,
        updatedAt: now,
      },
    };
  });
}

// =============================================================================
// MEMBER PORTAL
// =============================================================================

export function getMemberProfileByUserId(userId: string): MemberProfile | null {
  const db = getDb();
  const r = db.prepare('SELECT * FROM members WHERE user_id = ?').get(userId) as Record<string, unknown> | undefined;
  if (!r) return null;
  return {
    id: String(r.id),
    userId: String(r.user_id),
    fullName: String(r.full_name),
    email: String(r.email),
    phone: r.phone ? String(r.phone) : null,
    city: String(r.city),
    address: r.address ? String(r.address) : null,
    dateOfBirth: r.date_of_birth ? String(r.date_of_birth) : null,
    age: r.age !== null ? Number(r.age) : null,
    gender: (r.gender as MemberProfile['gender']) ?? null,
    bloodGroup: r.blood_group ? String(r.blood_group) : null,
    source: r.source as RecordSource,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

export function getOrCreateMemberProfileForUser(user: SafeUser): MemberProfile {
  const existing = getMemberProfileByUserId(user.id);
  if (existing) return existing;
  const db = getDb();
  const now = nowIso();
  const memberId = generateId('mem');
  db.prepare(`
    INSERT INTO members (id, user_id, full_name, email, phone, city, source, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'Indore', 'app', ?, ?)
  `).run(memberId, user.id, user.fullName, user.email, user.phone, now, now);
  return getMemberProfileByUserId(user.id)!;
}

export function updateMemberProfile(
  user: SafeUser,
  patch: Partial<{
    fullName: string;
    phone: string;
    city: string;
    address: string | null;
    dateOfBirth: string | null;
    age: number | null;
    gender: 'male' | 'female' | 'other' | null;
    bloodGroup: string | null;
  }>
): MemberProfile {
  const db = getDb();
  const profile = getOrCreateMemberProfileForUser(user);
  const now = nowIso();
  runInTx(db, () => {
    db.prepare(`
      UPDATE members
      SET full_name = COALESCE(?, full_name),
          phone = COALESCE(?, phone),
          city = COALESCE(?, city),
          address = CASE WHEN ? THEN ? ELSE address END,
          date_of_birth = CASE WHEN ? THEN ? ELSE date_of_birth END,
          age = CASE WHEN ? THEN ? ELSE age END,
          gender = CASE WHEN ? THEN ? ELSE gender END,
          blood_group = CASE WHEN ? THEN ? ELSE blood_group END,
          updated_at = ?
      WHERE id = ?
    `).run(
      patch.fullName ?? null,
      patch.phone ?? null,
      patch.city ?? null,
      patch.address !== undefined ? 1 : 0,
      patch.address ?? null,
      patch.dateOfBirth !== undefined ? 1 : 0,
      patch.dateOfBirth ?? null,
      patch.age !== undefined ? 1 : 0,
      patch.age ?? null,
      patch.gender !== undefined ? 1 : 0,
      patch.gender ?? null,
      patch.bloodGroup !== undefined ? 1 : 0,
      patch.bloodGroup ?? null,
      now,
      profile.id
    );
    if (patch.fullName || patch.phone) {
      db.prepare(`
        UPDATE users SET full_name = COALESCE(?, full_name), phone = COALESCE(?, phone), updated_at = ? WHERE id = ?
      `).run(patch.fullName ?? null, patch.phone ?? null, now, user.id);
    }
    writeAudit(db, user, 'MEMBER_PROFILE_UPDATED', 'member', profile.id, `Updated profile for ${profile.email}`);
  });
  return getMemberProfileByUserId(user.id)!;
}

export function getActiveOrLatestMembershipForUser(userId: string): MembershipSummary | null {
  const db = getDb();
  const profile = getMemberProfileByUserId(userId);
  if (!profile) return null;
  const row = db
    .prepare(
      `SELECT * FROM memberships
       WHERE member_id = ?
       ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'pending_payment' THEN 1 ELSE 2 END, created_at DESC
       LIMIT 1`
    )
    .get(profile.id) as Record<string, unknown> | undefined;
  return row ? buildMembershipSummary(db, row) : null;
}

export function getMembershipSummaryById(id: string): MembershipSummary | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM memberships WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  return row ? buildMembershipSummary(db, row) : null;
}

export function addFamilyMemberForUser(
  user: SafeUser,
  data: {
    fullName: string;
    relation: FamilyMember['relation'];
    age?: number | null;
    gender?: FamilyMember['gender'];
    phone?: string | null;
    bloodGroup?: string | null;
  }
): FamilyMember {
  const db = getDb();
  return runInTx(db, () => {
    const profile = getMemberProfileByUserId(user.id);
    if (!profile) throw new Error('MEMBER_NOT_FOUND');

    const ms = db
      .prepare("SELECT * FROM memberships WHERE member_id = ? AND status = 'active' LIMIT 1")
      .get(profile.id) as Record<string, unknown> | undefined;
    if (!ms) throw new Error('NO_ACTIVE_MEMBERSHIP');
    if (isExpired(ms.end_date ? String(ms.end_date) : null)) throw new Error('MEMBERSHIP_EXPIRED');
    if (ms.plan_code !== 'family') throw new Error('FAMILY_PLAN_REQUIRED');

    const plan = getPlan('family');
    const countRow = db
      .prepare('SELECT COUNT(*) AS cnt FROM family_members WHERE membership_id = ? AND is_active = 1')
      .get(String(ms.id)) as { cnt: number };
    if (Number(countRow.cnt) >= plan.maxAdditionalMembers) {
      throw new Error(`FAMILY_LIMIT_REACHED:${plan.maxAdditionalMembers}`);
    }

    // Prevent duplicate dependent name+relation on same card
    const dup = db
      .prepare(
        'SELECT id FROM family_members WHERE membership_id = ? AND is_active = 1 AND lower(full_name) = lower(?) AND relation = ?'
      )
      .get(String(ms.id), data.fullName.trim(), data.relation);
    if (dup) throw new Error('DUPLICATE_FAMILY_MEMBER');

    const id = generateId('fam');
    const now = nowIso();
    db.prepare(`
      INSERT INTO family_members (id, membership_id, full_name, relation, age, gender, phone, blood_group, is_active, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `).run(
      id,
      String(ms.id),
      data.fullName.trim(),
      data.relation,
      data.age ?? null,
      data.gender ?? null,
      data.phone ?? null,
      data.bloodGroup ?? null,
      now
    );

    writeAudit(
      db,
      user,
      'FAMILY_MEMBER_ADDED',
      'family_member',
      id,
      `Added dependent ${data.fullName.trim()} (${data.relation}) to ${String(ms.card_number)}`
    );

    return {
      id,
      membershipId: String(ms.id),
      fullName: data.fullName.trim(),
      relation: data.relation,
      age: data.age ?? null,
      gender: data.gender ?? null,
      phone: data.phone ?? null,
      bloodGroup: data.bloodGroup ?? null,
      isActive: true,
      createdAt: now,
    };
  });
}

export function removeFamilyMemberForUser(user: SafeUser, familyMemberId: string): void {
  const db = getDb();
  runInTx(db, () => {
    const profile = getMemberProfileByUserId(user.id);
    if (!profile) throw new Error('MEMBER_NOT_FOUND');

    const row = db
      .prepare(
        `SELECT fm.id, fm.full_name, ms.member_id, ms.card_number
         FROM family_members fm
         JOIN memberships ms ON ms.id = fm.membership_id
         WHERE fm.id = ? AND fm.is_active = 1`
      )
      .get(familyMemberId) as Record<string, unknown> | undefined;
    if (!row) throw new Error('FAMILY_MEMBER_NOT_FOUND');
    if (String(row.member_id) !== profile.id && user.role !== 'super_admin' && user.role !== 'admin') {
      throw new Error('FORBIDDEN');
    }

    db.prepare('UPDATE family_members SET is_active = 0 WHERE id = ?').run(familyMemberId);
    writeAudit(
      db,
      user,
      'FAMILY_MEMBER_REMOVED',
      'family_member',
      familyMemberId,
      `Removed dependent ${String(row.full_name)} from ${String(row.card_number)}`
    );
  });
}

export function listMemberPayments(userId: string): { payments: PaymentRecord[]; receipts: CashReceipt[] } {
  const db = getDb();
  const profile = getMemberProfileByUserId(userId);
  if (!profile) return { payments: [], receipts: [] };
  const payRows = db
    .prepare(
      `SELECT p.*, u1.full_name AS recorded_by_name, u2.full_name AS approved_by_name, ms.card_number
       FROM payments p
       LEFT JOIN users u1 ON u1.id = p.recorded_by
       LEFT JOIN users u2 ON u2.id = p.approved_by
       LEFT JOIN memberships ms ON ms.id = p.membership_id
       WHERE p.member_id = ?
       ORDER BY p.created_at DESC`
    )
    .all(profile.id) as Array<Record<string, unknown>>;

  const recRows = db
    .prepare(
      `SELECT r.*, u.full_name AS received_by_name
       FROM cash_receipts r
       LEFT JOIN users u ON u.id = r.received_by
       WHERE r.member_id = ?
       ORDER BY r.issued_at DESC`
    )
    .all(profile.id) as Array<Record<string, unknown>>;

  return {
    payments: payRows.map(mapPayment),
    receipts: recRows.map((r) => ({
      id: String(r.id),
      receiptNumber: String(r.receipt_number),
      paymentId: String(r.payment_id),
      membershipId: String(r.membership_id),
      memberId: String(r.member_id),
      purpose: r.purpose as CashReceipt['purpose'],
      planCode: r.plan_code as PlanCode,
      amountPaise: Number(r.amount_paise),
      receivedBy: String(r.received_by),
      receivedByName: String(r.received_by_name || 'Staff'),
      notes: r.notes ? String(r.notes) : null,
      issuedAt: String(r.issued_at),
    })),
  };
}

// =============================================================================
// ONLINE PAYMENT (RAZORPAY) — STRICTLY INDIVIDUAL MEMBERSHIP ONLY
// =============================================================================

export function logBlockedOnlineFamilyAttempt(user: SafeUser, attemptedPlan: string): void {
  const db = getDb();
  writeAudit(
    db,
    user,
    'ONLINE_FAMILY_CHECKOUT_BLOCKED',
    'payment_policy',
    null,
    `Blocked online checkout attempt for disallowed plan '${attemptedPlan}'. Only Individual is allowed online.`,
    { attemptedPlan }
  );
}

export function createPendingOnlineIndividualPayment(params: {
  user: SafeUser;
  orderId: string;
  amountPaise: number;
  simulated: boolean;
  idempotencyKey?: string;
}): { payment: PaymentRecord; membership: MembershipSummary } {
  const db = getDb();
  return runInTx(db, () => {
    const profile = getOrCreateMemberProfileForUser(params.user);
    const active = db
      .prepare("SELECT * FROM memberships WHERE member_id = ? AND status = 'active' LIMIT 1")
      .get(profile.id) as Record<string, unknown> | undefined;
    if (active && !isExpired(active.end_date ? String(active.end_date) : null)) {
      throw new Error('ALREADY_ACTIVE_MEMBERSHIP');
    }

    if (params.idempotencyKey) {
      const existingPay = db
        .prepare('SELECT * FROM payments WHERE idempotency_key = ?')
        .get(params.idempotencyKey) as Record<string, unknown> | undefined;
      if (existingPay) {
        // Strict ownership check: NEVER leak another member's order/membership via idempotency replay!
        if (String(existingPay.member_id) !== profile.id) {
          throw new Error('IDEMPOTENCY_KEY_CONFLICT');
        }
        const ms = getMembershipSummaryById(String(existingPay.membership_id))!;
        return { payment: mapPayment(existingPay), membership: ms };
      }
    }

    const now = nowIso();
    // Reuse an existing pending_payment Individual membership if one exists
    let msRow = db
      .prepare("SELECT * FROM memberships WHERE member_id = ? AND status = 'pending_payment' AND plan_code = 'individual' LIMIT 1")
      .get(profile.id) as Record<string, unknown> | undefined;

    if (!msRow) {
      const msId = generateId('ms');
      const cardNumber = generateCardNumber();
      const qrToken = generateQrToken(cardNumber);
      db.prepare(`
        INSERT INTO memberships (
          id, member_id, card_number, qr_token, plan_code, status, start_date, end_date,
          total_collected_paise, source, is_estimated, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'individual', 'pending_payment', NULL, NULL, 0, 'app', 0, ?, ?, ?)
      `).run(msId, profile.id, cardNumber, qrToken, params.user.id, now, now);
      msRow = db.prepare('SELECT * FROM memberships WHERE id = ?').get(msId) as Record<string, unknown>;
    }

    const payId = generateId('pay');
    db.prepare(`
      INSERT INTO payments (
        id, membership_id, member_id, kind, method, status, plan_code, amount_paise, currency,
        idempotency_key, razorpay_order_id, is_simulated, notes, source, created_at
      ) VALUES (?, ?, ?, 'new_membership', 'razorpay', 'pending', 'individual', ?, 'INR', ?, ?, ?, ?, 'app', ?)
    `).run(
      payId,
      String(msRow.id),
      profile.id,
      params.amountPaise,
      params.idempotencyKey ?? null,
      params.orderId,
      params.simulated ? 1 : 0,
      params.simulated ? 'DEV SIMULATED Razorpay order (not a real charge).' : 'Razorpay online Individual order.',
      now
    );

    db.prepare(`
      INSERT INTO payment_events (id, payment_id, provider, event_type, external_event_id, payload_json, created_at)
      VALUES (?, ?, 'razorpay', 'order.created', ?, ?, ?)
    `).run(
      generateId('pevt'),
      payId,
      `order_created:${params.orderId}`,
      JSON.stringify({ orderId: params.orderId, amountPaise: params.amountPaise, planCode: 'individual', simulated: params.simulated }),
      now
    );

    const payRow = db.prepare('SELECT * FROM payments WHERE id = ?').get(payId) as Record<string, unknown>;
    return { payment: mapPayment(payRow), membership: buildMembershipSummary(db, msRow) };
  });
}

export function getPaymentByRazorpayOrderId(orderId: string): PaymentRecord | null {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM payments WHERE razorpay_order_id = ?')
    .get(orderId) as Record<string, unknown> | undefined;
  return row ? mapPayment(row) : null;
}

export function captureVerifiedOnlineIndividualPayment(params: {
  orderId: string;
  paymentId: string;
  externalEventId?: string;
  actor: SafeUser | null;
  verifiedVia: 'checkout_verify' | 'webhook';
  rawEventPayload?: Record<string, unknown>;
}): { alreadyCaptured: boolean; payment: PaymentRecord; membership: MembershipSummary } {
  const db = getDb();
  return runInTx(db, () => {
    const payRow = db
      .prepare('SELECT * FROM payments WHERE razorpay_order_id = ?')
      .get(params.orderId) as Record<string, unknown> | undefined;
    if (!payRow) throw new Error('PAYMENT_ORDER_NOT_FOUND');

    // Enforce Individual-only invariant even at capture time!
    if (payRow.plan_code !== 'individual' || payRow.kind !== 'new_membership') {
      throw new Error('POLICY_VIOLATION_ONLINE_INDIVIDUAL_ONLY');
    }

    const now = nowIso();
    // Idempotency guard: if already captured, return existing record cleanly (and audit mismatched gateway payment ID)
    if (payRow.status === 'captured') {
      if (payRow.razorpay_payment_id && String(payRow.razorpay_payment_id) !== params.paymentId) {
        writeAudit(
          db,
          params.actor,
          'PAYMENT_ID_MISMATCH_IGNORED',
          'payment',
          String(payRow.id),
          `Ignored duplicate capture for ${params.orderId}: existing payment_id=${String(payRow.razorpay_payment_id)}, received=${params.paymentId}.`,
          { orderId: params.orderId, existingPaymentId: payRow.razorpay_payment_id, receivedPaymentId: params.paymentId }
        );
      }
      if (params.externalEventId) {
        const dup = db
          .prepare('SELECT id FROM payment_events WHERE external_event_id = ?')
          .get(params.externalEventId);
        if (!dup) {
          db.prepare(`
            INSERT INTO payment_events (id, payment_id, provider, event_type, external_event_id, payload_json, created_at)
            VALUES (?, ?, 'razorpay', 'payment.captured.duplicate_ignored', ?, ?, ?)
          `).run(
            generateId('pevt'),
            String(payRow.id),
            params.externalEventId,
            JSON.stringify(params.rawEventPayload ?? {}),
            now
          );
        }
      }
      return {
        alreadyCaptured: true,
        payment: mapPayment(payRow),
        membership: getMembershipSummaryById(String(payRow.membership_id))!,
      };
    }

    const plan = getPlan('individual');
    const endDate = addDaysIso(now, plan.validityDays);

    // F-07 FIX: Guard against two different pending orders capturing against the same membership
    const targetMs = db.prepare('SELECT status, end_date FROM memberships WHERE id = ?').get(String(payRow.membership_id)) as { status: string; end_date: string | null };
    if (targetMs.status === 'active' && !isExpired(targetMs.end_date)) {
      throw new Error('MEMBERSHIP_ALREADY_ACTIVE_DUPLICATE_PAYMENT');
    }

    const upd = db.prepare(`
      UPDATE payments
      SET status = 'captured',
          razorpay_payment_id = ?,
          captured_at = ?
      WHERE id = ? AND status IN ('pending', 'authorized')
    `).run(params.paymentId, now, String(payRow.id));

    if (Number(upd.changes) === 0) {
      const latest = db.prepare('SELECT * FROM payments WHERE id = ?').get(String(payRow.id)) as Record<string, unknown>;
      if (latest.status === 'captured') {
        return {
          alreadyCaptured: true,
          payment: mapPayment(latest),
          membership: getMembershipSummaryById(String(payRow.membership_id))!,
        };
      }
      // F-01 FIX: NEVER report alreadyCaptured:true for a failed/rejected/refunded payment!
      throw new Error(`PAYMENT_INVALID_STATE_FOR_CAPTURE:${String(latest.status)}`);
    }

    db.prepare(`
      UPDATE memberships
      SET status = 'active',
          start_date = ?,
          end_date = ?,
          total_collected_paise = total_collected_paise + ?,
          updated_at = ?
      WHERE id = ?
    `).run(now, endDate, Number(payRow.amount_paise), now, String(payRow.membership_id));

    const eventKey = params.externalEventId || `capture:${params.verifiedVia}:${params.paymentId}`;
    const existingEvt = db.prepare('SELECT id FROM payment_events WHERE external_event_id = ?').get(eventKey);
    if (!existingEvt) {
      db.prepare(`
        INSERT INTO payment_events (id, payment_id, provider, event_type, external_event_id, payload_json, created_at)
        VALUES (?, ?, 'razorpay', 'payment.captured', ?, ?, ?)
      `).run(
        generateId('pevt'),
        String(payRow.id),
        eventKey,
        JSON.stringify({ verifiedVia: params.verifiedVia, ...(params.rawEventPayload ?? {}) }),
        now
      );
    }

    writeAudit(
      db,
      params.actor,
      Number(payRow.is_simulated) === 1 ? 'ONLINE_PAYMENT_CAPTURED_SIMULATED' : 'ONLINE_PAYMENT_CAPTURED',
      'payment',
      String(payRow.id),
      `Individual membership activated via ${params.verifiedVia} (${params.orderId}).`,
      { orderId: params.orderId, razorpayPaymentId: params.paymentId, simulated: Number(payRow.is_simulated) === 1 }
    );

    const updatedPay = db.prepare('SELECT * FROM payments WHERE id = ?').get(String(payRow.id)) as Record<string, unknown>;
    return {
      alreadyCaptured: false,
      payment: mapPayment(updatedPay),
      membership: getMembershipSummaryById(String(payRow.membership_id))!,
    };
  });
}

export function markOnlinePaymentFailed(params: {
  orderId: string;
  externalEventId?: string;
  reason?: string;
}): void {
  const db = getDb();
  runInTx(db, () => {
    const payRow = db
      .prepare('SELECT * FROM payments WHERE razorpay_order_id = ?')
      .get(params.orderId) as Record<string, unknown> | undefined;
    if (!payRow || payRow.status === 'captured') return;

    const now = nowIso();
    db.prepare(`UPDATE payments SET status = 'failed', notes = COALESCE(notes, '') || ? WHERE id = ?`).run(
      params.reason ? ` | Failed: ${params.reason}` : ' | Failed via webhook',
      String(payRow.id)
    );
    const evtKey = params.externalEventId || `failed:${params.orderId}:${now}`;
    const existing = db.prepare('SELECT id FROM payment_events WHERE external_event_id = ?').get(evtKey);
    if (!existing) {
      db.prepare(`
        INSERT INTO payment_events (id, payment_id, provider, event_type, external_event_id, payload_json, created_at)
        VALUES (?, ?, 'razorpay', 'payment.failed', ?, ?, ?)
      `).run(generateId('pevt'), String(payRow.id), evtKey, JSON.stringify({ reason: params.reason }), now);
    }
  });
}

export function recordWebhookAnomalyAudit(params: {
  action: string;
  entityId: string | null;
  summary: string;
  metadata?: Record<string, unknown>;
}): void {
  const db = getDb();
  writeAudit(db, null, params.action, 'payment_webhook', params.entityId, params.summary, params.metadata ?? {});
}

// =============================================================================
// CASH WORKFLOWS (DIRECT REGISTRATION, UPGRADE, CONFIRM, REJECT, REVERSE)
// =============================================================================

export function createDirectCashMembership(params: {
  staff: SafeUser;
  fullName: string;
  email: string;
  phone: string;
  city: string;
  planCode: PlanCode;
  paymentMode: 'cash_confirmed' | 'pending_cash';
  amountPaise?: number;
  notes?: string;
  idempotencyKey?: string;
  source?: RecordSource;
}): { membership: MembershipSummary; payment: PaymentRecord; receipt: CashReceipt | null } {
  const db = getDb();
  return runInTx(db, () => {
    if (params.idempotencyKey) {
      const existingPay = db
        .prepare('SELECT * FROM payments WHERE idempotency_key = ?')
        .get(params.idempotencyKey) as Record<string, unknown> | undefined;
      if (existingPay) {
        const existingMember = db.prepare('SELECT email FROM members WHERE id = ?').get(String(existingPay.member_id)) as { email: string } | undefined;
        if (!existingMember || existingMember.email.toLowerCase() !== params.email.trim().toLowerCase()) {
          throw new Error('IDEMPOTENCY_KEY_CONFLICT');
        }
        const rec = db
          .prepare('SELECT r.*, u.full_name AS received_by_name FROM cash_receipts r LEFT JOIN users u ON u.id = r.received_by WHERE r.payment_id = ?')
          .get(String(existingPay.id)) as Record<string, unknown> | undefined;
        return {
          membership: getMembershipSummaryById(String(existingPay.membership_id))!,
          payment: mapPayment(existingPay),
          receipt: rec
            ? {
                id: String(rec.id),
                receiptNumber: String(rec.receipt_number),
                paymentId: String(rec.payment_id),
                membershipId: String(rec.membership_id),
                memberId: String(rec.member_id),
                purpose: rec.purpose as CashReceipt['purpose'],
                planCode: rec.plan_code as PlanCode,
                amountPaise: Number(rec.amount_paise),
                receivedBy: String(rec.received_by),
                receivedByName: String(rec.received_by_name || params.staff.fullName),
                notes: rec.notes ? String(rec.notes) : null,
                issuedAt: String(rec.issued_at),
              }
            : null,
        };
      }
    }

    const plan = getPlan(params.planCode);
    const expectedPaise = plan.pricePaise;
    if (params.amountPaise !== undefined && params.amountPaise !== expectedPaise) {
      throw new Error(`AMOUNT_MISMATCH:expected_${expectedPaise}_got_${params.amountPaise}`);
    }

    const now = nowIso();
    const email = params.email.trim().toLowerCase();
    const source = params.source ?? 'app';

    // Find or create user & member
    let userRow = db
      .prepare('SELECT * FROM users WHERE lower(email) = lower(?)')
      .get(email) as Record<string, unknown> | undefined;
    let userId: string;
    if (!userRow) {
      userId = generateId('usr');
      // Random unguessable temp password for walk-in cash customers until they reset/set password
      const randomPw = generateId('walkin');
      db.prepare(`
        INSERT INTO users (id, email, password_hash, full_name, phone, role, partner_id, is_active, is_dev_account, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 'member', NULL, 1, 0, ?, ?)
      `).run(userId, email, hashPassword(randomPw), params.fullName.trim(), params.phone, now, now);
    } else {
      if (String(userRow.role) !== 'member') {
        throw new Error('STAFF_EMAIL_CANNOT_BE_MEMBER');
      }
      userId = String(userRow.id);
    }

    let memberRow = db
      .prepare('SELECT * FROM members WHERE user_id = ?')
      .get(userId) as Record<string, unknown> | undefined;
    let memberId: string;
    if (!memberRow) {
      memberId = generateId('mem');
      db.prepare(`
        INSERT INTO members (id, user_id, full_name, email, phone, city, source, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(memberId, userId, params.fullName.trim(), email, params.phone, params.city.trim(), source, now, now);
    } else {
      memberId = String(memberRow.id);
    }

    // Prevent duplicate active membership
    const existingActive = db
      .prepare("SELECT * FROM memberships WHERE member_id = ? AND status = 'active' LIMIT 1")
      .get(memberId) as Record<string, unknown> | undefined;
    if (existingActive && !isExpired(existingActive.end_date ? String(existingActive.end_date) : null)) {
      throw new Error('ALREADY_ACTIVE_MEMBERSHIP');
    }

    const isConfirmed = params.paymentMode === 'cash_confirmed';
    const msId = generateId('ms');
    const cardNumber = generateCardNumber();
    const qrToken = generateQrToken(cardNumber);
    const startDate = isConfirmed ? now : null;
    const endDate = isConfirmed ? addDaysIso(now, plan.validityDays) : null;

    db.prepare(`
      INSERT INTO memberships (
        id, member_id, card_number, qr_token, plan_code, status, start_date, end_date,
        total_collected_paise, source, is_estimated, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
    `).run(
      msId,
      memberId,
      cardNumber,
      qrToken,
      params.planCode,
      isConfirmed ? 'active' : 'pending_payment',
      startDate,
      endDate,
      isConfirmed ? expectedPaise : 0,
      source,
      params.staff.id,
      now,
      now
    );

    const payId = generateId('pay');
    const receiptNumber = isConfirmed ? generateReceiptNumber() : null;

    db.prepare(`
      INSERT INTO payments (
        id, membership_id, member_id, kind, method, status, plan_code, amount_paise, currency,
        idempotency_key, receipt_number, recorded_by, approved_by, is_simulated, notes, source, created_at, captured_at
      ) VALUES (?, ?, ?, 'new_membership', 'cash', ?, ?, ?, 'INR', ?, ?, ?, ?, 0, ?, ?, ?, ?)
    `).run(
      payId,
      msId,
      memberId,
      isConfirmed ? 'captured' : 'pending',
      params.planCode,
      expectedPaise,
      params.idempotencyKey ?? null,
      receiptNumber,
      params.staff.id,
      isConfirmed ? params.staff.id : null,
      params.notes ?? (isConfirmed ? 'Direct cash registration confirmed.' : 'Cash registration pending collection.'),
      source,
      now,
      isConfirmed ? now : null
    );

    let receipt: CashReceipt | null = null;
    if (isConfirmed && receiptNumber) {
      const receiptId = generateId('rcpt');
      db.prepare(`
        INSERT INTO cash_receipts (
          id, receipt_number, payment_id, membership_id, member_id, purpose, plan_code, amount_paise, received_by, notes, issued_at
        ) VALUES (?, ?, ?, ?, ?, 'new_membership', ?, ?, ?, ?, ?)
      `).run(receiptId, receiptNumber, payId, msId, memberId, params.planCode, expectedPaise, params.staff.id, params.notes ?? null, now);
      receipt = {
        id: receiptId,
        receiptNumber,
        paymentId: payId,
        membershipId: msId,
        memberId,
        purpose: 'new_membership',
        planCode: params.planCode,
        amountPaise: expectedPaise,
        receivedBy: params.staff.id,
        receivedByName: params.staff.fullName,
        notes: params.notes ?? null,
        issuedAt: now,
      };
    }

    db.prepare(`
      INSERT INTO payment_events (id, payment_id, provider, event_type, external_event_id, payload_json, created_at)
      VALUES (?, ?, 'cash', ?, ?, ?, ?)
    `).run(
      generateId('pevt'),
      payId,
      isConfirmed ? 'cash.confirmed' : 'cash.pending_created',
      `cash:${payId}`,
      JSON.stringify({ planCode: params.planCode, amountPaise: expectedPaise, staffId: params.staff.id }),
      now
    );

    writeAudit(
      db,
      params.staff,
      isConfirmed ? 'CASH_MEMBERSHIP_CONFIRMED' : 'CASH_MEMBERSHIP_PENDING',
      'membership',
      msId,
      `${params.staff.fullName} registered ${params.planCode} pass (${cardNumber}) via cash (${isConfirmed ? 'confirmed' : 'pending'}).`,
      { paymentId: payId, amountPaise: expectedPaise, receiptNumber }
    );

    const payRow = db.prepare('SELECT * FROM payments WHERE id = ?').get(payId) as Record<string, unknown>;
    return {
      membership: getMembershipSummaryById(msId)!,
      payment: mapPayment(payRow),
      receipt,
    };
  });
}

/**
 * CRITICAL BUSINESS RULE:
 * Upgrades an active Individual membership to Family by collecting ONLY the cash difference
 * (e.g. ₹999 - ₹499 = ₹500). NEVER overwrites the original online Razorpay payment!
 * Preserves existing end_date validity! Atomic transaction with idempotency protection!
 */
export function upgradeIndividualToFamilyByCash(params: {
  staff: SafeUser;
  membershipId: string;
  cashConfirmed: boolean;
  collectedAmountPaise?: number;
  notes?: string;
  idempotencyKey?: string;
}): { membership: MembershipSummary; payment: PaymentRecord; upgrade: MembershipUpgrade; receipt: CashReceipt } {
  if (!params.cashConfirmed) {
    throw new Error('CASH_NOT_CONFIRMED');
  }
  const db = getDb();
  return runInTx(db, () => {
    if (params.idempotencyKey) {
      const existingPay = db
        .prepare('SELECT * FROM payments WHERE idempotency_key = ?')
        .get(params.idempotencyKey) as Record<string, unknown> | undefined;
      if (existingPay) {
        if (String(existingPay.membership_id) !== params.membershipId) {
          throw new Error('IDEMPOTENCY_KEY_CONFLICT');
        }
        const upg = db
          .prepare('SELECT u.*, st.full_name AS processed_by_name FROM membership_upgrades u LEFT JOIN users st ON st.id = u.processed_by WHERE u.upgrade_payment_id = ?')
          .get(String(existingPay.id)) as Record<string, unknown>;
        const rec = db
          .prepare('SELECT r.*, st.full_name AS received_by_name FROM cash_receipts r LEFT JOIN users st ON st.id = r.received_by WHERE r.payment_id = ?')
          .get(String(existingPay.id)) as Record<string, unknown>;
        return {
          membership: getMembershipSummaryById(String(existingPay.membership_id))!,
          payment: mapPayment(existingPay),
          upgrade: {
            id: String(upg.id),
            membershipId: String(upg.membership_id),
            fromPlan: 'individual',
            toPlan: 'family',
            originalPaymentId: upg.original_payment_id ? String(upg.original_payment_id) : null,
            upgradePaymentId: String(upg.upgrade_payment_id),
            previousPaidPaise: Number(upg.previous_paid_paise),
            targetPlanPricePaise: Number(upg.target_plan_price_paise),
            incrementalAmountPaise: Number(upg.incremental_amount_paise),
            preservedEndDate: upg.preserved_end_date ? String(upg.preserved_end_date) : null,
            processedBy: String(upg.processed_by),
            processedByName: upg.processed_by_name ? String(upg.processed_by_name) : null,
            createdAt: String(upg.created_at),
          },
          receipt: {
            id: String(rec.id),
            receiptNumber: String(rec.receipt_number),
            paymentId: String(rec.payment_id),
            membershipId: String(rec.membership_id),
            memberId: String(rec.member_id),
            purpose: 'upgrade',
            planCode: 'family',
            amountPaise: Number(rec.amount_paise),
            receivedBy: String(rec.received_by),
            receivedByName: String(rec.received_by_name || params.staff.fullName),
            notes: rec.notes ? String(rec.notes) : null,
            issuedAt: String(rec.issued_at),
          },
        };
      }
    }

    const ms = db
      .prepare('SELECT * FROM memberships WHERE id = ?')
      .get(params.membershipId) as Record<string, unknown> | undefined;
    if (!ms) throw new Error('MEMBERSHIP_NOT_FOUND');
    if (ms.plan_code !== 'individual') throw new Error('ALREADY_FAMILY_OR_NOT_INDIVIDUAL');
    if (ms.status !== 'active') throw new Error('MEMBERSHIP_NOT_ACTIVE');
    if (isExpired(ms.end_date ? String(ms.end_date) : null)) throw new Error('MEMBERSHIP_EXPIRED');

    const indPlan = getPlan('individual');
    const famPlan = getPlan('family');

    // Sum actual captured/reversed net payments for this membership (respects full & partial refunds)
    const netPaidRow = db
      .prepare("SELECT COALESCE(SUM(amount_paise), 0) AS net_paid FROM payments WHERE membership_id = ? AND status IN ('captured', 'refunded', 'reversed')")
      .get(params.membershipId) as { net_paid: number };
    const previousPaidPaise = Number(netPaidRow.net_paid);

    const originalPayment = db
      .prepare(
        `SELECT id FROM payments
         WHERE membership_id = ? AND kind = 'new_membership' AND status = 'captured'
         ORDER BY captured_at ASC, created_at ASC LIMIT 1`
      )
      .get(params.membershipId) as { id: string } | undefined;

    const deltaPaise = calculateUpgradeDeltaPaise({
      targetFamilyPricePaise: famPlan.pricePaise,
      baseIndividualPricePaise: indPlan.pricePaise,
      actualPaidOnIndividualPaise: previousPaidPaise,
    });

    if (deltaPaise <= 0) {
      throw new Error('NO_UPGRADE_DELTA_PAYABLE');
    }
    if (params.collectedAmountPaise !== undefined && params.collectedAmountPaise !== deltaPaise) {
      throw new Error(`UPGRADE_AMOUNT_MISMATCH:expected_${deltaPaise}_got_${params.collectedAmountPaise}`);
    }

    const now = nowIso();
    const payId = generateId('pay');
    const receiptNumber = generateReceiptNumber();
    const preservedEndDate = ms.end_date ? String(ms.end_date) : null;

    // 1. Insert DISTINCT cash upgrade payment row (NEVER touch original online payment!)
    db.prepare(`
      INSERT INTO payments (
        id, membership_id, member_id, kind, method, status, plan_code, amount_paise, currency,
        idempotency_key, receipt_number, reference_payment_id, recorded_by, approved_by,
        is_simulated, notes, source, created_at, captured_at
      ) VALUES (?, ?, ?, 'upgrade', 'cash', 'captured', 'family', ?, 'INR', ?, ?, ?, ?, ?, 0, ?, 'app', ?, ?)
    `).run(
      payId,
      params.membershipId,
      String(ms.member_id),
      deltaPaise,
      params.idempotencyKey ?? null,
      receiptNumber,
      originalPayment?.id ?? null,
      params.staff.id,
      params.staff.id,
      params.notes ?? `Individual→Family cash upgrade difference (preserved validity).`,
      now,
      now
    );

    // 2. Insert cash receipt
    const receiptId = generateId('rcpt');
    db.prepare(`
      INSERT INTO cash_receipts (
        id, receipt_number, payment_id, membership_id, member_id, purpose, plan_code, amount_paise, received_by, notes, issued_at
      ) VALUES (?, ?, ?, ?, ?, 'upgrade', 'family', ?, ?, ?, ?)
    `).run(receiptId, receiptNumber, payId, params.membershipId, String(ms.member_id), deltaPaise, params.staff.id, params.notes ?? null, now);

    // 3. Insert membership_upgrades ledger record
    const upgradeId = generateId('upg');
    db.prepare(`
      INSERT INTO membership_upgrades (
        id, membership_id, from_plan, to_plan, original_payment_id, upgrade_payment_id,
        previous_paid_paise, target_plan_price_paise, incremental_amount_paise,
        preserved_end_date, processed_by, created_at
      ) VALUES (?, ?, 'individual', 'family', ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      upgradeId,
      params.membershipId,
      originalPayment?.id ?? null,
      payId,
      previousPaidPaise,
      famPlan.pricePaise,
      deltaPaise,
      preservedEndDate,
      params.staff.id,
      now
    );

    // 4. Upgrade membership plan_code to 'family' while PRESERVING end_date!
    db.prepare(`
      UPDATE memberships
      SET plan_code = 'family',
          total_collected_paise = total_collected_paise + ?,
          updated_at = ?
      WHERE id = ?
    `).run(deltaPaise, now, params.membershipId);

    // 5. Log payment event & audit log
    db.prepare(`
      INSERT INTO payment_events (id, payment_id, provider, event_type, external_event_id, payload_json, created_at)
      VALUES (?, ?, 'cash', 'upgrade.captured', ?, ?, ?)
    `).run(
      generateId('pevt'),
      payId,
      `upgrade:${upgradeId}`,
      JSON.stringify({ previousPaidPaise, targetFamilyPaise: famPlan.pricePaise, deltaPaise, preservedEndDate }),
      now
    );

    writeAudit(
      db,
      params.staff,
      'MEMBERSHIP_UPGRADED_CASH',
      'membership',
      params.membershipId,
      `Upgraded ${String(ms.card_number)} Individual→Family on cash receipt ${receiptNumber} (delta: ${deltaPaise} paise; original payment preserved).`,
      { upgradeId, paymentId: payId, previousPaidPaise, deltaPaise, preservedEndDate }
    );

    const payRow = db.prepare('SELECT * FROM payments WHERE id = ?').get(payId) as Record<string, unknown>;
    return {
      membership: getMembershipSummaryById(params.membershipId)!,
      payment: mapPayment(payRow),
      upgrade: {
        id: upgradeId,
        membershipId: params.membershipId,
        fromPlan: 'individual',
        toPlan: 'family',
        originalPaymentId: originalPayment?.id ?? null,
        upgradePaymentId: payId,
        previousPaidPaise,
        targetPlanPricePaise: famPlan.pricePaise,
        incrementalAmountPaise: deltaPaise,
        preservedEndDate,
        processedBy: params.staff.id,
        processedByName: params.staff.fullName,
        createdAt: now,
      },
      receipt: {
        id: receiptId,
        receiptNumber,
        paymentId: payId,
        membershipId: params.membershipId,
        memberId: String(ms.member_id),
        purpose: 'upgrade',
        planCode: 'family',
        amountPaise: deltaPaise,
        receivedBy: params.staff.id,
        receivedByName: params.staff.fullName,
        notes: params.notes ?? null,
        issuedAt: now,
      },
    };
  });
}

export function confirmPendingCashPayment(params: {
  staff: SafeUser;
  paymentId: string;
  collectedAmountPaise?: number;
  notes?: string;
}): { payment: PaymentRecord; membership: MembershipSummary; receipt: CashReceipt } {
  const db = getDb();
  return runInTx(db, () => {
    const payRow = db.prepare('SELECT * FROM payments WHERE id = ?').get(params.paymentId) as Record<string, unknown> | undefined;
    if (!payRow) throw new Error('PAYMENT_NOT_FOUND');
    if (payRow.method !== 'cash') throw new Error('NOT_A_CASH_PAYMENT');
    if (payRow.status !== 'pending') throw new Error(`PAYMENT_NOT_PENDING:${String(payRow.status)}`);

    const expectedPaise = Number(payRow.amount_paise);
    if (params.collectedAmountPaise !== undefined && params.collectedAmountPaise !== expectedPaise) {
      throw new Error(`AMOUNT_MISMATCH:expected_${expectedPaise}_got_${params.collectedAmountPaise}`);
    }

    const plan = getPlan(payRow.plan_code as PlanCode);
    const now = nowIso();
    const receiptNumber = generateReceiptNumber();

    const ms = db.prepare('SELECT * FROM memberships WHERE id = ?').get(String(payRow.membership_id)) as Record<string, unknown>;
    let startDate = now;
    let endDate = addDaysIso(now, plan.validityDays);
    if (payRow.kind === 'renewal' && ms.end_date && new Date(String(ms.end_date)).getTime() > Date.now()) {
      startDate = String(ms.start_date || now);
      endDate = addDaysIso(String(ms.end_date), plan.validityDays);
    }

    const updCash = db.prepare(`
      UPDATE payments
      SET status = 'captured',
          approved_by = ?,
          receipt_number = ?,
          captured_at = ?,
          notes = COALESCE(?, notes)
      WHERE id = ? AND status = 'pending'
    `).run(params.staff.id, receiptNumber, now, params.notes ?? null, params.paymentId);

    if (Number(updCash.changes) !== 1) {
      throw new Error('PAYMENT_NOT_PENDING:already_processed');
    }

    db.prepare(`
      UPDATE memberships
      SET status = 'active',
          plan_code = ?,
          start_date = ?,
          end_date = ?,
          total_collected_paise = total_collected_paise + ?,
          updated_at = ?
      WHERE id = ?
    `).run(String(payRow.plan_code), startDate, endDate, expectedPaise, now, String(payRow.membership_id));

    const receiptId = generateId('rcpt');
    const purpose = (payRow.kind === 'renewal' ? 'renewal' : payRow.kind === 'upgrade' ? 'upgrade' : 'new_membership') as CashReceipt['purpose'];
    db.prepare(`
      INSERT INTO cash_receipts (
        id, receipt_number, payment_id, membership_id, member_id, purpose, plan_code, amount_paise, received_by, notes, issued_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(receiptId, receiptNumber, params.paymentId, String(payRow.membership_id), String(payRow.member_id), purpose, String(payRow.plan_code), expectedPaise, params.staff.id, params.notes ?? null, now);

    writeAudit(
      db,
      params.staff,
      'CASH_PAYMENT_CONFIRMED',
      'payment',
      params.paymentId,
      `Confirmed pending cash payment ${receiptNumber} (${expectedPaise} paise).`
    );

    const updatedPay = db.prepare('SELECT * FROM payments WHERE id = ?').get(params.paymentId) as Record<string, unknown>;
    return {
      payment: mapPayment(updatedPay),
      membership: getMembershipSummaryById(String(payRow.membership_id))!,
      receipt: {
        id: receiptId,
        receiptNumber,
        paymentId: params.paymentId,
        membershipId: String(payRow.membership_id),
        memberId: String(payRow.member_id),
        purpose,
        planCode: payRow.plan_code as PlanCode,
        amountPaise: expectedPaise,
        receivedBy: params.staff.id,
        receivedByName: params.staff.fullName,
        notes: params.notes ?? null,
        issuedAt: now,
      },
    };
  });
}

export function rejectPendingCashPayment(params: { staff: SafeUser; paymentId: string; reason: string }): PaymentRecord {
  const db = getDb();
  return runInTx(db, () => {
    const payRow = db.prepare('SELECT * FROM payments WHERE id = ?').get(params.paymentId) as Record<string, unknown> | undefined;
    if (!payRow) throw new Error('PAYMENT_NOT_FOUND');
    if (payRow.status !== 'pending') throw new Error('PAYMENT_NOT_PENDING');
    const now = nowIso();
    db.prepare(`UPDATE payments SET status = 'rejected', approved_by = ?, notes = ? WHERE id = ?`).run(
      params.staff.id,
      `Rejected: ${params.reason}`,
      params.paymentId
    );
    writeAudit(db, params.staff, 'CASH_PAYMENT_REJECTED', 'payment', params.paymentId, `Rejected pending cash payment: ${params.reason}`);
    return mapPayment(db.prepare('SELECT * FROM payments WHERE id = ?').get(params.paymentId) as Record<string, unknown>);
  });
}

/**
 * Immutable refund / reversal counter-entry. NEVER deletes or overwrites the original payment!
 */
export function reverseOrRefundPayment(params: {
  staff: SafeUser;
  paymentId: string;
  kind: 'refund' | 'reversal';
  amountPaise?: number;
  reason: string;
}): PaymentRecord {
  const db = getDb();
  return runInTx(db, () => {
    const orig = db.prepare('SELECT * FROM payments WHERE id = ?').get(params.paymentId) as Record<string, unknown> | undefined;
    if (!orig) throw new Error('PAYMENT_NOT_FOUND');
    if (orig.status !== 'captured' || Number(orig.amount_paise) <= 0) {
      throw new Error('ONLY_CAPTURED_POSITIVE_PAYMENT_CAN_BE_REVERSED');
    }

    const alreadyRevRow = db
      .prepare("SELECT COALESCE(SUM(ABS(amount_paise)), 0) AS rev FROM payments WHERE reference_payment_id = ? AND kind IN ('refund','reversal') AND status = 'captured'")
      .get(params.paymentId) as { rev: number };
    const remainingPaise = Number(orig.amount_paise) - Number(alreadyRevRow.rev);
    const revMagnitude = params.amountPaise ?? remainingPaise;
    if (revMagnitude <= 0 || revMagnitude > remainingPaise) {
      throw new Error(`INVALID_REVERSAL_AMOUNT:remaining_${remainingPaise}`);
    }

    const now = nowIso();
    const revId = generateId('rev');
    db.prepare(`
      INSERT INTO payments (
        id, membership_id, member_id, kind, method, status, plan_code, amount_paise, currency,
        reference_payment_id, recorded_by, approved_by, is_simulated, notes, source, created_at, captured_at
      ) VALUES (?, ?, ?, ?, ?, 'captured', ?, ?, 'INR', ?, ?, ?, ?, ?, 'app', ?, ?)
    `).run(
      revId,
      String(orig.membership_id),
      String(orig.member_id),
      params.kind,
      String(orig.method),
      String(orig.plan_code),
      -revMagnitude,
      params.paymentId,
      params.staff.id,
      params.staff.id,
      Number(orig.is_simulated),
      `${params.kind.toUpperCase()}: ${params.reason}`,
      now,
      now
    );

    db.prepare('UPDATE memberships SET total_collected_paise = total_collected_paise - ?, updated_at = ? WHERE id = ?').run(
      revMagnitude,
      now,
      String(orig.membership_id)
    );

    // Update original payment status ONLY when fully refunded/reversed (amount_paise remains immutable!)
    if (revMagnitude === remainingPaise) {
      db.prepare('UPDATE payments SET status = ? WHERE id = ?').run(
        params.kind === 'refund' ? 'refunded' : 'reversed',
        params.paymentId
      );
    }

    writeAudit(
      db,
      params.staff,
      params.kind === 'refund' ? 'PAYMENT_REFUNDED' : 'PAYMENT_REVERSED',
      'payment',
      revId,
      `Created immutable ${params.kind} counter-entry (-${revMagnitude} paise) against ${params.paymentId}: ${params.reason}`
    );

    return mapPayment(db.prepare('SELECT * FROM payments WHERE id = ?').get(revId) as Record<string, unknown>);
  });
}

export function renewMembershipByCash(params: {
  staff: SafeUser;
  membershipId: string;
  planCode?: PlanCode;
  paymentMode: 'cash_confirmed' | 'pending_cash';
  notes?: string;
}): { membership: MembershipSummary; payment: PaymentRecord; receipt: CashReceipt | null } {
  const db = getDb();
  return runInTx(db, () => {
    const ms = db.prepare('SELECT * FROM memberships WHERE id = ?').get(params.membershipId) as Record<string, unknown> | undefined;
    if (!ms) throw new Error('MEMBERSHIP_NOT_FOUND');
    if (ms.status === 'suspended' || ms.status === 'revoked') {
      throw new Error('MEMBERSHIP_SUSPENDED_OR_REVOKED');
    }

    const targetPlanCode = params.planCode ?? (ms.plan_code as PlanCode);
    const plan = getPlan(targetPlanCode);
    const now = nowIso();
    const isConfirmed = params.paymentMode === 'cash_confirmed';
    const payId = generateId('pay');
    const receiptNumber = isConfirmed ? generateReceiptNumber() : null;

    db.prepare(`
      INSERT INTO payments (
        id, membership_id, member_id, kind, method, status, plan_code, amount_paise, currency,
        receipt_number, recorded_by, approved_by, is_simulated, notes, source, created_at, captured_at
      ) VALUES (?, ?, ?, 'renewal', 'cash', ?, ?, ?, 'INR', ?, ?, ?, 0, ?, 'app', ?, ?)
    `).run(
      payId,
      params.membershipId,
      String(ms.member_id),
      isConfirmed ? 'captured' : 'pending',
      targetPlanCode,
      plan.pricePaise,
      receiptNumber,
      params.staff.id,
      isConfirmed ? params.staff.id : null,
      params.notes ?? `Cash renewal (${targetPlanCode})`,
      now,
      isConfirmed ? now : null
    );

    let receipt: CashReceipt | null = null;
    if (isConfirmed && receiptNumber) {
      const currentEnd = ms.end_date ? new Date(String(ms.end_date)).getTime() : 0;
      const baseIso = currentEnd > Date.now() ? String(ms.end_date) : now;
      const newEnd = addDaysIso(baseIso, plan.validityDays);
      db.prepare(`
        UPDATE memberships
        SET status = 'active',
            plan_code = ?,
            start_date = COALESCE(start_date, ?),
            end_date = ?,
            total_collected_paise = total_collected_paise + ?,
            updated_at = ?
        WHERE id = ?
      `).run(targetPlanCode, now, newEnd, plan.pricePaise, now, params.membershipId);

      const receiptId = generateId('rcpt');
      db.prepare(`
        INSERT INTO cash_receipts (
          id, receipt_number, payment_id, membership_id, member_id, purpose, plan_code, amount_paise, received_by, notes, issued_at
        ) VALUES (?, ?, ?, ?, ?, 'renewal', ?, ?, ?, ?, ?)
      `).run(receiptId, receiptNumber, payId, params.membershipId, String(ms.member_id), targetPlanCode, plan.pricePaise, params.staff.id, params.notes ?? null, now);

      receipt = {
        id: receiptId,
        receiptNumber,
        paymentId: payId,
        membershipId: params.membershipId,
        memberId: String(ms.member_id),
        purpose: 'renewal',
        planCode: targetPlanCode,
        amountPaise: plan.pricePaise,
        receivedBy: params.staff.id,
        receivedByName: params.staff.fullName,
        notes: params.notes ?? null,
        issuedAt: now,
      };
    }

    writeAudit(
      db,
      params.staff,
      isConfirmed ? 'MEMBERSHIP_RENEWED_CASH' : 'MEMBERSHIP_RENEWAL_PENDING',
      'membership',
      params.membershipId,
      `Renewed ${String(ms.card_number)} (${targetPlanCode}) via cash (${params.paymentMode}).`
    );

    const payRow = db.prepare('SELECT * FROM payments WHERE id = ?').get(payId) as Record<string, unknown>;
    return {
      membership: getMembershipSummaryById(params.membershipId)!,
      payment: mapPayment(payRow),
      receipt,
    };
  });
}

// =============================================================================
// QR VERIFICATION (LOGS EVERY SCAN; MINIMIZES PII FOR PUBLIC CALLERS)
// =============================================================================

export function verifyMembershipCode(params: {
  code: string;
  actor: SafeUser | null;
  channel: VerificationLog['channel'];
  serviceCategory?: ServiceCategory | null;
  partnerId?: string | null;
  notes?: string;
}): {
  result: VerificationResult;
  logId: string;
  signatureChecked: boolean;
  card: {
    cardNumber: string;
    holderName: string;
    planCode: PlanCode;
    planName: string;
    effectiveStatus: Membership['status'];
    validUntil: string | null;
    memberCount: number;
    familyMembers?: Array<{ fullName: string; relation: string }>;
    discounts: Array<{ category: string; label: string; discountPct: number }>;
  } | null;
} {
  const db = getDb();
  const raw = params.code.trim();
  const isToken = raw.includes('.');
  const parsed = isToken ? verifyQrTokenFormat(raw) : { cardNumber: raw.toUpperCase(), signatureValid: false };

  let msRow = db
    .prepare('SELECT * FROM memberships WHERE upper(card_number) = upper(?) OR upper(qr_token) = upper(?) LIMIT 1')
    .get(parsed.cardNumber, raw) as Record<string, unknown> | undefined;

  let result: VerificationResult = 'not_found';
  if (isToken && !parsed.signatureValid) {
    result = 'invalid_signature';
    msRow = undefined;
  } else if (msRow) {
    const rawStatus = String(msRow.status);
    if (rawStatus === 'active' && isExpired(msRow.end_date ? String(msRow.end_date) : null)) {
      result = 'expired';
    } else if (rawStatus === 'active') {
      result = 'valid';
    } else if (rawStatus === 'pending_payment') {
      result = 'pending_payment';
    } else if (rawStatus === 'suspended') {
      result = 'suspended';
    } else if (rawStatus === 'revoked') {
      result = 'revoked';
    } else {
      result = 'expired';
    }
  }

  // Anti-spoofing defence-in-depth: only partner/staff actors may attribute scans to partners or privileged channels
  const isPrivileged = Boolean(params.actor && params.actor.role !== 'member');
  const effectivePartnerId =
    params.actor?.role === 'partner'
      ? params.actor.partnerId
      : isPrivileged
      ? (params.partnerId ?? null)
      : null;
  const effectiveChannel =
    params.actor?.role === 'partner'
      ? 'partner_portal'
      : isPrivileged
      ? params.channel
      : 'public_verify';
  const logId = generateId('ver');
  db.prepare(`
    INSERT INTO verifications (
      id, membership_id, card_number_input, result, partner_id, verified_by, channel, service_category, notes, verified_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    logId,
    msRow ? String(msRow.id) : null,
    parsed.cardNumber.slice(0, 64),
    result,
    effectivePartnerId,
    params.actor?.id ?? null,
    effectiveChannel,
    params.serviceCategory ?? null,
    isPrivileged ? (params.notes ?? null) : null,
    nowIso()
  );

  if (!msRow) {
    return { result, logId, signatureChecked: isToken, card: null };
  }

  const summary = buildMembershipSummary(db, msRow);
  const policies = listDiscountPolicies();
  const partner = effectivePartnerId ? getPartnerById(effectivePartnerId) : null;
  const discounts = policies.map((pol) => {
    let pct = pol.defaultDiscountPct;
    if (partner) {
      if (pol.category === 'Pathology' && partner.pathologyDiscountPct !== null) pct = partner.pathologyDiscountPct;
      if (pol.category === 'Radiology' && partner.radiologyDiscountPct !== null) pct = partner.radiologyDiscountPct;
      if (pol.category === 'Cardiac' && partner.cardiacDiscountPct !== null) pct = partner.cardiacDiscountPct;
      if (pol.category === 'IPD_Admission' && partner.ipdDiscountPct !== null) pct = partner.ipdDiscountPct;
    }
    return { category: pol.category, label: pol.label, discountPct: pct };
  });

  // Public unauthenticated verify masks full holder name and hides dependent names (anti-PII leakage!)
  const maskedName = (() => {
    const parts = summary.memberName.trim().split(/\s+/);
    if (parts.length === 1) return `${parts[0].slice(0, 2)}***`;
    return `${parts[0]} ${parts[parts.length - 1][0]}.`;
  })();

  return {
    result,
    logId,
    signatureChecked: isToken,
    card: {
      cardNumber: summary.cardNumber,
      holderName: isPrivileged ? summary.memberName : maskedName,
      planCode: summary.planCode,
      planName: summary.planName,
      effectiveStatus: summary.effectiveStatus,
      validUntil: summary.endDate,
      memberCount: 1 + summary.familyCount,
      familyMembers: isPrivileged
        ? summary.familyMembers.map((f) => ({ fullName: f.fullName, relation: f.relation }))
        : undefined,
      discounts,
    },
  };
}

// =============================================================================
// ADMIN & STAFF OPERATIONS
// =============================================================================

export function listMembersAdmin(opts?: { search?: string; status?: string; plan?: string; limit?: number }): MembershipSummary[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM memberships ORDER BY created_at DESC LIMIT ?')
    .all(opts?.limit ?? 200) as Array<Record<string, unknown>>;
  const summaries = rows.map((r) => buildMembershipSummary(db, r));
  return summaries.filter((m) => {
    if (opts?.status && opts.status !== 'all' && m.effectiveStatus !== opts.status) return false;
    if (opts?.plan && opts.plan !== 'all' && m.planCode !== opts.plan) return false;
    if (opts?.search) {
      const q = opts.search.toLowerCase();
      const hay = `${m.cardNumber} ${m.memberName} ${m.memberEmail} ${m.memberPhone ?? ''} ${m.memberCity}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function updateMembershipStatusAdmin(params: {
  staff: SafeUser;
  membershipId: string;
  status: 'active' | 'suspended' | 'revoked';
  reason?: string;
}): MembershipSummary {
  const db = getDb();
  return runInTx(db, () => {
    const ms = db.prepare('SELECT * FROM memberships WHERE id = ?').get(params.membershipId) as Record<string, unknown> | undefined;
    if (!ms) throw new Error('MEMBERSHIP_NOT_FOUND');
    // F-06 FIX: Prevent activating an unpaid/pending membership without a verified payment or confirmed cash receipt
    if (params.status === 'active') {
      if (ms.status === 'pending_payment') {
        throw new Error('CANNOT_ACTIVATE_UNPAID_MEMBERSHIP');
      }
      if (!ms.end_date || isExpired(String(ms.end_date))) {
        throw new Error('CANNOT_ACTIVATE_EXPIRED_MEMBERSHIP');
      }
      const paidCnt = Number(
        (
          db
            .prepare("SELECT COUNT(*) AS cnt FROM payments WHERE membership_id = ? AND status = 'captured' AND amount_paise > 0")
            .get(params.membershipId) as { cnt: number }
        ).cnt
      );
      if (paidCnt === 0) {
        throw new Error('CANNOT_ACTIVATE_WITHOUT_CAPTURED_PAYMENT');
      }
    }
    db.prepare('UPDATE memberships SET status = ?, updated_at = ? WHERE id = ?').run(params.status, nowIso(), params.membershipId);
    writeAudit(
      db,
      params.staff,
      'MEMBERSHIP_STATUS_CHANGED',
      'membership',
      params.membershipId,
      `Changed ${String(ms.card_number)} status from ${String(ms.status)} to ${params.status}. ${params.reason ?? ''}`
    );
    return getMembershipSummaryById(params.membershipId)!;
  });
}

export function listPaymentsAdmin(opts?: {
  recordedBy?: string;
  method?: string;
  status?: string;
  kind?: string;
  search?: string;
  limit?: number;
}): PaymentRecord[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT p.*, u1.full_name AS recorded_by_name, u2.full_name AS approved_by_name,
              m.full_name AS member_name, m.email AS member_email, ms.card_number
       FROM payments p
       LEFT JOIN users u1 ON u1.id = p.recorded_by
       LEFT JOIN users u2 ON u2.id = p.approved_by
       LEFT JOIN members m ON m.id = p.member_id
       LEFT JOIN memberships ms ON ms.id = p.membership_id
       ORDER BY p.created_at DESC
       LIMIT ?`
    )
    .all(opts?.limit ?? 300) as Array<Record<string, unknown>>;

  return rows.map(mapPayment).filter((p) => {
    if (opts?.recordedBy && p.recordedBy !== opts.recordedBy) return false;
    if (opts?.method && opts.method !== 'all' && p.method !== opts.method) return false;
    if (opts?.status && opts.status !== 'all' && p.status !== opts.status) return false;
    if (opts?.kind && opts.kind !== 'all' && p.kind !== opts.kind) return false;
    if (opts?.search) {
      const q = opts.search.toLowerCase();
      const hay = `${p.memberName ?? ''} ${p.memberEmail ?? ''} ${p.cardNumber ?? ''} ${p.receiptNumber ?? ''} ${p.razorpayPaymentId ?? ''} ${p.razorpayOrderId ?? ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function upsertPartnerAdmin(
  staff: SafeUser,
  input: Omit<Partner, 'id' | 'slug' | 'createdAt' | 'updatedAt'>,
  id?: string
): Partner {
  const db = getDb();
  const now = nowIso();
  const slugBase = input.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return runInTx(db, () => {
    if (id) {
      const existing = db.prepare('SELECT id FROM partners WHERE id = ?').get(id);
      if (!existing) throw new Error('PARTNER_NOT_FOUND');
      db.prepare(`
        UPDATE partners
        SET name = ?, partner_type = ?, city = ?, address = ?, phone = ?, email = ?,
            contact_person = ?, timings = ?, pathology_discount_pct = ?, radiology_discount_pct = ?,
            cardiac_discount_pct = ?, ipd_discount_pct = ?, services_offered_json = ?,
            discount_notes = ?, is_active = ?, updated_at = ?
        WHERE id = ?
      `).run(
        input.name,
        input.partnerType,
        input.city,
        input.address,
        input.phone,
        input.email,
        input.contactPerson,
        input.timings,
        input.pathologyDiscountPct,
        input.radiologyDiscountPct,
        input.cardiacDiscountPct,
        input.ipdDiscountPct,
        JSON.stringify(input.servicesOffered),
        input.discountNotes,
        input.isActive ? 1 : 0,
        now,
        id
      );
      writeAudit(db, staff, 'PARTNER_UPDATED', 'partner', id, `Updated partner ${input.name}`);
      return getPartnerById(id)!;
    }

    const newId = generateId('prt');
    const slug = `${slugBase}-${newId.slice(-6)}`;
    db.prepare(`
      INSERT INTO partners (
        id, name, slug, partner_type, city, address, phone, email, contact_person, timings,
        pathology_discount_pct, radiology_discount_pct, cardiac_discount_pct, ipd_discount_pct,
        services_offered_json, discount_notes, is_active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      newId,
      input.name,
      slug,
      input.partnerType,
      input.city,
      input.address,
      input.phone,
      input.email,
      input.contactPerson,
      input.timings,
      input.pathologyDiscountPct,
      input.radiologyDiscountPct,
      input.cardiacDiscountPct,
      input.ipdDiscountPct,
      JSON.stringify(input.servicesOffered),
      input.discountNotes,
      input.isActive ? 1 : 0,
      now,
      now
    );
    writeAudit(db, staff, 'PARTNER_CREATED', 'partner', newId, `Created partner ${input.name}`);
    return getPartnerById(newId)!;
  });
}

export function deletePartnerAdmin(staff: SafeUser, id: string): void {
  const db = getDb();
  runInTx(db, () => {
    const existing = getPartnerById(id);
    if (!existing) throw new Error('PARTNER_NOT_FOUND');
    // Soft-deactivate so verification & audit history stay intact!
    db.prepare('UPDATE partners SET is_active = 0, updated_at = ? WHERE id = ?').run(nowIso(), id);
    writeAudit(db, staff, 'PARTNER_DEACTIVATED', 'partner', id, `Deactivated partner ${existing.name}`);
  });
}

export function upsertServiceAdmin(
  staff: SafeUser,
  input: Omit<HealthcareService, 'id' | 'createdAt' | 'updatedAt'>,
  id?: string
): HealthcareService {
  const db = getDb();
  const now = nowIso();
  return runInTx(db, () => {
    if (id) {
      db.prepare(`
        UPDATE healthcare_services
        SET name = ?, category = ?, standard_price_paise = ?, discount_pct = ?,
            partner_id = ?, description = ?, is_active = ?, updated_at = ?
        WHERE id = ?
      `).run(
        input.name,
        input.category,
        input.standardPricePaise,
        input.discountPct,
        input.partnerId,
        input.description,
        input.isActive ? 1 : 0,
        now,
        id
      );
      writeAudit(db, staff, 'SERVICE_UPDATED', 'service', id, `Updated service ${input.name}`);
      return mapService(db.prepare('SELECT * FROM healthcare_services WHERE id = ?').get(id) as Record<string, unknown>);
    }

    const newId = generateId('svc');
    db.prepare(`
      INSERT INTO healthcare_services (
        id, name, category, standard_price_paise, discount_pct, partner_id, description, is_active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      newId,
      input.name,
      input.category,
      input.standardPricePaise,
      input.discountPct,
      input.partnerId,
      input.description,
      input.isActive ? 1 : 0,
      now,
      now
    );
    writeAudit(db, staff, 'SERVICE_CREATED', 'service', newId, `Created service ${input.name}`);
    return mapService(db.prepare('SELECT * FROM healthcare_services WHERE id = ?').get(newId) as Record<string, unknown>);
  });
}

export function listStaffAdmin(): SafeUser[] {
  const db = getDb();
  const rows = db
    .prepare("SELECT * FROM users WHERE role != 'member' ORDER BY role ASC, created_at ASC")
    .all() as Array<Record<string, unknown>>;
  return rows.map(mapUser);
}

export function createStaffUserAdmin(
  actor: SafeUser,
  input: { fullName: string; email: string; phone?: string | null; role: Exclude<UserRole, 'member'>; partnerId?: string | null; password: string }
): SafeUser {
  const db = getDb();
  return runInTx(db, () => {
    const email = input.email.trim().toLowerCase();
    const dup = db.prepare('SELECT id FROM users WHERE lower(email) = lower(?)').get(email);
    if (dup) throw new Error('EMAIL_ALREADY_EXISTS');
    if (input.role === 'partner' && !input.partnerId) {
      throw new Error('PARTNER_ID_REQUIRED');
    }
    const id = generateId('usr');
    const now = nowIso();
    db.prepare(`
      INSERT INTO users (id, email, password_hash, full_name, phone, role, partner_id, is_active, is_dev_account, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?)
    `).run(
      id,
      email,
      hashPassword(input.password),
      input.fullName.trim(),
      input.phone ?? null,
      input.role,
      input.role === 'partner' ? (input.partnerId ?? null) : null,
      now,
      now
    );
    writeAudit(db, actor, 'STAFF_CREATED', 'user', id, `Created staff user ${email} with role ${input.role}`);
    return getUserById(id)!;
  });
}

export function updateStaffUserAdmin(
  actor: SafeUser,
  staffId: string,
  patch: Partial<{ role: UserRole; isActive: boolean; partnerId: string | null }>
): SafeUser {
  const db = getDb();
  return runInTx(db, () => {
    const existing = getUserById(staffId);
    if (!existing) throw new Error('USER_NOT_FOUND');
    if (existing.id === actor.id && patch.isActive === false) {
      throw new Error('CANNOT_DEACTIVATE_SELF');
    }
    const nextRole = patch.role ?? existing.role;
    const nextPartner = nextRole === 'partner' ? (patch.partnerId ?? existing.partnerId) : null;
    if (nextRole === 'partner' && !nextPartner) {
      throw new Error('PARTNER_ID_REQUIRED');
    }
    db.prepare('UPDATE users SET role = ?, partner_id = ?, is_active = ?, updated_at = ? WHERE id = ?').run(
      nextRole,
      nextPartner,
      (patch.isActive ?? existing.isActive) ? 1 : 0,
      nowIso(),
      staffId
    );
    writeAudit(db, actor, 'STAFF_UPDATED', 'user', staffId, `Updated staff ${existing.email} (role=${nextRole}, active=${patch.isActive ?? existing.isActive})`);
    return getUserById(staffId)!;
  });
}

export function listVerifications(opts?: { partnerId?: string; verifiedBy?: string; limit?: number }): VerificationLog[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT v.*, p.name AS partner_name, u.full_name AS verified_by_name
       FROM verifications v
       LEFT JOIN partners p ON p.id = v.partner_id
       LEFT JOIN users u ON u.id = v.verified_by
       ORDER BY v.verified_at DESC
       LIMIT ?`
    )
    .all(opts?.limit ?? 150) as Array<Record<string, unknown>>;
  return rows
    .map((v) => ({
      id: String(v.id),
      membershipId: v.membership_id ? String(v.membership_id) : null,
      cardNumberInput: String(v.card_number_input),
      result: v.result as VerificationResult,
      partnerId: v.partner_id ? String(v.partner_id) : null,
      partnerName: v.partner_name ? String(v.partner_name) : null,
      verifiedBy: v.verified_by ? String(v.verified_by) : null,
      verifiedByName: v.verified_by_name ? String(v.verified_by_name) : null,
      channel: v.channel as VerificationLog['channel'],
      serviceCategory: (v.service_category as ServiceCategory) ?? null,
      notes: v.notes ? String(v.notes) : null,
      verifiedAt: String(v.verified_at),
    }))
    .filter((v) => {
      if (opts?.partnerId && v.partnerId !== opts.partnerId) return false;
      if (opts?.verifiedBy && v.verifiedBy !== opts.verifiedBy) return false;
      return true;
    });
}

export function listAuditLogs(limit = 100): AuditLog[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT ?')
    .all(limit) as Array<Record<string, unknown>>;
  return rows.map((a) => ({
    id: String(a.id),
    actorId: a.actor_id ? String(a.actor_id) : null,
    actorEmail: a.actor_email ? String(a.actor_email) : null,
    actorRole: (a.actor_role as UserRole) ?? null,
    action: String(a.action),
    entityType: String(a.entity_type),
    entityId: a.entity_id ? String(a.entity_id) : null,
    summary: String(a.summary),
    metadata: (() => {
      try {
        return JSON.parse(String(a.metadata_json || '{}')) as Record<string, unknown>;
      } catch {
        return {};
      }
    })(),
    createdAt: String(a.created_at),
  }));
}

export function listSystemSettings(): SystemSetting[] {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM system_settings ORDER BY key ASC').all() as Array<Record<string, unknown>>;
  return rows.map((s) => ({
    key: String(s.key),
    value: String(s.value),
    description: String(s.description),
    updatedBy: s.updated_by ? String(s.updated_by) : null,
    updatedAt: String(s.updated_at),
  }));
}

export function updatePricingAndSettings(
  actor: SafeUser,
  patch: { planIndividualPricePaise?: number; planFamilyPricePaise?: number; settings?: Record<string, string> }
): { plans: MembershipPlan[]; settings: SystemSetting[] } {
  const db = getDb();
  const now = nowIso();
  runInTx(db, () => {
    if (patch.planIndividualPricePaise !== undefined) {
      db.prepare("UPDATE membership_plans SET price_paise = ?, updated_at = ? WHERE code = 'individual'").run(
        patch.planIndividualPricePaise,
        now
      );
      writeAudit(db, actor, 'PLAN_PRICE_UPDATED', 'membership_plan', 'individual', `Updated Individual price to ${patch.planIndividualPricePaise} paise.`);
    }
    if (patch.planFamilyPricePaise !== undefined) {
      db.prepare("UPDATE membership_plans SET price_paise = ?, updated_at = ? WHERE code = 'family'").run(
        patch.planFamilyPricePaise,
        now
      );
      writeAudit(db, actor, 'PLAN_PRICE_UPDATED', 'membership_plan', 'family', `Updated Family price to ${patch.planFamilyPricePaise} paise.`);
    }
    if (patch.settings) {
      for (const [key, value] of Object.entries(patch.settings)) {
        db.prepare('UPDATE system_settings SET value = ?, updated_by = ?, updated_at = ? WHERE key = ?').run(
          value,
          actor.id,
          now,
          key
        );
      }
      writeAudit(db, actor, 'SETTINGS_UPDATED', 'system_settings', null, `Updated settings: ${Object.keys(patch.settings).join(', ')}`);
    }
  });
  return { plans: listPlans(), settings: listSystemSettings() };
}

export function getAnalyticsSnapshot(filter: AnalyticsFilter = {}): AnalyticsSnapshot {
  const db = getDb();
  return computeAnalyticsSnapshot(db, filter);
}
