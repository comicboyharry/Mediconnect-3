'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowRight, Lock, Mail, MapPin, Phone, ShieldCheck, User, AlertCircle } from 'lucide-react';
import { AppShell } from '@/components/brand/AppShell';

export default function AuthPage() {
  const router = useRouter();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('Indore');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const payload =
        mode === 'login'
          ? { email, password }
          : { fullName, email, phone, city, password };
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Authentication failed.');
        return;
      }
      router.push(data.redirectTo || '/member');
      router.refresh();
    } catch {
      setError('Network error. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell>
      <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
        <div className="grid gap-8 lg:grid-cols-12 items-center">
          <div className="lg:col-span-6 space-y-5">
            <div className="inline-flex items-center gap-2 rounded-full border border-brand-200 bg-brand-50 px-3 py-1 text-xs font-bold text-brand-700">
              <ShieldCheck className="h-3.5 w-3.5" />
              Role-Based Secure Portal
            </div>
            <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900">
              One sign-in for <span className="mc-gradient-text">members, partners &amp; operations.</span>
            </h1>
            <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
              Access your digital membership pass, manage covered family members, verify QR cards at participating Indore facilities, or manage collections and analytics — strictly scoped to your authorized role.
            </p>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 text-xs text-slate-600 space-y-2">
              <div className="font-bold text-slate-900">Payment Policy Reminder / भुगतान नीति</div>
              <p>
                New self-serve registrations can purchase the <strong>Individual Pass (₹499/year)</strong> online. Family Pass (₹999/year) and upgrades (₹500 difference) are processed in cash by an authorized MediConnect representative.
              </p>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="mc-card p-6 sm:p-8">
              <div className="grid grid-cols-2 rounded-xl bg-slate-100 p-1 mb-6">
                <button
                  type="button"
                  onClick={() => { setMode('login'); setError(''); }}
                  className={`rounded-lg py-2 text-sm font-bold transition ${
                    mode === 'login' ? 'mc-pill-active shadow-sm' : 'text-slate-500'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => { setMode('register'); setError(''); }}
                  className={`rounded-lg py-2 text-sm font-bold transition ${
                    mode === 'register' ? 'mc-pill-active shadow-sm' : 'text-slate-500'
                  }`}
                >
                  Create Account
                </button>
              </div>

              {error && (
                <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-800">
                  <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                {mode === 'register' && (
                  <div>
                    <label className="mc-label">Full Name</label>
                    <div className="relative">
                      <User className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                      <input
                        className="mc-input pl-10"
                        placeholder="e.g. Amit Verma"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        required
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label className="mc-label">Email Address</label>
                  <div className="relative">
                    <Mail className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                    <input
                      type="email"
                      className="mc-input pl-10"
                      placeholder="you@example.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                    />
                  </div>
                </div>

                {mode === 'register' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="mc-label">Mobile Number (10 digits)</label>
                      <div className="relative">
                        <Phone className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                        <input
                          className="mc-input pl-10"
                          placeholder="9826012345"
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          required
                        />
                      </div>
                    </div>
                    <div>
                      <label className="mc-label">City</label>
                      <div className="relative">
                        <MapPin className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                        <input
                          className="mc-input pl-10"
                          value={city}
                          onChange={(e) => setCity(e.target.value)}
                          required
                        />
                      </div>
                    </div>
                  </div>
                )}

                <div>
                  <label className="mc-label">Password</label>
                  <div className="relative">
                    <Lock className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                    <input
                      type="password"
                      className="mc-input pl-10"
                      placeholder={mode === 'register' ? 'Minimum 8 characters' : 'Enter password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                    />
                  </div>
                </div>

                <button type="submit" disabled={busy} className="mc-btn-primary w-full py-3 mt-2">
                  {busy
                    ? 'Please wait...'
                    : mode === 'login'
                    ? 'Sign In to Dashboard'
                    : 'Create Member Account'}
                  <ArrowRight className="h-4 w-4" />
                </button>
              </form>

              <p className="mt-5 text-center text-[11px] text-slate-500">
                By continuing, you agree to our{' '}
                <Link href="/terms" className="font-semibold text-brand-700 hover:underline">Terms</Link>{' '}
                and{' '}
                <Link href="/privacy" className="font-semibold text-brand-700 hover:underline">Privacy Policy</Link>.
              </p>
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
