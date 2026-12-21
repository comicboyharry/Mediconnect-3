import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/auth';
import { staffCreateSchema } from '@/lib/validation';
import { createStaffUserAdmin, listStaffAdmin } from '@/lib/store';

export async function GET() {
  const auth = await requirePermission('staff.view');
  if (auth.error) return auth.error;
  return NextResponse.json({ staff: listStaffAdmin() });
}

export async function POST(req: NextRequest) {
  const auth = await requirePermission('staff.manage');
  if (auth.error) return auth.error;

  const body = await req.json().catch(() => null);
  const parsed = staffCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid staff details.' }, { status: 400 });
  }

  try {
    const user = createStaffUserAdmin(auth.user, parsed.data);
    return NextResponse.json({ user }, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Error';
    return NextResponse.json({ error: msg }, { status: msg === 'EMAIL_ALREADY_EXISTS' ? 409 : 400 });
  }
}
