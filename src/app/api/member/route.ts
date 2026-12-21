import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import {
  getOrCreateMemberProfileForUser,
  getActiveOrLatestMembershipForUser,
  listMemberPayments,
  updateMemberProfile,
  listPlans,
  listDiscountPolicies,
} from '@/lib/store';
import { updateProfileSchema } from '@/lib/validation';

export async function GET() {
  const auth = await requireAuth();
  if (auth.error) return auth.error;

  const profile = getOrCreateMemberProfileForUser(auth.user);
  const membership = getActiveOrLatestMembershipForUser(auth.user.id);
  const { payments, receipts } = listMemberPayments(auth.user.id);

  return NextResponse.json({
    user: auth.user,
    profile,
    membership,
    payments,
    receipts,
    plans: listPlans(),
    discountPolicies: listDiscountPolicies(),
  });
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;

  const body = await req.json().catch(() => null);
  const parsed = updateProfileSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid profile update.' },
      { status: 400 }
    );
  }

  const profile = updateMemberProfile(auth.user, parsed.data);
  return NextResponse.json({ profile });
}
