/**
 * MediConnect V2 — Business Intelligence & Analytics Query Engine (IST Asia/Kolkata).
 * Every metric is derived strictly from persisted immutable ledger rows.
 * ZERO fabricated numbers. ZERO double-counting on upgrades.
 */

import type { DatabaseSync } from 'node:sqlite';
import type { AnalyticsFilter, AnalyticsSnapshot, AuditLog, MembershipStatus } from '../types';
import {
  daysBetweenDateKeys,
  getIstTodayKey,
  istDayEndUtcIso,
  istDayStartUtcIso,
  isExpired,
  shiftDateKey,
  toIstDateKey,
} from '../dates';

function effectiveStatus(status: string, endDate: string | null): MembershipStatus {
  if (status === 'active' && isExpired(endDate)) return 'expired';
  return status as MembershipStatus;
}

export function computeAnalyticsSnapshot(db: DatabaseSync, filter: AnalyticsFilter = {}): AnalyticsSnapshot {
  const todayIst = getIstTodayKey();
  const toKey = filter.to && /^\d{4}-\d{2}-\d{2}$/.test(filter.to) ? filter.to : todayIst;
  const fromKey =
    filter.from && /^\d{4}-\d{2}-\d{2}$/.test(filter.from) ? filter.from : shiftDateKey(toKey, -29);
  const spanDays = Math.max(1, daysBetweenDateKeys(fromKey, toKey) + 1);
  const prevToKey = shiftDateKey(fromKey, -1);
  const prevFromKey = shiftDateKey(prevToKey, -(spanDays - 1));

  const fromUtc = istDayStartUtcIso(fromKey);
  const toUtc = istDayEndUtcIso(toKey);
  const prevFromUtc = istDayStartUtcIso(prevFromKey);
  const prevToUtc = istDayEndUtcIso(prevToKey);

  // Plans & approved discount policies
  const planRows = db.prepare('SELECT code, price_paise FROM membership_plans').all() as Array<{
    code: string;
    price_paise: number;
  }>;
  const planPriceMap = new Map(planRows.map((p) => [p.code, Number(p.price_paise)]));

  const policyRows = db
    .prepare('SELECT category, default_discount_pct FROM discount_policies')
    .all() as Array<{ category: string; default_discount_pct: number }>;
  const approvedPctMap = new Map(policyRows.map((p) => [p.category, Number(p.default_discount_pct)]));

  // Memberships & Members (with optional city/plan filter)
  const memberRows = db
    .prepare(
      `SELECT m.id AS member_id, m.city, m.created_at AS member_created_at,
              ms.id AS membership_id, ms.plan_code, ms.status, ms.start_date, ms.end_date,
              ms.total_collected_paise, ms.source, ms.created_at AS ms_created_at
       FROM members m
       LEFT JOIN memberships ms ON ms.member_id = m.id`
    )
    .all() as Array<{
    member_id: string;
    city: string;
    member_created_at: string;
    membership_id: string | null;
    plan_code: string | null;
    status: string | null;
    start_date: string | null;
    end_date: string | null;
    total_collected_paise: number | null;
    source: string;
    ms_created_at: string | null;
  }>;

  const cityFilter = filter.city && filter.city !== 'all' ? filter.city.toLowerCase() : null;
  const planFilter = filter.plan && filter.plan !== 'all' ? filter.plan : null;

  const filteredMembers = memberRows.filter((r) => {
    if (cityFilter && r.city.toLowerCase() !== cityFilter) return false;
    if (planFilter && r.plan_code !== planFilter) return false;
    return true;
  });

  const allowedMemberIds = new Set(filteredMembers.map((r) => r.member_id));

  let activeMemberships = 0;
  let expiredMemberships = 0;
  let pendingMemberships = 0;
  let suspendedOrRevoked = 0;
  let expiringNext30Days = 0;
  let individualActive = 0;
  let familyActive = 0;
  let newRegistrationsInPeriod = 0;
  let prevNewRegistrations = 0;
  let activeMembershipFaceValuePaise = 0;

  const in30DaysMs = Date.now() + 30 * 24 * 60 * 60 * 1000;
  const seenMembers = new Set<string>();

  for (const r of filteredMembers) {
    seenMembers.add(r.member_id);
    if (!r.membership_id || !r.status || !r.plan_code) continue;

    const eff = effectiveStatus(r.status, r.end_date);
    if (eff === 'active') {
      activeMemberships++;
      if (r.plan_code === 'individual') individualActive++;
      if (r.plan_code === 'family') familyActive++;
      activeMembershipFaceValuePaise += planPriceMap.get(r.plan_code) ?? 0;
      if (r.end_date) {
        const endMs = new Date(r.end_date).getTime();
        if (endMs >= Date.now() && endMs <= in30DaysMs) {
          expiringNext30Days++;
        }
      }
    } else if (eff === 'expired') {
      expiredMemberships++;
    } else if (eff === 'pending_payment') {
      pendingMemberships++;
    } else if (eff === 'suspended' || eff === 'revoked') {
      suspendedOrRevoked++;
    }

    if (r.ms_created_at && r.ms_created_at >= fromUtc && r.ms_created_at <= toUtc) {
      newRegistrationsInPeriod++;
    } else if (r.ms_created_at && r.ms_created_at >= prevFromUtc && r.ms_created_at <= prevToUtc) {
      prevNewRegistrations++;
    }
  }

  // Family dependents count (only on filtered active/existing memberships)
  const allowedMsIds = new Set(
    filteredMembers.filter((r) => r.membership_id).map((r) => r.membership_id as string)
  );
  const famRows = db
    .prepare('SELECT membership_id, is_active FROM family_members')
    .all() as Array<{ membership_id: string; is_active: number }>;
  const totalFamilyDependents = famRows.filter(
    (f) => f.is_active === 1 && allowedMsIds.has(f.membership_id)
  ).length;

  // Payments (IMMUTABLE LEDGER)
  const payRows = db
    .prepare(
      `SELECT p.id, p.membership_id, p.member_id, p.kind, p.method, p.status, p.plan_code,
              p.amount_paise, p.recorded_by, p.is_simulated, p.source, p.created_at, p.captured_at,
              u.full_name AS staff_name, u.role AS staff_role
       FROM payments p
       LEFT JOIN users u ON u.id = p.recorded_by`
    )
    .all() as Array<{
    id: string;
    membership_id: string;
    member_id: string;
    kind: string;
    method: string;
    status: string;
    plan_code: string;
    amount_paise: number;
    recorded_by: string | null;
    is_simulated: number;
    source: string;
    created_at: string;
    captured_at: string | null;
    staff_name: string | null;
    staff_role: string | null;
  }>;

  const methodFilter = filter.method && filter.method !== 'all' ? filter.method : null;

  const filteredPayments = payRows.filter((p) => {
    if (!allowedMemberIds.has(p.member_id) && (cityFilter || planFilter)) return false;
    if (methodFilter && p.method !== methodFilter) return false;
    if (planFilter && p.plan_code !== planFilter) return false;
    return true;
  });

  let grossCollectedPaise = 0;
  let prevGrossCollectedPaise = 0;
  let refundsAndReversalsPaise = 0; // stored as positive magnitude for clarity
  let prevRefundsPaise = 0;
  let onlineCollectedPaise = 0;
  let cashCollectedPaise = 0;
  let individualNewRevenuePaise = 0;
  let familyNewRevenuePaise = 0;
  let upgradeIncrementalRevenuePaise = 0;
  let renewalRevenuePaise = 0;
  let pendingAmountPaise = 0;
  let failedAmountPaise = 0;
  let simulatedPaymentsCount = 0;
  let legacyImportedCount = 0;
  let renewalsInPeriod = 0;
  let successAttempts = 0;
  let failedAttempts = 0;

  const staffCashMap = new Map<
    string,
    { staffId: string; staffName: string; role: string; count: number; totalPaise: number }
  >();

  // Daily trend buckets in IST
  const trendMap = new Map<
    string,
    {
      date: string;
      onlinePaise: number;
      cashNewPaise: number;
      upgradePaise: number;
      renewalPaise: number;
      refundPaise: number;
      netPaise: number;
      registrations: number;
      verifications: number;
    }
  >();

  // Pre-seed up to 90 days for clean chart x-axis
  const chartDays = Math.min(spanDays, 90);
  const chartStartKey = shiftDateKey(toKey, -(chartDays - 1));
  for (let i = 0; i < chartDays; i++) {
    const dk = shiftDateKey(chartStartKey, i);
    trendMap.set(dk, {
      date: dk,
      onlinePaise: 0,
      cashNewPaise: 0,
      upgradePaise: 0,
      renewalPaise: 0,
      refundPaise: 0,
      netPaise: 0,
      registrations: 0,
      verifications: 0,
    });
  }

  for (const r of filteredMembers) {
    if (r.ms_created_at && r.ms_created_at >= fromUtc && r.ms_created_at <= toUtc) {
      const dk = toIstDateKey(r.ms_created_at);
      const b = trendMap.get(dk);
      if (b) b.registrations += 1;
    }
  }

  for (const p of filteredPayments) {
    const eventTs = p.captured_at || p.created_at;
    const inPeriod = eventTs >= fromUtc && eventTs <= toUtc;
    const inPrev = eventTs >= prevFromUtc && eventTs <= prevToUtc;
    const amt = Number(p.amount_paise);

    if (p.source === 'legacy_import') legacyImportedCount++;
    if (p.is_simulated === 1 && p.status === 'captured') simulatedPaymentsCount++;

    if (inPeriod) {
      if (p.kind === 'new_membership' || p.kind === 'upgrade' || p.kind === 'renewal') {
        if (p.status === 'captured' || p.status === 'refunded' || p.status === 'reversed') successAttempts++;
        if (p.status === 'failed') failedAttempts++;
      }

      if (p.status === 'pending' && amt > 0) {
        pendingAmountPaise += amt;
      } else if (p.status === 'failed' && amt > 0) {
        failedAmountPaise += amt;
      } else if ((p.status === 'captured' || p.status === 'refunded' || p.status === 'reversed') && amt > 0) {
        grossCollectedPaise += amt;
        if (p.method === 'razorpay') onlineCollectedPaise += amt;
        if (p.method === 'cash') {
          cashCollectedPaise += amt;
          if (p.recorded_by) {
            const existing = staffCashMap.get(p.recorded_by) || {
              staffId: p.recorded_by,
              staffName: p.staff_name || 'Staff',
              role: p.staff_role || 'employee',
              count: 0,
              totalPaise: 0,
            };
            existing.count += 1;
            existing.totalPaise += amt;
            staffCashMap.set(p.recorded_by, existing);
          }
        }

        if (p.kind === 'new_membership') {
          if (p.plan_code === 'individual') individualNewRevenuePaise += amt;
          if (p.plan_code === 'family') familyNewRevenuePaise += amt;
        } else if (p.kind === 'upgrade') {
          upgradeIncrementalRevenuePaise += amt;
        } else if (p.kind === 'renewal') {
          renewalRevenuePaise += amt;
          renewalsInPeriod++;
        }

        const bucket = trendMap.get(toIstDateKey(eventTs));
        if (bucket) {
          if (p.method === 'razorpay') bucket.onlinePaise += amt;
          else if (p.kind === 'new_membership') bucket.cashNewPaise += amt;
          else if (p.kind === 'upgrade') bucket.upgradePaise += amt;
          else if (p.kind === 'renewal') bucket.renewalPaise += amt;
          bucket.netPaise += amt;
        }
      } else if ((p.kind === 'refund' || p.kind === 'reversal') && p.status === 'captured' && amt < 0) {
        const mag = Math.abs(amt);
        refundsAndReversalsPaise += mag;
        const bucket = trendMap.get(toIstDateKey(eventTs));
        if (bucket) {
          bucket.refundPaise += mag;
          bucket.netPaise -= mag;
        }
      }
    } else if (inPrev) {
      if ((p.status === 'captured' || p.status === 'refunded' || p.status === 'reversed') && amt > 0) prevGrossCollectedPaise += amt;
      if ((p.kind === 'refund' || p.kind === 'reversal') && p.status === 'captured' && amt < 0) {
        prevRefundsPaise += Math.abs(amt);
      }
    }
  }

  const netCollectedPaise = grossCollectedPaise - refundsAndReversalsPaise;
  const prevNetCollectedPaise = prevGrossCollectedPaise - prevRefundsPaise;
  const paymentSuccessRatePct =
    successAttempts + failedAttempts > 0
      ? Math.round((successAttempts / (successAttempts + failedAttempts)) * 1000) / 10
      : null;

  // Upgrades in period
  const upgradeRows = db
    .prepare(
      `SELECT u.id, u.membership_id, u.incremental_amount_paise, u.target_plan_price_paise,
              u.previous_paid_paise, u.created_at, p.amount_paise AS linked_payment_amount
       FROM membership_upgrades u
       JOIN payments p ON p.id = u.upgrade_payment_id`
    )
    .all() as Array<{
    id: string;
    membership_id: string;
    incremental_amount_paise: number;
    target_plan_price_paise: number;
    previous_paid_paise: number;
    created_at: string;
    linked_payment_amount: number;
  }>;

  const upgradesInPeriod = upgradeRows.filter(
    (u) => u.created_at >= fromUtc && u.created_at <= toUtc
  ).length;

  // Explicit Double-Count Guard: every upgrade payment equals the recorded incremental delta, NOT full family price when previously paid > 0
  const doubleCountCheckPassed = upgradeRows.every(
    (u) =>
      u.linked_payment_amount === u.incremental_amount_paise &&
      (u.previous_paid_paise === 0 || u.incremental_amount_paise < u.target_plan_price_paise)
  );

  // Renewal rate: renewals in period / (renewals + expired)
  const renewalDenominator = renewalsInPeriod + expiredMemberships;
  const renewalRatePct =
    renewalDenominator > 0 ? Math.round((renewalsInPeriod / renewalDenominator) * 1000) / 10 : null;

  // Partners & Services
  const partnerRows = db
    .prepare(
      `SELECT id, name, partner_type, is_active, pathology_discount_pct, radiology_discount_pct,
              cardiac_discount_pct, ipd_discount_pct, created_at
       FROM partners`
    )
    .all() as Array<{
    id: string;
    name: string;
    partner_type: string;
    is_active: number;
    pathology_discount_pct: number | null;
    radiology_discount_pct: number | null;
    cardiac_discount_pct: number | null;
    ipd_discount_pct: number | null;
    created_at: string;
  }>;

  const serviceRows = db
    .prepare('SELECT id, category, discount_pct, is_active FROM healthcare_services')
    .all() as Array<{ id: string; category: string; discount_pct: number; is_active: number }>;

  const typeCount = new Map<string, number>();
  const partnerMonthMap = new Map<string, number>();
  let activePartners = 0;
  let inactivePartners = 0;
  for (const pt of partnerRows) {
    if (pt.is_active === 1) activePartners++;
    else inactivePartners++;
    typeCount.set(pt.partner_type, (typeCount.get(pt.partner_type) ?? 0) + 1);
    const mo = toIstDateKey(pt.created_at).slice(0, 7);
    partnerMonthMap.set(mo, (partnerMonthMap.get(mo) ?? 0) + 1);
  }

  const catDiscounts: Array<{ category: string; avgPct: number; approvedPct: number }> = [
    'Pathology',
    'Radiology',
    'Cardiac',
    'IPD_Admission',
  ].map((cat) => {
    const vals: number[] = [];
    for (const pt of partnerRows) {
      if (pt.is_active !== 1) continue;
      if (cat === 'Pathology' && pt.pathology_discount_pct !== null) vals.push(pt.pathology_discount_pct);
      if (cat === 'Radiology' && pt.radiology_discount_pct !== null) vals.push(pt.radiology_discount_pct);
      if (cat === 'Cardiac' && pt.cardiac_discount_pct !== null) vals.push(pt.cardiac_discount_pct);
      if (cat === 'IPD_Admission' && pt.ipd_discount_pct !== null) vals.push(pt.ipd_discount_pct);
    }
    const avg = vals.length > 0 ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10 : 0;
    return { category: cat, avgPct: avg, approvedPct: approvedPctMap.get(cat) ?? 0 };
  });

  // Verifications (only recorded facts!)
  const verRows = db
    .prepare(
      `SELECT v.id, v.partner_id, p.name AS partner_name, v.result, v.verified_at
       FROM verifications v
       LEFT JOIN partners p ON p.id = v.partner_id
       WHERE v.verified_at >= ? AND v.verified_at <= ?`
    )
    .all(fromUtc, toUtc) as Array<{
    id: string;
    partner_id: string | null;
    partner_name: string | null;
    result: string;
    verified_at: string;
  }>;

  let validVerificationsInPeriod = 0;
  const verByPartner = new Map<string, { partnerId: string | null; partnerName: string; total: number; valid: number }>();
  const verResultCount = new Map<string, number>();

  for (const v of verRows) {
    if (v.result === 'valid') validVerificationsInPeriod++;
    verResultCount.set(v.result, (verResultCount.get(v.result) ?? 0) + 1);
    const key = v.partner_id || 'public_or_desk';
    const existing = verByPartner.get(key) || {
      partnerId: v.partner_id,
      partnerName: v.partner_name || 'Public / Reception Desk',
      total: 0,
      valid: 0,
    };
    existing.total += 1;
    if (v.result === 'valid') existing.valid += 1;
    verByPartner.set(key, existing);

    const b = trendMap.get(toIstDateKey(v.verified_at));
    if (b) b.verifications += 1;
  }

  // Operational & anomaly checks
  const auditRowsRaw = db
    .prepare(
      `SELECT id, actor_id, actor_email, actor_role, action, entity_type, entity_id,
              summary, metadata_json, created_at
       FROM audit_logs
       ORDER BY created_at DESC
       LIMIT 25`
    )
    .all() as Array<{
    id: string;
    actor_id: string | null;
    actor_email: string | null;
    actor_role: string | null;
    action: string;
    entity_type: string;
    entity_id: string | null;
    summary: string;
    metadata_json: string;
    created_at: string;
  }>;

  const recentAuditLogs: AuditLog[] = auditRowsRaw.map((a) => ({
    id: a.id,
    actorId: a.actor_id,
    actorEmail: a.actor_email,
    actorRole: a.actor_role as AuditLog['actorRole'],
    action: a.action,
    entityType: a.entity_type,
    entityId: a.entity_id,
    summary: a.summary,
    metadata: (() => {
      try {
        return JSON.parse(a.metadata_json) as Record<string, unknown>;
      } catch {
        return {};
      }
    })(),
    createdAt: a.created_at,
  }));

  const recentAdminActionsCount = Number(
    (
      db
        .prepare('SELECT COUNT(*) AS cnt FROM audit_logs WHERE created_at >= ? AND created_at <= ?')
        .get(fromUtc, toUtc) as { cnt: number }
    ).cnt
  );

  const failedOperationsCount = Number(
    (
      db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM audit_logs
           WHERE created_at >= ? AND created_at <= ?
             AND (action LIKE '%BLOCKED%' OR action LIKE '%FAILED%' OR action LIKE '%DENIED%')`
        )
        .get(fromUtc, toUtc) as { cnt: number }
    ).cnt
  );

  const pendingCashApprovalsCount = Number(
    (
      db
        .prepare("SELECT COUNT(*) AS cnt FROM payments WHERE method = 'cash' AND status = 'pending'")
        .get() as { cnt: number }
    ).cnt
  );

  // Real data quality & anomaly detection
  const anomalies: AnalyticsSnapshot['operational']['anomalies'] = [];
  if (!doubleCountCheckPassed) {
    anomalies.push({
      code: 'UPGRADE_DOUBLE_COUNT',
      severity: 'high',
      message: 'One or more upgrade payments do not match the incremental delta. Audit immediately.',
      count: 1,
    });
  }
  const activeWithoutPayment = Number(
    (
      db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM memberships m
           WHERE m.status = 'active'
             AND NOT EXISTS (
               SELECT 1 FROM payments p
               WHERE p.membership_id = m.id AND p.status = 'captured' AND p.amount_paise > 0
             )`
        )
        .get() as { cnt: number }
    ).cnt
  );
  if (activeWithoutPayment > 0) {
    anomalies.push({
      code: 'ACTIVE_WITHOUT_PAYMENT',
      severity: 'high',
      message: 'Active membership(s) found with zero captured payment records.',
      count: activeWithoutPayment,
    });
  }
  const familyOverLimit = Number(
    (
      db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM (
             SELECT fm.membership_id, COUNT(*) AS dep_cnt
             FROM family_members fm
             WHERE fm.is_active = 1
             GROUP BY fm.membership_id
             HAVING dep_cnt > 4
           )`
        )
        .get() as { cnt: number }
    ).cnt
  );
  if (familyOverLimit > 0) {
    anomalies.push({
      code: 'FAMILY_OVER_LIMIT',
      severity: 'high',
      message: 'Membership(s) exceed the 4-dependent cap.',
      count: familyOverLimit,
    });
  }
  if (simulatedPaymentsCount > 0) {
    anomalies.push({
      code: 'SIMULATED_PAYMENTS_PRESENT',
      severity: 'low',
      message: 'Development-simulated Razorpay payments are included in this local ledger (never in prod).',
      count: simulatedPaymentsCount,
    });
  }
  if (failedOperationsCount > 0) {
    anomalies.push({
      code: 'BLOCKED_OR_FAILED_OPS',
      severity: 'medium',
      message: 'Blocked policy attempts (e.g., online Family attempt) or failed operations recorded.',
      count: failedOperationsCount,
    });
  }

  return {
    period: { from: fromKey, to: toKey, prevFrom: prevFromKey, prevTo: prevToKey, timezone: 'Asia/Kolkata' },
    membership: {
      totalRegisteredMembers: seenMembers.size,
      activeMemberships,
      expiredMemberships,
      pendingMemberships,
      suspendedOrRevoked,
      expiringNext30Days,
      individualActive,
      familyActive,
      totalFamilyDependents,
      newRegistrationsInPeriod,
      prevNewRegistrations,
      upgradesInPeriod,
      renewalsInPeriod,
      renewalRatePct,
    },
    financial: {
      grossCollectedPaise,
      prevGrossCollectedPaise,
      refundsAndReversalsPaise,
      netCollectedPaise,
      prevNetCollectedPaise,
      onlineCollectedPaise,
      cashCollectedPaise,
      individualNewRevenuePaise,
      familyNewRevenuePaise,
      upgradeIncrementalRevenuePaise,
      renewalRevenuePaise,
      pendingAmountPaise,
      failedAmountPaise,
      activeMembershipFaceValuePaise,
      estimatedAnnualRunRatePaise: Math.round((netCollectedPaise / spanDays) * 365),
      paymentSuccessRatePct,
      simulatedPaymentsCount,
      legacyImportedCount,
      doubleCountCheckPassed,
    },
    partner: {
      totalPartners: partnerRows.length,
      activePartners,
      inactivePartners,
      totalServices: serviceRows.length,
      activeServices: serviceRows.filter((s) => s.is_active === 1).length,
      partnersByCategory: Array.from(typeCount.entries())
        .map(([type, count]) => ({ type, count }))
        .sort((a, b) => b.count - a.count),
      avgDiscountsByCategory: catDiscounts,
      verificationsInPeriod: verRows.length,
      validVerificationsInPeriod,
      verificationsByPartner: Array.from(verByPartner.values()).sort((a, b) => b.total - a.total),
      partnersAddedOverTime: Array.from(partnerMonthMap.entries())
        .map(([month, count]) => ({ month, count }))
        .sort((a, b) => a.month.localeCompare(b.month)),
    },
    operational: {
      cashByEmployee: Array.from(staffCashMap.values()).sort((a, b) => b.totalPaise - a.totalPaise),
      recentAdminActionsCount,
      failedOperationsCount,
      pendingCashApprovalsCount,
      anomalies,
      verificationResultsBreakdown: Array.from(verResultCount.entries()).map(([result, count]) => ({
        result,
        count,
      })),
      recentAuditLogs,
    },
    trends: Array.from(trendMap.values()),
    metricDefinitions: [
      {
        key: 'net_collected_paise',
        label: 'Net Collected Revenue',
        formula: 'SUM(captured positive payments) - ABS(SUM(captured refund/reversal entries))',
        includedStatuses: 'captured',
        excludedStatuses: 'pending, authorized, failed, rejected',
        notes: 'Upgrades contribute ONLY their incremental cash delta (e.g. ₹500), never ₹999.',
      },
      {
        key: 'upgrade_incremental_revenue_paise',
        label: 'Upgrade Incremental Revenue',
        formula: "SUM(amount_paise) WHERE kind = 'upgrade' AND status = 'captured'",
        includedStatuses: 'captured',
        excludedStatuses: 'pending, rejected, failed',
        notes: 'Original Individual Razorpay payment remains untouched and distinct.',
      },
      {
        key: 'active_membership_face_value_paise',
        label: 'Active Membership Face Value (Not Cash)',
        formula: 'SUM(plan_price_paise) across currently active memberships',
        includedStatuses: 'active (end_date >= now)',
        excludedStatuses: 'expired, pending_payment, suspended, revoked',
        notes: 'Reference metric only — separated from actual collected cash revenue.',
      },
      {
        key: 'payment_success_rate_pct',
        label: 'Payment Success Rate',
        formula: 'captured / (captured + failed) * 100 across purchase/upgrade/renewal attempts',
        includedStatuses: 'captured, failed',
        excludedStatuses: 'pending, refund, reversal',
        notes: 'Abandoned orders still pending are excluded from failure denominator.',
      },
      {
        key: 'verifications_in_period',
        label: 'QR Verification Events',
        formula: 'COUNT(*) from verifications table in IST date range',
        includedStatuses: 'all logged verification results',
        excludedStatuses: 'none (broken down by valid/expired/invalid)',
        notes: 'Real logged scans only — zero fabricated partner utilization.',
      },
    ],
  };
}
