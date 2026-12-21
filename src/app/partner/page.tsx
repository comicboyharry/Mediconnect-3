'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Building2, CheckCircle2, QrCode, Search, ShieldAlert, History } from 'lucide-react';
import { AppShell } from '@/components/brand/AppShell';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { formatIstDate, formatIstDateTime } from '@/lib/dates';
import type { Partner, ServiceCategory, VerificationLog, HealthcareService } from '@/lib/types';

interface PartnerPortalData {
  partner: Partner;
  verifications: VerificationLog[];
  services: HealthcareService[];
  stats: { totalScans: number; validScans: number; invalidOrExpired: number };
}

interface VerifyResponse {
  result: string;
  card: {
    cardNumber: string;
    holderName: string;
    planCode: string;
    planName: string;
    effectiveStatus: string;
    validUntil: string | null;
    memberCount: number;
    familyMembers?: Array<{ fullName: string; relation: string }>;
    discounts: Array<{ category: string; label: string; discountPct: number }>;
  } | null;
}

export default function PartnerPortalPage() {
  const router = useRouter();
  const [data, setData] = useState<PartnerPortalData | null>(null);
  const [code, setCode] = useState('');
  const [category, setCategory] = useState<ServiceCategory>('Pathology');
  const [verifyRes, setVerifyRes] = useState<VerifyResponse | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch('/api/partner/facility', { cache: 'no-store' });
    if (res.status === 401) {
      router.replace('/auth');
      return;
    }
    if (res.status === 403) {
      router.replace('/');
      return;
    }
    const d = (await res.json()) as PartnerPortalData;
    setData(d);
  }, [router]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleVerify(e: React.FormEvent) {
    e.preventDefault();
    if (!code.trim()) return;
    setBusy(true);
    try {
      const res = await fetch('/api/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: code.trim(), channel: 'partner_portal', serviceCategory: category }),
      });
      const d = (await res.json()) as VerifyResponse;
      setVerifyRes(d);
      load();
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell>
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-trust-50 border border-trust-200 px-3 py-0.5 text-[11px] font-bold text-trust-800">
              <Building2 className="h-3.5 w-3.5" />
              Partner Facility Portal (Scoped Access)
            </div>
            <h1 className="mt-2 font-display text-2xl sm:text-3xl font-extrabold text-slate-900">
              {data ? data.partner.name : 'Loading facility...'}
            </h1>
            {data && (
              <p className="text-sm text-slate-500">
                {data.partner.address} · {data.partner.timings}
              </p>
            )}
          </div>
          {data && (
            <div className="flex gap-3">
              <div className="mc-card px-4 py-2.5 text-center">
                <div className="font-display text-xl font-extrabold text-slate-900">{data.stats.totalScans}</div>
                <div className="text-[10px] font-bold uppercase text-slate-400">Facility Scans</div>
              </div>
              <div className="mc-card px-4 py-2.5 text-center">
                <div className="font-display text-xl font-extrabold text-emerald-600">{data.stats.validScans}</div>
                <div className="text-[10px] font-bold uppercase text-slate-400">Valid Passes</div>
              </div>
            </div>
          )}
        </div>

        {/* Fast <3s Verification Desk */}
        <section className="mc-card p-6 space-y-4">
          <h2 className="font-display text-lg font-bold text-slate-900 flex items-center gap-2">
            <QrCode className="h-5 w-5 text-brand-600" />
            Verify Member Card Before Billing
          </h2>
          <form onSubmit={handleVerify} className="grid gap-3 sm:grid-cols-12">
            <div className="sm:col-span-6 relative">
              <Search className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
              <input
                className="mc-input pl-10 font-mono"
                placeholder="Scan QR token or enter MC-26-XXXX-XXXX"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                required
              />
            </div>
            <div className="sm:col-span-3">
              <select className="mc-input" value={category} onChange={(e) => setCategory(e.target.value as ServiceCategory)}>
                <option value="Pathology">Pathology</option>
                <option value="Radiology">Radiology</option>
                <option value="Cardiac">Cardiac</option>
                <option value="IPD_Admission">IPD / Admission</option>
              </select>
            </div>
            <button type="submit" disabled={busy} className="mc-btn-primary sm:col-span-3">
              {busy ? 'Checking...' : 'Verify Pass Now'}
            </button>
          </form>

          {verifyRes && (
            <div
              className={`rounded-2xl border p-5 ${
                verifyRes.result === 'valid'
                  ? 'border-emerald-300 bg-emerald-50'
                  : 'border-rose-300 bg-rose-50'
              }`}
            >
              <div className="flex items-start gap-3">
                {verifyRes.result === 'valid' ? (
                  <CheckCircle2 className="h-7 w-7 text-emerald-600 shrink-0" />
                ) : (
                  <ShieldAlert className="h-7 w-7 text-rose-600 shrink-0" />
                )}
                <div className="flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-display text-lg font-extrabold text-slate-900">
                      {verifyRes.result === 'valid'
                        ? 'VERIFIED ACTIVE — Apply Approved Discount'
                        : `NOT VALID (${verifyRes.result.replace(/_/g, ' ').toUpperCase()})`}
                    </span>
                    <StatusBadge status={verifyRes.result} />
                  </div>
                  {verifyRes.card && (
                    <>
                      <div className="text-sm text-slate-700">
                        <strong>{verifyRes.card.holderName}</strong> ·{' '}
                        <span className="font-mono">{verifyRes.card.cardNumber}</span> ·{' '}
                        <span className="capitalize">{verifyRes.card.planCode}</span> ({verifyRes.card.memberCount} covered) · Valid thru {formatIstDate(verifyRes.card.validUntil)}
                      </div>
                      {verifyRes.card.familyMembers && verifyRes.card.familyMembers.length > 0 && (
                        <div className="text-xs text-slate-600">
                          <strong>Dependents:</strong>{' '}
                          {verifyRes.card.familyMembers.map((f) => `${f.fullName} (${f.relation})`).join(', ')}
                        </div>
                      )}
                      {verifyRes.result === 'valid' && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          {verifyRes.card.discounts.map((d) => (
                            <span key={d.category} className="rounded-lg bg-white border border-emerald-200 px-3 py-1 text-xs font-bold text-emerald-800">
                              {d.label}: {d.discountPct}% OFF
                            </span>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Facility Approved Discounts */}
        {data && (
          <section className="mc-card p-6 space-y-3">
            <h2 className="font-display text-lg font-bold text-slate-900">Your Facility&apos;s Active Discount Schedule</h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { label: 'Pathology', pct: data.partner.pathologyDiscountPct },
                { label: 'Radiology', pct: data.partner.radiologyDiscountPct },
                { label: 'Cardiac', pct: data.partner.cardiacDiscountPct },
                { label: 'IPD / Admission', pct: data.partner.ipdDiscountPct },
              ].map((item) => (
                <div key={item.label} className="rounded-xl bg-slate-50 border border-slate-200 p-4 text-center">
                  <div className="text-xs font-bold uppercase text-slate-500">{item.label}</div>
                  <div className="mt-1 font-display text-2xl font-extrabold text-brand-700">
                    {item.pct !== null ? `${item.pct}%` : '—'}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Facility Scan History */}
        {data && (
          <section className="mc-card p-6 space-y-4">
            <h2 className="font-display text-lg font-bold text-slate-900 flex items-center gap-2">
              <History className="h-5 w-5 text-brand-600" />
              Verification History (This Facility Only)
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-400 uppercase tracking-wider">
                    <th className="py-2 pr-4">Time (IST)</th>
                    <th className="py-2 pr-4">Card</th>
                    <th className="py-2 pr-4">Category</th>
                    <th className="py-2">Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.verifications.map((v) => (
                    <tr key={v.id}>
                      <td className="py-2.5 pr-4 whitespace-nowrap text-slate-600">{formatIstDateTime(v.verifiedAt)}</td>
                      <td className="py-2.5 pr-4 font-mono">{v.cardNumberInput}</td>
                      <td className="py-2.5 pr-4">{v.serviceCategory || '—'}</td>
                      <td className="py-2.5"><StatusBadge status={v.result} /></td>
                    </tr>
                  ))}
                  {data.verifications.length === 0 && (
                    <tr><td colSpan={4} className="py-6 text-center text-slate-500">No scans logged yet for this facility.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
    </AppShell>
  );
}
