import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/auth';
import { hasPermission } from '@/lib/rbac';
import {
  getAnalyticsSnapshot,
  listAuditLogs,
  listDiscountPolicies,
  listMembersAdmin,
  listPartners,
  listPaymentsAdmin,
  listPlans,
  listServices,
  listStaffAdmin,
  listSystemSettings,
  listVerifications,
} from '@/lib/store';
import { getIntegrationStatus } from '@/lib/env';

export async function GET(req: NextRequest) {
  const auth = await requirePermission('admin.access');
  if (auth.error) return auth.error;

  const user = auth.user;
  const search = req.nextUrl.searchParams.get('search') || undefined;
  const isFullAdmin = hasPermission(user.role, 'analytics.view_full');

  // F-08 FIX: Redact signed qrToken from bulk member lists for non-admin staff roles
  const membersRaw = listMembersAdmin({ search, limit: 250 });
  const members = isFullAdmin ? membersRaw : membersRaw.map((m) => ({ ...m, qrToken: '' }));
  const payments = hasPermission(user.role, 'payments.view_all')
    ? listPaymentsAdmin({ search, limit: 250 })
    : listPaymentsAdmin({ recordedBy: user.id, search, limit: 100 });

  const ownCollectedPaise = payments
    .filter((p) => p.recordedBy === user.id && p.method === 'cash' && p.status === 'captured' && p.amountPaise > 0)
    .reduce((sum, p) => sum + p.amountPaise, 0);

  const verifications = hasPermission(user.role, 'verify.history_all')
    ? listVerifications({ limit: 100 })
    : listVerifications({ verifiedBy: user.id, limit: 50 });

  return NextResponse.json({
    user,
    integration: getIntegrationStatus(),
    plans: listPlans(),
    discountPolicies: listDiscountPolicies(),
    members,
    payments,
    partners: listPartners({ includeInactive: true }),
    services: listServices({ includeInactive: true }),
    staff: hasPermission(user.role, 'staff.view') ? listStaffAdmin() : [],
    verifications,
    auditLogs: hasPermission(user.role, 'audit.view') ? listAuditLogs(80) : [],
    settings: hasPermission(user.role, 'settings.manage') ? listSystemSettings() : [],
    analytics: isFullAdmin ? getAnalyticsSnapshot() : null,
    ownStats: {
      collectedCashPaise: ownCollectedPaise,
      recordedPaymentsCount: payments.filter((p) => p.recordedBy === user.id).length,
      verificationsCount: verifications.filter((v) => v.verifiedBy === user.id).length,
      pendingCashCount: payments.filter((p) => p.method === 'cash' && p.status === 'pending').length,
    },
  });
}
