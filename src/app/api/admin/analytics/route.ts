import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/auth';
import { getAnalyticsSnapshot } from '@/lib/store';
import type { PaymentMethod, PlanCode } from '@/lib/types';

export async function GET(req: NextRequest) {
  const auth = await requirePermission('analytics.view_full');
  if (auth.error) return auth.error;

  const from = req.nextUrl.searchParams.get('from') || undefined;
  const to = req.nextUrl.searchParams.get('to') || undefined;
  const city = req.nextUrl.searchParams.get('city') || undefined;
  const method = (req.nextUrl.searchParams.get('method') || 'all') as 'all' | PaymentMethod;
  const plan = (req.nextUrl.searchParams.get('plan') || 'all') as 'all' | PlanCode;

  const snapshot = getAnalyticsSnapshot({ from, to, city, method, plan });
  return NextResponse.json(snapshot);
}
