import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { removeFamilyMemberForUser } from '@/lib/store';

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth();
  if (auth.error) return auth.error;

  const { id } = await context.params;
  try {
    removeFamilyMemberForUser(auth.user, id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    const code = err instanceof Error ? err.message : 'ERROR';
    if (code === 'FORBIDDEN') return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
    if (code === 'FAMILY_MEMBER_NOT_FOUND') return NextResponse.json({ error: 'Not found.' }, { status: 404 });
    return NextResponse.json({ error: code }, { status: 400 });
  }
}
