'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft,
  Download,
  AlertTriangle,
  CheckCircle2,
  TrendingUp,
  Users,
  Wallet,
  Building2,
  ShieldCheck,
  Info,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
  Legend,
} from 'recharts';
import { AppShell } from '@/components/brand/AppShell';
import { formatINR, paiseToRupees } from '@/lib/money';
import type { AnalyticsSnapshot } from '@/lib/types';

const PIE_COLORS = ['#0d9488', '#2563eb', '#6366f1', '#10b981', '#f59e0b'];

export default function AnalyticsPage() {
  const router = useRouter();
  const [snap, setSnap] = useState<AnalyticsSnapshot | null>(null);
  const [method, setMethod] = useState('all');
  const [plan, setPlan] = useState('all');
  const [rangeDays, setRangeDays] = useState('30');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const today = new Date();
      const to = today.toISOString().slice(0, 10);
      const fromDt = new Date(today.getTime() - (Number(rangeDays) - 1) * 86400000);
      const from = fromDt.toISOString().slice(0, 10);
      const qs = new URLSearchParams({ from, to, method, plan });
      const res = await fetch(`/api/admin/analytics?${qs.toString()}`, { cache: 'no-store' });
      if (res.status === 401) {
        router.replace('/auth');
        return;
      }
      if (res.status === 403) {
        router.replace('/admin');
        return;
      }
      setSnap((await res.json()) as AnalyticsSnapshot);
    } finally {
      setLoading(false);
    }
  }, [method, plan, rangeDays, router]);

  useEffect(() => {
    load();
  }, [load]);

  const trendChartData = (snap?.trends ?? []).map((t) => ({
    date: t.date.slice(5),
    Online: paiseToRupees(t.onlinePaise),
    CashNew: paiseToRupees(t.cashNewPaise),
    Upgrade: paiseToRupees(t.upgradePaise),
    Renewal: paiseToRupees(t.renewalPaise),
    Refund: paiseToRupees(t.refundPaise),
  }));

  const mixData = snap
    ? [
        { name: 'Online Individual', value: paiseToRupees(snap.financial.onlineCollectedPaise) },
        { name: 'Cash Individual/Family', value: paiseToRupees(snap.financial.individualNewRevenuePaise + snap.financial.familyNewRevenuePaise - snap.financial.onlineCollectedPaise) },
        { name: 'Cash Upgrade Δ', value: paiseToRupees(snap.financial.upgradeIncrementalRevenuePaise) },
        { name: 'Renewals', value: paiseToRupees(snap.financial.renewalRevenuePaise) },
      ].filter((d) => d.value > 0)
    : [];

  return (
    <AppShell>
      <div className="mx-auto max-w-7xl px-4 py-7 sm:px-6 space-y-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <Link href="/admin" className="inline-flex items-center gap-1 text-xs font-bold text-brand-700 hover:underline">
              <ArrowLeft className="h-3.5 w-3.5" /> Back to Console
            </Link>
            <h1 className="mt-1 font-display text-2xl sm:text-3xl font-extrabold text-slate-900">
              <span className="mc-gradient-text">Business Intelligence</span> &amp; Analytics
            </h1>
            <p className="text-sm text-slate-500">
              IST (Asia/Kolkata) ledger-backed metrics · Zero fabricated numbers · Incremental upgrade accounting enforced.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select className="mc-input w-auto py-2" value={rangeDays} onChange={(e) => setRangeDays(e.target.value)}>
              <option value="7">Last 7 days</option>
              <option value="30">Last 30 days</option>
              <option value="90">Last 90 days</option>
            </select>
            <select className="mc-input w-auto py-2" value={method} onChange={(e) => setMethod(e.target.value)}>
              <option value="all">All Methods</option>
              <option value="razorpay">Online (Razorpay)</option>
              <option value="cash">Cash</option>
            </select>
            <select className="mc-input w-auto py-2" value={plan} onChange={(e) => setPlan(e.target.value)}>
              <option value="all">All Plans</option>
              <option value="individual">Individual</option>
              <option value="family">Family</option>
            </select>
            <a href="/api/admin/export?type=payments" className="mc-btn-secondary py-2 px-3 text-xs">
              <Download className="h-3.5 w-3.5" /> Payments CSV
            </a>
            <a href="/api/admin/export?type=members" className="mc-btn-secondary py-2 px-3 text-xs">
              <Download className="h-3.5 w-3.5" /> Members CSV
            </a>
          </div>
        </div>

        {loading || !snap ? (
          <div className="mc-card h-72 animate-pulse bg-slate-100" />
        ) : (
          <>
            {/* Double-count integrity banner */}
            <div className={`flex flex-wrap items-center gap-3 rounded-2xl border px-4 py-3 text-xs font-semibold ${
              snap.financial.doubleCountCheckPassed
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : 'border-rose-300 bg-rose-50 text-rose-900'
            }`}>
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span>
                {snap.financial.doubleCountCheckPassed
                  ? 'Ledger Integrity Verified: Individual→Family cash upgrades contribute only their incremental payment delta (zero double-counting).'
                  : 'WARNING: Upgrade payment mismatch detected! Audit ledger immediately.'}
              </span>
              <span className="ml-auto font-mono text-[11px] opacity-80">
                Period: {snap.period.from} → {snap.period.to} ({snap.period.timezone})
              </span>
            </div>

            {/* Financial KPIs */}
            <section className="space-y-3">
              <h2 className="font-display text-sm font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-2">
                <Wallet className="h-4 w-4 text-emerald-600" />
                Financial Collections (Actual Collected vs Reference Value)
              </h2>
              <div className="grid gap-3 grid-cols-2 lg:grid-cols-5">
                <div className="mc-card p-4">
                  <div className="text-[10px] font-bold uppercase text-slate-400">Net Collected</div>
                  <div className="mt-1 font-display text-2xl font-extrabold text-emerald-700">{formatINR(snap.financial.netCollectedPaise)}</div>
                  <div className="text-[11px] text-slate-500">Gross {formatINR(snap.financial.grossCollectedPaise)} − Refunds {formatINR(snap.financial.refundsAndReversalsPaise)}</div>
                </div>
                <div className="mc-card p-4">
                  <div className="text-[10px] font-bold uppercase text-slate-400">Online (Razorpay)</div>
                  <div className="mt-1 font-display text-2xl font-extrabold text-sky-700">{formatINR(snap.financial.onlineCollectedPaise)}</div>
                  <div className="text-[11px] text-slate-500">Individual only policy</div>
                </div>
                <div className="mc-card p-4">
                  <div className="text-[10px] font-bold uppercase text-slate-400">Cash Collected</div>
                  <div className="mt-1 font-display text-2xl font-extrabold text-brand-700">{formatINR(snap.financial.cashCollectedPaise)}</div>
                  <div className="text-[11px] text-slate-500">Includes upgrades ({formatINR(snap.financial.upgradeIncrementalRevenuePaise)})</div>
                </div>
                <div className="mc-card p-4">
                  <div className="text-[10px] font-bold uppercase text-slate-400">Pending / Failed</div>
                  <div className="mt-1 font-display text-xl font-extrabold text-amber-600">{formatINR(snap.financial.pendingAmountPaise)}</div>
                  <div className="text-[11px] text-slate-500">Failed: {formatINR(snap.financial.failedAmountPaise)} (excluded)</div>
                </div>
                <div className="mc-card p-4 bg-slate-50">
                  <div className="text-[10px] font-bold uppercase text-slate-400">Active Face Value (Ref)</div>
                  <div className="mt-1 font-display text-xl font-extrabold text-slate-700">{formatINR(snap.financial.activeMembershipFaceValuePaise)}</div>
                  <div className="text-[11px] text-slate-500">Success rate: {snap.financial.paymentSuccessRatePct !== null ? `${snap.financial.paymentSuccessRatePct}%` : '—'}</div>
                </div>
              </div>
            </section>

            {/* Charts Row */}
            <div className="grid gap-6 lg:grid-cols-12">
              <div className="mc-card p-5 lg:col-span-8">
                <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-2 mb-4">
                  <TrendingUp className="h-4 w-4 text-brand-600" />
                  Daily Collections by Source (INR, IST)
                </h3>
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={trendChartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="date" tick={{ fontSize: 10 }} />
                      <YAxis tick={{ fontSize: 10 }} />
                      <Tooltip formatter={(val: number) => `₹${val}`} />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="Online" stackId="a" fill="#2563eb" />
                      <Bar dataKey="CashNew" name="Cash New" stackId="a" fill="#0d9488" />
                      <Bar dataKey="Upgrade" name="Upgrade Δ" stackId="a" fill="#6366f1" />
                      <Bar dataKey="Renewal" stackId="a" fill="#10b981" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="mc-card p-5 lg:col-span-4">
                <h3 className="font-display text-base font-bold text-slate-900 mb-4">Revenue Mix</h3>
                <div className="h-72 w-full">
                  {mixData.length > 0 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={mixData} dataKey="value" nameKey="name" innerRadius={55} outerRadius={85} paddingAngle={3}>
                          {mixData.map((_, i) => (
                            <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip formatter={(val: number) => `₹${val}`} />
                        <Legend wrapperStyle={{ fontSize: 11 }} />
                      </PieChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="flex h-full items-center justify-center text-xs text-slate-400">No captured revenue in range.</div>
                  )}
                </div>
              </div>
            </div>

            {/* Membership & Partner Analytics Row */}
            <div className="grid gap-6 lg:grid-cols-2">
              <section className="mc-card p-5 space-y-3">
                <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
                  <Users className="h-4 w-4 text-brand-600" />
                  Membership Health
                </h3>
                <div className="grid grid-cols-3 gap-2.5 text-center">
                  <div className="rounded-xl bg-slate-50 p-3"><div className="font-display text-xl font-extrabold">{snap.membership.totalRegisteredMembers}</div><div className="text-[10px] font-bold uppercase text-slate-400">Registered</div></div>
                  <div className="rounded-xl bg-emerald-50 p-3"><div className="font-display text-xl font-extrabold text-emerald-700">{snap.membership.activeMemberships}</div><div className="text-[10px] font-bold uppercase text-emerald-700">Active</div></div>
                  <div className="rounded-xl bg-amber-50 p-3"><div className="font-display text-xl font-extrabold text-amber-700">{snap.membership.expiringNext30Days}</div><div className="text-[10px] font-bold uppercase text-amber-700">Expiring 30d</div></div>
                  <div className="rounded-xl bg-brand-50 p-3"><div className="font-display text-xl font-extrabold text-brand-700">{snap.membership.individualActive}</div><div className="text-[10px] font-bold uppercase text-brand-700">Individual</div></div>
                  <div className="rounded-xl bg-trust-50 p-3"><div className="font-display text-xl font-extrabold text-trust-700">{snap.membership.familyActive}</div><div className="text-[10px] font-bold uppercase text-trust-700">Family</div></div>
                  <div className="rounded-xl bg-indigo-50 p-3"><div className="font-display text-xl font-extrabold text-indigo-700">{snap.membership.totalFamilyDependents}</div><div className="text-[10px] font-bold uppercase text-indigo-700">Dependents</div></div>
                </div>
              </section>

              <section className="mc-card p-5 space-y-3">
                <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
                  <Building2 className="h-4 w-4 text-brand-600" />
                  Recorded Verification Activity by Partner
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-400 uppercase">
                        <th className="py-1.5 pr-3">Facility</th>
                        <th className="py-1.5 pr-3">Total Scans</th>
                        <th className="py-1.5">Valid</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {snap.partner.verificationsByPartner.map((vp, i) => (
                        <tr key={i}>
                          <td className="py-2 pr-3 font-semibold">{vp.partnerName}</td>
                          <td className="py-2 pr-3">{vp.total}</td>
                          <td className="py-2 font-bold text-emerald-700">{vp.valid}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>

            {/* Staff Cash Accountability & Anomalies */}
            <div className="grid gap-6 lg:grid-cols-2">
              <section className="mc-card p-5 space-y-3">
                <h3 className="font-display text-base font-bold text-slate-900">Cash Collected by Staff</h3>
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-400 uppercase">
                      <th className="py-1.5 pr-3">Staff Member</th>
                      <th className="py-1.5 pr-3">Count</th>
                      <th className="py-1.5">Total Cash</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {snap.operational.cashByEmployee.map((s) => (
                      <tr key={s.staffId}>
                        <td className="py-2 pr-3 font-semibold">{s.staffName} <span className="text-slate-400 capitalize">({s.role})</span></td>
                        <td className="py-2 pr-3">{s.count}</td>
                        <td className="py-2 font-bold text-emerald-700">{formatINR(s.totalPaise)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>

              <section className="mc-card p-5 space-y-3">
                <h3 className="font-display text-base font-bold text-slate-900">Data Quality &amp; Anomaly Checks</h3>
                {snap.operational.anomalies.length === 0 ? (
                  <div className="flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">
                    <CheckCircle2 className="h-4 w-4" /> All automated data quality checks passed.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {snap.operational.anomalies.map((an) => (
                      <div key={an.code} className={`flex items-start gap-2.5 rounded-xl border p-3 text-xs ${
                        an.severity === 'high' ? 'border-rose-200 bg-rose-50 text-rose-900' :
                        an.severity === 'medium' ? 'border-amber-200 bg-amber-50 text-amber-900' :
                        'border-slate-200 bg-slate-50 text-slate-700'
                      }`}>
                        <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                        <div>
                          <div className="font-bold">{an.code} ({an.count})</div>
                          <div>{an.message}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>

            {/* Metric Definitions Governance Table */}
            <section className="mc-card p-5 space-y-3">
              <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
                <Info className="h-4 w-4 text-brand-600" />
                Metric Definitions &amp; Calculation Rules
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-400 uppercase">
                      <th className="py-2 pr-3">Metric</th>
                      <th className="py-2 pr-3">Formula</th>
                      <th className="py-2 pr-3">Included</th>
                      <th className="py-2">Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {snap.metricDefinitions.map((m) => (
                      <tr key={m.key}>
                        <td className="py-2.5 pr-3 font-bold text-slate-900">{m.label}</td>
                        <td className="py-2.5 pr-3 font-mono text-[11px] text-slate-600">{m.formula}</td>
                        <td className="py-2.5 pr-3 text-emerald-700 font-semibold">{m.includedStatuses}</td>
                        <td className="py-2.5 text-slate-600">{m.notes}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}
      </div>
    </AppShell>
  );
}
