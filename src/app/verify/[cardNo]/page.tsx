'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  QrCode,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Users,
  XCircle,
} from 'lucide-react';
import { AppShell } from '@/components/brand/AppShell';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { formatIstDate } from '@/lib/dates';
import type { ServiceCategory, VerificationResult } from '@/lib/types';

interface VerifyApiResponse {
  result: VerificationResult;
  logId: string;
  signatureChecked: boolean;
  card: {
    cardNumber: string;
    holderName: string;
    planCode: 'individual' | 'family';
    planName: string;
    effectiveStatus: string;
    validUntil: string | null;
    memberCount: number;
    familyMembers?: Array<{ fullName: string; relation: string }>;
    discounts: Array<{ category: string; label: string; discountPct: number }>;
  } | null;
  error?: string;
}

function getInvalidReason(result: VerificationResult): { title: string; detail: string } {
  switch (result) {
    case 'expired':
      return {
        title: 'Membership Pass Expired',
        detail: 'Validity period has ended. Member must renew before receiving partner discounts.',
      };
    case 'pending_payment':
      return {
        title: 'Payment Pending Confirmation',
        detail: 'Cash or online settlement is not yet confirmed. Pass is not active.',
      };
    case 'suspended':
      return {
        title: 'Pass Suspended',
        detail: 'This membership is currently suspended by operations.',
      };
    case 'revoked':
      return {
        title: 'Pass Revoked',
        detail: 'This membership has been revoked and is no longer valid.',
      };
    case 'invalid_signature':
      return {
        title: 'Invalid QR Signature',
        detail: 'The scanned QR code failed cryptographic verification. Do not accept.',
      };
    default:
      return {
        title: 'Pass Not Found',
        detail: 'No MediConnect membership matches this card number or QR code.',
      };
  }
}

export default function VerifyCardParamPage() {
  const params = useParams<{ cardNo: string }>();
  const router = useRouter();

  const initialCode = (() => {
    const raw = params?.cardNo || '';
    try {
      return decodeURIComponent(raw).trim();
    } catch {
      return raw.trim();
    }
  })();

  const [lookupInput, setLookupInput] = useState(initialCode);
  const [category, setCategory] = useState<ServiceCategory | ''>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [response, setResponse] = useState<VerifyApiResponse | null>(null);

  const verifyCode = useCallback(
    async (targetCode: string, selectedCategory: ServiceCategory | '') => {
      if (targetCode.trim().length < 3) {
        setError('Invalid card number or QR token in URL.');
        setLoading(false);
        return;
      }
      setLoading(true);
      setError('');
      try {
        const res = await fetch('/api/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code: targetCode.trim(),
            channel: targetCode.includes('.') ? 'qr_scan' : 'public_verify',
            serviceCategory: selectedCategory || null,
          }),
        });
        const data = (await res.json()) as VerifyApiResponse;
        if (!res.ok) {
          setError(data.error || 'Verification failed.');
          setResponse(null);
          return;
        }
        setResponse(data);
      } catch {
        setError('Network error during pass verification. Tap Retry.');
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    verifyCode(initialCode, '');
  }, [initialCode, verifyCode]);

  function handleAnotherLookup(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = lookupInput.trim();
    if (trimmed.length < 3) return;
    if (trimmed === initialCode) {
      verifyCode(trimmed, category);
    } else {
      router.push(`/verify/${encodeURIComponent(trimmed)}`);
    }
  }

  const isValid = response?.result === 'valid';

  return (
    <AppShell>
      <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-12 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/verify"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-brand-700"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to QR Scanner Desk
          </Link>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-[11px] font-bold text-slate-700 font-mono">
            <QrCode className="h-3.5 w-3.5 text-brand-600" />
            {initialCode.split('.')[0]}
          </span>
        </div>

        {/* Result Area */}
        <div aria-live="polite">
          {loading && (
            <div className="mc-card p-8 text-center space-y-3">
              <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-slate-200 border-t-brand-600" />
              <div className="font-display text-base font-bold text-slate-900">
                Verifying MediConnect Pass...
              </div>
              <p className="text-xs text-slate-500">Checking live validity and approved partner discounts</p>
            </div>
          )}

          {!loading && error && (
            <div className="mc-card border-rose-200 bg-rose-50 p-6 space-y-4">
              <div className="flex items-start gap-3">
                <AlertCircle className="h-6 w-6 text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-display text-lg font-bold text-rose-900">Verification Error</div>
                  <p className="text-sm text-rose-800 mt-1">{error}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => verifyCode(initialCode, category)}
                className="mc-btn-secondary"
              >
                <RefreshCw className="h-4 w-4" />
                Retry Verification
              </button>
            </div>
          )}

          {!loading && response && (
            <div
              className={`overflow-hidden rounded-3xl border-2 shadow-card-lg ${
                isValid ? 'border-emerald-500 bg-white' : 'border-rose-500 bg-white'
              }`}
            >
              <div className={`px-5 py-5 sm:px-6 text-white ${isValid ? 'bg-emerald-600' : 'bg-rose-600'}`}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    {isValid ? (
                      <CheckCircle2 className="h-8 w-8 shrink-0 text-emerald-100" />
                    ) : (
                      <XCircle className="h-8 w-8 shrink-0 text-rose-100" />
                    )}
                    <div>
                      <div className="font-display text-xl sm:text-2xl font-extrabold tracking-tight">
                        {isValid ? 'VERIFIED ACTIVE' : 'NOT VALID — DO NOT APPLY DISCOUNT'}
                      </div>
                      <p className="text-xs sm:text-sm text-white/95 font-medium mt-0.5">
                        {isValid
                          ? 'Apply approved MediConnect discount on eligible items. • कार्ड सक्रिय है — निर्धारित छूट लागू करें।'
                          : 'Standard clinic charges apply. Do not apply discount. • कार्ड अमान्य/समाप्त है — छूट लागू नहीं होगी।'}
                      </p>
                    </div>
                  </div>
                  {response.signatureChecked && (
                    <span className="rounded-full bg-white/20 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-white">
                      {response.result === 'invalid_signature' ? 'Signature Failed' : 'QR Signature Verified'}
                    </span>
                  )}
                </div>
              </div>

              <div className="p-5 sm:p-6 space-y-5">
                {!isValid && (
                  <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 flex items-start gap-3">
                    <ShieldAlert className="h-5 w-5 text-rose-600 shrink-0 mt-0.5" />
                    <div>
                      <div className="text-sm font-extrabold text-rose-900">
                        {getInvalidReason(response.result).title}
                      </div>
                      <p className="text-xs text-rose-800 mt-0.5 leading-relaxed">
                        {getInvalidReason(response.result).detail}
                      </p>
                    </div>
                  </div>
                )}

                {response.card && (
                  <>
                    <div className="grid gap-4 sm:grid-cols-2 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                      <div>
                        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          Card Holder
                        </div>
                        <div className="mt-0.5 font-display text-lg font-bold text-slate-900">
                          {response.card.holderName}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2">
                          <StatusBadge status={response.card.planCode} label={response.card.planName} />
                          <StatusBadge status={response.card.effectiveStatus} />
                        </div>
                      </div>

                      <div className="space-y-1.5 sm:text-right">
                        <div>
                          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                            Membership Number
                          </div>
                          <div className="font-mono text-base font-extrabold text-slate-900 tabular-nums">
                            {response.card.cardNumber}
                          </div>
                        </div>
                        <div className="text-xs text-slate-600">
                          Valid Until:{' '}
                          <strong className="text-slate-900 tabular-nums">
                            {formatIstDate(response.card.validUntil)}
                          </strong>
                          {' · '}
                          <span className="tabular-nums font-semibold">
                            {response.card.memberCount} {response.card.memberCount === 1 ? 'Member' : 'Members'} Covered
                          </span>
                        </div>
                      </div>
                    </div>

                    {response.card.familyMembers && response.card.familyMembers.length > 0 ? (
                      <div className="rounded-2xl border border-trust-200 bg-trust-50/50 p-4 space-y-2.5">
                        <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-trust-900">
                          <Users className="h-4 w-4" />
                          Covered Family Roster ({response.card.familyMembers.length} Dependents)
                        </div>
                        <div className="grid gap-2 sm:grid-cols-2">
                          {response.card.familyMembers.map((fm, idx) => (
                            <div
                              key={`${fm.fullName}-${idx}`}
                              className="flex items-center justify-between rounded-xl bg-white border border-trust-100 px-3 py-2 text-xs"
                            >
                              <span className="font-bold text-slate-900">{fm.fullName}</span>
                              <span className="rounded-full bg-trust-100 px-2 py-0.5 text-[10px] font-bold uppercase text-trust-800">
                                {fm.relation}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <p className="text-xs text-slate-500">
                        Holder name is masked for public privacy. Partner &amp; reception staff can{' '}
                        <Link href="/auth" className="font-semibold text-brand-700 underline">
                          sign in
                        </Link>{' '}
                        to view full holder &amp; family member details.
                      </p>
                    )}

                    {isValid && (
                      <div className="space-y-2.5">
                        <div className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
                          Applicable Approved Partner Discounts
                        </div>
                        <div className="grid gap-2.5 sm:grid-cols-2">
                          {response.card.discounts.map((d) => (
                            <div
                              key={d.category}
                              className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50/60 px-3.5 py-2.5"
                            >
                              <span className="text-xs font-bold text-slate-800">{d.label}</span>
                              <span className="rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-extrabold text-white tabular-nums">
                                {d.discountPct}% OFF
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                )}

                <div className="pt-2 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
                  <span>Audit Log: {response.logId}</span>
                  <span>Channel: {initialCode.includes('.') ? 'QR Scan' : 'Direct Lookup'}</span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Quick Next Lookup */}
        <form onSubmit={handleAnotherLookup} className="mc-card p-5 space-y-3">
          <div className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
            Verify Another Card
          </div>
          <div className="grid gap-3 sm:grid-cols-12">
            <div className="sm:col-span-6 relative">
              <Search className="absolute left-3.5 top-3.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={lookupInput}
                onChange={(e) => setLookupInput(e.target.value)}
                placeholder="Enter Card Number (MC-26-XXXX-XXXX)"
                className="mc-input pl-10 font-mono text-sm min-h-[46px]"
              />
            </div>
            <div className="sm:col-span-3">
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as ServiceCategory | '')}
                className="mc-input min-h-[46px]"
              >
                <option value="">All Categories</option>
                <option value="Pathology">Pathology</option>
                <option value="Radiology">Radiology</option>
                <option value="Cardiac">Cardiac</option>
                <option value="IPD_Admission">Admission</option>
              </select>
            </div>
            <div className="sm:col-span-3">
              <button type="submit" className="mc-btn-primary w-full min-h-[46px]">
                <ShieldCheck className="h-4 w-4" />
                Verify
              </button>
            </div>
          </div>
          <div className="pt-1">
            <Link href="/verify" className="inline-flex items-center gap-1.5 text-xs font-bold text-brand-700 hover:underline">
              <CreditCard className="h-3.5 w-3.5" />
              Open Camera QR Scanner Desk →
            </Link>
          </div>
        </form>
      </div>
    </AppShell>
  );
}
