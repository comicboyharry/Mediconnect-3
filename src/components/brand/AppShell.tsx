'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { LogOut, Menu, QrCode, ShieldCheck, UserCircle2, X, Building2, CreditCard, Home, AlertTriangle } from 'lucide-react';
import { Logo } from './Logo';
import { TasteStudioButton } from '@/components/theme/TasteStudio';
import type { SafeUser } from '@/lib/types';
import { getHomeRouteForRole, getRoleLabel } from '@/lib/rbac';

interface IntegrationBannerInfo {
  dataBackend: string;
  razorpayConfigured: boolean;
  paymentSimulatorActive: boolean;
}

export function AppShell({
  children,
  hideFooter = false,
}: {
  children: React.ReactNode;
  hideFooter?: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<SafeUser | null>(null);
  const [integration, setIntegration] = useState<IntegrationBannerInfo | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/auth/me', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        if (!active) return;
        setUser(d.user ?? null);
        setIntegration(d.integration ?? null);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [pathname]);

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    setUser(null);
    setMenuOpen(false);
    router.push('/');
    router.refresh();
  }

  const navLinks = [
    { href: '/', label: 'Home' },
    { href: '/plans', label: 'Plans' },
    { href: '/partners', label: 'Partners' },
    { href: '/verify', label: 'Verify Card' },
  ];

  const isStaff = user && ['super_admin', 'admin', 'employee', 'receptionist'].includes(user.role);
  const isPartner = user?.role === 'partner';

  return (
    <div className="min-h-screen flex flex-col">
      {integration && (integration.dataBackend === 'local' || integration.paymentSimulatorActive) && (
        <div className="no-print bg-amber-50 border-b border-amber-200 px-4 py-1.5 text-center text-[11px] font-semibold text-amber-900">
          <span className="inline-flex items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0" />
            DEV SANDBOX MODE — Local SQLite ledger
            {integration.paymentSimulatorActive ? ' & simulated Razorpay gateway (no real charges)' : ''}. Awaiting Supabase / Razorpay production credentials.
          </span>
        </div>
      )}

      <header className="no-print mc-header sticky top-0 z-40">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Logo />

          <nav className="hidden md:flex items-center gap-1">
            {navLinks.map((l) => {
              const active = pathname === l.href;
              return (
                <Link
                  key={l.href}
                  href={l.href}
                  className={`rounded-lg px-3.5 py-2 text-sm font-semibold transition ${
                    active ? 'mc-pill-active shadow-sm' : 'text-slate-600 hover:bg-slate-500/10 hover:text-slate-900'
                  }`}
                >
                  {l.label}
                </Link>
              );
            })}
            {isStaff && (
              <Link
                href="/admin"
                className={`rounded-lg px-3.5 py-2 text-sm font-semibold transition inline-flex items-center gap-1.5 ${
                  pathname.startsWith('/admin') ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <ShieldCheck className="h-4 w-4" />
                Console
              </Link>
            )}
            {isPartner && (
              <Link
                href="/partner"
                className={`rounded-lg px-3.5 py-2 text-sm font-semibold transition inline-flex items-center gap-1.5 ${
                  pathname.startsWith('/partner') ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Building2 className="h-4 w-4" />
                Partner Desk
              </Link>
            )}
            {user && !isStaff && !isPartner && (
              <Link
                href="/member"
                className={`rounded-lg px-3.5 py-2 text-sm font-semibold transition inline-flex items-center gap-1.5 ${
                  pathname.startsWith('/member') ? 'mc-pill-active shadow-sm' : 'text-slate-700 hover:bg-slate-500/10'
                }`}
              >
                <CreditCard className="h-4 w-4" />
                My Pass
              </Link>
            )}
          </nav>

          <div className="hidden md:flex items-center gap-2">
            <TasteStudioButton />
            {user ? (
              <>
                <Link
                  href={getHomeRouteForRole(user.role)}
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-left hover:bg-slate-100"
                >
                  <UserCircle2 className="h-4 w-4 text-brand-600" />
                  <div className="leading-tight">
                    <div className="text-xs font-bold text-slate-900 max-w-[140px] truncate">{user.fullName}</div>
                    <div className="text-[10px] font-semibold text-slate-500">{getRoleLabel(user.role)}</div>
                  </div>
                </Link>
                <button
                  onClick={handleLogout}
                  className="rounded-xl border border-slate-200 p-2 text-slate-500 hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200 transition"
                  title="Sign out"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </>
            ) : (
              <>
                <Link href="/auth" className="mc-btn-secondary py-2 px-4">
                  Sign In
                </Link>
                <Link href="/plans" className="mc-btn-primary py-2 px-4">
                  Get Pass · ₹499
                </Link>
              </>
            )}
          </div>

          <div className="md:hidden flex items-center gap-2">
            <TasteStudioButton compact />
            <button
              className="mc-taste-trigger inline-flex items-center justify-center min-h-[44px] min-w-[44px] p-2"
              onClick={() => setMenuOpen((o) => !o)}
              aria-label="Toggle menu"
            >
              {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {menuOpen && (
          <div className="md:hidden border-t mc-divider bg-white px-4 py-3 space-y-1.5">
            {navLinks.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                onClick={() => setMenuOpen(false)}
                className="block rounded-xl px-3 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                {l.label}
              </Link>
            ))}
            {user ? (
              <>
                <Link
                  href={getHomeRouteForRole(user.role)}
                  onClick={() => setMenuOpen(false)}
                  className="block rounded-xl bg-brand-50 px-3 py-2.5 text-sm font-bold text-brand-700"
                >
                  Open {getRoleLabel(user.role)} Dashboard
                </Link>
                <button
                  onClick={handleLogout}
                  className="w-full text-left rounded-xl px-3 py-2.5 text-sm font-semibold text-rose-600 hover:bg-rose-50"
                >
                  Sign Out ({user.email})
                </button>
              </>
            ) : (
              <div className="pt-2 flex gap-2">
                <Link href="/auth" onClick={() => setMenuOpen(false)} className="mc-btn-secondary flex-1">
                  Sign In
                </Link>
                <Link href="/plans" onClick={() => setMenuOpen(false)} className="mc-btn-primary flex-1">
                  Get Pass
                </Link>
              </div>
            )}
          </div>
        )}
      </header>

      <main className="flex-1 pb-20 md:pb-0">{children}</main>

      {!hideFooter && (
        <footer className="no-print mc-footer mt-16">
          <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
            <div className="grid gap-10 md:grid-cols-4">
              <div className="md:col-span-2">
                <Logo />
                <p className="mt-4 max-w-md text-sm leading-relaxed text-slate-600">
                  MediConnect is an Indian healthcare membership and partner-benefits platform connecting members to verified hospitals, pathology labs, radiology centres, and cardiac diagnostic facilities at approved annual discount rates.
                </p>
                <p className="mt-3 text-xs text-slate-500">
                  Membership benefits apply strictly on eligible partner billing. Not health insurance, medical diagnosis, or an appointment-booking marketplace.
                </p>
              </div>
              <div>
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-400">Platform</h4>
                <ul className="mt-4 space-y-2.5 text-sm font-medium text-slate-600">
                  <li><Link href="/plans" className="hover:text-brand-600">Membership Plans</Link></li>
                  <li><Link href="/partners" className="hover:text-brand-600">Partner Directory</Link></li>
                  <li><Link href="/verify" className="hover:text-brand-600">QR Verification Desk</Link></li>
                  <li><Link href="/auth" className="hover:text-brand-600">Member & Staff Sign In</Link></li>
                </ul>
              </div>
              <div>
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-400">Support & Legal</h4>
                <ul className="mt-4 space-y-2.5 text-sm font-medium text-slate-600">
                  <li><a href="tel:+919399685200" className="hover:text-brand-600">+91 93996 85200</a></li>
                  <li><a href="tel:+919171519675" className="hover:text-brand-600">+91 91715 19675</a></li>
                  <li><Link href="/privacy" className="hover:text-brand-600">Privacy Policy</Link></li>
                  <li><Link href="/terms" className="hover:text-brand-600">Terms of Service</Link></li>
                </ul>
              </div>
            </div>
            <div className="mt-10 border-t border-slate-100 pt-6 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
              <span>© {new Date().getFullYear()} MediConnect V2. All rights reserved.</span>
              <span>Indore Launch Edition · Multi-city ready</span>
            </div>
          </div>
        </footer>
      )}

      {/* Mobile bottom tab bar */}
      <nav className="no-print mc-mobile-nav md:hidden fixed bottom-0 inset-x-0 z-40">
        <div className="grid grid-cols-4 h-16">
          <Link href="/" className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold ${pathname === '/' ? 'text-brand-700' : 'text-slate-500'}`}>
            <Home className="h-5 w-5" />
            Home
          </Link>
          <Link href="/partners" className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold ${pathname === '/partners' ? 'text-brand-700' : 'text-slate-500'}`}>
            <Building2 className="h-5 w-5" />
            Partners
          </Link>
          <Link href="/verify" className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold ${pathname.startsWith('/verify') ? 'text-brand-700' : 'text-slate-500'}`}>
            <QrCode className="h-5 w-5" />
            Verify
          </Link>
          <Link href={user ? getHomeRouteForRole(user.role) : '/auth'} className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold ${pathname.startsWith('/member') || pathname.startsWith('/admin') || pathname.startsWith('/partner') || pathname === '/auth' ? 'text-brand-700' : 'text-slate-500'}`}>
            <CreditCard className="h-5 w-5" />
            {user ? 'Portal' : 'Sign In'}
          </Link>
        </div>
      </nav>
    </div>
  );
}
