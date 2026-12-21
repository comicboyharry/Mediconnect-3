import Link from 'next/link';
import { Lock, ShieldCheck } from 'lucide-react';
import { AppShell } from '@/components/brand/AppShell';

export default function PrivacyPolicyPage() {
  return (
    <AppShell>
      <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6 sm:py-14 space-y-8">
        <div className="space-y-3">
          <div className="inline-flex items-center gap-2 rounded-full border border-brand-200 bg-brand-50 px-3 py-1 text-xs font-bold text-brand-800">
            <Lock className="h-3.5 w-3.5" />
            Privacy &amp; Data Protection
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900">
            MediConnect Privacy Policy
          </h1>
          <p className="text-sm text-slate-500">
            MediConnect V2 · Indore Launch Edition · Last updated December 2026
          </p>
        </div>

        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs leading-relaxed text-amber-950">
          <strong>Entity &amp; GST Disclosure Notice:</strong> MediConnect V2 operates as a healthcare membership and partner-benefits platform. Final legal entity registration details, CIN/LLPIN, and GST/tax invoice classification are pending final business and Chartered Accountant (CA) sign-off prior to full commercial scale-up.
        </div>

        <div className="mc-card p-6 sm:p-8 space-y-7 text-sm leading-relaxed text-slate-700">
          <section className="space-y-2">
            <h2 className="font-display text-lg font-bold text-slate-900">1. Platform Scope (Non-Insurance Membership)</h2>
            <p>
              MediConnect is strictly a healthcare membership discount platform connecting members with participating diagnostic laboratories, imaging centres, cardiac clinics, and hospitals. We do not provide health insurance, medical advice, clinical diagnosis, or doctor appointment booking services.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="font-display text-lg font-bold text-slate-900">2. Information We Collect</h2>
            <ul className="list-disc pl-5 space-y-1.5">
              <li>
                <strong>Account &amp; Profile Details:</strong> Full name, email address, Indian mobile number, city (e.g., Indore), and optional demographic fields (age, gender, blood group, address) used for facility identity matching.
              </li>
              <li>
                <strong>Family Roster Details (Family Plan):</strong> Name, relation, and optional age/gender/phone of up to 4 covered dependents added by the primary holder or authorized representative.
              </li>
              <li>
                <strong>Membership &amp; Ledger Records:</strong> Card number, cryptographically signed QR verification token, plan tier (Individual or Family), validity dates, online Razorpay order/payment IDs, and cash receipt numbers (<span className="font-mono text-xs">CASH-XXXX</span>).
              </li>
              <li>
                <strong>QR Verification Logs:</strong> Timestamp, verification outcome (valid, expired, etc.), channel, and partner facility identifier whenever a pass is scanned or verified at a reception desk.
              </li>
            </ul>
          </section>

          <section className="space-y-2">
            <h2 className="font-display text-lg font-bold text-slate-900">3. QR Verification &amp; Public Privacy Masking</h2>
            <p>
              When a card number or QR token is verified through the public verification desk (<span className="font-mono text-xs">/verify</span>) without staff authentication, MediConnect automatically masks the primary holder&apos;s full name and withholds dependent names. Full holder and family member names are disclosed only to authenticated, role-authorized partner facilities, clinic receptionists, and MediConnect operations staff for in-person identity verification before billing.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="font-display text-lg font-bold text-slate-900">4. Payments &amp; Financial Security</h2>
            <p>
              Online payments are strictly restricted to the <strong>Individual Plan (₹499/year)</strong> and are processed via Razorpay. MediConnect never stores raw credit/debit card numbers, CVV, or UPI PINs on our servers. Family Plans (₹999/year) and Individual-to-Family upgrades (₹500 cash difference) are handled strictly through cash-assisted verification by authorized MediConnect representatives with immutable audit logging.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="font-display text-lg font-bold text-slate-900">5. Data Retention, Access &amp; Grievances</h2>
            <p>
              We retain membership, payment, and verification audit logs for regulatory, accounting, and anti-fraud compliance. Members may update profile or dependent details directly from their Member Portal or request corrections by contacting support:
            </p>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 text-xs space-y-1">
              <div><strong>Support Helplines:</strong> +91 93996 85200 · +91 91715 19675</div>
              <div><strong>Email:</strong> support@themediconnect.in</div>
              <div><strong>Primary Launch Region:</strong> Indore, Madhya Pradesh, India</div>
            </div>
          </section>

          <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
            <span className="inline-flex items-center gap-1.5 text-slate-500">
              <ShieldCheck className="h-4 w-4 text-brand-600" />
              Role-scoped access &amp; HMAC-signed verification tokens
            </span>
            <Link href="/terms" className="font-bold text-brand-700 hover:underline">
              Read Terms of Service →
            </Link>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
