/**
 * MediConnect V2 — Runtime environment detection & production safety guards.
 * Single source of truth so dev-only simulators/seeds/SQLite can NEVER leak into prod.
 */

export type DataBackendMode = 'supabase' | 'local';

export function isVercelProduction(): boolean {
  return process.env.VERCEL_ENV === 'production';
}

export function isNodeProduction(): boolean {
  return process.env.NODE_ENV === 'production';
}

export function isStrictProduction(): boolean {
  return isVercelProduction() || (isNodeProduction() && process.env.ALLOW_LOCAL_DEV_BACKEND !== 'true');
}

export function getDataBackend(): DataBackendMode {
  const configured = (process.env.DATA_BACKEND || '').toLowerCase();
  const hasSupabase = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY &&
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );

  if (configured === 'supabase') {
    if (!hasSupabase) {
      throw new Error(
        'DATA_BACKEND=supabase requires NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, and SUPABASE_SERVICE_ROLE_KEY.'
      );
    }
    return 'supabase';
  }

  if (configured === 'local') {
    if (isVercelProduction()) {
      throw new Error(
        'SAFETY_BLOCK: DATA_BACKEND=local (SQLite) is forbidden in Vercel production deployments.'
      );
    }
    return 'local';
  }

  // Auto-detect: prefer Supabase whenever configured.
  if (hasSupabase) return 'supabase';

  if (isVercelProduction()) {
    throw new Error(
      'SAFETY_BLOCK: Production deployment is missing Supabase credentials. Set NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, and SUPABASE_SERVICE_ROLE_KEY.'
    );
  }

  return 'local';
}

export function isRazorpayConfigured(): boolean {
  return Boolean(
    process.env.RAZORPAY_KEY_ID &&
    process.env.RAZORPAY_KEY_SECRET &&
    process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID
  );
}

export function isPaymentSimulatorAllowed(): boolean {
  if (isVercelProduction()) return false;
  if (isNodeProduction() && process.env.ALLOW_LOCAL_DEV_BACKEND !== 'true') return false;
  // Allowed in dev/test when explicitly enabled OR when Razorpay keys are absent locally
  return process.env.ENABLE_PAYMENT_SIMULATOR === 'true' || !isRazorpayConfigured();
}

export function isDevSeedAllowed(): boolean {
  if (isVercelProduction()) return false;
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_DEV_SEED !== 'true') return false;
  return process.env.ALLOW_DEV_SEED === 'true';
}

export function getPublicAppUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/+$/, '');
}

export function getIntegrationStatus() {
  const backend = (() => {
    try {
      return getDataBackend();
    } catch {
      return 'misconfigured' as const;
    }
  })();

  return {
    dataBackend: backend,
    supabaseConfigured: Boolean(
      process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY &&
      process.env.SUPABASE_SERVICE_ROLE_KEY
    ),
    razorpayConfigured: isRazorpayConfigured(),
    razorpayWebhookConfigured: Boolean(process.env.RAZORPAY_WEBHOOK_SECRET),
    paymentSimulatorActive: isPaymentSimulatorAllowed() && !isRazorpayConfigured(),
    isProduction: isVercelProduction(),
    supportPhonePrimary: process.env.NEXT_PUBLIC_SUPPORT_PHONE_PRIMARY || '+91 93996 85200',
    supportPhoneSecondary: process.env.NEXT_PUBLIC_SUPPORT_PHONE_SECONDARY || '+91 91715 19675',
    supportEmail: process.env.NEXT_PUBLIC_SUPPORT_EMAIL || 'support@themediconnect.in',
    defaultCity: process.env.NEXT_PUBLIC_DEFAULT_CITY || 'Indore',
  };
}
