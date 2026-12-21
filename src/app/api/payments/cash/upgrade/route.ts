import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/auth';
import { cashUpgradeSchema } from '@/lib/validation';
import { upgradeIndividualToFamilyByCash } from '@/lib/store';
import { verifySameOrigin } from '@/lib/rate-limit';

export async function POST(req: NextRequest) {
  const csrf = verifySameOrigin(req);
  if (csrf) return csrf;
  const auth = await requirePermission('payments.cash_upgrade');
  if (auth.error) return auth.error;

  const body = await req.json().catch(() => null);
  const parsed = cashUpgradeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid cash upgrade payload.' },
      { status: 400 }
    );
  }

  try {
    const result = upgradeIndividualToFamilyByCash({
      staff: auth.user,
      ...parsed.data,
    });
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    const code = err instanceof Error ? err.message : 'ERROR';
    if (code === 'CASH_NOT_CONFIRMED') {
      return NextResponse.json(
        { error: 'Cash collection must be explicitly confirmed before upgrading. Individual membership remains unchanged.', code },
        { status: 400 }
      );
    }
    if (code === 'ALREADY_FAMILY_OR_NOT_INDIVIDUAL') {
      return NextResponse.json({ error: 'This membership is already on the Family plan.', code }, { status: 409 });
    }
    if (code === 'MEMBERSHIP_NOT_ACTIVE' || code === 'MEMBERSHIP_EXPIRED') {
      return NextResponse.json({ error: 'Only an active, unexpired Individual membership can be upgraded.', code }, { status: 409 });
    }
    if (code === 'MEMBERSHIP_NOT_FOUND') {
      return NextResponse.json({ error: 'Membership not found.', code }, { status: 404 });
    }
    if (code.startsWith('UPGRADE_AMOUNT_MISMATCH')) {
      return NextResponse.json(
        { error: 'Collected cash difference does not match the server-calculated upgrade amount.', code },
        { status: 400 }
      );
    }
    return NextResponse.json({ error: code }, { status: 400 });
  }
}
