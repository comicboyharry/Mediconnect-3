/**
 * MediConnect V2 — Razorpay REST Integration & Strict Dev-Only Simulator Guard.
 * Uses official Razorpay REST API directly via fetch (no bloated SDK).
 * NEVER enables simulator in production. NEVER exposes RAZORPAY_KEY_SECRET to client.
 */

import crypto from 'node:crypto';
import { isPaymentSimulatorAllowed, isRazorpayConfigured } from './env';
import { verifyRazorpayPaymentSignature, verifyRazorpayWebhookSignature } from './crypto';

export interface RazorpayOrderResponse {
  orderId: string;
  amountPaise: number;
  currency: 'INR';
  keyId: string;
  simulated: boolean;
  receipt: string;
}

export async function createRazorpayOrder(params: {
  amountPaise: number;
  receipt: string;
  notes: Record<string, string>;
}): Promise<RazorpayOrderResponse> {
  const { amountPaise, receipt, notes } = params;

  if (isRazorpayConfigured()) {
    const keyId = process.env.RAZORPAY_KEY_ID!;
    const keySecret = process.env.RAZORPAY_KEY_SECRET!;
    const authHeader = Buffer.from(`${keyId}:${keySecret}`).toString('base64');

    const res = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${authHeader}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: amountPaise,
        currency: 'INR',
        receipt: receipt.slice(0, 40),
        notes,
      }),
      signal: AbortSignal.timeout(12000),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`RAZORPAY_ORDER_FAILED (${res.status}): ${errBody.slice(0, 200)}`);
    }

    const data = (await res.json()) as { id: string; amount: number; currency: string };
    return {
      orderId: data.id,
      amountPaise: data.amount,
      currency: 'INR',
      keyId: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || keyId,
      simulated: false,
      receipt,
    };
  }

  if (!isPaymentSimulatorAllowed()) {
    throw new Error(
      'PAYMENT_GATEWAY_UNAVAILABLE: Razorpay credentials are missing and payment simulator is disabled in this environment.'
    );
  }

  // Explicit development-only simulated order (clearly flagged simulated: true!)
  const simOrderId = `order_SIM_${crypto.randomBytes(8).toString('hex')}`;
  return {
    orderId: simOrderId,
    amountPaise,
    currency: 'INR',
    keyId: 'rzp_SIM_DEV_ONLY',
    simulated: true,
    receipt,
  };
}

export function computeSimulatedSignature(orderId: string, paymentId: string): string {
  const simSecret = process.env.SESSION_SECRET || 'mediconnect-v2-sim-dev-secret';
  return crypto.createHmac('sha256', simSecret).update(`${orderId}|${paymentId}`).digest('hex');
}

export function verifyOrderPaymentSignature(params: {
  orderId: string;
  paymentId: string;
  signature: string;
  orderIsSimulated: boolean;
}): boolean {
  const { orderId, paymentId, signature, orderIsSimulated } = params;

  if (orderIsSimulated) {
    if (!isPaymentSimulatorAllowed()) return false;
    const expected = computeSimulatedSignature(orderId, paymentId);
    const a = Buffer.from(expected, 'utf8');
    const b = Buffer.from(signature, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  const secret = process.env.RAZORPAY_KEY_SECRET;
  if (!secret) return false;
  return verifyRazorpayPaymentSignature(orderId, paymentId, signature, secret);
}

export function verifyWebhookSignature(rawBody: string, signatureHeader: string | null): boolean {
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!webhookSecret || !signatureHeader) return false;
  return verifyRazorpayWebhookSignature(rawBody, signatureHeader, webhookSecret);
}

export { isRazorpayConfigured, isPaymentSimulatorAllowed };
