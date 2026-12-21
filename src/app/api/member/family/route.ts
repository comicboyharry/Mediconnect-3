import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { familyMemberSchema } from '@/lib/validation';
import { addFamilyMemberForUser, getActiveOrLatestMembershipForUser } from '@/lib/store';

export async function GET() {
  const auth = await requireAuth();
  if (auth.error) return auth.error;
  const membership = getActiveOrLatestMembershipForUser(auth.user.id);
  return NextResponse.json({
    planCode: membership?.planCode ?? null,
    maxAdditionalMembers: membership?.maxAdditionalMembers ?? 0,
    familyMembers: membership?.familyMembers ?? [],
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;

  const body = await req.json().catch(() => null);
  const parsed = familyMemberSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid family member details.' },
      { status: 400 }
    );
  }

  try {
    const member = addFamilyMemberForUser(auth.user, parsed.data);
    return NextResponse.json({ member }, { status: 201 });
  } catch (err) {
    const code = err instanceof Error ? err.message : 'ERROR';
    if (code === 'FAMILY_PLAN_REQUIRED') {
      return NextResponse.json(
        {
          error: 'Family members can only be added on an active Family membership. Upgrade your Individual pass via cash with an authorized MediConnect representative.',
          code,
        },
        { status: 403 }
      );
    }
    if (code.startsWith('FAMILY_LIMIT_REACHED')) {
      return NextResponse.json(
        { error: 'Maximum of 4 additional family members reached (5 total including primary member).', code: 'FAMILY_LIMIT_REACHED' },
        { status: 409 }
      );
    }
    if (code === 'DUPLICATE_FAMILY_MEMBER') {
      return NextResponse.json({ error: 'This family member is already listed on your card.', code }, { status: 409 });
    }
    if (code === 'MEMBERSHIP_EXPIRED' || code === 'NO_ACTIVE_MEMBERSHIP') {
      return NextResponse.json({ error: 'An active Family membership is required to add dependents.', code }, { status: 403 });
    }
    return NextResponse.json({ error: code }, { status: 400 });
  }
}
