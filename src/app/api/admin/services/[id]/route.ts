import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/auth';
import { serviceUpsertSchema } from '@/lib/validation';
import { upsertServiceAdmin } from '@/lib/store';

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requirePermission('services.create_edit');
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const body = await req.json().catch(() => null);
  const parsed = serviceUpsertSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid service update.' }, { status: 400 });
  }

  const service = upsertServiceAdmin(
    auth.user,
    {
      ...parsed.data,
      partnerId: parsed.data.partnerId ?? null,
      description: parsed.data.description ?? null,
    },
    id
  );
  return NextResponse.json({ service });
}
