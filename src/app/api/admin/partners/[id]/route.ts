import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/auth';
import { partnerUpsertSchema } from '@/lib/validation';
import { deletePartnerAdmin, upsertPartnerAdmin } from '@/lib/store';

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requirePermission('partners.create_edit');
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const body = await req.json().catch(() => null);
  const parsed = partnerUpsertSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid partner update.' }, { status: 400 });
  }

  try {
    const partner = upsertPartnerAdmin(
      auth.user,
      {
        ...parsed.data,
        email: parsed.data.email ?? null,
        contactPerson: parsed.data.contactPerson ?? null,
        pathologyDiscountPct: parsed.data.pathologyDiscountPct ?? null,
        radiologyDiscountPct: parsed.data.radiologyDiscountPct ?? null,
        cardiacDiscountPct: parsed.data.cardiacDiscountPct ?? null,
        ipdDiscountPct: parsed.data.ipdDiscountPct ?? null,
        discountNotes: parsed.data.discountNotes ?? null,
      },
      id
    );
    return NextResponse.json({ partner });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Not found' }, { status: 404 });
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requirePermission('partners.delete');
  if (auth.error) return auth.error;
  const { id } = await context.params;
  try {
    deletePartnerAdmin(auth.user, id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Not found' }, { status: 404 });
  }
}
