import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/auth';
import { updateMembershipStatusAdmin } from '@/lib/store';
import { z } from 'zod';

const patchSchema = z.object({
  status: z.enum(['active', 'suspended', 'revoked']),
  reason: z.string().trim().max(300).optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requirePermission('members.suspend');
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const body = await req.json().catch(() => null);
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid status update.' }, { status: 400 });
  }

  try {
    const membership = updateMembershipStatusAdmin({
      staff: auth.user,
      membershipId: id,
      status: parsed.data.status,
      reason: parsed.data.reason,
    });
    return NextResponse.json({ membership });
  } catch (err) {
    const code = err instanceof Error ? err.message : 'Error';
    const status = code === 'MEMBERSHIP_NOT_FOUND' ? 404 : 409;
    return NextResponse.json({ error: code, code }, { status });
  }
}
