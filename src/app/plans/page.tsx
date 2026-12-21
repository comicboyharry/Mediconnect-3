'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowRight,
  Banknote,
  CheckCircle2,
  CreditCard,
  Lock,
  Phone,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import { AppShell } from '@/components/brand/AppShell';
import { OnlineIndividualCheckoutModal } from '@/components/checkout/OnlineIndividualCheckoutModal';
import { ReactiveSpotlightCard } from '@/components/reactive/ReactiveFX';
import { formatINR } from '@/lib/money';
import type { DiscountPolicy, MembershipPlan, SafeUser } from '@/lib/types';

interface CatalogResponse {
  plans: MembershipPlan[];
  discountPolicies: DiscountPolicy[];
  activePartnerCount: number;
  integration?: {
    supportPhonePrimary?: string;
    supportPhoneSecondary?: string;
    defaultCity?: string;
  };
}

export default function PlansPage() {
  const router = useRouter();
  const [catalog, setCatalog] = useState<CatalogResponse | null>(null);
  const [user, setUser] = useState<SafeUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showCheckout, setShowCheckout] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [catRes, meRes] = await Promise.all([
        fetch('/api/public/catalog', { cache: 'no-store' }),
        fetch('/api/auth/me', { cache: 'no-store' }),
      ]);
      if (!catRes.ok) {
        throw new Error('Could not load membership plans.');
      }
      const catJson = (await catRes.json()) as CatalogResponse;
      setCatalog(catJson);
      if (meRes.ok) {
        const meJson = (await meRes.json()) as { user: SafeUser | null };
        setUser(meJson.user ?? null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load plans.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const individualPlan = catalog?.plans.find((p) => p.code === 'individual');
  const familyPlan = catalog?.plans.find((p) => p.code === 'family');
  const individualPricePaise = individualPlan?.pricePaise ?? 49900;
  const familyPricePaise = familyPlan?.pricePaise ?? 99900;
  const upgradeDeltaPaise = Math.max(0, familyPricePaise - individualPricePaise);

  const phonePrimary = catalog?.integration?.supportPhonePrimary || '+91 93996 85200';
  const phoneSecondary = catalog?.integration?.supportPhoneSecondary || '+91 91715 19675';
  const policies = (catalog?.discountPolicies || []).filter((d) => d.isApproved);

  function handleBuyIndividual() {
    if (!user) {
      router.push('/auth');
      return;
    }
    setShowCheckout(true);
  }

  return (
    <AppShell>
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 sm:py-14 space-y-12">
        {/* Header */}
        <div className="max-w-3xl space-y-3">
          <div className="inline-flex items-center gap-2 rounded-full border border-brand-200 bg-brand-50 px-3 py-1 text-xs font-bold text-brand-800">
            <ShieldCheck className="h-3.5 w-3.5" />
            Membership Plans · Indore Launch Pricing
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900">
            Simple, honest <span className="mc-gradient-text">annual membership</span> plans
          </h1>
          <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
            Activate the <strong>Individual Pass ({formatINR(individualPricePaise)}/yr)</strong> online in seconds, or choose our <strong>cash-assisted Family Pass ({formatINR(familyPricePaise)}/yr)</strong> covering up to 5 members.
          </p>
          <p className="text-xs font-medium text-slate-500">
            ऑनलाइन पेमेंट केवल इंडिविजुअल प्लान ({formatINR(individualPricePaise)}/साल) के लिए है। फैमिली प्लान व ₹500 अपग्रेड कैश-असिस्टेड हैं।
          </p>
        </div>

        {error && (
          <div className="mc-card border-rose-200 bg-rose-50 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-2.5 text-sm text-rose-800">
              <AlertCircle className="h-5 w-5 shrink-0 text-rose-600 mt-0.5" />
              <div>
                <div className="font-bold">Could not load live plan catalog</div>
                <div className="text-xs text-rose-700">{error}</div>
              </div>
            </div>
            <button onClick={loadData} className="mc-btn-secondary shrink-0">
              <RefreshCw className="h-4 w-4" />
              Retry
            </button>
          </div>
        )}

        {/* Plan Cards */}
        {loading ? (
          <div className="grid gap-6 lg:grid-cols-2">
            {[1, 2].map((i) => (
              <div key={i} className="mc-card p-8 animate-pulse space-y-4">
                <div className="h-6 w-40 rounded-full bg-slate-200" />
                <div className="h-9 w-56 rounded-lg bg-slate-200" />
                <div className="h-24 w-full rounded-xl bg-slate-100" />
                <div className="h-12 w-full rounded-xl bg-slate-200" />
              </div>
            ))}
          </div>
        ) : (
          <div className="grid gap-6 lg:grid-cols-2 items-stretch">
            {/* Individual Card (Online Allowed) */}
            <ReactiveSpotlightCard className="p-6 sm:p-8 flex flex-col justify-between">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="mc-comic-badge inline-flex items-center gap-1.5 rounded-full bg-brand-50 border border-brand-200 px-3 py-1 text-xs font-bold text-brand-800">
                    <Sparkles className="h-3.5 w-3.5" />
                    Online Checkout Supported
                  </span>
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-600">
                    1 Primary Member
                  </span>
                </div>

                <div className="mt-5 flex items-baseline justify-between gap-4">
                  <div>
                    <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900">
                      {individualPlan?.name || 'Individual Membership'}
                    </h2>
                    <p className="text-xs font-semibold text-slate-500 mt-0.5">
                      {individualPlan?.nameHi || 'इंडिविजुअल सदस्यता'}
                    </p>
                  </div>
                  <div className="text-right">
                    <div className="font-display text-3xl sm:text-4xl font-extrabold mc-gradient-text tabular-nums">
                      {formatINR(individualPricePaise)}
                    </div>
                    <div className="text-xs text-slate-500 tabular-nums">
                      / {individualPlan?.validityDays ?? 365} days
                    </div>
                  </div>
                </div>

                <p className="mt-4 text-sm text-slate-600 leading-relaxed">
                  {individualPlan?.description ||
                    'Annual healthcare discount pass for 1 primary member across participating MediConnect partners.'}
                </p>

                <ul className="mt-6 space-y-3 text-sm text-slate-700">
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
                    <span>Instant Digital QR Pass via Razorpay UPI / Card / NetBanking</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
                    <span>
                      Valid across all {catalog?.activePartnerCount ?? 0} active partner facilities
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
                    <span>
                      Cash upgradeable to Family anytime for just{' '}
                      <strong className="tabular-nums text-slate-900">{formatINR(upgradeDeltaPaise)}</strong> — keeping your original expiry date
                    </span>
                  </li>
                </ul>
              </div>

              <div className="mt-8 pt-6 border-t mc-divider space-y-3">
                <button
                  type="button"
                  onClick={handleBuyIndividual}
                  className="mc-btn-primary w-full py-3.5 text-sm sm:text-base min-h-[48px]"
                >
                  <CreditCard className="h-4 w-4" />
                  Buy Individual Pass Online · {formatINR(individualPricePaise)}
                  <ArrowRight className="h-4 w-4" />
                </button>
                <div className="flex items-center justify-center gap-1.5 text-xs text-slate-500">
                  <Lock className="h-3.5 w-3.5 text-slate-400" />
                  {user ? (
                    <span>Signed in as <strong>{user.email}</strong> — ready for checkout</span>
                  ) : (
                    <span>You will sign in or create an account before Razorpay checkout</span>
                  )}
                </div>
              </div>
            </ReactiveSpotlightCard>

            {/* Family Card (Strictly Cash-Assisted — NEVER Online Checkout) */}
            <ReactiveSpotlightCard className="p-6 sm:p-8 flex flex-col justify-between">
              <div id="family-cash">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="mc-comic-badge inline-flex items-center gap-1.5 rounded-full bg-trust-900 px-3 py-1 text-xs font-bold text-white">
                    <Banknote className="h-3.5 w-3.5" />
                    Cash-Assisted Only (No Online Payment)
                  </span>
                  <span className="rounded-full bg-trust-50 border border-trust-200 px-2.5 py-0.5 text-[11px] font-bold text-trust-800">
                    Up to 5 Members (1 + 4)
                  </span>
                </div>

                <div className="mt-5 flex items-baseline justify-between gap-4">
                  <div>
                    <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900">
                      {familyPlan?.name || 'Family Membership'}
                    </h2>
                    <p className="text-xs font-semibold text-slate-500 mt-0.5">
                      {familyPlan?.nameHi || 'फैमिली सदस्यता'}
                    </p>
                  </div>
                  <div className="text-right">
                    <div className="font-display text-3xl sm:text-4xl font-extrabold mc-gradient-text tabular-nums">
                      {formatINR(familyPricePaise)}
                    </div>
                    <div className="text-xs text-slate-500 tabular-nums">
                      / {familyPlan?.validityDays ?? 365} days
                    </div>
                  </div>
                </div>

                <p className="mt-4 text-sm text-slate-600 leading-relaxed">
                  {familyPlan?.description ||
                    'Annual healthcare discount pass covering 1 primary member plus up to 4 family members (5 total). Available via cash-assisted onboarding or cash upgrade.'}
                </p>

                <div className="mt-5 rounded-2xl border border-trust-200 bg-trust-50/80 p-4 space-y-2.5 text-xs text-trust-950">
                  <div className="font-extrabold uppercase tracking-wider text-trust-900 flex items-center gap-1.5">
                    <Users className="h-4 w-4" />
                    How Cash-Assisted Activation &amp; {formatINR(upgradeDeltaPaise)} Upgrade Work
                  </div>
                  <p className="leading-relaxed">
                    <strong>1. New Family Registration ({formatINR(familyPricePaise)} cash):</strong> Call our Indore support desk below. An authorized MediConnect field representative verifies your family roster (up to 4 dependents), collects cash with an official <span className="font-mono font-bold">CASH-XXXX</span> receipt, and activates your pass immediately.
                  </p>
                  <p className="leading-relaxed">
                    <strong>2. Individual → Family Cash Upgrade ({formatINR(upgradeDeltaPaise)} difference):</strong> Already hold an active Individual Pass ({formatINR(individualPricePaise)})? Do NOT pay {formatINR(familyPricePaise)} again. Pay only the <strong className="tabular-nums">{formatINR(upgradeDeltaPaise)}</strong> difference in cash — your existing expiry date stays preserved!
                  </p>
                </div>
              </div>

              <div className="mt-8 pt-6 border-t border-slate-200/70 space-y-3">
                <div className="grid sm:grid-cols-2 gap-2.5">
                  <a
                    href={`tel:${phonePrimary.replace(/\s+/g, '')}`}
                    className="mc-btn-dark py-3.5 text-sm min-h-[48px] tabular-nums"
                  >
                    <Phone className="h-4 w-4 text-brand-300" />
                    Call {phonePrimary}
                  </a>
                  <a
                    href={`tel:${phoneSecondary.replace(/\s+/g, '')}`}
                    className="mc-btn-secondary py-3.5 text-sm min-h-[48px] tabular-nums"
                  >
                    <Phone className="h-4 w-4 text-trust-600" />
                    Call {phoneSecondary}
                  </a>
                </div>
                <div className="text-center text-xs text-slate-500">
                  {user ? (
                    <Link href="/member" className="font-semibold text-trust-700 hover:underline">
                      Open My Member Portal to view active pass &amp; family slots →
                    </Link>
                  ) : (
                    <Link href="/auth" className="font-semibold text-trust-700 hover:underline">
                      Already registered? Sign in to check your pass or upgrade eligibility →
                    </Link>
                  )}
                </div>
              </div>
            </ReactiveSpotlightCard>
          </div>
        )}

        {/* Full Comparison Table */}
        <section className="space-y-4">
          <div>
            <h2 className="font-display text-2xl font-extrabold text-slate-900">
              Plan &amp; Benefit Comparison
            </h2>
            <p className="text-sm text-slate-600">
              Side-by-side breakdown of coverage, payment policy, and approved partner discount caps.
            </p>
          </div>

          <div className="mc-card overflow-x-auto">
            <table className="w-full min-w-[600px] text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/90">
                  <th className="px-5 py-4 font-bold text-slate-700">Feature</th>
                  <th className="px-5 py-4 font-extrabold text-brand-800">
                    Individual Plan ({formatINR(individualPricePaise)}/yr)
                  </th>
                  <th className="px-5 py-4 font-extrabold text-trust-900">
                    Family Plan ({formatINR(familyPricePaise)}/yr)
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                <tr>
                  <td className="px-5 py-3.5 font-semibold text-slate-900">Covered Members</td>
                  <td className="px-5 py-3.5">1 Primary Member</td>
                  <td className="px-5 py-3.5 font-semibold text-slate-900">1 Primary + up to 4 Dependents (5 Total)</td>
                </tr>
                <tr>
                  <td className="px-5 py-3.5 font-semibold text-slate-900">Validity Period</td>
                  <td className="px-5 py-3.5 tabular-nums">{individualPlan?.validityDays ?? 365} Days</td>
                  <td className="px-5 py-3.5 tabular-nums">{familyPlan?.validityDays ?? 365} Days</td>
                </tr>
                <tr>
                  <td className="px-5 py-3.5 font-semibold text-slate-900">Online Razorpay Checkout</td>
                  <td className="px-5 py-3.5 font-semibold text-emerald-700">Supported (UPI / Card / NetBanking)</td>
                  <td className="px-5 py-3.5 font-semibold text-trust-900">Not Available Online (Cash-Assisted Only)</td>
                </tr>
                <tr>
                  <td className="px-5 py-3.5 font-semibold text-slate-900">Cash Onboarding via Rep</td>
                  <td className="px-5 py-3.5">Supported (with official receipt)</td>
                  <td className="px-5 py-3.5">Supported (with official receipt)</td>
                </tr>
                <tr>
                  <td className="px-5 py-3.5 font-semibold text-slate-900">Upgrade Path</td>
                  <td className="px-5 py-3.5">
                    Pay <span className="font-bold tabular-nums">{formatINR(upgradeDeltaPaise)}</span> cash difference to become Family (expiry preserved)
                  </td>
                  <td className="px-5 py-3.5">Top tier (includes full 5-member roster)</td>
                </tr>
                {policies.map((pol) => (
                  <tr key={pol.category}>
                    <td className="px-5 py-3.5 font-semibold text-slate-900">{pol.label}</td>
                    <td className="px-5 py-3.5 font-bold text-brand-700 tabular-nums">{pol.defaultDiscountPct}% OFF</td>
                    <td className="px-5 py-3.5 font-bold text-trust-700 tabular-nums">{pol.defaultDiscountPct}% OFF</td>
                  </tr>
                ))}
                <tr>
                  <td className="px-5 py-3.5 font-semibold text-slate-900">Clinic Desk Verification</td>
                  <td className="px-5 py-3.5">Instant Digital QR Pass &amp; Card No.</td>
                  <td className="px-5 py-3.5">Instant Digital QR Pass + Roster Check</td>
                </tr>
              </tbody>
            </table>
          </div>

          <p className="text-xs text-slate-500 leading-relaxed">
            <strong>Non-Insurance Notice:</strong> MediConnect memberships grant percentage discounts on eligible bills at participating partner facilities only. It is not an insurance policy or cashless claim cover.
          </p>
        </section>
      </div>

      {showCheckout && (
        <OnlineIndividualCheckoutModal
          pricePaise={individualPricePaise}
          onClose={() => setShowCheckout(false)}
          onSuccess={() => {
            setShowCheckout(false);
            router.push('/member');
            router.refresh();
          }}
        />
      )}
    </AppShell>
  );
}
