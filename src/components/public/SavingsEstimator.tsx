'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Calculator, Check, Minus, Plus, RotateCcw, ShieldCheck, Sparkles, Users } from 'lucide-react';
import type { HealthcareService, ServiceCategory } from '@/lib/types';
import { formatINR } from '@/lib/money';

interface SavingsEstimatorProps {
  services: HealthcareService[];
  individualPricePaise: number;
  familyPricePaise: number;
}

const CATEGORY_BADGE: Record<ServiceCategory, { label: string; cls: string }> = {
  Pathology: { label: 'Pathology', cls: 'bg-brand-50 text-brand-700 border-brand-200' },
  Radiology: { label: 'Radiology', cls: 'bg-sky-50 text-sky-700 border-sky-200' },
  Cardiac: { label: 'Cardiac', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
  IPD_Admission: { label: 'Admission', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  Doctor_OPD: { label: 'OPD', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  Other: { label: 'Other', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
};

const FALLBACK_SERVICES: HealthcareService[] = [
  {
    id: 'est_cbc',
    name: 'Complete Blood Count (CBC)',
    category: 'Pathology',
    standardPricePaise: 45000,
    discountPct: 30,
    partnerId: null,
    description: 'Standard blood count panel',
    isActive: true,
    createdAt: '',
    updatedAt: '',
  },
  {
    id: 'est_lipid',
    name: 'Lipid Profile & HbA1c',
    category: 'Pathology',
    standardPricePaise: 140000,
    discountPct: 30,
    partnerId: null,
    description: 'Cholesterol & 3-month diabetes check',
    isActive: true,
    createdAt: '',
    updatedAt: '',
  },
  {
    id: 'est_xray',
    name: 'Digital X-Ray / Ultrasound',
    category: 'Radiology',
    standardPricePaise: 120000,
    discountPct: 20,
    partnerId: null,
    description: 'Diagnostic radiology imaging',
    isActive: true,
    createdAt: '',
    updatedAt: '',
  },
  {
    id: 'est_echo',
    name: '2D Echo / Cardiac Screening',
    category: 'Cardiac',
    standardPricePaise: 220000,
    discountPct: 20,
    partnerId: null,
    description: 'Cardiology diagnostic scan',
    isActive: true,
    createdAt: '',
    updatedAt: '',
  },
];

function buildInitialQuantities(items: HealthcareService[]): Record<string, number> {
  const initial: Record<string, number> = {};
  // Pre-select up to 3 varied services for an honest baseline annual checkup illustration
  const seenCategories = new Set<string>();
  for (const svc of items) {
    if (svc.standardPricePaise <= 0 || svc.discountPct <= 0) continue;
    if (!seenCategories.has(svc.category) && Object.keys(initial).length < 3) {
      initial[svc.id] = 1;
      seenCategories.add(svc.category);
    }
  }
  if (Object.keys(initial).length === 0 && items[0]) {
    initial[items[0].id] = 1;
  }
  return initial;
}

export function SavingsEstimator({
  services,
  individualPricePaise,
  familyPricePaise,
}: SavingsEstimatorProps) {
  const catalogItems = useMemo(() => {
    const active = services.filter((s) => s.isActive && s.standardPricePaise > 0);
    return active.length > 0 ? active.slice(0, 10) : FALLBACK_SERVICES;
  }, [services]);

  const [selectedPlan, setSelectedPlan] = useState<'individual' | 'family'>('individual');
  const [quantities, setQuantities] = useState<Record<string, number>>(() =>
    buildInitialQuantities(catalogItems)
  );

  const planPricePaise = selectedPlan === 'individual' ? individualPricePaise : familyPricePaise;

  const totals = useMemo(() => {
    let standardPaise = 0;
    let discountPaise = 0;
    let itemCount = 0;

    for (const svc of catalogItems) {
      const qty = quantities[svc.id] || 0;
      if (qty <= 0) continue;
      const lineStandard = svc.standardPricePaise * qty;
      const lineDiscount = Math.round((lineStandard * svc.discountPct) / 100);
      standardPaise += lineStandard;
      discountPaise += lineDiscount;
      itemCount += qty;
    }

    const memberBillPaise = Math.max(0, standardPaise - discountPaise);
    const netAnnualBenefitPaise = discountPaise - planPricePaise;
    const breakEvenRemainingPaise = Math.max(0, planPricePaise - discountPaise);

    return {
      standardPaise,
      discountPaise,
      memberBillPaise,
      netAnnualBenefitPaise,
      breakEvenRemainingPaise,
      itemCount,
    };
  }, [catalogItems, quantities, planPricePaise]);

  function adjustQty(id: string, delta: number) {
    setQuantities((prev) => {
      const next = Math.max(0, Math.min(10, (prev[id] || 0) + delta));
      return { ...prev, [id]: next };
    });
  }

  function resetSelection() {
    setQuantities(buildInitialQuantities(catalogItems));
  }

  function clearAll() {
    setQuantities({});
  }

  return (
    <div className="mc-card overflow-hidden border-slate-200/90">
      <div className="border-b border-slate-200 bg-slate-50/80 px-5 py-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-brand-700">
            <Calculator className="h-3.5 w-3.5" />
            Interactive Savings Estimator
          </div>
          <h3 className="mt-1 font-display text-lg sm:text-xl font-bold text-slate-900">
            Estimate your honest annual savings
          </h3>
          <p className="text-xs text-slate-600">
            Select diagnostic bills from our catalog to compare partner savings against your annual pass fee.
          </p>
        </div>

        <div className="inline-flex rounded-xl bg-slate-200/80 p-1 self-start sm:self-center gap-1">
          <button
            type="button"
            onClick={() => setSelectedPlan('individual')}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-bold transition tabular-nums min-h-[40px] ${
              selectedPlan === 'individual'
                ? 'mc-pill-active shadow-sm'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            Individual · {formatINR(individualPricePaise)}
          </button>
          <button
            type="button"
            onClick={() => setSelectedPlan('family')}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-bold transition tabular-nums min-h-[40px] ${
              selectedPlan === 'family'
                ? 'mc-pill-active shadow-sm'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            Family · {formatINR(familyPricePaise)}
          </button>
        </div>
      </div>

      <div className="grid lg:grid-cols-12">
        {/* Left: Service selector */}
        <div className="lg:col-span-7 p-4 sm:p-6 divide-y divide-slate-100">
          <div className="pb-3 flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Diagnostic &amp; Care Services ({totals.itemCount} selected)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={resetSelection}
                className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100"
              >
                <RotateCcw className="h-3 w-3" />
                Sample
              </button>
              <button
                type="button"
                onClick={clearAll}
                className="rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100"
              >
                Clear
              </button>
            </div>
          </div>

          <div className="max-h-[400px] overflow-y-auto divide-y divide-slate-100 pr-1">
            {catalogItems.map((svc) => {
              const qty = quantities[svc.id] || 0;
              const badge = CATEGORY_BADGE[svc.category] || CATEGORY_BADGE.Other;
              const savingPerUnit = Math.round((svc.standardPricePaise * svc.discountPct) / 100);
              const selected = qty > 0;

              return (
                <div
                  key={svc.id}
                  className={`py-3 flex items-center justify-between gap-3 transition ${
                    selected ? 'bg-brand-50/35 -mx-2 px-2 rounded-xl' : ''
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => adjustQty(svc.id, selected ? -qty : 1)}
                    className="flex items-start gap-3 text-left min-w-0 flex-1"
                  >
                    <span
                      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition ${
                        selected
                          ? 'border-brand-600 bg-brand-600 text-white'
                          : 'border-slate-300 bg-white text-transparent'
                      }`}
                    >
                      <Check className="h-3.5 w-3.5" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 leading-snug">{svc.name}</div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${badge.cls}`}>
                          {badge.label} · {svc.discountPct}% OFF
                        </span>
                        <span className="text-slate-500 tabular-nums">
                          MRP {formatINR(svc.standardPricePaise)} · Save {formatINR(savingPerUnit)}/visit
                        </span>
                      </div>
                    </div>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => adjustQty(svc.id, -1)}
                      disabled={qty === 0}
                      aria-label={`Decrease ${svc.name}`}
                      className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-35"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <span className="w-6 text-center text-xs font-bold text-slate-900 tabular-nums">{qty}</span>
                    <button
                      type="button"
                      onClick={() => adjustQty(svc.id, 1)}
                      aria-label={`Increase ${svc.name}`}
                      className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right: Honest math summary */}
        <div
          className="lg:col-span-5 border-t lg:border-t-0 lg:border-l border-slate-200 p-5 sm:p-6 text-white flex flex-col justify-between relative overflow-hidden"
          style={{ background: 'var(--mc-pass-ind)' }}
        >
          <div
            className="pointer-events-none absolute -right-12 -top-12 h-44 w-44 rounded-full opacity-25"
            style={{
              backgroundImage: 'radial-gradient(rgba(255,255,255,0.45) 1.6px, transparent 1.8px)',
              backgroundSize: '10px 10px',
            }}
          />
          <div className="space-y-4 relative z-[1]">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-brand-300">
                Annual Cost Breakdown
              </span>
              <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold text-white/90">
                {selectedPlan === 'individual' ? '1 Member' : 'Up to 5 Members'}
              </span>
            </div>

            <div className="space-y-2.5 rounded-2xl bg-white/5 border border-white/10 p-4 text-sm">
              <div className="flex items-center justify-between text-slate-300">
                <span>Standard Partner Tariff</span>
                <span className="font-semibold tabular-nums">{formatINR(totals.standardPaise)}</span>
              </div>
              <div className="flex items-center justify-between text-emerald-300">
                <span>MediConnect Partner Discount</span>
                <span className="font-bold tabular-nums">-{formatINR(totals.discountPaise)}</span>
              </div>
              <div className="flex items-center justify-between text-white border-t border-white/10 pt-2.5">
                <span>Estimated Bill at Desk</span>
                <span className="font-bold tabular-nums">{formatINR(totals.memberBillPaise)}</span>
              </div>
              <div className="flex items-center justify-between text-slate-300 text-xs">
                <span>Annual Membership Fee ({selectedPlan === 'individual' ? 'Online' : 'Cash-Assisted'})</span>
                <span className="font-semibold tabular-nums">{formatINR(planPricePaise)}/yr</span>
              </div>
            </div>

            <div
              className={`rounded-2xl p-4 border ${
                totals.netAnnualBenefitPaise >= 0
                  ? 'bg-emerald-500/15 border-emerald-400/40'
                  : 'bg-amber-500/15 border-amber-400/40'
              }`}
            >
              <div className="text-[11px] font-bold uppercase tracking-wider text-white/80">
                {totals.netAnnualBenefitPaise >= 0
                  ? 'Estimated Net Annual Savings (After Card Fee)'
                  : 'Break-Even Status'}
              </div>
              <div className="mt-1 flex items-baseline justify-between gap-2">
                <span className="font-display text-2xl sm:text-3xl font-extrabold tabular-nums text-white">
                  {totals.netAnnualBenefitPaise >= 0
                    ? formatINR(totals.netAnnualBenefitPaise)
                    : `-${formatINR(totals.breakEvenRemainingPaise)}`}
                </span>
                <span className="text-xs font-semibold text-white/85 tabular-nums">
                  {totals.discountPaise > 0
                    ? `${formatINR(totals.discountPaise)} saved on bills`
                    : 'Select tests to calculate'}
                </span>
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-white/75">
                {totals.netAnnualBenefitPaise >= 0
                  ? `Your partner discounts exceed the ${formatINR(planPricePaise)} pass cost by ${formatINR(totals.netAnnualBenefitPaise)}.`
                  : `Add ${formatINR(totals.breakEvenRemainingPaise)} more in partner discounts over 12 months to recover the ${formatINR(planPricePaise)} annual fee.`}
              </p>
            </div>
          </div>

          <div className="mt-5 space-y-2.5 relative z-[1]">
            <Link
              href="/plans"
              className="mc-btn-primary w-full py-3 text-sm min-h-[48px]"
            >
              <Sparkles className="h-4 w-4" />
              {selectedPlan === 'individual'
                ? `Get Individual Pass · ${formatINR(individualPricePaise)}/yr`
                : `Request Family Pass · ${formatINR(familyPricePaise)}/yr`}
            </Link>
            <p className="text-[11px] leading-relaxed text-slate-400">
              Honest estimate using live catalog tariffs &amp; approved discounts (Pathology 30%, Radiology 20%, Cardiac 20%, Admission 10%). Actual bills depend on partner rate card.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
