export function StatusBadge({ status, label }: { status: string; label?: string }) {
  const styles: Record<string, string> = {
    active: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    valid: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    captured: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    pending: 'bg-amber-50 text-amber-700 border-amber-200',
    pending_payment: 'bg-amber-50 text-amber-700 border-amber-200',
    authorized: 'bg-sky-50 text-sky-700 border-sky-200',
    expired: 'bg-rose-50 text-rose-700 border-rose-200',
    failed: 'bg-rose-50 text-rose-700 border-rose-200',
    rejected: 'bg-rose-50 text-rose-700 border-rose-200',
    revoked: 'bg-rose-50 text-rose-700 border-rose-200',
    invalid_signature: 'bg-rose-50 text-rose-700 border-rose-200',
    not_found: 'bg-slate-100 text-slate-600 border-slate-200',
    suspended: 'bg-orange-50 text-orange-700 border-orange-200',
    refunded: 'bg-violet-50 text-violet-700 border-violet-200',
    reversed: 'bg-violet-50 text-violet-700 border-violet-200',
    individual: 'bg-brand-50 text-brand-700 border-brand-200',
    family: 'bg-trust-50 text-trust-700 border-trust-200',
    razorpay: 'bg-sky-50 text-sky-700 border-sky-200',
    cash: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    upgrade: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    renewal: 'bg-cyan-50 text-cyan-700 border-cyan-200',
    refund: 'bg-rose-50 text-rose-700 border-rose-200',
    reversal: 'bg-purple-50 text-purple-700 border-purple-200',
    new_membership: 'bg-slate-100 text-slate-700 border-slate-200',
  };

  const cls = styles[status] || 'bg-slate-100 text-slate-700 border-slate-200';
  const text = label || status.replace(/_/g, ' ');

  return (
    <span className={`mc-comic-badge inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider whitespace-nowrap ${cls}`}>
      {text}
    </span>
  );
}
