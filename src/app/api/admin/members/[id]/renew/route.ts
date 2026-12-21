import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/auth';
import { renewMembershipSchema } from '@/lib/validation';
import { renewMembershipByCash } from '@/lib/store';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requirePermission('members.renew');
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const body = await req.json().catch(() => null);
  const parsed = renewMembershipSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid renewal payload.' }, { status: 400 });
  }

  try {
    const result = renewMembershipByCash({
      staff: auth.user,
      membershipId: id,
      ...parsed.data,
    });
    return NextResponse.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Renewal failed.';
    return NextResponse.json({ error: msg }, { status: msg === 'MEMBERSHIP_NOT_FOUND' ? 404 : 400 });
  }
}
