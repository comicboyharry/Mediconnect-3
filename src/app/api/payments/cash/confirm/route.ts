import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/auth';
import { cashConfirmSchema } from '@/lib/validation';
import { confirmPendingCashPayment } from '@/lib/store';
import { verifySameOrigin } from '@/lib/rate-limit';

export async function POST(req: NextRequest) {
  const csrf = verifySameOrigin(req);
  if (csrf) return csrf;
  const auth = await requirePermission('payments.cash_confirm');
  if (auth.error) return auth.error;

  const body = await req.json().catch(() => null);
  const parsed = cashConfirmSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid payload.' }, { status: 400 });
  }

  try {
    const result = confirmPendingCashPayment({ staff: auth.user, ...parsed.data });
    return NextResponse.json(result);
  } catch (err) {
    const code = err instanceof Error ? err.message : 'ERROR';
    if (code.startsWith('PAYMENT_NOT_PENDING')) {
      return NextResponse.json({ error: 'Payment has already been processed.', code }, { status: 409 });
    }
    if (code === 'PAYMENT_NOT_FOUND') return NextResponse.json({ error: 'Payment not found.', code }, { status: 404 });
    return NextResponse.json({ error: code }, { status: 400 });
  }
}
