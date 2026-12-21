import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { verifyRazorpayPaymentSchema } from '@/lib/validation';
import {
  captureVerifiedOnlineIndividualPayment,
  getMemberProfileByUserId,
  getPaymentByRazorpayOrderId,
  logBlockedOnlineFamilyAttempt,
} from '@/lib/store';
import { verifyOrderPaymentSignature } from '@/lib/razorpay';

export async function POST(req: NextRequest) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;

  const body = await req.json().catch(() => null);
  const parsed = verifyRazorpayPaymentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid verification payload.' },
      { status: 400 }
    );
  }

  if (parsed.data.planCode && parsed.data.planCode !== 'individual') {
    logBlockedOnlineFamilyAttempt(auth.user, parsed.data.planCode);
    return NextResponse.json(
      { error: 'Online verification strictly supports Individual membership only.', code: 'FAMILY_PLAN_CASH_ONLY' },
      { status: 403 }
    );
  }

  const existing = getPaymentByRazorpayOrderId(parsed.data.razorpayOrderId);
  if (!existing) {
    return NextResponse.json({ error: 'Order not found.', code: 'PAYMENT_ORDER_NOT_FOUND' }, { status: 404 });
  }

  // Strict ownership check: verify payment's memberId belongs to authenticated user
  const callerMember = getMemberProfileByUserId(auth.user.id);
  if (!callerMember || existing.memberId !== callerMember.id) {
    return NextResponse.json({ error: 'Forbidden.', code: 'FORBIDDEN' }, { status: 403 });
  }

  // Never trust client's `simulated` flag — ALWAYS check server-persisted `existing.isSimulated`!
  const signatureOk = verifyOrderPaymentSignature({
    orderId: parsed.data.razorpayOrderId,
    paymentId: parsed.data.razorpayPaymentId,
    signature: parsed.data.razorpaySignature,
    orderIsSimulated: existing.isSimulated,
  });

  if (!signatureOk) {
    return NextResponse.json(
      { error: 'Invalid payment signature. Membership was NOT activated.', code: 'INVALID_SIGNATURE' },
      { status: 400 }
    );
  }

  try {
    const result = captureVerifiedOnlineIndividualPayment({
      orderId: parsed.data.razorpayOrderId,
      paymentId: parsed.data.razorpayPaymentId,
      actor: auth.user,
      verifiedVia: 'checkout_verify',
      rawEventPayload: { razorpayOrderId: parsed.data.razorpayOrderId, razorpayPaymentId: parsed.data.razorpayPaymentId },
    });

    return NextResponse.json({
      ok: true,
      alreadyCaptured: result.alreadyCaptured,
      simulated: result.payment.isSimulated,
      payment: result.payment,
      membership: result.membership,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Verification error.';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
