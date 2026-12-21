import { NextResponse } from 'next/server';
import { requirePermission } from '@/lib/auth';
import { getPartnerById, listVerifications, listServices, listDiscountPolicies } from '@/lib/store';

export async function GET() {
  const auth = await requirePermission('partner.portal');
  if (auth.error) return auth.error;

  const partnerId = auth.user.partnerId;
  if (!partnerId) {
    return NextResponse.json({ error: 'No healthcare partner facility is bound to this account.' }, { status: 404 });
  }

  const partner = getPartnerById(partnerId);
  if (!partner) {
    return NextResponse.json({ error: 'Bound partner facility not found.' }, { status: 404 });
  }

  const verifications = listVerifications({ partnerId, limit: 100 });
  const services = listServices({ partnerId, includeInactive: true });
  const discountPolicies = listDiscountPolicies();

  return NextResponse.json({
    user: auth.user,
    partner,
    verifications,
    services,
    discountPolicies,
    stats: {
      totalScans: verifications.length,
      validScans: verifications.filter((v) => v.result === 'valid').length,
      invalidOrExpired: verifications.filter((v) => v.result !== 'valid').length,
    },
  });
}
