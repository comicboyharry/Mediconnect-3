import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { verifyQrSchema } from '@/lib/validation';
import { verifyMembershipCode } from '@/lib/store';
import { checkRateLimit, getClientIp, rateLimitResponse } from '@/lib/rate-limit';

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  const rl = checkRateLimit({ key: `verify:${ip}`, maxRequests: 60, windowMs: 60_000 });
  if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec);

  const user = await getCurrentUser();
  const body = await req.json().catch(() => null);
  const parsed = verifyQrSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Enter a valid card number or QR code.' },
      { status: 400 }
    );
  }

  // Anti-spoofing: anonymous/member callers cannot attribute scans to partners or privileged channels
  const isPrivileged = Boolean(user && user.role !== 'member');
  const safeChannel =
    user?.role === 'partner'
      ? 'partner_portal'
      : isPrivileged
      ? parsed.data.channel
      : 'public_verify';

  const verification = verifyMembershipCode({
    code: parsed.data.code,
    actor: user,
    channel: safeChannel,
    serviceCategory: parsed.data.serviceCategory,
    partnerId: isPrivileged ? parsed.data.partnerId : null,
    notes: isPrivileged ? parsed.data.notes : undefined,
  });

  return NextResponse.json(verification);
}
