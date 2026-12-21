import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/auth';
import { cashRejectSchema } from '@/lib/validation';
import { rejectPendingCashPayment } from '@/lib/store';

export async function POST(req: NextRequest) {
  const auth = await requirePermission('payments.cash_reject');
  if (auth.error) return auth.error;

  const body = await req.json().catch(() => null);
  const parsed = cashRejectSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid payload.' }, { status: 400 });
  }

  try {
    const payment = rejectPendingCashPayment({ staff: auth.user, ...parsed.data });
    return NextResponse.json({ payment });
  } catch (err) {
    const code = err instanceof Error ? err.message : 'ERROR';
    if (code === 'PAYMENT_NOT_PENDING') return NextResponse.json({ error: 'Payment is not pending.', code }, { status: 409 });
    return NextResponse.json({ error: code }, { status: 400 });
  }
}
