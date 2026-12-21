import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { isPaymentSimulatorAllowed } from '@/lib/env';
import { computeSimulatedSignature } from '@/lib/razorpay';
import { getMemberProfileByUserId, getPaymentByRazorpayOrderId } from '@/lib/store';
import { generateId } from '@/lib/crypto';

/**
 * DEV-ONLY helper to generate a valid HMAC signature for a simulated local order.
 * Hard-blocked in production (returns 403/404 whenever simulator is disallowed).
 */
export async function POST(req: NextRequest) {
  if (!isPaymentSimulatorAllowed()) {
    return NextResponse.json(
      { error: 'Payment simulator is disabled in this environment.', code: 'SIMULATOR_DISABLED' },
      { status: 403 }
    );
  }
  const auth = await requireAuth();
  if (auth.error) return auth.error;

  const body = (await req.json().catch(() => null)) as { orderId?: string } | null;
  if (!body?.orderId) {
    return NextResponse.json({ error: 'orderId required.' }, { status: 400 });
  }

  const pay = getPaymentByRazorpayOrderId(body.orderId);
  if (!pay || !pay.isSimulated) {
    return NextResponse.json({ error: 'Simulated order not found.' }, { status: 404 });
  }
  const caller = getMemberProfileByUserId(auth.user.id);
  if (!caller || pay.memberId !== caller.id) {
    return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
  }

  const paymentId = `pay_SIM_${generateId().replace(/-/g, '').slice(0, 14)}`;
  const signature = computeSimulatedSignature(body.orderId, paymentId);
  return NextResponse.json({ paymentId, signature, simulated: true });
}
