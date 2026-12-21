import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/auth';
import { paymentReverseSchema } from '@/lib/validation';
import { reverseOrRefundPayment } from '@/lib/store';
import { verifySameOrigin } from '@/lib/rate-limit';

export async function POST(req: NextRequest) {
  const csrf = verifySameOrigin(req);
  if (csrf) return csrf;
  const auth = await requirePermission('payments.reverse_refund');
  if (auth.error) return auth.error;

  const body = await req.json().catch(() => null);
  const parsed = paymentReverseSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid reversal payload.' }, { status: 400 });
  }

  try {
    const reversal = reverseOrRefundPayment({ staff: auth.user, ...parsed.data });
    return NextResponse.json({ reversal }, { status: 201 });
  } catch (err) {
    const code = err instanceof Error ? err.message : 'ERROR';
    return NextResponse.json({ error: code }, { status: 400 });
  }
}
