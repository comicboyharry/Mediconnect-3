import { NextRequest, NextResponse } from 'next/server';
import { listPlans, listDiscountPolicies, listPartners, listCities, listServices } from '@/lib/store';
import { getIntegrationStatus } from '@/lib/env';

export async function GET(req: NextRequest) {
  const city = req.nextUrl.searchParams.get('city') || undefined;
  const type = req.nextUrl.searchParams.get('type') || undefined;
  const search = req.nextUrl.searchParams.get('search') || undefined;
  const category = req.nextUrl.searchParams.get('category') || undefined;

  const partners = listPartners({ city, type, search });
  const allActivePartners = listPartners();

  return NextResponse.json({
    plans: listPlans(),
    discountPolicies: listDiscountPolicies(),
    cities: listCities(),
    partners,
    activePartnerCount: allActivePartners.length,
    services: listServices({ category }),
    integration: getIntegrationStatus(),
  });
}
