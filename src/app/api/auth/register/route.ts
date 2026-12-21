import { NextRequest, NextResponse } from 'next/server';
import { registerSchema } from '@/lib/validation';
import { registerMemberUser } from '@/lib/store';
import { attachSessionCookie } from '@/lib/auth';
import { getHomeRouteForRole } from '@/lib/rbac';
import { checkRateLimit, getClientIp, rateLimitResponse, verifySameOrigin } from '@/lib/rate-limit';

export async function POST(req: NextRequest) {
  const csrf = verifySameOrigin(req);
  if (csrf) return csrf;
  const ip = getClientIp(req);
  const rl = checkRateLimit({ key: `register:${ip}`, maxRequests: 15, windowMs: 60_000 });
  if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec);

  try {
    const body = await req.json().catch(() => null);
    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid registration data.', issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const { user, member } = registerMemberUser(parsed.data);
    const res = NextResponse.json(
      { user, member, redirectTo: getHomeRouteForRole(user.role) },
      { status: 201 }
    );
    attachSessionCookie(res, user.id);
    return res;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Registration failed.';
    if (msg === 'EMAIL_ALREADY_EXISTS') {
      return NextResponse.json(
        { error: 'An account with this email already exists. Please sign in instead.', code: msg },
        { status: 409 }
      );
    }
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
