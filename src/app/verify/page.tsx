'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  Camera,
  CameraOff,
  CheckCircle2,
  CreditCard,
  QrCode,
  RotateCcw,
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

type BarcodeDetectorCtor = new (opts?: { formats?: string[] }) => {
  detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
};

function extractVerificationCode(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (trimmed.includes('/verify/')) {
    const segment = trimmed.split('/verify/').pop() || trimmed;
    const cleanSegment = segment.split(/[?#]/)[0] || segment;
    try {
      return decodeURIComponent(cleanSegment).trim();
    } catch {
      return cleanSegment.trim();
    }
  }
  return trimmed;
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

export default function VerifyDeskPage() {
  const [code, setCode] = useState('');
  const [category, setCategory] = useState<ServiceCategory | ''>('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [response, setResponse] = useState<VerifyApiResponse | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraSupported, setCameraSupported] = useState(false);
  const [cameraError, setCameraError] = useState('');

  const inputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const win = window as unknown as { BarcodeDetector?: BarcodeDetectorCtor };
    setCameraSupported(Boolean(win.BarcodeDetector && navigator.mediaDevices?.getUserMedia));
  }, []);

  const stopCamera = useCallback(() => {
    if (scanTimerRef.current !== null) {
      window.clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  const runVerification = useCallback(
    async (rawCode: string, channel: 'qr_scan' | 'manual_lookup' | 'public_verify') => {
      const cleaned = extractVerificationCode(rawCode);
      if (cleaned.length < 3) {
        setError('Enter a valid membership number (e.g. MC-26-XXXX-XXXX) or scan a QR pass.');
        return;
      }

      setBusy(true);
      setError('');
      try {
        const res = await fetch('/api/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code: cleaned,
            channel,
            serviceCategory: category || null,
          }),
        });
        const data = (await res.json()) as VerifyApiResponse;
        if (!res.ok) {
          setError(data.error || 'Verification failed. Please retry.');
          return;
        }
        setResponse(data);
        if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
          try {
            navigator.vibrate(data.result === 'valid' ? 50 : [60, 40, 60]);
          } catch {
            // ignore vibration errors
          }
        }
      } catch {
        setError('Network error while verifying pass. Check connection and retry.');
      } finally {
        setBusy(false);
      }
    },
    [category]
  );

  async function startCamera() {
    setCameraError('');
    const win = window as unknown as { BarcodeDetector?: BarcodeDetectorCtor };
    if (!win.BarcodeDetector || !navigator.mediaDevices?.getUserMedia) {
      setCameraError('Live QR camera scanning is unavailable on this browser. Enter the Card Number below.');
      inputRef.current?.focus();
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);

      // Wait a tick for video element to mount
      window.setTimeout(async () => {
        if (!videoRef.current) return;
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});

        const detector = new win.BarcodeDetector!({ formats: ['qr_code'] });
        scanTimerRef.current = window.setInterval(async () => {
          if (!videoRef.current || videoRef.current.readyState < 2) return;
          try {
            const codes = await detector.detect(videoRef.current);
            const raw = codes[0]?.rawValue;
            if (raw) {
              const extracted = extractVerificationCode(raw);
              setCode(extracted);
              stopCamera();
              runVerification(extracted, 'qr_scan');
            }
          } catch {
            // ignore per-frame decode noise
          }
        }, 280);
      }, 60);
    } catch {
      stopCamera();
      setCameraError('Camera access denied or unavailable. Use manual Card Number entry below.');
      inputRef.current?.focus();
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    runVerification(code, 'manual_lookup');
  }

  function resetDesk() {
    setCode('');
    setResponse(null);
    setError('');
    window.setTimeout(() => inputRef.current?.focus(), 40);
  }

  const isValid = response?.result === 'valid';

  return (
    <AppShell>
      <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-12 space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full border border-brand-200 bg-brand-50 px-3 py-1 text-xs font-bold text-brand-800">
              <QrCode className="h-3.5 w-3.5" />
              Instant QR Verification Desk (&lt;3s)
            </div>
            <h1 className="mt-2 font-display text-2xl sm:text-3xl font-extrabold text-slate-900">
              Verify <span className="mc-gradient-text">MediConnect Pass</span>
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 mt-1">
              Scan the member&apos;s QR code or enter their Membership Number before generating the bill.{' '}
              <span className="font-medium text-slate-500">बिल बनाने से पहले कार्ड की वैधता जांचें।</span>
            </p>
          </div>
          <Link href="/partners" className="mc-btn-secondary shrink-0 text-xs py-2 px-3.5 self-start">
            View Partner Rates
          </Link>
        </div>

        {/* Scanner + Manual Lookup Card */}
        <div className="mc-card p-5 sm:p-6 space-y-5">
          {cameraSupported && (
            <div className="space-y-3">
              {!cameraActive ? (
                <button
                  type="button"
                  onClick={startCamera}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl border-2 border-dashed border-brand-300 bg-brand-50/60 px-4 py-3.5 text-sm font-bold text-brand-800 hover:bg-brand-50 transition min-h-[48px]"
                >
                  <Camera className="h-4 w-4 text-brand-600" />
                  Scan QR Pass with Camera
                </button>
              ) : (
                <div className="relative overflow-hidden rounded-2xl bg-slate-950 border border-slate-800">
                  <video ref={videoRef} playsInline muted className="w-full max-h-64 object-cover" />
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/90 to-transparent p-3 flex items-center justify-between">
                    <span className="text-xs font-semibold text-white">Point camera at member QR code...</span>
                    <button
                      type="button"
                      onClick={stopCamera}
                      className="inline-flex items-center gap-1 rounded-lg bg-white/15 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/25"
                    >
                      <CameraOff className="h-3.5 w-3.5" />
                      Stop
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {cameraError && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-medium text-amber-900">
              <AlertCircle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
              <span>{cameraError}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-12">
              <div className="sm:col-span-8">
                <label className="mc-label">Card Number or QR Token</label>
                <div className="relative">
                  <Search className="absolute left-3.5 top-3.5 h-4 w-4 text-slate-400" />
                  <input
                    ref={inputRef}
                    type="text"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="e.g. MC-26-4812-9031 or QR token"
                    className="mc-input pl-10 font-mono text-sm min-h-[48px]"
                    autoComplete="off"
                    autoCapitalize="characters"
                  />
                </div>
              </div>

              <div className="sm:col-span-4">
                <label className="mc-label">Billing Category (Optional)</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as ServiceCategory | '')}
                  className="mc-input min-h-[48px]"
                >
                  <option value="">All Categories</option>
                  <option value="Pathology">Pathology (30%)</option>
                  <option value="Radiology">Radiology (20%)</option>
                  <option value="Cardiac">Cardiac (20%)</option>
                  <option value="IPD_Admission">Admission / IPD (10%)</option>
                </select>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="submit"
                disabled={busy || code.trim().length < 3}
                className="mc-btn-primary flex-1 py-3.5 text-sm min-h-[48px]"
              >
                <ShieldCheck className="h-4 w-4" />
                {busy ? 'Verifying Pass...' : 'Verify Card Now'}
              </button>
              {(response || code) && (
                <button
                  type="button"
                  onClick={resetDesk}
                  className="mc-btn-secondary py-3.5 px-5 min-h-[48px]"
                >
                  <RotateCcw className="h-4 w-4" />
                  Clear
                </button>
              )}
            </div>
          </form>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs font-semibold text-rose-800"
            >
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
        </div>

        {/* Verification Result Banner */}
        <div aria-live="polite">
          {busy && !response && (
            <div className="mc-card p-6 animate-pulse space-y-3">
              <div className="h-10 w-64 rounded-xl bg-slate-200" />
              <div className="h-24 w-full rounded-xl bg-slate-100" />
            </div>
          )}

          {response && (
            <div
              className={`overflow-hidden rounded-3xl border-2 shadow-card-lg ${
                isValid
                  ? 'border-emerald-500 bg-white'
                  : 'border-rose-500 bg-white'
              }`}
            >
              {/* Status Header */}
              <div
                className={`px-5 py-5 sm:px-6 text-white ${
                  isValid ? 'bg-emerald-700' : 'bg-rose-700'
                }`}
              >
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

              {/* Card Body */}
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

                {response.card ? (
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

                    {/* Family members if authenticated partner/staff */}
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

                    {/* Approved discounts */}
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
                              <span className="rounded-lg bg-emerald-700 px-2.5 py-1 text-xs font-extrabold text-white tabular-nums">
                                {d.discountPct}% OFF
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                ) : null}

                <div className="pt-2 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <span className="text-[11px] font-mono text-slate-400">
                    Verification Audit ID: {response.logId}
                  </span>
                  <button
                    type="button"
                    onClick={resetDesk}
                    className="mc-btn-dark py-3 px-5 min-h-[48px]"
                  >
                    <CreditCard className="h-4 w-4" />
                    Verify Next Card
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}
