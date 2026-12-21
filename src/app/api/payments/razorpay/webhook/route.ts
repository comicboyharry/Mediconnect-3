import { NextRequest, NextResponse } from 'next/server';
import { verifyWebhookSignature } from '@/lib/razorpay';
import { captureVerifiedOnlineIndividualPayment, markOnlinePaymentFailed } from '@/lib/store';

/**
 * POST /api/payments/razorpay/webhook
 * Authoritative async Razorpay webhook handler (idempotent via payment_events.external_event_id).
 */
export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const signature = req.headers.get('x-razorpay-signature');
  const eventId = req.headers.get('x-razorpay-event-id') || undefined;

  if (!process.env.RAZORPAY_WEBHOOK_SECRET) {
    return NextResponse.json(
      { error: 'RAZORPAY_WEBHOOK_SECRET is not configured.', code: 'WEBHOOK_NOT_CONFIGURED' },
      { status: 503 }
    );
  }

  if (!verifyWebhookSignature(rawBody, signature)) {
    return NextResponse.json({ error: 'Invalid webhook signature.', code: 'INVALID_WEBHOOK_SIGNATURE' }, { status: 400 });
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON.' }, { status: 400 });
  }

  const event = String(payload.event || '');
  const paymentEntity = (
    (payload.payload as Record<string, unknown> | undefined)?.payment as Record<string, unknown> | undefined
  )?.entity as Record<string, unknown> | undefined;

  const orderId = paymentEntity?.order_id ? String(paymentEntity.order_id) : '';
  const paymentId = paymentEntity?.id ? String(paymentEntity.id) : '';

  try {
    if ((event === 'payment.captured' || event === 'order.paid') && orderId && paymentId) {
      const res = captureVerifiedOnlineIndividualPayment({
        orderId,
        paymentId,
        externalEventId: eventId || `wh:${event}:${paymentId}`,
        actor: null,
        verifiedVia: 'webhook',
        rawEventPayload: { event, orderId, paymentId },
      });
      return NextResponse.json({ ok: true, alreadyCaptured: res.alreadyCaptured });
    }

    if (event === 'payment.failed' && orderId) {
      markOnlinePaymentFailed({
        orderId,
        externalEventId: eventId || `wh:failed:${orderId}:${paymentId}`,
        reason: paymentEntity?.error_description ? String(paymentEntity.error_description) : 'Payment failed',
      });
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ ok: true, ignoredEvent: event });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Webhook processing error.';
    if (msg === 'PAYMENT_ORDER_NOT_FOUND') {
      return NextResponse.json({ ok: true, note: 'Order not found in this environment.' });
    }
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
