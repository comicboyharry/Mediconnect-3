import Link from 'next/link';

export function Logo({ href = '/', dark = false }: { href?: string; dark?: boolean }) {
  return (
    <Link href={href} className="inline-flex items-center gap-2.5 group shrink-0">
      <div
        className="h-9 w-9 rounded-xl flex items-center justify-center shadow-sm ring-1 ring-white/25 transition group-hover:scale-105 group-hover:rotate-3"
        style={{ background: 'var(--mc-primary-grad)' }}
      >
        <svg viewBox="0 0 24 24" className="h-5 w-5 text-white" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 21s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 5.5-7 10-7 10Z" />
          <path d="M9.5 11.5h5M12 9v5" />
        </svg>
      </div>
      <div className="leading-none">
        <div className={`font-display text-lg font-extrabold tracking-tight ${dark ? 'text-white' : 'text-slate-900'}`}>
          Medi<span className="mc-gradient-text">Connect</span>
        </div>
        <div className={`text-[10px] font-semibold uppercase tracking-widest ${dark ? 'text-slate-400' : 'text-slate-400'}`}>
          Healthcare Pass
        </div>
      </div>
    </Link>
  );
}
