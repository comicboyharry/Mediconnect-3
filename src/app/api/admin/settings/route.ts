import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/auth';
import { settingUpdateSchema } from '@/lib/validation';
import { listPlans, listSystemSettings, updatePricingAndSettings } from '@/lib/store';
import { getIntegrationStatus } from '@/lib/env';

export async function GET() {
  const auth = await requirePermission('settings.manage');
  if (auth.error) return auth.error;
  return NextResponse.json({
    plans: listPlans(),
    settings: listSystemSettings(),
    integration: getIntegrationStatus(),
  });
}

export async function PATCH(req: NextRequest) {
  const auth = await requirePermission('settings.manage');
  if (auth.error) return auth.error;

  const body = await req.json().catch(() => null);
  const parsed = settingUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid settings update.' }, { status: 400 });
  }

  const updated = updatePricingAndSettings(auth.user, parsed.data);
  return NextResponse.json(updated);
}
