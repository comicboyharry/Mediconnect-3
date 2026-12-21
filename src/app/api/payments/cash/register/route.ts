import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/auth';
import { cashRegisterSchema } from '@/lib/validation';
import { createDirectCashMembership } from '@/lib/store';
import { verifySameOrigin } from '@/lib/rate-limit';

export async function POST(req: NextRequest) {
  const csrf = verifySameOrigin(req);
  if (csrf) return csrf;
  const auth = await requirePermission('members.create_cash');
  if (auth.error) return auth.error;

  const body = await req.json().catch(() => null);
  const parsed = cashRegisterSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid cash registration payload.' },
      { status: 400 }
    );
  }

  try {
    const result = createDirectCashMembership({
      staff: auth.user,
      ...parsed.data,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    const code = err instanceof Error ? err.message : 'ERROR';
    if (code === 'STAFF_EMAIL_CANNOT_BE_MEMBER') {
      return NextResponse.json(
        { error: 'This email belongs to a staff/partner account and cannot be registered as a cash member.', code },
        { status: 409 }
      );
    }
    if (code === 'IDEMPOTENCY_KEY_CONFLICT') {
      return NextResponse.json(
        { error: 'This idempotency key is already bound to another member.', code },
        { status: 409 }
      );
    }
    if (code === 'ALREADY_ACTIVE_MEMBERSHIP') {
      return NextResponse.json(
        { error: 'This customer already has an active membership. Use Cash Upgrade or Renewal instead.', code },
        { status: 409 }
      );
    }
    if (code.startsWith('AMOUNT_MISMATCH')) {
      return NextResponse.json(
        { error: 'Collected cash amount must match the configured plan price exactly.', code },
        { status: 400 }
      );
    }
    return NextResponse.json({ error: code }, { status: 400 });
  }
}
