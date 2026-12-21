import { NextRequest, NextResponse } from 'next/server';
import { listPlans, listDiscountPolicies, listPartners, listCities, listServices } from '@/lib/store';
import { getDataBackend } from '@/lib/env';
import { supabaseListCatalog } from '@/lib/store/supabase-store';

export async function GET(req: NextRequest) {
  const city = req.nextUrl.searchParams.get('city') || undefined;
  const type = req.nextUrl.searchParams.get('type') || undefined;
  const search = req.nextUrl.searchParams.get('search') || undefined;
  const category = req.nextUrl.searchParams.get('category') || undefined;

  if (getDataBackend() === 'supabase') {
    const cat = await supabaseListCatalog();
    const filteredPartners = cat.partners.filter((p) => {
      if (city && city !== 'all' && p.city.toLowerCase() !== city.toLowerCase()) return false;
      if (type && type !== 'all' && p.partnerType !== type) return false;
      if (search) {
        const q = search.toLowerCase();
        if (!`${p.name} ${p.address} ${p.city} ${p.servicesOffered.join(' ')}`.toLowerCase().includes(q)) return false;
      }
      return true;
    });
    const filteredServices = cat.services.filter((s) =>
      category && category !== 'all' ? s.category === category : true
    );
    return NextResponse.json({
      plans: cat.plans,
      discountPolicies: cat.discountPolicies,
      cities: cat.cities,
      partners: filteredPartners,
      activePartnerCount: cat.partners.length,
      services: filteredServices,
    });
  }

  const partners = listPartners({ city, type, search });
  const allActivePartners = listPartners();

  // Do NOT leak internal integration/simulator config flags on public catalog endpoint
  return NextResponse.json({
    plans: listPlans(),
    discountPolicies: listDiscountPolicies(),
    cities: listCities(),
    partners,
    activePartnerCount: allActivePartners.length,
    services: listServices({ category }),
  });
}
