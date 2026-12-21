'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

export type TasteId =
  | 'clinical-aurora'
  | 'comic-halftone'
  | 'risograph-manga'
  | 'midnight-cyber'
  | 'sunset-coral'
  | 'emerald-bento'
  | 'royal-violet'
  | 'editorial-newsprint'
  | 'liquid-pearl'
  | 'high-contrast-aaa';

export type PatternId =
  | 'auto'
  | 'halftone'
  | 'risograph'
  | 'dots'
  | 'speedburst'
  | 'grid'
  | 'mesh'
  | 'none';
export type FxMode = 'full' | 'calm';

export interface TasteOption {
  id: TasteId;
  name: string;
  shortName: string;
  tagline: string;
  badge: string;
  swatchBg: string;
  swatchAccent: string;
  dotColor: string;
  dark?: boolean;
  comic?: boolean;
}

export interface PatternOption {
  id: PatternId;
  name: string;
  hint: string;
}

export const TASTE_OPTIONS: TasteOption[] = [
  {
    id: 'clinical-aurora',
    name: 'Clinical Aurora',
    shortName: 'Aurora',
    tagline: 'Fresh teal-to-sky mesh & soft glowing cards',
    badge: 'Default',
    swatchBg: 'linear-gradient(135deg, #f0fdfa 0%, #dbeafe 55%, #ccfbf1 100%)',
    swatchAccent: 'linear-gradient(135deg, #0d9488 0%, #0284c7 100%)',
    dotColor: 'rgba(13, 148, 136, 0.35)',
  },
  {
    id: 'comic-halftone',
    name: 'Comic Halftone',
    shortName: 'Comic Dots',
    tagline: 'Ben-Day pop dots, bold ink frames & snap shadows',
    badge: 'Pop Art',
    swatchBg: 'linear-gradient(135deg, #fef9c3 0%, #fffdf4 45%, #cffafe 100%)',
    swatchAccent: 'linear-gradient(135deg, #0f766e 0%, #0e7490 55%, #b45309 100%)',
    dotColor: 'rgba(15, 23, 42, 0.42)',
    comic: true,
  },
  {
    id: 'risograph-manga',
    name: 'Risograph Manga',
    shortName: 'Risograph',
    tagline: 'Uncoated cotton paper + cobalt & crimson offset dots',
    badge: 'Duotone',
    swatchBg: 'linear-gradient(135deg, #f6f1ea 0%, #fffdf9 50%, #fce7f3 100%)',
    swatchAccent: 'linear-gradient(135deg, #1d4ed8 0%, #be123c 100%)',
    dotColor: 'rgba(29, 78, 216, 0.36)',
    comic: true,
  },
  {
    id: 'midnight-cyber',
    name: 'Midnight Glass',
    shortName: 'Midnight',
    tagline: 'Dark obsidian slate with luminous teal-violet glow',
    badge: 'Dark',
    swatchBg: 'linear-gradient(135deg, #060b16 0%, #0f172a 55%, #134e4a 100%)',
    swatchAccent: 'linear-gradient(135deg, #2dd4bf 0%, #38bdf8 55%, #818cf8 100%)',
    dotColor: 'rgba(45, 212, 191, 0.35)',
    dark: true,
  },
  {
    id: 'sunset-coral',
    name: 'Sunset Editorial',
    shortName: 'Sunset',
    tagline: 'Warm peach-rose gradients paired with clinic teal',
    badge: 'Warm',
    swatchBg: 'linear-gradient(135deg, #fff7ed 0%, #ffe4e6 55%, #f0fdfa 100%)',
    swatchAccent: 'linear-gradient(135deg, #c2410c 0%, #be123c 58%, #0f766e 100%)',
    dotColor: 'rgba(194, 65, 12, 0.30)',
  },
  {
    id: 'emerald-bento',
    name: 'Emerald Fintech',
    shortName: 'Emerald',
    tagline: 'Swiss precision grid with crisp mint-forest tones',
    badge: 'Fintech',
    swatchBg: 'linear-gradient(135deg, #ecfdf5 0%, #d1fae5 52%, #f0fdf4 100%)',
    swatchAccent: 'linear-gradient(135deg, #047857 0%, #0f766e 100%)',
    dotColor: 'rgba(4, 120, 87, 0.32)',
  },
  {
    id: 'royal-violet',
    name: 'Royal Prism',
    shortName: 'Prism',
    tagline: 'Indigo-to-violet aurora with iridescent foil sheen',
    badge: 'Holo',
    swatchBg: 'linear-gradient(135deg, #f5f3ff 0%, #e0e7ff 55%, #ecfeff 100%)',
    swatchAccent: 'linear-gradient(135deg, #4f46e5 0%, #6d28d9 55%, #0369a1 100%)',
    dotColor: 'rgba(79, 70, 229, 0.32)',
  },
  {
    id: 'editorial-newsprint',
    name: 'Editorial Newsprint',
    shortName: 'Editorial',
    tagline: 'Archival alabaster, charcoal ink & AAA forest/oxblood',
    badge: 'Classic',
    swatchBg: 'linear-gradient(135deg, #f3efe6 0%, #fcfbf7 60%, #e7e2d5 100%)',
    swatchAccent: 'linear-gradient(135deg, #1e4d45 0%, #7c2d12 100%)',
    dotColor: 'rgba(45, 43, 38, 0.28)',
  },
  {
    id: 'liquid-pearl',
    name: 'Liquid Pearl',
    shortName: 'Pearl',
    tagline: 'Calm frosted pearl glass with ocean-sky depth',
    badge: 'Glass',
    swatchBg: 'linear-gradient(135deg, #f2f6fa 0%, #e0f2fe 55%, #f8fafc 100%)',
    swatchAccent: 'linear-gradient(135deg, #0e7490 0%, #1d4ed8 100%)',
    dotColor: 'rgba(14, 116, 144, 0.25)',
  },
  {
    id: 'high-contrast-aaa',
    name: 'High Contrast AAA',
    shortName: 'AAA High',
    tagline: '21:1 ink contrast for seniors & bright daylight QR',
    badge: 'AAA',
    swatchBg: 'linear-gradient(135deg, #ffffff 0%, #f5f7fa 100%)',
    swatchAccent: 'linear-gradient(135deg, #003366 0%, #000000 100%)',
    dotColor: 'transparent',
  },
];

export const PATTERN_OPTIONS: PatternOption[] = [
  { id: 'auto', name: 'Auto', hint: 'Matches selected taste' },
  { id: 'halftone', name: 'Comic Dots', hint: 'Ben-Day offset halftone' },
  { id: 'risograph', name: 'Riso Duotone', hint: 'Dual-drum offset dots' },
  { id: 'speedburst', name: 'Speed Burst', hint: 'Comic action radial lines' },
  { id: 'dots', name: 'Dot Matrix', hint: 'Crisp micro-dot field' },
  { id: 'grid', name: 'Blueprint', hint: 'Subtle architectural grid' },
  { id: 'mesh', name: 'Pure Aurora', hint: 'Smooth color gradients' },
  { id: 'none', name: 'Clean', hint: 'Flat minimal canvas' },
];

const VALID_TASTES = new Set<TasteId>(TASTE_OPTIONS.map((t) => t.id));
const VALID_PATTERNS = new Set<PatternId>(PATTERN_OPTIONS.map((p) => p.id));

interface ThemeContextValue {
  taste: TasteId;
  pattern: PatternId;
  fx: FxMode;
  setTaste: (taste: TasteId) => void;
  setPattern: (pattern: PatternId) => void;
  setFx: (fx: FxMode) => void;
  randomizeTaste: () => void;
  resetTheme: () => void;
  activeTaste: TasteOption;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function applyDomAttributes(taste: TasteId, pattern: PatternId, fx: FxMode) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-taste', taste);
  root.setAttribute('data-pattern', pattern);
  root.setAttribute('data-fx', fx);
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [taste, setTasteState] = useState<TasteId>('clinical-aurora');
  const [pattern, setPatternState] = useState<PatternId>('auto');
  const [fx, setFxState] = useState<FxMode>('full');

  useEffect(() => {
    try {
      const savedTaste = localStorage.getItem('mc_taste') as TasteId | null;
      const savedPattern = localStorage.getItem('mc_pattern') as PatternId | null;
      const savedFx = localStorage.getItem('mc_fx') as FxMode | null;

      const nextTaste: TasteId = savedTaste && VALID_TASTES.has(savedTaste) ? savedTaste : 'clinical-aurora';
      const nextPattern: PatternId = savedPattern && VALID_PATTERNS.has(savedPattern) ? savedPattern : 'auto';
      const prefersReduced =
        typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      const nextFx: FxMode =
        savedFx === 'calm' || savedFx === 'full' ? savedFx : prefersReduced ? 'calm' : 'full';

      setTasteState(nextTaste);
      setPatternState(nextPattern);
      setFxState(nextFx);
      applyDomAttributes(nextTaste, nextPattern, nextFx);
    } catch {
      applyDomAttributes('clinical-aurora', 'auto', 'full');
    }
  }, []);

  const setTaste = useCallback(
    (next: TasteId) => {
      setTasteState(next);
      try {
        localStorage.setItem('mc_taste', next);
      } catch {
        // ignore storage restrictions
      }
      applyDomAttributes(next, pattern, fx);
    },
    [pattern, fx]
  );

  const setPattern = useCallback(
    (next: PatternId) => {
      setPatternState(next);
      try {
        localStorage.setItem('mc_pattern', next);
      } catch {
        // ignore
      }
      applyDomAttributes(taste, next, fx);
    },
    [taste, fx]
  );

  const setFx = useCallback(
    (next: FxMode) => {
      setFxState(next);
      try {
        localStorage.setItem('mc_fx', next);
      } catch {
        // ignore
      }
      applyDomAttributes(taste, pattern, next);
    },
    [taste, pattern]
  );

  const randomizeTaste = useCallback(() => {
    const others = TASTE_OPTIONS.filter((o) => o.id !== taste);
    const pick = others[Math.floor(Math.random() * others.length)] ?? TASTE_OPTIONS[0]!;
    setTasteState(pick.id);
    setPatternState('auto');
    try {
      localStorage.setItem('mc_taste', pick.id);
      localStorage.setItem('mc_pattern', 'auto');
    } catch {
      // ignore
    }
    applyDomAttributes(pick.id, 'auto', fx);
  }, [taste, fx]);

  const resetTheme = useCallback(() => {
    const prefersReduced =
      typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const defaultFx: FxMode = prefersReduced ? 'calm' : 'full';
    setTasteState('clinical-aurora');
    setPatternState('auto');
    setFxState(defaultFx);
    try {
      localStorage.setItem('mc_taste', 'clinical-aurora');
      localStorage.setItem('mc_pattern', 'auto');
      localStorage.setItem('mc_fx', defaultFx);
    } catch {
      // ignore
    }
    applyDomAttributes('clinical-aurora', 'auto', defaultFx);
  }, []);

  const activeTaste = useMemo(
    () => TASTE_OPTIONS.find((t) => t.id === taste) ?? TASTE_OPTIONS[0]!,
    [taste]
  );

  const value = useMemo(
    () => ({
      taste,
      pattern,
      fx,
      setTaste,
      setPattern,
      setFx,
      randomizeTaste,
      resetTheme,
      activeTaste,
    }),
    [taste, pattern, fx, setTaste, setPattern, setFx, randomizeTaste, resetTheme, activeTaste]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used within ThemeProvider');
  }
  return ctx;
}
