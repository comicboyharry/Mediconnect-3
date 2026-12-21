import Link from 'next/link';
import {
  ArrowRight,
  BadgeCheck,
  Building2,
  CheckCircle2,
  Clock,
  CreditCard,
  HelpCircle,
  MapPin,
  Phone,
  QrCode,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import { AppShell } from '@/components/brand/AppShell';
import { SavingsEstimator } from '@/components/public/SavingsEstimator';
import { QuickTasteBar } from '@/components/theme/TasteStudio';
import {
  InteractiveDiscountExplorer,
  MagneticLink,
  ReactiveSpotlightCard,
  ReactiveTiltCard,
  ScrollReveal,
} from '@/components/reactive/ReactiveFX';
import { listDiscountPolicies, listPartners, listPlans, listServices, getIntegrationStatus } from '@/lib/store';
import { formatINR } from '@/lib/money';
import type { Partner } from '@/lib/types';

export const dynamic = 'force-dynamic';

const PARTNER_TYPE_LABELS: Record<Partner['partnerType'], string> = {
  hospital: 'Hospital',
  pathology_lab: 'Pathology Lab',
  radiology_centre: 'Radiology Centre',
  cardiac_centre: 'Cardiac Centre',
  clinic: 'Clinic & Lab',
  multi_specialty: 'Multi-Specialty',
};

function formatPartnerDiscounts(p: Partner): Array<{ label: string; pct: number; cls: string }> {
  const pills: Array<{ label: string; pct: number; cls: string }> = [];
  if (p.pathologyDiscountPct !== null) {
    pills.push({ label: 'Pathology', pct: p.pathologyDiscountPct, cls: 'bg-brand-50 text-brand-700 border-brand-200' });
  }
  if (p.radiologyDiscountPct !== null) {
    pills.push({ label: 'Radiology', pct: p.radiologyDiscountPct, cls: 'bg-sky-50 text-sky-700 border-sky-200' });
  }
  if (p.cardiacDiscountPct !== null) {
    pills.push({ label: 'Cardiac', pct: p.cardiacDiscountPct, cls: 'bg-rose-50 text-rose-700 border-rose-200' });
  }
  if (p.ipdDiscountPct !== null) {
    pills.push({ label: 'Admission', pct: p.ipdDiscountPct, cls: 'bg-indigo-50 text-indigo-700 border-indigo-200' });
  }
  return pills;
}

export default function HomePage() {
  const plans = listPlans();
  const policies = listDiscountPolicies().filter((p) => p.isApproved);
  const activePartners = listPartners();
  const services = listServices();
  const integration = getIntegrationStatus();

  const individualPlan = plans.find((p) => p.code === 'individual');
  const familyPlan = plans.find((p) => p.code === 'family');
  const individualPricePaise = individualPlan?.pricePaise ?? 49900;
  const familyPricePaise = familyPlan?.pricePaise ?? 99900;
  const upgradeDeltaPaise = Math.max(0, familyPricePaise - individualPricePaise);

  const indorePartners = activePartners.filter((p) => p.city.toLowerCase() === 'indore');
  const featuredPartners = (indorePartners.length > 0 ? indorePartners : activePartners).slice(0, 6);

  const livePartnerLabel =
    indorePartners.length > 0
      ? `${indorePartners.length} Verified Partners in Indore${activePartners.length > indorePartners.length ? ` (${activePartners.length} Total Active)` : ''}`
      : activePartners.length > 0
        ? `${activePartners.length} Verified Healthcare Partners`
        : 'Indore Launch Cohort · Partner Network Onboarding';

  const faqs = [
    {
      q: 'Why is the Individual Pass available online while the Family Pass is cash-assisted?',
      a: `Individual Membership (${formatINR(individualPricePaise)}/year for 1 person) activates instantly online via Razorpay or via authorized cash collection. Family Membership (${formatINR(familyPricePaise)}/year for up to 5 members) requires dependent verification and is strictly activated in person with cash payment through our Indore representative so there are zero billing or roster errors.`,
    },
    {
      q: 'How does upgrading from Individual to Family work?',
      a: `If you already hold an active Individual Pass (${formatINR(individualPricePaise)}), you do NOT pay ${formatINR(familyPricePaise)} again. You pay only the ${formatINR(upgradeDeltaPaise)} difference in cash to an authorized MediConnect representative, and your original expiry date stays completely intact.`,
    },
    {
      q: 'How do clinics and diagnostic labs verify my pass?',
      a: 'Show your Digital Membership Pass (or Card Number) at the partner reception desk before billing. The receptionist scans your QR code at /verify in under 3 seconds and applies the approved MediConnect discount directly on eligible line items.',
    },
    {
      q: 'Is MediConnect a health insurance policy or appointment booking app?',
      a: 'No. MediConnect is strictly a healthcare membership and partner-benefits card offering upfront billing discounts at participating diagnostic centres and hospitals. It is not health insurance, cashless reimbursement, medical advice, or an appointment-booking marketplace.',
    },
  ];

  return (
    <AppShell>
      {/* HERO */}
      <section className="relative overflow-hidden border-b mc-divider">
        <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 sm:py-16 lg:py-20 space-y-8">
          <div className="grid gap-10 lg:grid-cols-12 lg:items-center">
            <div className="lg:col-span-7 space-y-6">
              <div className="mc-comic-badge inline-flex flex-wrap items-center gap-2 rounded-full border border-brand-200 bg-brand-50/90 px-3.5 py-1.5 text-xs font-bold text-brand-800">
                <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                <span>{livePartnerLabel}</span>
                {activePartners.length < 25 && (
                  <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-brand-700 border border-brand-200">
                    Launch Cohort
                  </span>
                )}
              </div>

              <h1 className="font-display text-3xl sm:text-5xl lg:text-[3.4rem] font-extrabold tracking-tight text-slate-900 leading-[1.09]">
                Save <span className="mc-gradient-text tabular-nums">10% to 30%</span> on Diagnostics &amp; Hospital Care
              </h1>

              <div className="space-y-1.5 max-w-2xl">
                <p className="text-base sm:text-lg text-slate-600 leading-relaxed">
                  Show one verified QR pass at participating Indore pathology labs, imaging centres, cardiac clinics, and hospitals for instant upfront bill discounts.
                </p>
                <p className="text-sm font-medium text-slate-500 leading-relaxed">
                  इंदौर के विश्वसनीय लैब और अस्पतालों में 10% से 30% तक सीधी बचत — बिल बनने से पहले QR कार्ड दिखाएं।
                </p>
              </div>

              <div className="flex flex-col sm:flex-row gap-3 pt-1">
                <MagneticLink href="/plans" className="mc-btn-primary px-6 py-3.5 text-sm sm:text-base min-h-[48px]">
                  <CreditCard className="h-4 w-4" />
                  Get Individual Pass · {formatINR(individualPricePaise)}/yr
                  <ArrowRight className="h-4 w-4" />
                </MagneticLink>
                <Link href="/partners" className="mc-btn-secondary px-6 py-3.5 text-sm sm:text-base min-h-[48px]">
                  <Building2 className="h-4 w-4 text-brand-700" />
                  Explore Partners ({activePartners.length})
                </Link>
              </div>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-medium text-slate-500">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                  Instant Digital QR Pass
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                  Family Cash Upgrade ({formatINR(upgradeDeltaPaise)} diff)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                  Zero Hidden Charges
                </span>
              </div>
            </div>

            {/* Metallic Digital Pass Preview (3D Tilt + Holographic Foil) */}
            <div className="lg:col-span-5">
              <div className="relative mx-auto max-w-md">
                <div className="mb-2.5 flex items-center justify-between px-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Interactive Sample Pass · Hover / Move
                  </span>
                  <Link
                    href="/verify"
                    className="inline-flex items-center gap-1 text-xs font-bold text-brand-700 hover:text-brand-800"
                  >
                    <QrCode className="h-3.5 w-3.5" />
                    Test QR Desk
                  </Link>
                </div>

                <ReactiveTiltCard maxTilt={8} ring>
                  <div className="mc-pass-individual relative overflow-hidden rounded-[22px] p-6 text-white shadow-pass-glow ring-1 ring-white/15">
                    <div className="pointer-events-none absolute -right-14 -top-14 h-48 w-48 rounded-full bg-white/10 blur-2xl" />
                    <div className="pointer-events-none absolute -left-14 -bottom-14 h-40 w-40 rounded-full bg-brand-300/15 blur-2xl" />

                    <div className="relative flex items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <ShieldCheck className="h-5 w-5 text-brand-300" />
                          <span className="font-display text-lg font-extrabold tracking-tight">MediConnect</span>
                        </div>
                        <div className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-brand-100">
                          INDIVIDUAL • 1 MEMBER
                        </div>
                      </div>
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-400/20 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider text-emerald-200 ring-1 ring-emerald-300/40">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-300 animate-pulse" />
                        Active
                      </span>
                    </div>

                    <div className="relative mt-6 flex items-end justify-between gap-4">
                      <div className="space-y-2.5 min-w-0">
                        <div>
                          <div className="text-[10px] font-semibold uppercase tracking-widest text-white/60">
                            Card Holder
                          </div>
                          <div className="font-display text-lg font-bold truncate">Aarav Sharma</div>
                        </div>
                        <div>
                          <div className="text-[10px] font-semibold uppercase tracking-widest text-white/60">
                            Membership No.
                          </div>
                          <div className="font-mono text-sm font-bold tracking-wider text-brand-200 tabular-nums">
                            MC-26-4812-9031
                          </div>
                        </div>
                        <div className="flex items-center gap-5 text-xs">
                          <div>
                            <div className="text-[9px] uppercase tracking-widest text-white/60">Valid Thru</div>
                            <div className="font-bold tabular-nums">12/27</div>
                          </div>
                          <div>
                            <div className="text-[9px] uppercase tracking-widest text-white/60">City</div>
                            <div className="font-bold">{integration.defaultCity}</div>
                          </div>
                        </div>
                      </div>

                      {/* Clean scannable-style QR preview block */}
                      <div data-qr-surface="true" className="shrink-0 rounded-2xl bg-white p-2.5 shadow-lg">
                        <svg
                          viewBox="0 0 36 36"
                          className="h-20 w-20 text-slate-900"
                          aria-hidden="true"
                        >
                          <rect x="2" y="2" width="10" height="10" rx="1.5" fill="none" stroke="currentColor" strokeWidth="2.4" />
                          <rect x="5" y="5" width="4" height="4" fill="currentColor" />
                          <rect x="24" y="2" width="10" height="10" rx="1.5" fill="none" stroke="currentColor" strokeWidth="2.4" />
                          <rect x="27" y="5" width="4" height="4" fill="currentColor" />
                          <rect x="2" y="24" width="10" height="10" rx="1.5" fill="none" stroke="currentColor" strokeWidth="2.4" />
                          <rect x="5" y="27" width="4" height="4" fill="currentColor" />
                          <path
                            d="M15 3h3v3h-3zm3 3h3v3h-3zm-3 4h3v3h-3zm5 2h3v3h-3zM3 15h4v3H3zm6 1h3v3H9zm5-1h4v4h-4zm6 1h4v3h-4zm6-1h6v3h-6zm-11 6h4v3h-4zm6 0h3v4h-3zm5 1h4v3h-4zm-9 4h4v3h-4zm5 2h3v5h-3zm4 0h5v3h-5zm-11 3h4v4h-4zm11 2h4v3h-4z"
                            fill="currentColor"
                          />
                        </svg>
                        <div className="mt-1 text-center text-[8px] font-extrabold uppercase tracking-wider text-slate-500">
                          Scan at Desk
                        </div>
                      </div>
                    </div>

                    <div className="relative mt-5 flex flex-wrap gap-1.5 border-t border-white/15 pt-3 text-[10px] font-semibold text-white/90">
                      <span className="rounded bg-white/10 px-2 py-0.5 tabular-nums">Pathology 30%</span>
                      <span className="rounded bg-white/10 px-2 py-0.5 tabular-nums">Radiology 20%</span>
                      <span className="rounded bg-white/10 px-2 py-0.5 tabular-nums">Cardiac 20%</span>
                      <span className="rounded bg-white/10 px-2 py-0.5 tabular-nums">Admission 10%</span>
                    </div>
                  </div>
                </ReactiveTiltCard>

                <p className="mt-2.5 text-center text-xs text-slate-500">
                  Show this QR at partner reception before billing ·{' '}
                  <span className="font-medium">बिल से पहले रिसेप्शन पर QR दिखाएं।</span>
                </p>
              </div>
            </div>
          </div>

          {/* Interactive Discount Explorer (Reacting Slider + Pills) */}
          <InteractiveDiscountExplorer
            passFeePaise={individualPricePaise}
            items={policies.map((pol) => ({
              category: pol.category,
              label:
                pol.category === 'IPD_Admission'
                  ? 'Hospital / IPD'
                  : pol.category === 'Pathology'
                    ? 'Pathology'
                    : pol.category === 'Radiology'
                      ? 'Radiology'
                      : pol.category === 'Cardiac'
                        ? 'Cardiac'
                        : pol.label,
              pct: pol.defaultDiscountPct,
              defaultBill:
                pol.category === 'IPD_Admission'
                  ? 25000
                  : pol.category === 'Cardiac'
                    ? 3500
                    : pol.category === 'Radiology'
                      ? 2500
                      : 1800,
              example:
                pol.category === 'IPD_Admission'
                  ? 'Eligible IPD Bill'
                  : pol.category === 'Cardiac'
                    ? '2D Echo / TMT'
                    : pol.category === 'Radiology'
                      ? 'X-Ray / MRI / USG'
                      : 'CBC / Lipid / HbA1c',
              gradient:
                pol.category === 'Pathology'
                  ? 'linear-gradient(135deg, #0f766e 0%, #0e7490 100%)'
                  : pol.category === 'Radiology'
                    ? 'linear-gradient(135deg, #0369a1 0%, #4f46e5 100%)'
                    : pol.category === 'Cardiac'
                      ? 'linear-gradient(135deg, #be123c 0%, #c2410c 100%)'
                      : 'linear-gradient(135deg, #4338ca 0%, #6d28d9 100%)',
            }))}
          />

          {/* Live Theme / Taste Switcher Strip */}
          <QuickTasteBar />
        </div>
      </section>

      {/* HOW IT WORKS */}
      <div className="mc-dotted-divider mx-auto max-w-7xl my-2" aria-hidden="true" />
      <section id="how-it-works" className="mx-auto max-w-7xl px-4 py-14 sm:px-6">
        <div className="max-w-2xl">
          <div className="text-xs font-extrabold uppercase tracking-wider text-brand-700">How It Works · कैसे काम करता है</div>
          <h2 className="mt-1 font-display text-2xl sm:text-3xl font-extrabold text-slate-900">
            Three straightforward steps at every clinic visit
          </h2>
          <p className="mt-2 text-sm text-slate-600">
            No coupon codes, no reimbursement paperwork, and no waiting for cashback.
          </p>
        </div>

        <div className="mt-8 grid gap-5 md:grid-cols-3">
          {[
            {
              step: '01',
              icon: CreditCard,
              title: 'Register & Activate',
              titleHi: 'ऑनलाइन या कैश द्वारा कार्ड सक्रिय करें',
              desc: `Activate your Individual Pass (${formatINR(individualPricePaise)}/yr) online in 60 seconds, or request a cash-assisted Family Pass (${formatINR(familyPricePaise)}/yr for up to 5 members).`,
            },
            {
              step: '02',
              icon: QrCode,
              title: 'Show QR at Reception Desk',
              titleHi: 'बिल बनने से पहले रिसेप्शन पर QR दिखाएं',
              desc: 'Present your Digital Pass or Card Number before bill generation. Reception verifies active status in under 3 seconds.',
            },
            {
              step: '03',
              icon: BadgeCheck,
              title: 'Save Directly on Bill',
              titleHi: 'सीधे बिल में 10% से 30% तक छूट पाएं',
              desc: 'Approved discounts (Pathology 30%, Radiology 20%, Cardiac 20%, Admission 10%) are deducted straight from your eligible partner bill.',
            },
          ].map((item, idx) => {
            const Icon = item.icon;
            return (
              <ScrollReveal key={item.step} delayMs={idx * 70}>
                <ReactiveSpotlightCard className="p-6 h-full">
                  <div className="flex items-center justify-between">
                    <div
                      className="flex h-11 w-11 items-center justify-center rounded-xl text-white shadow-sm"
                      style={{ background: 'var(--mc-primary-grad)' }}
                    >
                      <Icon className="h-5 w-5" />
                    </div>
                    <span className="font-display text-3xl font-extrabold opacity-20 tabular-nums">{item.step}</span>
                  </div>
                  <h3 className="mt-4 font-display text-lg font-bold text-slate-900">{item.title}</h3>
                  <div className="text-xs font-semibold text-brand-700 mt-0.5">{item.titleHi}</div>
                  <p className="mt-2.5 text-sm leading-relaxed text-slate-600">{item.desc}</p>
                </ReactiveSpotlightCard>
              </ScrollReveal>
            );
          })}
        </div>
      </section>

      {/* SIDE-BY-SIDE PLAN CARDS */}
      <section className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <div className="text-xs font-extrabold uppercase tracking-wider text-brand-700">Transparent Annual Plans</div>
            <h2 className="mt-1 font-display text-2xl sm:text-3xl font-extrabold text-slate-900">
              Individual online or Family cash-assisted
            </h2>
            <p className="mt-1.5 text-sm text-slate-600">
              ऑनलाइन पेमेंट केवल इंडिविजुअल प्लान के लिए है। फैमिली प्लान व अपग्रेड कैश-असिस्टेड हैं।
            </p>
          </div>
          <Link href="/plans" className="text-sm font-bold text-brand-700 hover:text-brand-800 inline-flex items-center gap-1">
            Compare full plan table <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <div className="mt-7 grid gap-6 lg:grid-cols-2">
          {/* Individual Plan */}
          <ReactiveSpotlightCard className="p-6 sm:p-8 flex flex-col justify-between">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="mc-comic-badge inline-flex items-center gap-1.5 rounded-full bg-brand-50 border border-brand-200 px-3 py-1 text-xs font-bold text-brand-800">
                  <Sparkles className="h-3.5 w-3.5" />
                  Instant Online Activation
                </span>
                <span className="text-xs font-bold text-slate-500">1 Primary Member</span>
              </div>

              <div className="mt-4 flex items-baseline justify-between gap-4">
                <div>
                  <h3 className="font-display text-2xl font-extrabold text-slate-900">
                    {individualPlan?.name || 'Individual Membership'}
                  </h3>
                  <div className="text-xs font-medium text-slate-500">{individualPlan?.nameHi || 'इंडिविजुअल सदस्यता'}</div>
                </div>
                <div className="text-right">
                  <div className="font-display text-3xl font-extrabold mc-gradient-text tabular-nums">
                    {formatINR(individualPricePaise)}
                  </div>
                  <div className="text-xs text-slate-500">per 365 days</div>
                </div>
              </div>

              <ul className="mt-6 space-y-2.5 text-sm text-slate-700">
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
                  <span>Covers 1 primary adult with instant Digital QR Pass</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
                  <span>Online payment via UPI, Cards &amp; NetBanking (Razorpay)</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
                  <span>
                    Upgrade to Family later by paying only{' '}
                    <strong className="text-slate-900 tabular-nums">{formatINR(upgradeDeltaPaise)} cash difference</strong>{' '}
                    — your validity stays intact!
                  </span>
                </li>
              </ul>
            </div>

            <div className="mt-7 pt-5 border-t mc-divider">
              <Link href="/plans" className="mc-btn-primary w-full py-3.5 text-sm min-h-[48px]">
                Buy Individual Pass · {formatINR(individualPricePaise)}/yr
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </ReactiveSpotlightCard>

          {/* Family Plan */}
          <ReactiveSpotlightCard className="p-6 sm:p-8 flex flex-col justify-between">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="mc-comic-badge inline-flex items-center gap-1.5 rounded-full bg-trust-900 px-3 py-1 text-xs font-bold text-white">
                  <Users className="h-3.5 w-3.5" />
                  Cash-Assisted Only
                </span>
                <span className="text-xs font-bold text-trust-800">Up to 5 Members (1 + 4)</span>
              </div>

              <div className="mt-4 flex items-baseline justify-between gap-4">
                <div>
                  <h3 className="font-display text-2xl font-extrabold text-slate-900">
                    {familyPlan?.name || 'Family Membership'}
                  </h3>
                  <div className="text-xs font-medium text-slate-500">{familyPlan?.nameHi || 'फैमिली सदस्यता'}</div>
                </div>
                <div className="text-right">
                  <div className="font-display text-3xl font-extrabold mc-gradient-text tabular-nums">
                    {formatINR(familyPricePaise)}
                  </div>
                  <div className="text-xs text-slate-500">per 365 days</div>
                </div>
              </div>

              <ul className="mt-6 space-y-2.5 text-sm text-slate-700">
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 className="h-4 w-4 text-trust-600 shrink-0 mt-0.5" />
                  <span>Covers primary holder + up to 4 family members (spouse, parents, children)</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 className="h-4 w-4 text-trust-600 shrink-0 mt-0.5" />
                  <span>Activated via cash with our Indore representative &amp; official receipt</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 className="h-4 w-4 text-trust-600 shrink-0 mt-0.5" />
                  <span>
                    Existing Individual member? Pay only{' '}
                    <strong className="text-slate-900 tabular-nums">{formatINR(upgradeDeltaPaise)} cash</strong> to upgrade while preserving your current expiry date
                  </span>
                </li>
              </ul>
            </div>

            <div className="mt-7 pt-5 border-t mc-divider flex flex-col sm:flex-row gap-2.5">
              <Link href="/plans#family-cash" className="mc-btn-dark flex-1 py-3.5 text-sm min-h-[48px]">
                Cash-Assisted Family Guide
              </Link>
              <a
                href={`tel:${integration.supportPhonePrimary.replace(/\s+/g, '')}`}
                className="mc-btn-secondary py-3.5 px-4 text-sm min-h-[48px] tabular-nums"
              >
                <Phone className="h-4 w-4 text-trust-600" />
                {integration.supportPhonePrimary}
              </a>
            </div>
          </ReactiveSpotlightCard>
        </div>
      </section>

      {/* SAVINGS ESTIMATOR */}
      <section className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
        <SavingsEstimator
          services={services}
          individualPricePaise={individualPricePaise}
          familyPricePaise={familyPricePaise}
        />
      </section>

      {/* FEATURED INDORE PARTNERS */}
      <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <div className="text-xs font-extrabold uppercase tracking-wider text-brand-700">
              Live Partner Directory · {livePartnerLabel}
            </div>
            <h2 className="mt-1 font-display text-2xl sm:text-3xl font-extrabold text-slate-900">
              Featured Indore Partner Facilities
            </h2>
            <p className="mt-1.5 text-sm text-slate-600">
              Every facility listed below is pulled directly from our active partner database with approved discount rates.
            </p>
          </div>
          <Link href="/partners" className="mc-btn-secondary shrink-0 min-h-[44px]">
            View All Partners ({activePartners.length})
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        {featuredPartners.length === 0 ? (
          <div className="mt-7 mc-card p-8 text-center">
            <Building2 className="mx-auto h-10 w-10 text-slate-300" />
            <h3 className="mt-3 font-display text-lg font-bold text-slate-900">
              Partner directory is currently being updated
            </h3>
            <p className="mt-1 text-sm text-slate-600">
              Contact our Indore onboarding desk at {integration.supportPhonePrimary} for active partner clinics near you.
            </p>
          </div>
        ) : (
          <div className="mt-7 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {featuredPartners.map((partner, idx) => {
              const discounts = formatPartnerDiscounts(partner);
              return (
                <ScrollReveal key={partner.id} delayMs={Math.min(idx * 55, 220)}>
                  <ReactiveSpotlightCard className="p-5 h-full">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-700">
                          {PARTNER_TYPE_LABELS[partner.partnerType] || partner.partnerType}
                        </span>
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700">
                          <MapPin className="h-3.5 w-3.5" />
                          {partner.city}
                        </span>
                      </div>

                      <h3 className="mt-3 font-display text-lg font-bold text-slate-900 leading-snug">
                        {partner.name}
                      </h3>
                      <p className="mt-1 text-xs text-slate-600 leading-relaxed">{partner.address}</p>

                      <div className="mt-3.5 flex flex-wrap gap-1.5">
                        {discounts.map((d) => (
                          <span
                            key={d.label}
                            className={`rounded-lg border px-2 py-0.5 text-[11px] font-bold tabular-nums ${d.cls}`}
                          >
                            {d.label} {d.pct}%
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="mt-4 pt-3.5 border-t mc-divider flex items-center justify-between gap-2 text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1 truncate">
                        <Clock className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                        {partner.timings}
                      </span>
                      <a
                        href={`tel:${partner.phone.replace(/\s+/g, '')}`}
                        className="inline-flex items-center gap-1 font-semibold text-slate-700 hover:text-brand-700 shrink-0 tabular-nums"
                      >
                        <Phone className="h-3.5 w-3.5 text-brand-600" />
                        {partner.phone}
                      </a>
                    </div>
                  </ReactiveSpotlightCard>
                </ScrollReveal>
              );
            })}
          </div>
        )}
      </section>

      {/* CONCISE FAQ + DISCLAIMER */}
      <section className="mx-auto max-w-4xl px-4 py-12 sm:px-6">
        <div className="text-center">
          <div className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-brand-700">
            <HelpCircle className="h-3.5 w-3.5" />
            Frequently Asked Questions
          </div>
          <h2 className="mt-1 font-display text-2xl sm:text-3xl font-extrabold text-slate-900">
            Clear answers, zero fine print
          </h2>
        </div>

        <div className="mt-7 space-y-3">
          {faqs.map((f) => (
            <details
              key={f.q}
              className="group mc-card p-5 open:border-brand-300 transition"
            >
              <summary className="cursor-pointer list-none flex items-center justify-between gap-4 font-display text-base font-bold text-slate-900">
                <span>{f.q}</span>
                <span className="shrink-0 rounded-lg bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-600 group-open:bg-brand-50 group-open:text-brand-700">
                  +
                </span>
              </summary>
              <p className="mt-3 text-sm leading-relaxed text-slate-600">{f.a}</p>
            </details>
          ))}
        </div>

        <div className="mt-8 rounded-2xl border border-slate-200 bg-white p-5 text-xs leading-relaxed text-slate-600">
          <strong className="text-slate-900">Important Disclaimer / आवश्यक सूचना:</strong> MediConnect provides membership billing discounts exclusively at participating partner healthcare facilities. It is not a health insurance policy, cashless claim service, or medical consultation provider. See{' '}
          <Link href="/terms" className="font-semibold text-brand-700 underline">
            Terms of Service
          </Link>{' '}
          and{' '}
          <Link href="/privacy" className="font-semibold text-brand-700 underline">
            Privacy Policy
          </Link>.
        </div>
      </section>
    </AppShell>
  );
}
