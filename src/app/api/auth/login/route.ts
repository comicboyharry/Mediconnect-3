import { NextRequest, NextResponse } from 'next/server';
import { loginSchema } from '@/lib/validation';
import { authenticateUser } from '@/lib/store';
import { attachSessionCookie } from '@/lib/auth';
import { getHomeRouteForRole, getPermissionsForRole } from '@/lib/rbac';
import { checkRateLimit, getClientIp, rateLimitResponse, verifySameOrigin } from '@/lib/rate-limit';

export async function POST(req: NextRequest) {
  const csrf = verifySameOrigin(req);
  if (csrf) return csrf;
  const ip = getClientIp(req);
  const rl = checkRateLimit({ key: `login:${ip}`, maxRequests: 20, windowMs: 60_000 });
  if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec);

  try {
    const body = await req.json().catch(() => null);
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid credentials format.' },
        { status: 400 }
      );
    }

    const user = authenticateUser(parsed.data.email, parsed.data.password);
    if (!user) {
      return NextResponse.json(
        { error: 'Invalid email or password.', code: 'INVALID_CREDENTIALS' },
        { status: 401 }
      );
    }

    const res = NextResponse.json({
      user,
      permissions: getPermissionsForRole(user.role),
      redirectTo: getHomeRouteForRole(user.role),
    });
    attachSessionCookie(res, user.id);
    return res;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Sign-in failed.';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
