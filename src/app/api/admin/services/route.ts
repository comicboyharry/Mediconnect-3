import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/auth';
import { serviceUpsertSchema } from '@/lib/validation';
import { listServices, upsertServiceAdmin } from '@/lib/store';

export async function GET() {
  const auth = await requirePermission('partners.view_manage');
  if (auth.error) return auth.error;
  return NextResponse.json({ services: listServices({ includeInactive: true }) });
}

export async function POST(req: NextRequest) {
  const auth = await requirePermission('services.create_edit');
  if (auth.error) return auth.error;

  const body = await req.json().catch(() => null);
  const parsed = serviceUpsertSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid service details.' }, { status: 400 });
  }

  const service = upsertServiceAdmin(auth.user, {
    ...parsed.data,
    partnerId: parsed.data.partnerId ?? null,
    description: parsed.data.description ?? null,
  });
  return NextResponse.json({ service }, { status: 201 });
}
