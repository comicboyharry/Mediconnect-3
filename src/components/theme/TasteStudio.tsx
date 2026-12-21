'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Palette, RotateCcw, Shuffle, Sparkles, Waves, X } from 'lucide-react';
import {
  PATTERN_OPTIONS,
  TASTE_OPTIONS,
  useTheme,
  type PatternId,
} from './ThemeProvider';

export function TasteStudioButton({ compact = false }: { compact?: boolean }) {
  const {
    taste,
    pattern,
    fx,
    setTaste,
    setPattern,
    setFx,
    randomizeTaste,
    resetTheme,
    activeTaste,
  } = useTheme();
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) return;
    const prevActive = document.activeElement as HTMLElement | null;
    closeBtnRef.current?.focus();

    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setOpen(false);
        return;
      }
      if (e.key === 'Tab' && dialogRef.current) {
        const focusables = dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'
        );
        if (focusables.length === 0) return;
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    }

    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      (triggerRef.current ?? prevActive)?.focus();
    };
  }, [open]);

  const dialog = open && mounted
    ? createPortal(
        <div
          className="no-print fixed inset-0 z-[70] flex items-start justify-end p-3 sm:p-5 bg-slate-950/35 backdrop-blur-[2px]"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
        >
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-label="Theme and Taste Studio"
            className="mc-studio-panel mt-14 sm:mt-16 w-full max-w-[370px] max-h-[84vh] overflow-y-auto p-4 space-y-4 animate-badge-pop"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-brand-700">
                  <Sparkles className="h-3.5 w-3.5" />
                  Taste Studio · {TASTE_OPTIONS.length} Presets
                </div>
                <p className="text-xs mc-muted mt-0.5">
                  Instant live theme, halftone dot textures &amp; motion mode.
                </p>
              </div>
              <button
                ref={closeBtnRef}
                type="button"
                onClick={() => setOpen(false)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl mc-muted hover:bg-slate-500/15"
                aria-label="Close theme studio"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Taste swatches */}
            <div className="grid grid-cols-2 gap-2">
              {TASTE_OPTIONS.map((opt) => {
                const selected = taste === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setTaste(opt.id)}
                    className={`mc-swatch-tile group relative text-left p-2.5 transition min-h-[44px] ${
                      selected ? 'mc-swatch-active' : ''
                    }`}
                  >
                    <div
                      className="h-9 w-full rounded-lg relative overflow-hidden border border-black/10"
                      style={{ background: opt.swatchBg }}
                    >
                      <div
                        className="absolute inset-0"
                        style={{
                          backgroundImage: `radial-gradient(${opt.dotColor} 1.4px, transparent 1.5px)`,
                          backgroundSize: opt.comic ? '8px 8px' : '11px 11px',
                        }}
                      />
                      <span
                        className="absolute bottom-1.5 left-1.5 h-3.5 w-10 rounded-full shadow-sm"
                        style={{ background: opt.swatchAccent }}
                      />
                      {opt.comic && !selected && (
                        <span className="absolute top-1 right-1 rounded bg-slate-900 px-1 py-0.5 text-[8px] font-extrabold uppercase tracking-wider text-amber-300">
                          DOTS
                        </span>
                      )}
                      {selected && (
                        <span className="absolute top-1 right-1 flex h-4 w-4 items-center justify-center rounded-full bg-brand-700 text-white shadow">
                          <Check className="h-2.5 w-2.5" />
                        </span>
                      )}
                    </div>
                    <div className="mt-1.5 flex items-center justify-between gap-1">
                      <span className="text-xs font-extrabold truncate">{opt.shortName}</span>
                      <span className="text-[9px] font-bold uppercase tracking-wider mc-muted">
                        {opt.badge}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Backdrop Pattern Mixer */}
            <div className="space-y-1.5 pt-1 border-t mc-divider">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-extrabold uppercase tracking-wider mc-muted">
                  Backdrop Texture
                </span>
                <span className="text-[10px] font-semibold mc-muted">Mix freely</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {PATTERN_OPTIONS.map((p) => {
                  const active = pattern === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setPattern(p.id as PatternId)}
                      title={p.hint}
                      className={`rounded-full border px-3 py-1.5 text-[11px] font-bold transition min-h-[36px] ${
                        active ? 'mc-pill-active' : 'mc-pill-idle'
                      }`}
                    >
                      {p.name}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Reactive Motion + Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t mc-divider">
              <button
                type="button"
                aria-pressed={fx === 'full'}
                onClick={() => setFx(fx === 'full' ? 'calm' : 'full')}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-bold transition min-h-[36px] ${
                  fx === 'full' ? 'mc-pill-active' : 'mc-pill-idle'
                }`}
              >
                <Waves className="h-3.5 w-3.5" />
                {fx === 'full' ? 'Reactive FX: On' : 'Reactive FX: Calm'}
              </button>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={randomizeTaste}
                  title="Try a random taste"
                  className="inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-[11px] font-bold mc-pill-idle min-h-[36px]"
                >
                  <Shuffle className="h-3 w-3" />
                  Surprise
                </button>
                <button
                  type="button"
                  onClick={resetTheme}
                  title="Reset to default theme"
                  className="inline-flex items-center justify-center rounded-full border h-9 w-9 mc-pill-idle"
                  aria-label="Reset theme to default"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )
    : null;

  return (
    <div className="relative no-print">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="Open theme and taste studio"
        className={`mc-taste-trigger inline-flex items-center justify-center gap-1.5 font-bold transition ${
          compact ? 'min-h-[44px] min-w-[44px] px-2.5' : 'min-h-[38px] px-3 py-1.5 text-xs'
        }`}
      >
        <span
          className="h-3.5 w-3.5 rounded-full ring-1 ring-black/15 shrink-0"
          style={{ background: activeTaste.swatchAccent }}
        />
        {!compact && <span className="max-w-[78px] truncate">{activeTaste.shortName}</span>}
        <Palette className="h-3.5 w-3.5 opacity-85 shrink-0" />
      </button>
      {dialog}
    </div>
  );
}

export function QuickTasteBar() {
  const { taste, setTaste, pattern, setPattern } = useTheme();

  return (
    <div className="mc-taste-bar rounded-2xl p-3 sm:p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
      <div className="flex items-center gap-2 shrink-0">
        <span
          className="flex h-8 w-8 items-center justify-center rounded-lg text-white shadow-sm"
          style={{ background: 'var(--mc-primary-grad)' }}
        >
          <Palette className="h-4 w-4" />
        </span>
        <div>
          <div className="text-[11px] font-extrabold uppercase tracking-wider leading-none">
            {TASTE_OPTIONS.length} Live Theme Tastes
          </div>
          <div className="text-[10px] mc-muted mt-0.5">
            Mix palettes with Comic / Riso / Burst textures
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {TASTE_OPTIONS.map((opt) => {
          const active = taste === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              aria-pressed={active}
              onClick={() => setTaste(opt.id)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-2 text-xs font-bold transition min-h-[40px] ${
                active ? 'mc-pill-active scale-[1.02]' : 'mc-pill-idle'
              }`}
            >
              <span
                className="h-3 w-3 rounded-full border border-black/15 shrink-0"
                style={{ background: opt.swatchAccent }}
              />
              {opt.shortName}
            </button>
          );
        })}

        <button
          type="button"
          aria-pressed={pattern === 'halftone'}
          onClick={() => setPattern(pattern === 'halftone' ? 'auto' : 'halftone')}
          className={`inline-flex items-center gap-1 rounded-full border px-3 py-2 text-xs font-extrabold transition min-h-[40px] ${
            pattern === 'halftone' ? 'mc-pill-comic' : 'mc-pill-idle'
          }`}
        >
          <Sparkles className="h-3 w-3" />
          {pattern === 'halftone' ? 'Halftone: ON' : '+ Comic Dots'}
        </button>

        <button
          type="button"
          aria-pressed={pattern === 'risograph'}
          onClick={() => setPattern(pattern === 'risograph' ? 'auto' : 'risograph')}
          className={`inline-flex items-center gap-1 rounded-full border px-3 py-2 text-xs font-extrabold transition min-h-[40px] ${
            pattern === 'risograph' ? 'mc-pill-active' : 'mc-pill-idle'
          }`}
        >
          {pattern === 'risograph' ? 'Riso: ON' : '+ Riso Dots'}
        </button>

        <button
          type="button"
          aria-pressed={pattern === 'speedburst'}
          onClick={() => setPattern(pattern === 'speedburst' ? 'auto' : 'speedburst')}
          className={`inline-flex items-center gap-1 rounded-full border px-3 py-2 text-xs font-extrabold transition min-h-[40px] ${
            pattern === 'speedburst' ? 'mc-pill-active' : 'mc-pill-idle'
          }`}
        >
          {pattern === 'speedburst' ? 'Burst: ON' : '+ Speed Burst'}
        </button>
      </div>
    </div>
  );
}
