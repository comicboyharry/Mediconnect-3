import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/auth';
import { updateStaffUserAdmin } from '@/lib/store';
import { z } from 'zod';

const patchSchema = z.object({
  role: z.enum(['super_admin', 'admin', 'employee', 'receptionist', 'partner', 'member']).optional(),
  isActive: z.boolean().optional(),
  partnerId: z.string().nullable().optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requirePermission('staff.manage');
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const body = await req.json().catch(() => null);
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid staff update.' }, { status: 400 });
  }

  try {
    const user = updateStaffUserAdmin(auth.user, id, parsed.data);
    return NextResponse.json({ user });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Error' }, { status: 400 });
  }
}
