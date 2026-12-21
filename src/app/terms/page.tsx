import Link from 'next/link';
import { FileText, ShieldAlert } from 'lucide-react';
import { AppShell } from '@/components/brand/AppShell';

export default function TermsOfServicePage() {
  return (
    <AppShell>
      <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6 sm:py-14 space-y-8">
        <div className="space-y-3">
          <div className="inline-flex items-center gap-2 rounded-full border border-brand-200 bg-brand-50 px-3 py-1 text-xs font-bold text-brand-800">
            <FileText className="h-3.5 w-3.5" />
            Membership Terms &amp; Conditions
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900">
            MediConnect Terms of Service
          </h1>
          <p className="text-sm text-slate-500">
            MediConnect V2 · Indore Launch Edition · Last updated December 2026
          </p>
        </div>

        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs leading-relaxed text-rose-950 flex items-start gap-2.5">
          <ShieldAlert className="h-5 w-5 shrink-0 text-rose-600 mt-0.5" />
          <div>
            <strong>Non-Insurance &amp; Non-Medical Disclaimer:</strong> MediConnect is strictly a healthcare membership discount card honored on eligible partner bills. It is <strong>NOT</strong> health insurance, cashless hospitalization cover, reimbursement, medical advice, or an appointment-booking guarantee.
            <div className="mt-1 text-rose-900">
              यह केवल पार्टनर बिलिंग छूट सदस्यता है; बीमा, मेडिकल सलाह या अपॉइंटमेंट सेवा नहीं।
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs leading-relaxed text-amber-950">
          <strong>Entity &amp; GST Sign-Off Notice:</strong> Formal business entity registration details, registered office disclosures, and GST tax invoicing terms are pending final Chartered Accountant (CA) and business sign-off prior to commercial scale-up.
        </div>

        <div className="mc-card p-6 sm:p-8 space-y-7 text-sm leading-relaxed text-slate-700">
          <section className="space-y-2">
            <h2 className="font-display text-lg font-bold text-slate-900">1. Plans &amp; Strict Payment Rules</h2>
            <ul className="list-disc pl-5 space-y-2">
              <li>
                <strong>Individual Membership (₹499 / 365 days):</strong> Covers 1 primary adult member. Available via online Razorpay checkout (UPI, Cards, NetBanking) or authorized cash collection.
              </li>
              <li>
                <strong>Family Membership (₹999 / 365 days):</strong> Covers 1 primary adult member plus up to 4 family dependents (5 total). <strong>Strictly cash-assisted only</strong> through authorized MediConnect representatives — online self-checkout is intentionally disabled for Family plans.
              </li>
              <li>
                <strong>Individual-to-Family Cash Upgrade (₹500 difference):</strong> Active Individual members may upgrade to a Family Pass by paying only the ₹500 incremental difference in cash to an authorized representative. Upgrading preserves the member&apos;s original validity expiry date without resetting or double-charging.
              </li>
            </ul>
          </section>

          <section className="space-y-2">
            <h2 className="font-display text-lg font-bold text-slate-900">2. Approved Partner Discount Schedule</h2>
            <p>
              Active MediConnect members receive upfront percentage discounts at participating partner facilities on eligible services:
            </p>
            <ul className="list-disc pl-5 space-y-1.5">
              <li><strong>Pathology Lab Tests:</strong> 30% off eligible pathology tests</li>
              <li><strong>Radiology &amp; Imaging:</strong> 20% off X-Ray, CT, MRI, and Ultrasound</li>
              <li><strong>Cardiac Diagnostics:</strong> 20% off ECG, 2D Echo, and TMT</li>
              <li><strong>Hospital / IPD Admission (listed as LPD):</strong> 10% off eligible hospital admission bills</li>
            </ul>
            <p className="text-xs text-slate-500">
              Discounts apply strictly before final bill settlement when an active QR pass is verified at the partner reception desk. Exclusions (such as external pharmacy drugs, surgical implants, blood bank charges, home-collection fees, or doctor consultation fees unless expressly offered by a partner) are governed by the partner facility&apos;s published policy.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="font-display text-lg font-bold text-slate-900">3. Pass Validity, ID Matching &amp; Fair Use</h2>
            <p>
              Each Digital Membership Pass is valid for 365 days from activation unless suspended or revoked for misuse. Passes are non-transferable and valid only for the registered primary holder and (on Family plans) up to 4 listed family members. Partner reception desks may verify government photo ID alongside your QR scan.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="font-display text-lg font-bold text-slate-900">4. Cancellations, Refunds &amp; Support</h2>
            <p>
              Duplicate transactions or verified operational errors are audited and processed via authorized staff reversals/refunds in our ledger. For cash-assisted Family requests, upgrade inquiries, or billing support at partner desks, reach our Indore operations team:
            </p>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 text-xs space-y-1">
              <div><strong>Support Helplines:</strong> +91 93996 85200 · +91 91715 19675</div>
              <div><strong>Email:</strong> support@themediconnect.in</div>
            </div>
          </section>

          <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
            <Link href="/plans" className="font-bold text-brand-700 hover:underline">
              ← View Membership Plans
            </Link>
            <Link href="/privacy" className="font-bold text-brand-700 hover:underline">
              Read Privacy Policy →
            </Link>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
