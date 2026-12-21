/**
 * MediConnect V2 — Production Supabase PostgreSQL Store Adapter.
 * Uses `@supabase/supabase-js` service role client on the server ONLY (never imported in client components).
 * Invokes atomic SECURITY DEFINER RPCs defined in `supabase/migrations/002_rls_and_rpcs.sql`
 * and IST views defined in `supabase/migrations/003_analytics_views.sql`.
 *
 * NOTE: Requires fresh Supabase project credentials:
 *   NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY.
 */

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { MembershipPlan, Partner, City, HealthcareService, DiscountPolicy } from '../types';

let _serviceClient: SupabaseClient | null = null;

export function getSupabaseServiceClient(): SupabaseClient {
  if (_serviceClient) return _serviceClient;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error('SUPABASE_NOT_CONFIGURED: Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
  }
  _serviceClient = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return _serviceClient;
}

export async function probeSupabaseHealth(): Promise<boolean> {
  try {
    const client = getSupabaseServiceClient();
    const { error } = await client
      .from('membership_plans')
      .select('code', { head: true, count: 'exact' })
      .abortSignal(AbortSignal.timeout(4000));
    return !error;
  } catch {
    return false;
  }
}

export async function supabaseListCatalog(): Promise<{
  plans: MembershipPlan[];
  cities: City[];
  discountPolicies: DiscountPolicy[];
  partners: Partner[];
  services: HealthcareService[];
}> {
  const db = getSupabaseServiceClient();
  const [plansRes, citiesRes, policiesRes, partnersRes, servicesRes] = await Promise.all([
    db.from('membership_plans').select('*').order('price_paise', { ascending: true }),
    db.from('cities').select('*').eq('is_active', true).order('is_launch_city', { ascending: false }),
    db.from('discount_policies').select('*').order('default_discount_pct', { ascending: false }),
    db.from('partners').select('*').eq('is_active', true).order('name', { ascending: true }),
    db.from('healthcare_services').select('*').eq('is_active', true).order('category', { ascending: true }),
  ]);

  if (plansRes.error) throw new Error(plansRes.error.message);

  return {
    plans: (plansRes.data || []).map((r) => ({
      code: r.code,
      name: r.name,
      nameHi: r.name_hi,
      description: r.description,
      pricePaise: Number(r.price_paise),
      validityDays: Number(r.validity_days),
      maxAdditionalMembers: Number(r.max_additional_members),
      onlineCheckoutAllowed: Boolean(r.online_checkout_allowed),
      cashAllowed: Boolean(r.cash_allowed),
      isActive: Boolean(r.is_active),
      updatedAt: r.updated_at,
    })),
    cities: (citiesRes.data || []).map((c) => ({
      id: c.id,
      name: c.name,
      state: c.state,
      isActive: Boolean(c.is_active),
      isLaunchCity: Boolean(c.is_launch_city),
    })),
    discountPolicies: (policiesRes.data || []).map((p) => ({
      category: p.category,
      label: p.label,
      labelHi: p.label_hi,
      defaultDiscountPct: Number(p.default_discount_pct),
      notes: p.notes || '',
      isApproved: Boolean(p.is_approved),
    })),
    partners: (partnersRes.data || []).map((p) => ({
      id: p.id,
      name: p.name,
      slug: p.slug,
      partnerType: p.partner_type,
      city: p.city,
      address: p.address,
      phone: p.phone,
      email: p.email,
      contactPerson: p.contact_person,
      timings: p.timings,
      pathologyDiscountPct: p.pathology_discount_pct,
      radiologyDiscountPct: p.radiology_discount_pct,
      cardiacDiscountPct: p.cardiac_discount_pct,
      ipdDiscountPct: p.ipd_discount_pct,
      servicesOffered: Array.isArray(p.services_offered) ? p.services_offered : [],
      discountNotes: p.discount_notes,
      isActive: Boolean(p.is_active),
      createdAt: p.created_at,
      updatedAt: p.updated_at,
    })),
    services: (servicesRes.data || []).map((s) => ({
      id: s.id,
      name: s.name,
      category: s.category,
      standardPricePaise: Number(s.standard_price_paise),
      discountPct: Number(s.discount_pct),
      partnerId: s.partner_id,
      description: s.description,
      isActive: Boolean(s.is_active),
      createdAt: s.created_at,
      updatedAt: s.updated_at,
    })),
  };
}

export async function supabaseSettleOnlineIndividual(params: {
  orderId: string;
  paymentId: string;
  amountPaise: number;
  externalEventId?: string;
  verifiedVia: 'checkout_verify' | 'webhook';
  payload?: Record<string, unknown>;
}) {
  const db = getSupabaseServiceClient();
  const { data, error } = await db.rpc('rpc_settle_online_individual_payment', {
    p_razorpay_order_id: params.orderId,
    p_razorpay_payment_id: params.paymentId,
    p_amount_paise: params.amountPaise,
    p_external_event_id: params.externalEventId ?? null,
    p_verified_via: params.verifiedVia,
    p_payload: params.payload ?? {},
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function supabaseUpgradeIndividualToFamilyCash(params: {
  actorId: string;
  membershipId: string;
  cashConfirmed: boolean;
  collectedAmountPaise?: number;
  notes?: string;
  idempotencyKey?: string;
}) {
  const db = getSupabaseServiceClient();
  const { data, error } = await db.rpc('rpc_upgrade_individual_to_family_cash', {
    p_actor_id: params.actorId,
    p_membership_id: params.membershipId,
    p_cash_confirmed: params.cashConfirmed,
    p_collected_amount_paise: params.collectedAmountPaise ?? null,
    p_notes: params.notes ?? null,
    p_idempotency_key: params.idempotencyKey ?? null,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function supabaseConfirmPendingCash(params: {
  actorId: string;
  paymentId: string;
  collectedAmountPaise?: number;
  notes?: string;
}) {
  const db = getSupabaseServiceClient();
  const { data, error } = await db.rpc('rpc_confirm_pending_cash_payment', {
    p_actor_id: params.actorId,
    p_payment_id: params.paymentId,
    p_collected_amount_paise: params.collectedAmountPaise ?? null,
    p_notes: params.notes ?? null,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function supabaseReverseOrRefund(params: {
  actorId: string;
  paymentId: string;
  kind: 'refund' | 'reversal';
  amountPaise?: number;
  reason: string;
}) {
  const db = getSupabaseServiceClient();
  const { data, error } = await db.rpc('rpc_reverse_or_refund_payment', {
    p_actor_id: params.actorId,
    p_payment_id: params.paymentId,
    p_kind: params.kind,
    p_amount_paise: params.amountPaise ?? null,
    p_reason: params.reason,
  });
  if (error) throw new Error(error.message);
  return data;
}
