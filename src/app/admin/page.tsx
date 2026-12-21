'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  BarChart3,
  Building2,
  CheckCircle2,
  CreditCard,
  Plus,
  QrCode,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  UserPlus,
  Users,
  Wallet,
  AlertCircle,
  FileText,
  X,
} from 'lucide-react';
import { AppShell } from '@/components/brand/AppShell';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { formatINR, rupeesToPaise } from '@/lib/money';
import { formatIstDate, formatIstDateTime } from '@/lib/dates';
import { getRoleLabel, hasPermission } from '@/lib/rbac';
import type {
  AnalyticsSnapshot,
  AuditLog,
  HealthcareService,
  MembershipPlan,
  MembershipSummary,
  Partner,
  PaymentRecord,
  PlanCode,
  SafeUser,
  ServiceCategory,
  SystemSetting,
  UserRole,
  VerificationLog,
} from '@/lib/types';

interface AdminOverviewData {
  user: SafeUser;
  plans: MembershipPlan[];
  members: MembershipSummary[];
  payments: PaymentRecord[];
  partners: Partner[];
  services: HealthcareService[];
  staff: SafeUser[];
  verifications: VerificationLog[];
  auditLogs: AuditLog[];
  settings: SystemSetting[];
  analytics: AnalyticsSnapshot | null;
  ownStats: {
    collectedCashPaise: number;
    recordedPaymentsCount: number;
    verificationsCount: number;
    pendingCashCount: number;
  };
}

type TabKey = 'members' | 'cash' | 'payments' | 'partners' | 'services' | 'verify' | 'staff' | 'audit' | 'settings';

export default function AdminConsolePage() {
  const router = useRouter();
  const [data, setData] = useState<AdminOverviewData | null>(null);
  const [tab, setTab] = useState<TabKey>('members');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');

  // Cash registration state
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regCity, setRegCity] = useState('Indore');
  const [regPlan, setRegPlan] = useState<PlanCode>('family');
  const [regMode, setRegMode] = useState<'cash_confirmed' | 'pending_cash'>('cash_confirmed');
  const [regNotes, setRegNotes] = useState('');
  const [regBusy, setRegBusy] = useState(false);

  // Upgrade modal state
  const [upgradeTarget, setUpgradeTarget] = useState<MembershipSummary | null>(null);
  const [upgradeConfirm, setUpgradeConfirm] = useState(false);
  const [upgradeNotes, setUpgradeNotes] = useState('');
  const [upgradeBusy, setUpgradeBusy] = useState(false);

  // Refund modal state
  const [refundTarget, setRefundTarget] = useState<PaymentRecord | null>(null);
  const [refundKind, setRefundKind] = useState<'refund' | 'reversal'>('refund');
  const [refundReason, setRefundReason] = useState('');

  // Quick QR verify state
  const [qrInput, setQrInput] = useState('');
  const [qrCat, setQrCat] = useState<ServiceCategory>('Pathology');
  const [qrResult, setQrResult] = useState<{ result: string; card: { cardNumber: string; holderName: string; planCode: string; validUntil: string | null; memberCount: number; familyMembers?: Array<{ fullName: string; relation: string }> } | null } | null>(null);

  // Partner create form
  const [ptName, setPtName] = useState('');
  const [ptType, setPtType] = useState<Partner['partnerType']>('pathology_lab');
  const [ptCity, setPtCity] = useState('Indore');
  const [ptAddress, setPtAddress] = useState('');
  const [ptPhone, setPtPhone] = useState('');
  const [ptPath, setPtPath] = useState('30');
  const [ptRad, setPtRad] = useState('');
  const [ptCard, setPtCard] = useState('');
  const [ptIpd, setPtIpd] = useState('');

  // Service create form
  const [svName, setSvName] = useState('');
  const [svCat, setSvCat] = useState<ServiceCategory>('Pathology');
  const [svPrice, setSvPrice] = useState('500');
  const [svDisc, setSvDisc] = useState('30');

  // Staff create form
  const [stName, setStName] = useState('');
  const [stEmail, setStEmail] = useState('');
  const [stRole, setStRole] = useState<Exclude<UserRole, 'member'>>('employee');
  const [stPartnerId, setStPartnerId] = useState('');
  const [stPassword, setStPassword] = useState('');

  // Settings pricing form
  const [indPriceInput, setIndPriceInput] = useState('499');
  const [famPriceInput, setFamPriceInput] = useState('999');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/overview', { cache: 'no-store' });
      if (res.status === 401) {
        router.replace('/auth');
        return;
      }
      if (res.status === 403) {
        router.replace('/member');
        return;
      }
      const d = (await res.json()) as AdminOverviewData;
      setData(d);
      const ind = d.plans.find((p) => p.code === 'individual');
      const fam = d.plans.find((p) => p.code === 'family');
      if (ind) setIndPriceInput(String(ind.pricePaise / 100));
      if (fam) setFamPriceInput(String(fam.pricePaise / 100));
    } catch {
      setError('Failed to load operations console.');
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    load();
  }, [load]);

  function flash(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(''), 4000);
  }

  async function handleCashRegister(e: React.FormEvent) {
    e.preventDefault();
    setRegBusy(true);
    setError('');
    try {
      const res = await fetch('/api/payments/cash/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: regName,
          email: regEmail,
          phone: regPhone,
          city: regCity,
          planCode: regPlan,
          paymentMode: regMode,
          notes: regNotes || undefined,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        setError(d.error || 'Cash registration failed.');
        return;
      }
      setRegName('');
      setRegEmail('');
      setRegPhone('');
      setRegNotes('');
      flash(
        regMode === 'cash_confirmed'
          ? `Registered ${d.membership.cardNumber}! Receipt: ${d.receipt?.receiptNumber}`
          : `Created pending cash registration ${d.membership.cardNumber} awaiting admin confirmation.`
      );
      load();
    } finally {
      setRegBusy(false);
    }
  }

  async function handleUpgradeSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!upgradeTarget) return;
    setUpgradeBusy(true);
    setError('');
    try {
      const res = await fetch('/api/payments/cash/upgrade', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          membershipId: upgradeTarget.id,
          cashConfirmed: upgradeConfirm,
          collectedAmountPaise: upgradeTarget.upgradePayablePaise ?? undefined,
          notes: upgradeNotes || undefined,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        setError(d.error || 'Upgrade failed.');
        return;
      }
      flash(`Upgraded ${d.membership.cardNumber} to Family! Incremental cash receipt: ${d.receipt.receiptNumber} (${formatINR(d.upgrade.incrementalAmountPaise)}).`);
      setUpgradeTarget(null);
      setUpgradeConfirm(false);
      setUpgradeNotes('');
      load();
    } finally {
      setUpgradeBusy(false);
    }
  }

  async function confirmPendingCash(paymentId: string) {
    const res = await fetch('/api/payments/cash/confirm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paymentId }),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || 'Could not confirm cash payment.');
      return;
    }
    flash(`Cash payment confirmed! Receipt: ${d.receipt.receiptNumber}`);
    load();
  }

  async function rejectPendingCash(paymentId: string) {
    const reason = prompt('Enter reason for rejecting pending cash payment:');
    if (!reason || reason.trim().length < 3) return;
    const res = await fetch('/api/payments/cash/reject', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paymentId, reason: reason.trim() }),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || 'Reject failed.');
      return;
    }
    flash('Pending cash payment rejected and audited.');
    load();
  }

  async function handleReverse(e: React.FormEvent) {
    e.preventDefault();
    if (!refundTarget) return;
    const res = await fetch('/api/payments/cash/reverse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paymentId: refundTarget.id, kind: refundKind, reason: refundReason }),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || 'Reversal failed.');
      return;
    }
    setRefundTarget(null);
    setRefundReason('');
    flash(`Immutable ${refundKind} counter-entry created.`);
    load();
  }

  async function handleRenew(ms: MembershipSummary) {
    if (!confirm(`Confirm cash renewal for ${ms.cardNumber} (${ms.planCode})?`)) return;
    const res = await fetch(`/api/admin/members/${ms.id}/renew`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paymentMode: 'cash_confirmed', notes: 'Cash renewal via console' }),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || 'Renewal failed.');
      return;
    }
    flash(`Renewed ${ms.cardNumber}! Receipt: ${d.receipt?.receiptNumber}`);
    load();
  }

  async function handleVerify(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch('/api/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: qrInput.trim(), channel: 'reception_desk', serviceCategory: qrCat }),
    });
    setQrResult(await res.json());
    load();
  }

  async function handleCreatePartner(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch('/api/admin/partners', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: ptName,
        partnerType: ptType,
        city: ptCity,
        address: ptAddress,
        phone: ptPhone,
        pathologyDiscountPct: ptPath ? Number(ptPath) : null,
        radiologyDiscountPct: ptRad ? Number(ptRad) : null,
        cardiacDiscountPct: ptCard ? Number(ptCard) : null,
        ipdDiscountPct: ptIpd ? Number(ptIpd) : null,
        servicesOffered: [],
        isActive: true,
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || 'Partner create failed.');
      return;
    }
    setPtName(''); setPtAddress(''); setPtPhone('');
    flash(`Partner "${d.partner.name}" added.`);
    load();
  }

  async function handleCreateService(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch('/api/admin/services', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: svName,
        category: svCat,
        standardPricePaise: rupeesToPaise(Number(svPrice)),
        discountPct: Number(svDisc),
        isActive: true,
      }),
    });
    if (!res.ok) {
      setError('Failed to add service.');
      return;
    }
    setSvName('');
    flash('Service added to catalog.');
    load();
  }

  async function handleCreateStaff(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch('/api/admin/staff', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: stName,
        email: stEmail,
        role: stRole,
        partnerId: stRole === 'partner' ? stPartnerId || null : null,
        password: stPassword,
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || 'Staff creation failed.');
      return;
    }
    setStName(''); setStEmail(''); setStPassword('');
    flash(`Staff account created: ${d.user.email}`);
    load();
  }

  async function handleSavePrices(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch('/api/admin/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        planIndividualPricePaise: rupeesToPaise(Number(indPriceInput)),
        planFamilyPricePaise: rupeesToPaise(Number(famPriceInput)),
      }),
    });
    if (!res.ok) {
      setError('Could not update plan prices.');
      return;
    }
    flash('Membership plan pricing updated and audited!');
    load();
  }

  const user = data?.user;
  const role = user?.role;
  const q = search.trim().toLowerCase();
  const filteredMembers = (data?.members ?? []).filter((m) =>
    !q ? true : `${m.cardNumber} ${m.memberName} ${m.memberEmail} ${m.memberPhone ?? ''}`.toLowerCase().includes(q)
  );
  const filteredPayments = (data?.payments ?? []).filter((p) =>
    !q ? true : `${p.cardNumber ?? ''} ${p.memberName ?? ''} ${p.receiptNumber ?? ''} ${p.razorpayPaymentId ?? ''}`.toLowerCase().includes(q)
  );

  const selectedPlan = data?.plans.find((p) => p.code === regPlan);

  const tabs: Array<{ key: TabKey; label: string; icon: React.ComponentType<{ className?: string }>; visible: boolean }> = [
    { key: 'members', label: 'Members', icon: Users, visible: true },
    { key: 'cash', label: 'Cash Register', icon: Wallet, visible: hasPermission(role, 'members.create_cash') },
    { key: 'payments', label: 'Payments Ledger', icon: CreditCard, visible: true },
    { key: 'verify', label: 'QR Desk', icon: QrCode, visible: hasPermission(role, 'verify.qr') },
    { key: 'partners', label: 'Partners', icon: Building2, visible: hasPermission(role, 'partners.view_manage') },
    { key: 'services', label: 'Services', icon: FileText, visible: hasPermission(role, 'partners.view_manage') },
    { key: 'staff', label: 'Staff & Roles', icon: ShieldCheck, visible: hasPermission(role, 'staff.view') },
    { key: 'audit', label: 'Audit Logs', icon: RefreshCw, visible: hasPermission(role, 'audit.view') },
    { key: 'settings', label: 'Pricing & Config', icon: Settings, visible: hasPermission(role, 'settings.manage') },
  ];

  return (
    <AppShell>
      <div className="mx-auto max-w-7xl px-4 py-7 sm:px-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-slate-900 px-3 py-0.5 text-[11px] font-bold uppercase tracking-wider text-white">
              <ShieldCheck className="h-3.5 w-3.5 text-brand-400" />
              {user ? getRoleLabel(user.role) : 'Operations Console'}
            </div>
            <h1 className="mt-2 font-display text-2xl sm:text-3xl font-extrabold text-slate-900">
              MediConnect Operations Console
            </h1>
            <p className="text-sm text-slate-500">
              Single source of truth for members, cash upgrades, receipts, partners, and audited permissions.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {hasPermission(role, 'analytics.view_full') && (
              <Link href="/admin/analytics" className="mc-btn-primary">
                <BarChart3 className="h-4 w-4" />
                Business Analytics (BI)
              </Link>
            )}
            <button onClick={load} className="mc-btn-secondary">
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        {data && (
          <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
            {data.analytics ? (
              <>
                <div className="mc-card p-4">
                  <div className="text-[11px] font-bold uppercase text-slate-400">Net Collected (30d)</div>
                  <div className="mt-1 font-display text-2xl font-extrabold text-emerald-700">
                    {formatINR(data.analytics.financial.netCollectedPaise)}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Online {formatINR(data.analytics.financial.onlineCollectedPaise)} · Cash {formatINR(data.analytics.financial.cashCollectedPaise)}
                  </div>
                </div>
                <div className="mc-card p-4">
                  <div className="text-[11px] font-bold uppercase text-slate-400">Active Passes</div>
                  <div className="mt-1 font-display text-2xl font-extrabold text-slate-900">
                    {data.analytics.membership.activeMemberships}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {data.analytics.membership.individualActive} Ind · {data.analytics.membership.familyActive} Fam (+{data.analytics.membership.totalFamilyDependents} dep)
                  </div>
                </div>
                <div className="mc-card p-4">
                  <div className="text-[11px] font-bold uppercase text-slate-400">Upgrade Cash Delta</div>
                  <div className="mt-1 font-display text-2xl font-extrabold text-trust-700">
                    {formatINR(data.analytics.financial.upgradeIncrementalRevenuePaise)}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {data.analytics.membership.upgradesInPeriod} upgrades (zero double-count)
                  </div>
                </div>
                <div className="mc-card p-4">
                  <div className="text-[11px] font-bold uppercase text-slate-400">Pending Cash / Partners</div>
                  <div className="mt-1 font-display text-2xl font-extrabold text-amber-600">
                    {data.analytics.operational.pendingCashApprovalsCount} pending
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {data.analytics.partner.activePartners} active partners · {data.analytics.partner.verificationsInPeriod} scans
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="mc-card p-4">
                  <div className="text-[11px] font-bold uppercase text-slate-400">My Cash Collected</div>
                  <div className="mt-1 font-display text-2xl font-extrabold text-emerald-700">
                    {formatINR(data.ownStats.collectedCashPaise)}
                  </div>
                </div>
                <div className="mc-card p-4">
                  <div className="text-[11px] font-bold uppercase text-slate-400">My Transactions</div>
                  <div className="mt-1 font-display text-2xl font-extrabold text-slate-900">
                    {data.ownStats.recordedPaymentsCount}
                  </div>
                </div>
                <div className="mc-card p-4">
                  <div className="text-[11px] font-bold uppercase text-slate-400">My QR Scans</div>
                  <div className="mt-1 font-display text-2xl font-extrabold text-brand-700">
                    {data.ownStats.verificationsCount}
                  </div>
                </div>
                <div className="mc-card p-4">
                  <div className="text-[11px] font-bold uppercase text-slate-400">Pending Cash Queue</div>
                  <div className="mt-1 font-display text-2xl font-extrabold text-amber-600">
                    {data.ownStats.pendingCashCount}
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {toast && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            {toast}
          </div>
        )}
        {error && (
          <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">
            <AlertCircle className="h-4 w-4 text-rose-600 shrink-0" />
            <span>{error}</span>
            <button onClick={() => setError('')} className="ml-auto text-xs underline">Dismiss</button>
          </div>
        )}

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-3">
          {tabs.filter((t) => t.visible).map((t) => {
            const Icon = t.icon;
            const active = tab === t.key;
            return (
              <button
                key={t.key}
                onClick={() => setTab(t.key)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                  active ? 'bg-slate-900 text-white shadow-sm' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* MEMBERS TAB */}
        {tab === 'members' && (
          <section className="mc-card p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h2 className="font-display text-lg font-bold text-slate-900">Memberships ({filteredMembers.length})</h2>
              <div className="relative w-full sm:w-72">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input className="mc-input pl-9 py-2" placeholder="Search name, phone, card..." value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-400 uppercase tracking-wider">
                    <th className="py-2 pr-3">Card / Member</th>
                    <th className="py-2 pr-3">Plan</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 pr-3">Valid Thru</th>
                    <th className="py-2 pr-3">Net Paid</th>
                    <th className="py-2">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredMembers.map((m) => (
                    <tr key={m.id}>
                      <td className="py-3 pr-3">
                        <div className="font-bold text-slate-900">{m.memberName}</div>
                        <div className="font-mono text-[11px] text-brand-700">{m.cardNumber}</div>
                        <div className="text-[11px] text-slate-500">{m.memberPhone || m.memberEmail}</div>
                      </td>
                      <td className="py-3 pr-3">
                        <StatusBadge status={m.planCode} />
                        {m.planCode === 'family' && (
                          <div className="text-[10px] text-slate-500 mt-1">{m.familyCount}/4 dependents</div>
                        )}
                      </td>
                      <td className="py-3 pr-3"><StatusBadge status={m.effectiveStatus} /></td>
                      <td className="py-3 pr-3 whitespace-nowrap text-slate-600">{formatIstDate(m.endDate)}</td>
                      <td className="py-3 pr-3 font-bold text-slate-900 whitespace-nowrap">{formatINR(m.totalCollectedPaise)}</td>
                      <td className="py-3 whitespace-nowrap space-x-1.5">
                        {m.eligibleForCashUpgrade && hasPermission(role, 'payments.cash_upgrade') && (
                          <button
                            onClick={() => { setUpgradeTarget(m); setUpgradeConfirm(false); }}
                            className="inline-flex items-center gap-1 rounded-lg bg-trust-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-trust-700"
                          >
                            <Sparkles className="h-3 w-3" />
                            Upgrade ({formatINR(m.upgradePayablePaise ?? 50000)})
                          </button>
                        )}
                        {m.effectiveStatus === 'expired' && hasPermission(role, 'members.renew') && (
                          <button
                            onClick={() => handleRenew(m)}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-800"
                          >
                            Renew Cash
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* CASH REGISTER TAB */}
        {tab === 'cash' && (
          <section className="mc-card p-6 max-w-3xl space-y-5">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900 flex items-center gap-2">
                <UserPlus className="h-5 w-5 text-brand-600" />
                Direct Cash Membership Registration
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Generates an auditable immutable payment ledger entry, cash receipt, and audit log. Pending cash stays inactive until confirmed by an authorized Admin.
              </p>
            </div>
            <form onSubmit={handleCashRegister} className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mc-label">Customer Full Name</label>
                <input className="mc-input" value={regName} onChange={(e) => setRegName(e.target.value)} required />
              </div>
              <div>
                <label className="mc-label">Email Address</label>
                <input type="email" className="mc-input" value={regEmail} onChange={(e) => setRegEmail(e.target.value)} required />
              </div>
              <div>
                <label className="mc-label">Mobile Number (10 digits)</label>
                <input className="mc-input" placeholder="9826012345" value={regPhone} onChange={(e) => setRegPhone(e.target.value)} required />
              </div>
              <div>
                <label className="mc-label">City</label>
                <input className="mc-input" value={regCity} onChange={(e) => setRegCity(e.target.value)} required />
              </div>
              <div>
                <label className="mc-label">Membership Plan</label>
                <select className="mc-input" value={regPlan} onChange={(e) => setRegPlan(e.target.value as PlanCode)}>
                  <option value="individual">Individual (1 member) — {formatINR(data?.plans.find((p) => p.code === 'individual')?.pricePaise ?? 49900)}</option>
                  <option value="family">Family (up to 5 members) — {formatINR(data?.plans.find((p) => p.code === 'family')?.pricePaise ?? 99900)}</option>
                </select>
              </div>
              <div>
                <label className="mc-label">Payment Mode</label>
                <select className="mc-input" value={regMode} onChange={(e) => setRegMode(e.target.value as typeof regMode)}>
                  <option value="cash_confirmed">Cash Received &amp; Confirmed (Activate Now)</option>
                  <option value="pending_cash">Pending Cash (Await Admin Approval)</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="mc-label">Notes / Desk Reference</label>
                <input className="mc-input" placeholder="Optional cash collection note" value={regNotes} onChange={(e) => setRegNotes(e.target.value)} />
              </div>
              <div className="sm:col-span-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
                <div>
                  <div className="text-[11px] font-bold uppercase text-emerald-700">Amount Payable (Server Configured)</div>
                  <div className="font-display text-2xl font-extrabold text-emerald-900">
                    {formatINR(selectedPlan?.pricePaise ?? (regPlan === 'family' ? 99900 : 49900))}
                  </div>
                </div>
                <button type="submit" disabled={regBusy} className="mc-btn-primary py-3 px-6">
                  <Wallet className="h-4 w-4" />
                  {regBusy ? 'Recording...' : regMode === 'cash_confirmed' ? 'Confirm Cash & Issue Pass' : 'Save Pending Cash Entry'}
                </button>
              </div>
            </form>
          </section>
        )}

        {/* PAYMENTS LEDGER TAB */}
        {tab === 'payments' && (
          <section className="mc-card p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h2 className="font-display text-lg font-bold text-slate-900">Immutable Payments Ledger ({filteredPayments.length})</h2>
              <div className="flex gap-2">
                <input className="mc-input py-2 w-60" placeholder="Search receipt, card, member..." value={search} onChange={(e) => setSearch(e.target.value)} />
                {hasPermission(role, 'analytics.export') && (
                  <a href="/api/admin/export?type=payments" className="mc-btn-secondary py-2 px-3 text-xs whitespace-nowrap">
                    Export CSV
                  </a>
                )}
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-400 uppercase tracking-wider">
                    <th className="py-2 pr-3">Date (IST)</th>
                    <th className="py-2 pr-3">Member / Card</th>
                    <th className="py-2 pr-3">Kind</th>
                    <th className="py-2 pr-3">Method</th>
                    <th className="py-2 pr-3">Amount</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2">Actions / Ref</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredPayments.map((p) => (
                    <tr key={p.id}>
                      <td className="py-2.5 pr-3 whitespace-nowrap text-slate-500">{formatIstDateTime(p.capturedAt || p.createdAt)}</td>
                      <td className="py-2.5 pr-3">
                        <div className="font-bold text-slate-900">{p.memberName || '—'}</div>
                        <div className="font-mono text-[10px] text-slate-500">{p.cardNumber}</div>
                      </td>
                      <td className="py-2.5 pr-3"><StatusBadge status={p.kind} /></td>
                      <td className="py-2.5 pr-3"><StatusBadge status={p.method} /></td>
                      <td className={`py-2.5 pr-3 font-bold whitespace-nowrap ${p.amountPaise < 0 ? 'text-rose-600' : 'text-slate-900'}`}>
                        {formatINR(p.amountPaise, { showSign: p.amountPaise < 0 })}
                      </td>
                      <td className="py-2.5 pr-3">
                        <StatusBadge status={p.status} />
                        {p.isSimulated && <span className="ml-1 text-[10px] font-bold text-amber-700">(SIM)</span>}
                      </td>
                      <td className="py-2.5 whitespace-nowrap space-x-1.5">
                        {p.status === 'pending' && p.method === 'cash' && hasPermission(role, 'payments.cash_confirm') && (
                          <>
                            <button onClick={() => confirmPendingCash(p.id)} className="rounded-lg bg-emerald-700 px-2 py-1 text-[11px] font-bold text-white hover:bg-emerald-800">Confirm</button>
                            <button onClick={() => rejectPendingCash(p.id)} className="rounded-lg bg-rose-700 px-2 py-1 text-[11px] font-bold text-white hover:bg-rose-800">Reject</button>
                          </>
                        )}
                        {p.status === 'captured' && p.amountPaise > 0 && hasPermission(role, 'payments.reverse_refund') && (
                          <button
                            onClick={() => setRefundTarget(p)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-bold text-slate-600 hover:bg-rose-50 hover:text-rose-700"
                          >
                            <RotateCcw className="h-3 w-3" /> Reverse
                          </button>
                        )}
                        <span className="font-mono text-[10px] text-slate-400">{p.receiptNumber || p.razorpayPaymentId || ''}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* QR VERIFICATION TAB */}
        {tab === 'verify' && (
          <section className="mc-card p-6 max-w-3xl space-y-4">
            <h2 className="font-display text-lg font-bold text-slate-900">Reception / Staff QR Verification Desk</h2>
            <form onSubmit={handleVerify} className="grid gap-3 sm:grid-cols-12">
              <input className="mc-input sm:col-span-6 font-mono" placeholder="Scan QR token or enter MC-26-XXXX-XXXX" value={qrInput} onChange={(e) => setQrInput(e.target.value)} required />
              <select className="mc-input sm:col-span-3" value={qrCat} onChange={(e) => setQrCat(e.target.value as ServiceCategory)}>
                <option value="Pathology">Pathology</option>
                <option value="Radiology">Radiology</option>
                <option value="Cardiac">Cardiac</option>
                <option value="IPD_Admission">IPD / Admission</option>
              </select>
              <button type="submit" className="mc-btn-primary sm:col-span-3">Verify</button>
            </form>
            {qrResult && (
              <div className={`rounded-2xl border p-4 ${qrResult.result === 'valid' ? 'border-emerald-300 bg-emerald-50' : 'border-rose-300 bg-rose-50'}`}>
                <div className="flex items-center gap-2 font-bold text-slate-900">
                  <StatusBadge status={qrResult.result} />
                  {qrResult.card ? `${qrResult.card.holderName} · ${qrResult.card.cardNumber}` : 'No valid active card matched'}
                </div>
                {qrResult.card && (
                  <p className="mt-1 text-xs text-slate-700">
                    Plan: <strong className="capitalize">{qrResult.card.planCode}</strong> ({qrResult.card.memberCount} covered) · Valid thru {formatIstDate(qrResult.card.validUntil)}
                  </p>
                )}
              </div>
            )}
          </section>
        )}

        {/* PARTNERS TAB */}
        {tab === 'partners' && (
          <div className="grid gap-6 lg:grid-cols-12">
            <section className="mc-card p-5 lg:col-span-8 space-y-3">
              <h2 className="font-display text-lg font-bold text-slate-900">Healthcare Partners ({data?.partners.length ?? 0})</h2>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-400 uppercase tracking-wider">
                      <th className="py-2 pr-3">Facility</th>
                      <th className="py-2 pr-3">City / Type</th>
                      <th className="py-2 pr-3">Discounts (P/R/C/I)</th>
                      <th className="py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data?.partners.map((pt) => (
                      <tr key={pt.id}>
                        <td className="py-2.5 pr-3">
                          <div className="font-bold text-slate-900">{pt.name}</div>
                          <div className="text-[11px] text-slate-500">{pt.phone}</div>
                        </td>
                        <td className="py-2.5 pr-3 capitalize">{pt.city} · {pt.partnerType.replace(/_/g, ' ')}</td>
                        <td className="py-2.5 pr-3 font-mono text-[11px]">
                          {pt.pathologyDiscountPct ?? '—'}% / {pt.radiologyDiscountPct ?? '—'}% / {pt.cardiacDiscountPct ?? '—'}% / {pt.ipdDiscountPct ?? '—'}%
                        </td>
                        <td className="py-2.5"><StatusBadge status={pt.isActive ? 'active' : 'suspended'} label={pt.isActive ? 'Active' : 'Inactive'} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
            {hasPermission(role, 'partners.create_edit') && (
              <form onSubmit={handleCreatePartner} className="mc-card p-5 lg:col-span-4 space-y-3">
                <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-1.5"><Plus className="h-4 w-4 text-brand-600" /> Add Partner</h3>
                <input className="mc-input" placeholder="Facility name" value={ptName} onChange={(e) => setPtName(e.target.value)} required />
                <select className="mc-input" value={ptType} onChange={(e) => setPtType(e.target.value as Partner['partnerType'])}>
                  <option value="pathology_lab">Pathology Lab</option>
                  <option value="radiology_centre">Radiology Centre</option>
                  <option value="cardiac_centre">Cardiac Centre</option>
                  <option value="hospital">Hospital</option>
                  <option value="clinic">Clinic</option>
                  <option value="multi_specialty">Multi-specialty</option>
                </select>
                <input className="mc-input" placeholder="City" value={ptCity} onChange={(e) => setPtCity(e.target.value)} required />
                <input className="mc-input" placeholder="Full address" value={ptAddress} onChange={(e) => setPtAddress(e.target.value)} required />
                <input className="mc-input" placeholder="Phone" value={ptPhone} onChange={(e) => setPtPhone(e.target.value)} required />
                <div className="grid grid-cols-2 gap-2">
                  <input className="mc-input" placeholder="Pathology %" value={ptPath} onChange={(e) => setPtPath(e.target.value)} />
                  <input className="mc-input" placeholder="Radiology %" value={ptRad} onChange={(e) => setPtRad(e.target.value)} />
                  <input className="mc-input" placeholder="Cardiac %" value={ptCard} onChange={(e) => setPtCard(e.target.value)} />
                  <input className="mc-input" placeholder="IPD %" value={ptIpd} onChange={(e) => setPtIpd(e.target.value)} />
                </div>
                <button type="submit" className="mc-btn-primary w-full">Save Partner</button>
              </form>
            )}
          </div>
        )}

        {/* SERVICES TAB */}
        {tab === 'services' && (
          <div className="grid gap-6 lg:grid-cols-12">
            <section className="mc-card p-5 lg:col-span-8 space-y-3">
              <h2 className="font-display text-lg font-bold text-slate-900">Healthcare Services &amp; Discounts ({data?.services.length ?? 0})</h2>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-400 uppercase tracking-wider">
                      <th className="py-2 pr-3">Service</th>
                      <th className="py-2 pr-3">Category</th>
                      <th className="py-2 pr-3">Standard Rate</th>
                      <th className="py-2">Member Discount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data?.services.map((s) => (
                      <tr key={s.id}>
                        <td className="py-2.5 pr-3 font-bold text-slate-900">{s.name}</td>
                        <td className="py-2.5 pr-3">{s.category.replace('_', ' ')}</td>
                        <td className="py-2.5 pr-3">{formatINR(s.standardPricePaise)}</td>
                        <td className="py-2.5 font-bold text-emerald-700">{s.discountPct}% OFF</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
            {hasPermission(role, 'services.create_edit') && (
              <form onSubmit={handleCreateService} className="mc-card p-5 lg:col-span-4 space-y-3">
                <h3 className="font-display text-base font-bold text-slate-900">Add Service</h3>
                <input className="mc-input" placeholder="Test / service name" value={svName} onChange={(e) => setSvName(e.target.value)} required />
                <select className="mc-input" value={svCat} onChange={(e) => setSvCat(e.target.value as ServiceCategory)}>
                  <option value="Pathology">Pathology</option>
                  <option value="Radiology">Radiology</option>
                  <option value="Cardiac">Cardiac</option>
                  <option value="IPD_Admission">IPD / Admission</option>
                </select>
                <input type="number" className="mc-input" placeholder="Standard price (INR)" value={svPrice} onChange={(e) => setSvPrice(e.target.value)} required />
                <input type="number" className="mc-input" placeholder="Discount %" value={svDisc} onChange={(e) => setSvDisc(e.target.value)} required />
                <button type="submit" className="mc-btn-primary w-full">Save Service</button>
              </form>
            )}
          </div>
        )}

        {/* STAFF TAB */}
        {tab === 'staff' && (
          <div className="grid gap-6 lg:grid-cols-12">
            <section className="mc-card p-5 lg:col-span-8 space-y-3">
              <h2 className="font-display text-lg font-bold text-slate-900">Staff &amp; Role Accounts ({data?.staff.length ?? 0})</h2>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-400 uppercase tracking-wider">
                      <th className="py-2 pr-3">Name</th>
                      <th className="py-2 pr-3">Email</th>
                      <th className="py-2 pr-3">Role</th>
                      <th className="py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data?.staff.map((st) => (
                      <tr key={st.id}>
                        <td className="py-2.5 pr-3 font-bold text-slate-900">{st.fullName}</td>
                        <td className="py-2.5 pr-3 font-mono text-[11px]">{st.email}</td>
                        <td className="py-2.5 pr-3">{getRoleLabel(st.role)}</td>
                        <td className="py-2.5"><StatusBadge status={st.isActive ? 'active' : 'suspended'} label={st.isActive ? 'Active' : 'Disabled'} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
            {hasPermission(role, 'staff.manage') && (
              <form onSubmit={handleCreateStaff} className="mc-card p-5 lg:col-span-4 space-y-3">
                <h3 className="font-display text-base font-bold text-slate-900">Create Staff Account</h3>
                <input className="mc-input" placeholder="Full name" value={stName} onChange={(e) => setStName(e.target.value)} required />
                <input type="email" className="mc-input" placeholder="Email" value={stEmail} onChange={(e) => setStEmail(e.target.value)} required />
                <select className="mc-input" value={stRole} onChange={(e) => setStRole(e.target.value as typeof stRole)}>
                  <option value="employee">Employee</option>
                  <option value="receptionist">Receptionist</option>
                  <option value="admin">Admin</option>
                  <option value="partner">Partner Rep</option>
                  <option value="super_admin">Super Admin</option>
                </select>
                {stRole === 'partner' && (
                  <select className="mc-input" value={stPartnerId} onChange={(e) => setStPartnerId(e.target.value)} required>
                    <option value="">Select bound partner...</option>
                    {data?.partners.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                )}
                <input type="password" className="mc-input" placeholder="Password (min 8 chars)" value={stPassword} onChange={(e) => setStPassword(e.target.value)} required />
                <button type="submit" className="mc-btn-primary w-full">Create Staff User</button>
              </form>
            )}
          </div>
        )}

        {/* AUDIT TAB */}
        {tab === 'audit' && (
          <section className="mc-card p-5 space-y-3">
            <h2 className="font-display text-lg font-bold text-slate-900">Immutable Audit Log</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-400 uppercase tracking-wider">
                    <th className="py-2 pr-3">Time (IST)</th>
                    <th className="py-2 pr-3">Actor</th>
                    <th className="py-2 pr-3">Action</th>
                    <th className="py-2">Summary</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data?.auditLogs.map((a) => (
                    <tr key={a.id}>
                      <td className="py-2.5 pr-3 whitespace-nowrap text-slate-500">{formatIstDateTime(a.createdAt)}</td>
                      <td className="py-2.5 pr-3 whitespace-nowrap">{a.actorEmail || 'system'}</td>
                      <td className="py-2.5 pr-3 font-mono text-[10px] font-bold text-slate-700">{a.action}</td>
                      <td className="py-2.5 text-slate-600">{a.summary}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* SETTINGS TAB */}
        {tab === 'settings' && (
          <section className="mc-card p-6 max-w-2xl space-y-5">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">Configurable Membership Pricing</h2>
              <p className="text-xs text-slate-500">
                Online checkout and cash upgrade deltas dynamically read these prices from the database. Family online checkout remains hard-blocked at the DB and API layers.
              </p>
            </div>
            <form onSubmit={handleSavePrices} className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mc-label">Individual Plan (INR / year)</label>
                <input type="number" min={10} className="mc-input" value={indPriceInput} onChange={(e) => setIndPriceInput(e.target.value)} required />
              </div>
              <div>
                <label className="mc-label">Family Plan (INR / year)</label>
                <input type="number" min={10} className="mc-input" value={famPriceInput} onChange={(e) => setFamPriceInput(e.target.value)} required />
              </div>
              <div className="sm:col-span-2 flex items-center justify-between rounded-xl bg-slate-50 p-3.5 text-xs">
                <span>Calculated Cash Upgrade Delta (Family − Individual):</span>
                <strong className="text-sm text-brand-700">₹{Math.max(0, Number(famPriceInput) - Number(indPriceInput))}</strong>
              </div>
              <div className="sm:col-span-2">
                <button type="submit" className="mc-btn-primary">Save Configured Prices</button>
              </div>
            </form>
          </section>
        )}
      </div>

      {/* UPGRADE TO FAMILY CASH MODAL */}
      {upgradeTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
          <form onSubmit={handleUpgradeSubmit} className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-trust-700">Cash Upgrade Workflow</span>
                <h3 className="font-display text-xl font-bold text-slate-900">Individual → Family</h3>
              </div>
              <button type="button" onClick={() => setUpgradeTarget(null)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 text-xs space-y-1.5">
              <div><strong>Member:</strong> {upgradeTarget.memberName} ({upgradeTarget.cardNumber})</div>
              <div><strong>Already Paid (Preserved):</strong> {formatINR(upgradeTarget.totalCollectedPaise)}</div>
              <div><strong>Validity Preserved Thru:</strong> {formatIstDate(upgradeTarget.endDate)}</div>
              <div className="pt-2 border-t border-slate-200 flex justify-between items-center text-sm">
                <span className="font-semibold">Cash Difference Payable Now:</span>
                <strong className="font-display text-xl text-trust-700">{formatINR(upgradeTarget.upgradePayablePaise ?? 50000)}</strong>
              </div>
            </div>
            <input className="mc-input" placeholder="Cash collection note / desk ref" value={upgradeNotes} onChange={(e) => setUpgradeNotes(e.target.value)} />
            <label className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900 cursor-pointer">
              <input type="checkbox" className="mt-0.5" checked={upgradeConfirm} onChange={(e) => setUpgradeConfirm(e.target.checked)} />
              <span>
                I confirm that I have physically received <strong>{formatINR(upgradeTarget.upgradePayablePaise ?? 50000)}</strong> in cash from the member. Original online payment will NOT be overwritten.
              </span>
            </label>
            <div className="flex gap-2">
              <button type="button" onClick={() => setUpgradeTarget(null)} className="mc-btn-secondary flex-1">Cancel</button>
              <button type="submit" disabled={!upgradeConfirm || upgradeBusy} className="mc-btn-primary flex-[1.5]">
                {upgradeBusy ? 'Upgrading...' : 'Confirm Cash & Upgrade'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* REVERSAL / REFUND MODAL */}
      {refundTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
          <form onSubmit={handleReverse} className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between">
              <h3 className="font-display text-lg font-bold text-slate-900">Create Immutable Counter-Entry</h3>
              <button type="button" onClick={() => setRefundTarget(null)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"><X className="h-5 w-5" /></button>
            </div>
            <p className="text-xs text-slate-600">
              Original payment <strong>{formatINR(refundTarget.amountPaise)}</strong> ({refundTarget.receiptNumber || refundTarget.razorpayPaymentId || refundTarget.id}) will remain untouched. A negative entry will be appended to the ledger.
            </p>
            <select className="mc-input" value={refundKind} onChange={(e) => setRefundKind(e.target.value as 'refund' | 'reversal')}>
              <option value="refund">Refund (Cash/Online Returned)</option>
              <option value="reversal">Reversal (Entry Mistake Correction)</option>
            </select>
            <input className="mc-input" placeholder="Detailed audit reason (min 5 chars)" value={refundReason} onChange={(e) => setRefundReason(e.target.value)} required minLength={5} />
            <div className="flex gap-2">
              <button type="button" onClick={() => setRefundTarget(null)} className="mc-btn-secondary flex-1">Cancel</button>
              <button type="submit" className="rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-bold text-white flex-1 hover:bg-rose-700">Post Counter-Entry</button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}
