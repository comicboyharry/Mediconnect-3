'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  CreditCard,
  Plus,
  Trash2,
  Users,
  Receipt,
  Sparkles,
  AlertCircle,
  CheckCircle2,
  Phone,
  ArrowUpRight,
  UserCheck,
} from 'lucide-react';
import { AppShell } from '@/components/brand/AppShell';
import { DigitalMembershipCard } from '@/components/cards/DigitalMembershipCard';
import { OnlineIndividualCheckoutModal } from '@/components/checkout/OnlineIndividualCheckoutModal';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { formatINR } from '@/lib/money';
import { formatIstDate, formatIstDateTime } from '@/lib/dates';
import type { CashReceipt, DiscountPolicy, MemberProfile, MembershipPlan, MembershipSummary, PaymentRecord, SafeUser } from '@/lib/types';

interface MemberDashboardData {
  user: SafeUser;
  profile: MemberProfile;
  membership: MembershipSummary | null;
  payments: PaymentRecord[];
  receipts: CashReceipt[];
  plans: MembershipPlan[];
  discountPolicies: DiscountPolicy[];
}

export default function MemberPortalPage() {
  const router = useRouter();
  const [data, setData] = useState<MemberDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [showCheckout, setShowCheckout] = useState(false);

  // Family form state
  const [famName, setFamName] = useState('');
  const [famRelation, setFamRelation] = useState<'spouse' | 'parent' | 'child' | 'sibling' | 'other'>('spouse');
  const [famAge, setFamAge] = useState('');
  const [famBusy, setFamBusy] = useState(false);

  // Profile edit state
  const [editOpen, setEditOpen] = useState(false);
  const [profName, setProfName] = useState('');
  const [profPhone, setProfPhone] = useState('');
  const [profCity, setProfCity] = useState('');
  const [profAddress, setProfAddress] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/member', { cache: 'no-store' });
      if (res.status === 401) {
        router.replace('/auth');
        return;
      }
      const d = (await res.json()) as MemberDashboardData;
      setData(d);
      setProfName(d.profile.fullName);
      setProfPhone(d.profile.phone || '');
      setProfCity(d.profile.city);
      setProfAddress(d.profile.address || '');
    } catch {
      setError('Could not load member dashboard.');
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    load();
  }, [load]);

  function flash(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(''), 3500);
  }

  async function addDependent(e: React.FormEvent) {
    e.preventDefault();
    setFamBusy(true);
    setError('');
    try {
      const res = await fetch('/api/member/family', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: famName,
          relation: famRelation,
          age: famAge ? Number(famAge) : null,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        setError(d.error || 'Unable to add family member.');
        return;
      }
      setFamName('');
      setFamAge('');
      flash('Family member added to your digital pass!');
      load();
    } finally {
      setFamBusy(false);
    }
  }

  async function removeDependent(id: string) {
    if (!confirm('Remove this family member from your card?')) return;
    const res = await fetch(`/api/member/family/${id}`, { method: 'DELETE' });
    if (res.ok) {
      flash('Family member removed.');
      load();
    }
  }

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch('/api/member', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: profName,
        phone: profPhone || undefined,
        city: profCity,
        address: profAddress || null,
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || 'Could not update profile.');
      return;
    }
    setEditOpen(false);
    flash('Profile updated.');
    load();
  }

  const indPlan = data?.plans.find((p) => p.code === 'individual');
  const famPlan = data?.plans.find((p) => p.code === 'family');
  const upgradeDelta = indPlan && famPlan ? Math.max(0, famPlan.pricePaise - indPlan.pricePaise) : 50000;

  return (
    <AppShell>
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-brand-600">Member Portal</p>
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900">
              {data ? `Welcome, ${data.profile.fullName}` : 'Loading your pass...'}
            </h1>
            <p className="text-sm text-slate-500">Show your digital QR pass at any verified MediConnect partner desk before billing.</p>
          </div>
          <div className="flex gap-2">
            <Link href="/partners" className="mc-btn-secondary py-2 px-4">
              Browse Partners <ArrowUpRight className="h-4 w-4" />
            </Link>
            {data && (
              <button onClick={() => setEditOpen((v) => !v)} className="mc-btn-dark py-2 px-4">
                <UserCheck className="h-4 w-4" />
                {editOpen ? 'Close Profile' : 'Edit Profile'}
              </button>
            )}
          </div>
        </div>

        {toast && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            {toast}
          </div>
        )}
        {error && (
          <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">
            <AlertCircle className="h-4 w-4 text-rose-600" />
            {error}
            <button onClick={() => setError('')} className="ml-auto text-xs underline">Dismiss</button>
          </div>
        )}

        {editOpen && data && (
          <form onSubmit={saveProfile} className="mc-card p-6 grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mc-label">Full Name</label>
              <input className="mc-input" value={profName} onChange={(e) => setProfName(e.target.value)} required />
            </div>
            <div>
              <label className="mc-label">Mobile Number</label>
              <input className="mc-input" value={profPhone} onChange={(e) => setProfPhone(e.target.value)} />
            </div>
            <div>
              <label className="mc-label">City</label>
              <input className="mc-input" value={profCity} onChange={(e) => setProfCity(e.target.value)} required />
            </div>
            <div>
              <label className="mc-label">Address</label>
              <input className="mc-input" value={profAddress} onChange={(e) => setProfAddress(e.target.value)} />
            </div>
            <div className="sm:col-span-2 flex justify-end gap-2">
              <button type="button" onClick={() => setEditOpen(false)} className="mc-btn-secondary">Cancel</button>
              <button type="submit" className="mc-btn-primary">Save Profile</button>
            </div>
          </form>
        )}

        {loading ? (
          <div className="mc-card h-64 animate-pulse bg-slate-100" />
        ) : data && !data.membership ? (
          <div className="mc-card p-8 text-center space-y-4">
            <CreditCard className="mx-auto h-12 w-12 text-brand-500" />
            <h2 className="font-display text-2xl font-bold text-slate-900">Activate Your Healthcare Pass</h2>
            <p className="mx-auto max-w-lg text-sm text-slate-600">
              Start online today with the <strong>Individual Pass ({indPlan ? formatINR(indPlan.pricePaise) : '₹499'}/year)</strong>. Need Family coverage (up to 5 members)? Visit any MediConnect representative to register or upgrade via cash.
            </p>
            <div className="flex flex-wrap justify-center gap-3 pt-2">
              <button onClick={() => setShowCheckout(true)} className="mc-btn-primary px-6 py-3">
                Buy Individual Pass Online · {indPlan ? formatINR(indPlan.pricePaise) : '₹499'}
              </button>
              <a href="tel:+919399685200" className="mc-btn-secondary px-6 py-3">
                <Phone className="h-4 w-4" />
                Request Family Pass (Cash)
              </a>
            </div>
          </div>
        ) : data && data.membership ? (
          <>
            <div className="grid gap-6 lg:grid-cols-12">
              <div className="lg:col-span-7">
                <DigitalMembershipCard membership={data.membership} />
              </div>

              <div className="lg:col-span-5 space-y-4">
                <div className="mc-card p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-base font-bold text-slate-900">Membership Status</h3>
                    <StatusBadge status={data.membership.effectiveStatus} />
                  </div>
                  <dl className="grid grid-cols-2 gap-3 text-sm pt-1">
                    <div className="rounded-xl bg-slate-50 p-3">
                      <dt className="text-[11px] font-semibold uppercase text-slate-500">Current Plan</dt>
                      <dd className="font-bold text-slate-900 mt-0.5 capitalize">{data.membership.planCode}</dd>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3">
                      <dt className="text-[11px] font-semibold uppercase text-slate-500">Valid Until</dt>
                      <dd className="font-bold text-slate-900 mt-0.5">{formatIstDate(data.membership.endDate)}</dd>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3">
                      <dt className="text-[11px] font-semibold uppercase text-slate-500">Days Remaining</dt>
                      <dd className="font-bold text-slate-900 mt-0.5">{data.membership.daysRemaining ?? '—'}</dd>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3">
                      <dt className="text-[11px] font-semibold uppercase text-slate-500">Net Paid</dt>
                      <dd className="font-bold text-emerald-700 mt-0.5">{formatINR(data.membership.totalCollectedPaise)}</dd>
                    </div>
                  </dl>

                  {data.membership.effectiveStatus === 'pending_payment' && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 space-y-2">
                      <strong>Pending Payment:</strong> Your pass is not active yet. Complete Individual online checkout or confirm cash payment with an authorized representative.
                      {data.membership.planCode === 'individual' && (
                        <div>
                          <button onClick={() => setShowCheckout(true)} className="mc-btn-primary py-1.5 px-3 text-xs mt-1">
                            Complete Online Payment
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {data.membership.eligibleForCashUpgrade && (
                    <div className="rounded-xl border border-trust-200 bg-trust-50 p-4 space-y-2">
                      <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-trust-800">
                        <Sparkles className="h-3.5 w-3.5" />
                        Upgrade to Family (Cash Difference Only)
                      </div>
                      <p className="text-xs text-trust-900 leading-relaxed">
                        Cover up to 4 additional family members (5 total). Pay only the cash difference of{' '}
                        <strong>{formatINR(data.membership.upgradePayablePaise ?? upgradeDelta)}</strong>{' '}
                        with an authorized MediConnect representative. Your existing expiry date stays the same — you are never charged the full {famPlan ? formatINR(famPlan.pricePaise) : '₹999'} again.
                      </p>
                      <p className="text-[11px] text-trust-700">
                        सिर्फ {formatINR(data.membership.upgradePayablePaise ?? upgradeDelta)} का अंतर कैश देकर फैमिली प्लान में अपग्रेड करें।
                      </p>
                      <a href="tel:+919399685200" className="inline-flex items-center gap-1.5 text-xs font-bold text-trust-700 hover:underline">
                        <Phone className="h-3.5 w-3.5" />
                        Contact Desk: +91 93996 85200
                      </a>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Family Members Section */}
            <section className="mc-card p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-lg font-bold text-slate-900 flex items-center gap-2">
                    <Users className="h-5 w-5 text-brand-600" />
                    Covered Family Members
                  </h2>
                  <p className="text-xs text-slate-500">
                    {data.membership.planCode === 'family'
                      ? `${data.membership.familyCount} of ${data.membership.maxAdditionalMembers} additional dependents added (plus 1 primary holder).`
                      : 'Individual plan covers 1 primary holder only. Upgrade via cash to unlock up to 4 additional dependents.'}
                  </p>
                </div>
                <StatusBadge status={data.membership.planCode} label={`${data.membership.planCode} plan`} />
              </div>

              {data.membership.planCode === 'family' && data.membership.effectiveStatus === 'active' && (
                <>
                  {data.membership.familyMembers.length > 0 ? (
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      {data.membership.familyMembers.map((fm) => (
                        <div key={fm.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 flex items-start justify-between gap-2">
                          <div>
                            <div className="font-bold text-sm text-slate-900">{fm.fullName}</div>
                            <div className="text-xs text-slate-500 capitalize">
                              {fm.relation}{fm.age !== null ? ` · ${fm.age} yrs` : ''}
                            </div>
                          </div>
                          <button
                            onClick={() => removeDependent(fm.id)}
                            className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            title="Remove dependent"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
                      0 of 4 additional family members added yet.
                    </div>
                  )}

                  {data.membership.familyCount < data.membership.maxAdditionalMembers && (
                    <form onSubmit={addDependent} className="grid gap-3 sm:grid-cols-4 pt-2 border-t border-slate-100">
                      <input
                        className="mc-input sm:col-span-2"
                        placeholder="Dependent full name"
                        value={famName}
                        onChange={(e) => setFamName(e.target.value)}
                        required
                      />
                      <div className="flex gap-2">
                        <select
                          className="mc-input"
                          value={famRelation}
                          onChange={(e) => setFamRelation(e.target.value as typeof famRelation)}
                        >
                          <option value="spouse">Spouse</option>
                          <option value="parent">Parent</option>
                          <option value="child">Child</option>
                          <option value="sibling">Sibling</option>
                          <option value="other">Other</option>
                        </select>
                        <input
                          type="number"
                          min={0}
                          max={120}
                          className="mc-input w-20"
                          placeholder="Age"
                          value={famAge}
                          onChange={(e) => setFamAge(e.target.value)}
                        />
                      </div>
                      <button type="submit" disabled={famBusy} className="mc-btn-primary">
                        <Plus className="h-4 w-4" />
                        Add Member
                      </button>
                    </form>
                  )}
                </>
              )}
            </section>

            {/* Payment & Receipt History */}
            <section className="mc-card p-6 space-y-4">
              <h2 className="font-display text-lg font-bold text-slate-900 flex items-center gap-2">
                <Receipt className="h-5 w-5 text-brand-600" />
                Payment &amp; Upgrade Ledger
              </h2>
              <p className="text-xs text-slate-500">
                Every online Razorpay charge, cash payment, upgrade difference, and refund appears as its own immutable record.
              </p>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-400 uppercase tracking-wider">
                      <th className="py-2.5 pr-4">Date (IST)</th>
                      <th className="py-2.5 pr-4">Type</th>
                      <th className="py-2.5 pr-4">Method</th>
                      <th className="py-2.5 pr-4">Plan</th>
                      <th className="py-2.5 pr-4">Amount</th>
                      <th className="py-2.5 pr-4">Status</th>
                      <th className="py-2.5">Reference</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.payments.map((p) => (
                      <tr key={p.id}>
                        <td className="py-3 pr-4 whitespace-nowrap text-slate-600">{formatIstDateTime(p.capturedAt || p.createdAt)}</td>
                        <td className="py-3 pr-4"><StatusBadge status={p.kind} /></td>
                        <td className="py-3 pr-4"><StatusBadge status={p.method} /></td>
                        <td className="py-3 pr-4 capitalize font-semibold">{p.planCode}</td>
                        <td className={`py-3 pr-4 font-bold whitespace-nowrap ${p.amountPaise < 0 ? 'text-rose-600' : 'text-slate-900'}`}>
                          {formatINR(p.amountPaise, { showSign: p.amountPaise < 0 })}
                        </td>
                        <td className="py-3 pr-4">
                          <StatusBadge status={p.status} />
                          {p.isSimulated && <span className="ml-1 text-[10px] font-bold text-amber-700">(SIM)</span>}
                        </td>
                        <td className="py-3 font-mono text-[11px] text-slate-500">
                          {p.receiptNumber || p.razorpayPaymentId || p.razorpayOrderId || p.id.slice(0, 12)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        ) : null}
      </div>

      {showCheckout && indPlan && (
        <OnlineIndividualCheckoutModal
          pricePaise={indPlan.pricePaise}
          onClose={() => setShowCheckout(false)}
          onSuccess={() => {
            setShowCheckout(false);
            flash('Online Individual membership activated!');
            load();
          }}
        />
      )}
    </AppShell>
  );
}
