'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowRight, CheckCircle2, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { useTheme } from '@/components/theme/ThemeProvider';

/**
 * Global ambient aurora orbs + halftone dot overlay + pointer-tracked spotlight +
 * GPU-composited scroll progress ribbon. Automatically calms down on touch/reduced-motion.
 */
export function ReactiveCursorGlow() {
  const { fx } = useTheme();
  const progressRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let rafId = 0;
    let latestX = 50;
    let latestY = 20;

    function updatePointer(e: PointerEvent) {
      if (e.pointerType === 'touch' || fx === 'calm') return;
      latestX = Math.round((e.clientX / Math.max(1, window.innerWidth)) * 100);
      latestY = Math.round((e.clientY / Math.max(1, window.innerHeight)) * 100);
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        document.documentElement.style.setProperty('--mc-cursor-x', `${latestX}%`);
        document.documentElement.style.setProperty('--mc-cursor-y', `${latestY}%`);
        rafId = 0;
      });
    }

    function updateScroll() {
      const el = progressRef.current;
      if (!el) return;
      const doc = document.documentElement;
      const max = Math.max(1, doc.scrollHeight - window.innerHeight);
      const pct = Math.min(1, Math.max(0, window.scrollY / max));
      el.style.transform = `scaleX(${pct})`;
    }

    window.addEventListener('pointermove', updatePointer, { passive: true });
    window.addEventListener('scroll', updateScroll, { passive: true });
    updateScroll();

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', updatePointer);
      window.removeEventListener('scroll', updateScroll);
    };
  }, [fx]);

  return (
    <>
      <div className="no-print mc-scroll-rail" aria-hidden="true">
        <div ref={progressRef} className="mc-scroll-fill" />
      </div>
      <div className="no-print mc-backdrop-layer" aria-hidden="true">
        <div className="mc-aurora-orb mc-aurora-orb-1" />
        <div className="mc-aurora-orb mc-aurora-orb-2" />
        <div className="mc-aurora-orb mc-aurora-orb-3" />
        <div className="mc-pattern-layer" />
        <div className="mc-spotlight-layer" />
      </div>
    </>
  );
}

/**
 * Interactive 3D tilt + holographic foil shimmer + cursor spotlight card wrapper.
 * Safely flattens on touch release, calm FX mode, and print.
 */
export function ReactiveTiltCard({
  children,
  className = '',
  maxTilt = 8,
  ring = false,
}: {
  children: React.ReactNode;
  className?: string;
  maxTilt?: number;
  ring?: boolean;
}) {
  const { fx } = useTheme();
  const ref = useRef<HTMLDivElement | null>(null);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, gx: 50, gy: 50, active: false });

  function handleMove(e: React.PointerEvent<HTMLDivElement>) {
    if (fx === 'calm' || e.pointerType === 'touch') return;
    const node = ref.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    const px = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const py = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    setTilt({
      rx: (0.5 - py) * maxTilt * 2,
      ry: (px - 0.5) * maxTilt * 2,
      gx: Math.round(px * 100),
      gy: Math.round(py * 100),
      active: true,
    });
  }

  function handleLeave() {
    setTilt({ rx: 0, ry: 0, gx: 50, gy: 50, active: false });
  }

  return (
    <div style={{ perspective: '1100px' }} className={`mc-tilt-wrap ${className}`}>
      <div
        ref={ref}
        onPointerMove={handleMove}
        onPointerLeave={handleLeave}
        style={{
          transform:
            fx === 'full' && tilt.active
              ? `rotateX(${tilt.rx.toFixed(2)}deg) rotateY(${tilt.ry.toFixed(2)}deg) scale3d(1.015, 1.015, 1.015)`
              : 'rotateX(0deg) rotateY(0deg) scale3d(1, 1, 1)',
          transition: tilt.active
            ? 'transform 90ms ease-out'
            : 'transform 450ms cubic-bezier(0.22, 1, 0.36, 1)',
          ['--glare-x' as string]: `${tilt.gx}%`,
          ['--glare-y' as string]: `${tilt.gy}%`,
        }}
        className={`relative mc-tilt-inner mc-shimmer-card ${ring ? 'mc-ring-card' : ''} ${tilt.active ? 'mc-tilt-active' : ''}`}
      >
        <div className="relative z-[2]">{children}</div>
        <div className="no-print mc-holo-foil" aria-hidden="true" />
      </div>
    </div>
  );
}

/**
 * Interactive card that tracks cursor with a radial gradient spotlight & border highlight.
 * Automatically transforms into snappy Ben-Day comic pop shadow in Comic Halftone taste.
 */
export function ReactiveSpotlightCard({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const { fx } = useTheme();
  const ref = useRef<HTMLDivElement | null>(null);

  function onMove(e: React.PointerEvent<HTMLDivElement>) {
    if (fx === 'calm' || e.pointerType === 'touch') return;
    const node = ref.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    node.style.setProperty('--card-x', `${Math.round(((e.clientX - rect.left) / rect.width) * 100)}%`);
    node.style.setProperty('--card-y', `${Math.round(((e.clientY - rect.top) / rect.height) * 100)}%`);
  }

  return (
    <div
      ref={ref}
      onPointerMove={onMove}
      className={`mc-card mc-reactive-card relative overflow-hidden ${className}`}
    >
      <div className="no-print mc-reactive-card-glow" aria-hidden="true" />
      <div className="no-print mc-reactive-card-dots" aria-hidden="true" />
      <div className="relative z-[1] h-full flex flex-col justify-between">{children}</div>
    </div>
  );
}

/**
 * Lightweight IntersectionObserver scroll reveal (instant-visible fallback for reduced motion).
 */
export function ScrollReveal({
  children,
  delayMs = 0,
  className = '',
}: {
  children: React.ReactNode;
  delayMs?: number;
  className?: string;
}) {
  const { fx } = useTheme();
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (fx === 'calm') {
      setVisible(true);
      return;
    }
    const node = ref.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.08, rootMargin: '0px 0px -30px 0px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [fx]);

  return (
    <div
      ref={ref}
      style={{ transitionDelay: fx === 'full' ? `${delayMs}ms` : '0ms' }}
      className={`mc-reveal ${visible ? 'mc-reveal-in' : ''} ${className}`}
    >
      {children}
    </div>
  );
}

interface DiscountItem {
  category: string;
  label: string;
  pct: number;
  defaultBill: number;
  example: string;
  gradient: string;
}

/**
 * Fine-pointer magnetic spring button/link (gracefully falls back to tactile :active press on touch).
 */
export function MagneticLink({
  href,
  className = '',
  children,
}: {
  href: string;
  className?: string;
  children: React.ReactNode;
}) {
  const { fx } = useTheme();
  const ref = useRef<HTMLAnchorElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || fx === 'calm') return;
    if (typeof window === 'undefined') return;
    if (!window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    let raf = 0;
    const onMove = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      const x = (e.clientX - r.left - r.width / 2) * 0.16;
      const y = (e.clientY - r.top - r.height / 2) * 0.18;
      window.cancelAnimationFrame(raf);
      raf = window.requestAnimationFrame(() => {
        el.style.setProperty('--mx', `${x.toFixed(1)}px`);
        el.style.setProperty('--my', `${y.toFixed(1)}px`);
      });
    };
    const onLeave = () => {
      window.cancelAnimationFrame(raf);
      el.style.setProperty('--mx', '0px');
      el.style.setProperty('--my', '0px');
    };

    el.addEventListener('pointermove', onMove, { passive: true });
    el.addEventListener('pointerleave', onLeave, { passive: true });
    return () => {
      window.cancelAnimationFrame(raf);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerleave', onLeave);
    };
  }, [fx]);

  return (
    <Link ref={ref} href={href} className={`mc-mag-btn ${className}`}>
      {children}
    </Link>
  );
}

/**
 * Interactive approved-discount pill strip + live bill slider showing exact instant savings.
 */
export function InteractiveDiscountExplorer({
  items,
  passFeePaise = 49900,
}: {
  items: DiscountItem[];
  passFeePaise?: number;
}) {
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [bill, setBill] = useState(items[0]?.defaultBill ?? 2000);
  const [milestonePulse, setMilestonePulse] = useState(false);
  const wasPaidForRef = useRef(false);

  const active = items[selectedIdx] ?? items[0];
  const saving = active ? Math.round((bill * active.pct) / 100) : 0;
  const finalBill = Math.max(0, bill - saving);
  const passFeeRupees = Math.round(passFeePaise / 100);
  const paidFor = saving >= passFeeRupees;

  useEffect(() => {
    if (paidFor && !wasPaidForRef.current) {
      setMilestonePulse(true);
      const timer = window.setTimeout(() => setMilestonePulse(false), 660);
      wasPaidForRef.current = true;
      return () => window.clearTimeout(timer);
    }
    wasPaidForRef.current = paidFor;
  }, [paidFor]);

  if (!active) return null;

  function selectItem(idx: number) {
    setSelectedIdx(idx);
    const next = items[idx];
    if (next) setBill(next.defaultBill);
  }

  return (
    <div className="mc-card mc-reactive-card p-4 sm:p-5 space-y-4 overflow-hidden relative">
      <div className="no-print mc-reactive-card-dots" aria-hidden="true" />
      <div className="relative z-[1] flex flex-wrap gap-2">
        {items.map((item, idx) => {
          const isActive = idx === selectedIdx;
          return (
            <button
              key={item.category}
              type="button"
              onClick={() => selectItem(idx)}
              className={`group inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold transition min-h-[38px] ${
                isActive
                  ? 'mc-pill-active scale-[1.03] shadow-sm'
                  : 'mc-pill-idle hover:-translate-y-0.5'
              }`}
            >
              <span
                className="rounded-md px-1.5 py-0.5 text-[11px] font-extrabold text-white tabular-nums"
                style={{ background: item.gradient }}
              >
                {item.pct}% OFF
              </span>
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      <div className="relative z-[1] grid gap-4 sm:grid-cols-12 items-center pt-1 border-t mc-divider">
        <div className="sm:col-span-7 space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-bold flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-brand-500" />
              Try a sample {active.label} bill ({active.example})
            </span>
            <span className="font-display text-sm font-extrabold tabular-nums">
              ₹{bill.toLocaleString('en-IN')}
            </span>
          </div>
          <input
            type="range"
            min={500}
            max={active.category === 'IPD_Admission' ? 50000 : 15000}
            step={active.category === 'IPD_Admission' ? 500 : 100}
            value={bill}
            onChange={(e) => setBill(Number(e.target.value))}
            aria-label={`Sample ${active.label} bill amount in rupees`}
            className="mc-range w-full"
          />
          <div className="h-2.5 w-full rounded-full overflow-hidden bg-slate-500/15 flex">
            <div
              className="h-full transition-all duration-300"
              style={{
                width: `${100 - active.pct}%`,
                background: 'linear-gradient(90deg, #64748b 0%, #475569 100%)',
              }}
            />
            <div
              className="h-full transition-all duration-300"
              style={{
                width: `${active.pct}%`,
                background: active.gradient,
              }}
            />
          </div>
        </div>

        <div
          className={`sm:col-span-5 flex items-center justify-between gap-3 rounded-xl border mc-subsurface p-3 ${
            milestonePulse ? 'mc-milestone-hit' : ''
          }`}
        >
          <div>
            <div className="text-[10px] font-extrabold uppercase tracking-wider mc-muted">
              You Pay at Desk
            </div>
            <div className="font-display text-lg font-extrabold tabular-nums">
              ₹{finalBill.toLocaleString('en-IN')}
            </div>
            <div className="inline-flex flex-wrap items-center gap-1.5 text-[11px] font-bold text-emerald-700 tabular-nums">
              <CheckCircle2 className="h-3 w-3 shrink-0" />
              <span>Save ₹{saving.toLocaleString('en-IN')} ({active.pct}%)</span>
              {paidFor && (
                <span className="rounded-full bg-emerald-700 px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-white">
                  Pass Paid!
                </span>
              )}
            </div>
          </div>
          <Link
            href="/partners"
            className="mc-btn-secondary py-2 px-3 text-[11px] shrink-0"
          >
            Find Lab
            <ArrowRight className="h-3 w-3" />
          </Link>
        </div>
      </div>
    </div>
  );
}
