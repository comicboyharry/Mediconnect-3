import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { verifyQrSchema } from '@/lib/validation';
import { verifyMembershipCode } from '@/lib/store';

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  const body = await req.json().catch(() => null);
  const parsed = verifyQrSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Enter a valid card number or QR code.' },
      { status: 400 }
    );
  }

  const verification = verifyMembershipCode({
    code: parsed.data.code,
    actor: user,
    channel: parsed.data.channel,
    serviceCategory: parsed.data.serviceCategory,
    partnerId: parsed.data.partnerId,
    notes: parsed.data.notes,
  });

  return NextResponse.json(verification);
}
