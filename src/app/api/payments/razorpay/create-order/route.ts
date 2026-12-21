import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { createRazorpayOrderSchema } from '@/lib/validation';
import {
  createPendingOnlineIndividualPayment,
  getPlan,
  logBlockedOnlineFamilyAttempt,
  updateMemberProfile,
} from '@/lib/store';
import { createRazorpayOrder } from '@/lib/razorpay';
import { generateReceiptNumber } from '@/lib/crypto';
import { verifySameOrigin } from '@/lib/rate-limit';

/**
 * POST /api/payments/razorpay/create-order
 *
 * CRITICAL BUSINESS RULE (HARD ENFORCED):
 * Online Razorpay checkout STRICTLY accepts 'individual' membership ONLY.
 * Any attempt to submit 'family', 'upgrade', or any other plan code is rejected with
 * HTTP 403 FAMILY_PLAN_CASH_ONLY and recorded in the audit log.
 * Client-supplied prices are completely ignored; price always comes from DB `membership_plans`.
 */
export async function POST(req: NextRequest) {
  const csrf = verifySameOrigin(req);
  if (csrf) return csrf;
  const auth = await requireAuth();
  if (auth.error) return auth.error;

  const body = await req.json().catch(() => null);
  const parsed = createRazorpayOrderSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid checkout payload.' },
      { status: 400 }
    );
  }

  const requestedPlan = parsed.data.planCode;
  if (requestedPlan !== 'individual') {
    logBlockedOnlineFamilyAttempt(auth.user, requestedPlan);
    return NextResponse.json(
      {
        error:
          'Online payment is strictly available for Individual membership only. Family membership and Individual-to-Family upgrades are available exclusively through authorized cash-assisted workflows.',
        code: 'FAMILY_PLAN_CASH_ONLY',
      },
      { status: 403 }
    );
  }

  try {
    if (parsed.data.fullName || parsed.data.phone || parsed.data.city) {
      updateMemberProfile(auth.user, {
        fullName: parsed.data.fullName,
        phone: parsed.data.phone,
        city: parsed.data.city,
      });
    }

    const plan = getPlan('individual');
    if (!plan.onlineCheckoutAllowed || !plan.isActive) {
      return NextResponse.json(
        { error: 'Online Individual checkout is currently disabled.', code: 'PLAN_ONLINE_DISABLED' },
        { status: 403 }
      );
    }

    // Amount ALWAYS computed server-side from configured DB plan price
    const order = await createRazorpayOrder({
      amountPaise: plan.pricePaise,
      receipt: generateReceiptNumber(),
      notes: {
        userId: auth.user.id,
        planCode: 'individual',
        environment: orderEnvTag(),
      },
    });

    const created = createPendingOnlineIndividualPayment({
      user: auth.user,
      orderId: order.orderId,
      amountPaise: plan.pricePaise,
      simulated: order.simulated,
      idempotencyKey: parsed.data.idempotencyKey,
    });

    return NextResponse.json({
      orderId: order.orderId,
      keyId: order.keyId,
      amountPaise: plan.pricePaise,
      currency: 'INR',
      planCode: 'individual',
      planName: plan.name,
      simulated: order.simulated,
      paymentId: created.payment.id,
      membershipId: created.membership.id,
      prefill: {
        name: auth.user.fullName,
        email: auth.user.email,
        contact: auth.user.phone || '',
      },
    });
  } catch (err) {
    const code = err instanceof Error ? err.message : 'ORDER_CREATION_FAILED';
    if (code === 'IDEMPOTENCY_KEY_CONFLICT') {
      return NextResponse.json(
        { error: 'This idempotency key is already bound to another request.', code },
        { status: 409 }
      );
    }
    if (code === 'ALREADY_ACTIVE_MEMBERSHIP') {
      return NextResponse.json(
        {
          error:
            'You already have an active membership. To upgrade from Individual to Family, please visit a MediConnect representative to pay the cash difference.',
          code,
        },
        { status: 409 }
      );
    }
    if (code.startsWith('PAYMENT_GATEWAY_UNAVAILABLE')) {
      return NextResponse.json({ error: code, code: 'PAYMENT_GATEWAY_UNAVAILABLE' }, { status: 503 });
    }
    return NextResponse.json({ error: code }, { status: 500 });
  }
}

function orderEnvTag(): string {
  return process.env.VERCEL_ENV || process.env.NODE_ENV || 'development';
}
