/**
 * MediConnect V2 — Lightweight In-Process Sliding-Window Rate Limiter & Origin Check.
 * Appropriate for ~1,000-member single-region launch; upgrade to Upstash Redis / Vercel WAF
 * if multi-region burst traffic grows significantly.
 */

import { NextRequest, NextResponse } from 'next/server';

const buckets = new Map<string, number[]>();

export function checkRateLimit(params: {
  key: string;
  maxRequests: number;
  windowMs: number;
}): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const cutoff = now - params.windowMs;
  const list = (buckets.get(params.key) || []).filter((ts) => ts > cutoff);

  if (list.length >= params.maxRequests) {
    const oldest = list[0] || now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + params.windowMs - now) / 1000));
    buckets.set(params.key, list);
    return { allowed: false, retryAfterSec };
  }

  list.push(now);
  buckets.set(params.key, list);

  // Opportunistic bounded cleanup to prevent unbounded map growth
  if (buckets.size > 5000) {
    for (const [k, vals] of buckets.entries()) {
      const pruned = vals.filter((ts) => ts > cutoff);
      if (pruned.length === 0) buckets.delete(k);
      else buckets.set(k, pruned);
    }
  }

  return { allowed: true, retryAfterSec: 0 };
}

export function getClientIp(req: NextRequest): string {
  const xff = req.headers.get('x-forwarded-for');
  if (xff) return xff.split(',')[0].trim();
  return req.headers.get('x-real-ip') || 'unknown';
}

export function rateLimitResponse(retryAfterSec: number): NextResponse {
  return NextResponse.json(
    { error: 'Too many requests. Please slow down and try again shortly.', code: 'RATE_LIMITED' },
    { status: 429, headers: { 'Retry-After': String(retryAfterSec) } }
  );
}

/**
 * Defense-in-depth CSRF Same-Origin validation for cookie-authenticated mutations.
 * Skips check when no Origin header is present (e.g., server-to-server / curl).
 */
export function verifySameOrigin(req: NextRequest): NextResponse | null {
  const origin = req.headers.get('origin');
  if (!origin) return null;
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host');
  if (!host) return null;
  try {
    const originHost = new URL(origin).host;
    if (originHost !== host) {
      return NextResponse.json(
        { error: 'Cross-origin request rejected.', code: 'CSRF_ORIGIN_MISMATCH' },
        { status: 403 }
      );
    }
  } catch {
    return NextResponse.json({ error: 'Invalid Origin header.' }, { status: 403 });
  }
  return null;
}

export function resetRateLimitsForTest(): void {
  buckets.clear();
}
