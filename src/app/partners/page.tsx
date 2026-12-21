'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  Building2,
  Clock,
  Filter,
  MapPin,
  Phone,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Tag,
} from 'lucide-react';
import { AppShell } from '@/components/brand/AppShell';
import { ReactiveSpotlightCard } from '@/components/reactive/ReactiveFX';
import { formatINR } from '@/lib/money';
import type { City, DiscountPolicy, HealthcareService, Partner, ServiceCategory } from '@/lib/types';

interface CatalogPayload {
  cities: City[];
  discountPolicies: DiscountPolicy[];
  partners: Partner[];
  activePartnerCount: number;
  services: HealthcareService[];
}

const PARTNER_TYPES: Array<{ value: string; label: string }> = [
  { value: 'all', label: 'All Facility Types' },
  { value: 'pathology_lab', label: 'Pathology Labs' },
  { value: 'radiology_centre', label: 'Radiology Centres' },
  { value: 'cardiac_centre', label: 'Cardiac Centres' },
  { value: 'hospital', label: 'Hospitals' },
  { value: 'multi_specialty', label: 'Multi-Specialty' },
  { value: 'clinic', label: 'Clinics' },
];

const TYPE_BADGE: Record<Partner['partnerType'], string> = {
  hospital: 'Hospital',
  pathology_lab: 'Pathology Lab',
  radiology_centre: 'Radiology Centre',
  cardiac_centre: 'Cardiac Centre',
  clinic: 'Clinic & Lab',
  multi_specialty: 'Multi-Specialty',
};

const CATEGORY_FILTERS: Array<{ value: 'all' | ServiceCategory; label: string }> = [
  { value: 'all', label: 'All Categories' },
  { value: 'Pathology', label: 'Pathology · 30%' },
  { value: 'Radiology', label: 'Radiology · 20%' },
  { value: 'Cardiac', label: 'Cardiac · 20%' },
  { value: 'IPD_Admission', label: 'Admission · 10%' },
];

function partnerMatchesCategory(partner: Partner, category: 'all' | ServiceCategory): boolean {
  if (category === 'all') return true;
  if (category === 'Pathology') return partner.pathologyDiscountPct !== null;
  if (category === 'Radiology') return partner.radiologyDiscountPct !== null;
  if (category === 'Cardiac') return partner.cardiacDiscountPct !== null;
  if (category === 'IPD_Admission') return partner.ipdDiscountPct !== null;
  return true;
}

export default function PartnersPage() {
  const [catalog, setCatalog] = useState<CatalogPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [search, setSearch] = useState('');
  const [city, setCity] = useState('all');
  const [partnerType, setPartnerType] = useState('all');
  const [category, setCategory] = useState<'all' | ServiceCategory>('all');

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/public/catalog', { cache: 'no-store' });
      if (!res.ok) throw new Error('Could not load partner directory.');
      const data = (await res.json()) as CatalogPayload;
      setCatalog(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch partners.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCatalog();
  }, [loadCatalog]);

  const filteredPartners = useMemo(() => {
    const list = catalog?.partners || [];
    const q = search.trim().toLowerCase();
    return list.filter((p) => {
      if (city !== 'all' && p.city.toLowerCase() !== city.toLowerCase()) return false;
      if (partnerType !== 'all' && p.partnerType !== partnerType) return false;
      if (!partnerMatchesCategory(p, category)) return false;
      if (q) {
        const hay = `${p.name} ${p.address} ${p.city} ${p.servicesOffered.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [catalog, city, partnerType, category, search]);

  const filteredServices = useMemo(() => {
    const list = catalog?.services || [];
    const q = search.trim().toLowerCase();
    return list.filter((s) => {
      if (category !== 'all' && s.category !== category) return false;
      if (q) {
        const hay = `${s.name} ${s.category} ${s.description || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [catalog, category, search]);

  const activePartnerCount = catalog?.activePartnerCount ?? 0;
  const policies = (catalog?.discountPolicies || []).filter((p) => p.isApproved);
  const cities = catalog?.cities || [];

  function resetFilters() {
    setSearch('');
    setCity('all');
    setPartnerType('all');
    setCategory('all');
  }

  const hasActiveFilter = search.trim() !== '' || city !== 'all' || partnerType !== 'all' || category !== 'all';

  return (
    <AppShell>
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 space-y-10">
        {/* Header + Live Count */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="max-w-2xl space-y-3">
            <div className="inline-flex items-center gap-2 rounded-full border border-brand-200 bg-brand-50 px-3 py-1 text-xs font-bold text-brand-800">
              <Building2 className="h-3.5 w-3.5" />
              <span className="tabular-nums">
                {loading
                  ? 'Loading Partner Directory...'
                  : `${activePartnerCount} Active Partner ${activePartnerCount === 1 ? 'Facility' : 'Facilities'}`}
              </span>
            </div>
            <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900">
              Verified <span className="mc-gradient-text">Partner Labs &amp; Hospitals</span>
            </h1>
            <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
              Search participating diagnostic centres and hospitals by city, facility type, or approved discount tier. Show your Digital Pass before billing.
            </p>
          </div>

          <Link href="/plans" className="mc-btn-primary shrink-0 min-h-[48px]">
            <ShieldCheck className="h-4 w-4" />
            Get Membership Pass
          </Link>
        </div>

        {/* Approved Discount Policy Strip */}
        {policies.length > 0 && (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {policies.map((pol) => (
              <div key={pol.category} className="mc-card p-4 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 truncate">{pol.label}</div>
                  <div className="text-[11px] text-slate-500 truncate">{pol.labelHi}</div>
                </div>
                <span className="shrink-0 rounded-xl bg-brand-50 border border-brand-200 px-2.5 py-1 text-sm font-extrabold text-brand-700 tabular-nums">
                  {pol.defaultDiscountPct}% OFF
                </span>
              </div>
            ))}
          </div>
        )}

        {/* Filter Controls */}
        <div className="mc-card p-4 sm:p-5 space-y-4">
          <div className="grid gap-3 md:grid-cols-12">
            <div className="md:col-span-6 relative">
              <Search className="absolute left-3.5 top-3.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search lab, hospital, locality (e.g. Vijay Nagar, MRI, CBC)..."
                className="mc-input pl-10 min-h-[44px]"
              />
            </div>

            <div className="md:col-span-3">
              <select
                value={city}
                onChange={(e) => setCity(e.target.value)}
                aria-label="Filter by city"
                className="mc-input min-h-[44px]"
              >
                <option value="all">All Cities</option>
                {cities.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name} {c.isLaunchCity ? '(Launch City)' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-3">
              <select
                value={partnerType}
                onChange={(e) => setPartnerType(e.target.value)}
                aria-label="Filter by facility type"
                className="mc-input min-h-[44px]"
              >
                {PARTNER_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 mr-1">
                <Filter className="h-3.5 w-3.5" />
                Discount Tier:
              </span>
              {CATEGORY_FILTERS.map((f) => {
                const active = category === f.value;
                return (
                  <button
                    key={f.value}
                    type="button"
                    onClick={() => setCategory(f.value)}
                    className={`rounded-full border px-3 py-1.5 text-xs font-bold transition min-h-[34px] ${
                      active
                        ? 'border-brand-600 bg-brand-600 text-white shadow-sm'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>

            {hasActiveFilter && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-brand-700 hover:text-brand-800"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Filters
              </button>
            )}
          </div>
        </div>

        {/* Error State */}
        {error && (
          <div className="mc-card border-rose-200 bg-rose-50 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-2.5 text-sm text-rose-800">
              <AlertCircle className="h-5 w-5 shrink-0 text-rose-600 mt-0.5" />
              <div>
                <div className="font-bold">Could not load Indore partners</div>
                <div className="text-xs text-rose-700">{error}</div>
              </div>
            </div>
            <button onClick={loadCatalog} className="mc-btn-secondary shrink-0">
              <RefreshCw className="h-4 w-4" />
              Retry
            </button>
          </div>
        )}

        {/* Partner Directory Grid */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xl font-bold text-slate-900">
              Partner Facilities{' '}
              {!loading && (
                <span className="text-sm font-semibold text-slate-500 tabular-nums">
                  ({filteredPartners.length} of {activePartnerCount} shown)
                </span>
              )}
            </h2>
          </div>

          {loading ? (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="mc-card p-5 h-60 animate-pulse space-y-3">
                  <div className="h-5 w-28 rounded-full bg-slate-200" />
                  <div className="h-6 w-4/5 rounded bg-slate-200" />
                  <div className="h-4 w-full rounded bg-slate-100" />
                  <div className="h-10 w-full rounded bg-slate-100" />
                </div>
              ))}
            </div>
          ) : filteredPartners.length === 0 ? (
            <div className="mc-card p-8 text-center space-y-3">
              <Building2 className="mx-auto h-10 w-10 text-slate-300" />
              <div className="font-display text-lg font-bold text-slate-900">
                No partners match the selected filter
              </div>
              <p className="text-sm text-slate-600 max-w-md mx-auto">
                Reset filters to view all active MediConnect partner facilities.
              </p>
              {hasActiveFilter && (
                <button type="button" onClick={resetFilters} className="mc-btn-secondary">
                  <RotateCcw className="h-4 w-4" />
                  Reset Filters
                </button>
              )}
            </div>
          ) : (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {filteredPartners.map((partner) => (
                <ReactiveSpotlightCard
                  key={partner.id}
                  className="p-5 flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-700">
                        {TYPE_BADGE[partner.partnerType] || partner.partnerType}
                      </span>
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700">
                        <MapPin className="h-3.5 w-3.5" />
                        {partner.city}
                      </span>
                    </div>

                    <h3 className="mt-3 font-display text-lg font-bold text-slate-900 leading-snug">
                      {partner.name}
                    </h3>
                    <p className="mt-1 text-xs text-slate-600 leading-relaxed">{partner.address}</p>

                    {/* Approved discounts */}
                    <div className="mt-3.5 flex flex-wrap gap-1.5">
                      {partner.pathologyDiscountPct !== null && (
                        <span className="rounded-lg border border-brand-200 bg-brand-50 px-2 py-0.5 text-[11px] font-bold text-brand-700 tabular-nums">
                          Pathology {partner.pathologyDiscountPct}%
                        </span>
                      )}
                      {partner.radiologyDiscountPct !== null && (
                        <span className="rounded-lg border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-bold text-sky-700 tabular-nums">
                          Radiology {partner.radiologyDiscountPct}%
                        </span>
                      )}
                      {partner.cardiacDiscountPct !== null && (
                        <span className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-bold text-rose-700 tabular-nums">
                          Cardiac {partner.cardiacDiscountPct}%
                        </span>
                      )}
                      {partner.ipdDiscountPct !== null && (
                        <span className="rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-bold text-indigo-700 tabular-nums">
                          Admission {partner.ipdDiscountPct}%
                        </span>
                      )}
                    </div>

                    {partner.servicesOffered.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-1">
                        {partner.servicesOffered.slice(0, 5).map((svc) => (
                          <span
                            key={svc}
                            className="inline-flex items-center gap-1 rounded-md bg-slate-50 border border-slate-200/70 px-2 py-0.5 text-[10px] font-medium text-slate-600"
                          >
                            <Tag className="h-2.5 w-2.5 text-slate-400" />
                            {svc}
                          </span>
                        ))}
                      </div>
                    )}

                    {partner.discountNotes && (
                      <p className="mt-2.5 text-[11px] text-slate-500 leading-relaxed">
                        {partner.discountNotes}
                      </p>
                    )}
                  </div>

                  <div className="mt-4 pt-3.5 border-t border-slate-100 flex items-center justify-between gap-2 text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1 truncate">
                      <Clock className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      {partner.timings}
                    </span>
                    <a
                      href={`tel:${partner.phone.replace(/\s+/g, '')}`}
                      className="inline-flex items-center gap-1 font-semibold text-slate-700 hover:text-brand-700 shrink-0 tabular-nums"
                    >
                      <Phone className="h-3.5 w-3.5 text-brand-600" />
                      {partner.phone}
                    </a>
                  </div>
                </ReactiveSpotlightCard>
              ))}
            </div>
          )}
        </section>

        {/* Honest Service Catalog & Approved Discount Table */}
        <section className="space-y-4 pt-4">
          <div>
            <h2 className="font-display text-2xl font-extrabold text-slate-900">
              Diagnostic Service Catalog &amp; Approved Discounts
            </h2>
            <p className="text-sm text-slate-600">
              Indicative partner tariffs and member savings across approved categories. Final billing depends on the selected partner&apos;s published rate card.
            </p>
          </div>

          {loading ? (
            <div className="mc-card p-6 h-48 animate-pulse" />
          ) : filteredServices.length === 0 ? (
            <div className="mc-card p-6 text-sm text-slate-600">
              No diagnostic services match your current search or category filter.
            </div>
          ) : (
            <div className="mc-card overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/90">
                    <th className="px-5 py-3.5 font-bold text-slate-700">Service / Test</th>
                    <th className="px-5 py-3.5 font-bold text-slate-700">Category</th>
                    <th className="px-5 py-3.5 font-bold text-slate-700 text-right">Standard Tariff</th>
                    <th className="px-5 py-3.5 font-bold text-slate-700 text-right">Approved Discount</th>
                    <th className="px-5 py-3.5 font-bold text-slate-700 text-right">Est. Member Price</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredServices.map((svc) => {
                    const discountAmt = Math.round((svc.standardPricePaise * svc.discountPct) / 100);
                    const memberPrice = Math.max(0, svc.standardPricePaise - discountAmt);
                    return (
                      <tr key={svc.id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3.5">
                          <div className="font-semibold text-slate-900">{svc.name}</div>
                          {svc.description && (
                            <div className="text-xs text-slate-500 mt-0.5">{svc.description}</div>
                          )}
                        </td>
                        <td className="px-5 py-3.5">
                          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-700">
                            {svc.category.replace('_', ' ')}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-right text-slate-500 line-through tabular-nums">
                          {svc.standardPricePaise > 0 ? formatINR(svc.standardPricePaise) : 'As per bill'}
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <span className="rounded-lg bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-xs font-extrabold text-emerald-700 tabular-nums">
                            {svc.discountPct}% OFF
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-right font-extrabold text-slate-900 tabular-nums">
                          {svc.standardPricePaise > 0 ? formatINR(memberPrice) : `${svc.discountPct}% off bill`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
