import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/auth';
import { partnerUpsertSchema } from '@/lib/validation';
import { listPartners, upsertPartnerAdmin } from '@/lib/store';

export async function GET() {
  const auth = await requirePermission('partners.view_manage');
  if (auth.error) return auth.error;
  return NextResponse.json({ partners: listPartners({ includeInactive: true }) });
}

export async function POST(req: NextRequest) {
  const auth = await requirePermission('partners.create_edit');
  if (auth.error) return auth.error;

  const body = await req.json().catch(() => null);
  const parsed = partnerUpsertSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid partner details.' }, { status: 400 });
  }

  const partner = upsertPartnerAdmin(auth.user, {
    ...parsed.data,
    email: parsed.data.email ?? null,
    contactPerson: parsed.data.contactPerson ?? null,
    pathologyDiscountPct: parsed.data.pathologyDiscountPct ?? null,
    radiologyDiscountPct: parsed.data.radiologyDiscountPct ?? null,
    cardiacDiscountPct: parsed.data.cardiacDiscountPct ?? null,
    ipdDiscountPct: parsed.data.ipdDiscountPct ?? null,
    discountNotes: parsed.data.discountNotes ?? null,
  });
  return NextResponse.json({ partner }, { status: 201 });
}
