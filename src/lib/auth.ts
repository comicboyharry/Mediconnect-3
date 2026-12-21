/**
 * MediConnect V2 — Server-side authentication & RBAC enforcement helpers.
 * - Zero hardcoded admin emails.
 * - HMAC-signed HttpOnly; SameSite=Lax session cookies (Secure in prod).
 * - Automatic Supabase SSR support when DATA_BACKEND=supabase.
 */

import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { getDataBackend, isVercelProduction } from './env';
import { signSessionToken, verifySessionToken } from './crypto';
import { hasPermission, type Permission } from './rbac';
import type { SafeUser, UserRole } from './types';
import { getUserById } from './store/sqlite-store';

export const SESSION_COOKIE_NAME = 'mc_v2_session';

export async function getCurrentUser(): Promise<SafeUser | null> {
  const backend = getDataBackend();

  if (backend === 'supabase') {
    const { createServerClient } = await import('@supabase/ssr');
    const cookieStore = await cookies();
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          getAll() {
            return cookieStore.getAll();
          },
          setAll() {
            // handled in middleware/route handlers
          },
        },
      }
    );
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return null;

    const { data: profile } = await supabase
      .from('profiles')
      .select('id, email, full_name, phone, role, partner_id, is_active, is_dev_account, created_at')
      .eq('id', user.id)
      .single();

    if (!profile || !profile.is_active) return null;
    return {
      id: profile.id,
      email: profile.email,
      fullName: profile.full_name,
      phone: profile.phone,
      role: profile.role as UserRole,
      partnerId: profile.partner_id,
      isActive: profile.is_active,
      isDevAccount: profile.is_dev_account,
      createdAt: profile.created_at,
    };
  }

  // Local SQLite dev/test backend
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const payload = verifySessionToken(rawToken);
  if (!payload) return null;
  const user = getUserById(payload.uid);
  if (!user || !user.isActive) return null;
  return user;
}

export function attachSessionCookie(res: NextResponse, userId: string): void {
  const token = signSessionToken(userId);
  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isVercelProduction(),
    path: '/',
    maxAge: 60 * 60 * 24 * 7,
  });
}

export function clearSessionCookie(res: NextResponse): void {
  res.cookies.set(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: isVercelProduction(),
    path: '/',
    maxAge: 0,
  });
}

export async function requireAuth(): Promise<{ user: SafeUser; error?: never } | { user?: never; error: NextResponse }> {
  const user = await getCurrentUser();
  if (!user) {
    return {
      error: NextResponse.json({ error: 'Authentication required.', code: 'UNAUTHENTICATED' }, { status: 401 }),
    };
  }
  return { user };
}

export async function requirePermission(
  permission: Permission
): Promise<{ user: SafeUser; error?: never } | { user?: never; error: NextResponse }> {
  const res = await requireAuth();
  if (res.error) return res;
  if (!hasPermission(res.user.role, permission)) {
    return {
      error: NextResponse.json(
        { error: `Insufficient permissions (${permission}).`, code: 'FORBIDDEN', role: res.user.role },
        { status: 403 }
      ),
    };
  }
  return { user: res.user };
}
