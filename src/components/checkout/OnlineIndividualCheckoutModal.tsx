'use client';

import { useState } from 'react';
import { Lock, ShieldCheck, X, AlertCircle, CheckCircle2, Sparkles } from 'lucide-react';
import { formatINR } from '@/lib/money';

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open: () => void;
      on: (event: string, cb: (resp: { error?: { description?: string } }) => void) => void;
    };
  }
}

export function OnlineIndividualCheckoutModal({
  pricePaise,
  onClose,
  onSuccess,
}: {
  pricePaise: number;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [step, setStep] = useState<'review' | 'sim_confirm' | 'verifying' | 'done'>('review');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [simOrder, setSimOrder] = useState<{ orderId: string; amountPaise: number } | null>(null);

  async function startCheckout() {
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/payments/razorpay/create-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ planCode: 'individual' }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not initiate online checkout.');
        return;
      }

      if (data.simulated) {
        setSimOrder({ orderId: data.orderId, amountPaise: data.amountPaise });
        setStep('sim_confirm');
        return;
      }

      // Live/Test Razorpay Standard Checkout
      if (!window.Razorpay) {
        await new Promise<void>((resolve, reject) => {
          const s = document.createElement('script');
          s.src = 'https://checkout.razorpay.com/v1/checkout.js';
          s.onload = () => resolve();
          s.onerror = () => reject(new Error('Unable to load Razorpay SDK.'));
          document.body.appendChild(s);
        });
      }

      const rzp = new window.Razorpay!({
        key: data.keyId,
        amount: data.amountPaise,
        currency: data.currency,
        order_id: data.orderId,
        name: 'MediConnect',
        description: 'Individual Annual Healthcare Membership',
        prefill: data.prefill,
        theme: { color: '#0d9488' },
        handler: async (resp: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => {
          setStep('verifying');
          const vRes = await fetch('/api/payments/razorpay/verify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              razorpayOrderId: resp.razorpay_order_id,
              razorpayPaymentId: resp.razorpay_payment_id,
              razorpaySignature: resp.razorpay_signature,
              planCode: 'individual',
            }),
          });
          const vData = await vRes.json();
          if (!vRes.ok) {
            setError(vData.error || 'Payment verification failed.');
            setStep('review');
            return;
          }
          setStep('done');
          setTimeout(onSuccess, 1000);
        },
        modal: {
          ondismiss: () => setError('Payment cancelled — no charge was made. Your membership remains unchanged.'),
        },
      });
      rzp.on('payment.failed', (r) => {
        setError(`Payment failed: ${r.error?.description || 'Transaction declined'}`);
      });
      rzp.open();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Checkout error.');
    } finally {
      setBusy(false);
    }
  }

  async function completeSimulatedPayment() {
    if (!simOrder) return;
    setBusy(true);
    setError('');
    try {
      const simRes = await fetch('/api/payments/razorpay/simulate-sign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId: simOrder.orderId }),
      });
      const simData = await simRes.json();
      if (!simRes.ok) {
        setError(simData.error || 'Simulator unavailable.');
        return;
      }

      setStep('verifying');
      const vRes = await fetch('/api/payments/razorpay/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          razorpayOrderId: simOrder.orderId,
          razorpayPaymentId: simData.paymentId,
          razorpaySignature: simData.signature,
          planCode: 'individual',
        }),
      });
      const vData = await vRes.json();
      if (!vRes.ok) {
        setError(vData.error || 'Verification failed.');
        setStep('review');
        return;
      }
      setStep('done');
      setTimeout(onSuccess, 900);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Simulated payment error.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-2.5 py-0.5 text-[11px] font-bold text-brand-700">
              <Lock className="h-3 w-3" />
              Individual Plan Only Online
            </div>
            <h3 className="mt-2 font-display text-xl font-bold text-slate-900">
              Online Membership Checkout
            </h3>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
            <X className="h-5 w-5" />
          </button>
        </div>

        {error && (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-800">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {step === 'review' && (
          <div className="mt-5 space-y-4">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-bold text-slate-900">Individual Membership</div>
                  <div className="text-xs text-slate-500">1 primary member · 365 days validity</div>
                </div>
                <div className="font-display text-2xl font-extrabold text-brand-700">
                  {formatINR(pricePaise)}
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-xs text-sky-900 leading-relaxed">
              <strong>Want a Family Pass?</strong> Online checkout supports Individual membership only. After activating your Individual pass, upgrade to Family (up to 5 members) anytime by paying only the cash difference with a MediConnect representative.
            </div>

            <div className="flex gap-2.5 pt-1">
              <button onClick={onClose} className="mc-btn-secondary flex-1">Cancel</button>
              <button onClick={startCheckout} disabled={busy} className="mc-btn-primary flex-[1.5]">
                <ShieldCheck className="h-4 w-4" />
                {busy ? 'Creating Order...' : `Pay ${formatINR(pricePaise)}`}
              </button>
            </div>
          </div>
        )}

        {step === 'sim_confirm' && simOrder && (
          <div className="mt-5 space-y-4">
            <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 space-y-1.5">
              <div className="flex items-center gap-1.5 font-extrabold uppercase tracking-wide text-amber-800">
                <Sparkles className="h-4 w-4" />
                Simulated Development Gateway (No Real Charge)
              </div>
              <p>Razorpay credentials are not set in this local environment. This dev-only test path signs an order with HMAC-SHA256 and marks the transaction <strong>is_simulated = true</strong>.</p>
              <div className="font-mono text-[11px] text-amber-900 pt-1">Order: {simOrder.orderId}</div>
            </div>
            <div className="flex gap-2.5">
              <button onClick={onClose} className="mc-btn-secondary flex-1">Dismiss (Test Cancel)</button>
              <button onClick={completeSimulatedPayment} disabled={busy} className="mc-btn-primary flex-[1.4]">
                {busy ? 'Verifying...' : `Simulate ${formatINR(simOrder.amountPaise)} Paid`}
              </button>
            </div>
          </div>
        )}

        {step === 'verifying' && (
          <div className="py-10 text-center space-y-3">
            <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-slate-200 border-t-brand-600" />
            <div className="text-sm font-semibold text-slate-700">Verifying cryptographic signature & activating pass...</div>
          </div>
        )}

        {step === 'done' && (
          <div className="py-8 text-center space-y-2">
            <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-500" />
            <div className="font-display text-lg font-bold text-slate-900">Membership Activated!</div>
            <div className="text-xs text-slate-500">Redirecting to your digital pass...</div>
          </div>
        )}
      </div>
    </div>
  );
}
