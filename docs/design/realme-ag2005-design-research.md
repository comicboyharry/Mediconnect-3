# MediConnect V2 — Design & Reactive FX Research Brief (Iteration Round 3)

Research synthesized for **Redmi** to extend Pass 1–2 without repeating existing presets or sacrificing 60fps performance, QR reliability, or healthcare trust on Indian 4GB–6GB RAM Android devices.

---

## 1. Additional High-Taste Presets (4 New `data-taste` Options)

These expand beyond the existing 6 (`clinical-aurora`, `comic-halftone`, `midnight-cyber`, `sunset-coral`, `emerald-bento`, `royal-violet`) to cover tactile print nostalgia, executive/BI editorial trust, 2025–2026 Apple-inspired translucent depth, and strict outdoor/senior accessibility. All hex pairs below were mathematically verified for WCAG 2.1 contrast.

```css
/* 1. Pop-Art Manga / Risograph Duotone Dots
   Uncoated cotton paper + soy-ink indigo/crimson misregistration.
   Distinct from `comic-halftone`'s classic warm-cream Ben-Day palette. */
:root[data-taste="risograph-manga"] {
  --mc-bg: #F6F1EA;
  --mc-surface: #FFFDF9;
  --mc-text: #16182E;          /* 15.52:1 on bg | 17.16:1 on surface */
  --mc-border: #16182E;        /* 15.52:1 on bg — sharp print register line */
  --mc-primary-grad: linear-gradient(135deg, #1D4ED8 0%, #BE123C 100%);
  --mc-dot-color: rgba(29, 78, 216, 0.22);      /* Riso Cobalt drum */
  --mc-dot-color-alt: rgba(190, 18, 60, 0.18);  /* Riso Crimson drum (offset) */
  --mc-pass-ind: #1D4ED8;      /* #FFFFFF text = 6.70:1 (AA+ / AAA large) */
  --mc-pass-fam: #BE123C;      /* #FFFFFF text = 6.29:1 (AA+ / AAA large) */
}

/* 2. Warm Editorial Newsprint / Serif-Ink Minimal
   Archival alabaster + deep charcoal ink + oxblood/forest trust badges.
   Ideal for Admin/BI dashboards, policy comparisons, and high-trust credibility. */
:root[data-taste="editorial-newsprint"] {
  --mc-bg: #F3EFE6;
  --mc-surface: #FCFBF7;
  --mc-text: #1C1B18;          /* 15.01:1 on bg | 16.63:1 on surface */
  --mc-border: #2D2B26;        /* 12.32:1 on bg — crisp ledger hairline */
  --mc-primary-grad: linear-gradient(135deg, #1E4D45 0%, #2D2B26 100%);
  --mc-dot-color: rgba(45, 43, 38, 0.08);
  --mc-dot-color-alt: rgba(124, 45, 18, 0.07);
  --mc-pass-ind: #1E4D45;      /* #FCFBF7 text = 9.21:1 (AAA) */
  --mc-pass-fam: #7C2D12;      /* #FCFBF7 text = 9.05:1 (AAA) */
}

/* 3. Liquid Glass / Frosted Pearl
   2025–2026 luminous refraction aesthetic — brighter and calmer than `clinical-aurora`.
   Note: pair with solid translucent fallback on low-RAM WebViews (see §4). */
:root[data-taste="liquid-pearl"] {
  --mc-bg: #F2F6FA;
  --mc-surface: #FFFFFF;       /* Layer glass via rgba(255,255,255,0.72) only where supported */
  --mc-text: #0F1D2E;          /* 15.65:1 on bg | 17.00:1 on surface */
  --mc-border: #647D99;        /* 3.92:1 on bg | 4.26:1 on surface (WCAG 1.4.11 >= 3:1) */
  --mc-primary-grad: linear-gradient(135deg, #0E7490 0%, #1D4ED8 100%); /* White fg: 5.36–6.70:1 */
  --mc-dot-color: rgba(14, 116, 144, 0.10);
  --mc-dot-color-alt: rgba(29, 78, 216, 0.08);
  --mc-pass-ind: #0369A1;      /* #FFFFFF text = 5.93:1 (AA+) */
  --mc-pass-fam: #0F766E;      /* #FFFFFF text = 5.47:1 (AA+) */
}

/* 4. High-Contrast Accessibility (WCAG AAA)
   Zero visual noise, >= 7:1 everywhere (12.6:1+ badges, 21:1 body).
   Essential for senior patients, low-vision users, and bright Indian daylight scanning. */
:root[data-taste="high-contrast-aaa"] {
  --mc-bg: #FFFFFF;
  --mc-surface: #F5F7FA;
  --mc-text: #000000;          /* 21.00:1 on bg | 19.57:1 on surface */
  --mc-border: #000000;        /* 21.00:1 on bg — unmistakable edges & focus rings */
  --mc-primary-grad: linear-gradient(135deg, #003366 0%, #002244 100%);
  --mc-dot-color: transparent; /* Intentionally clean — zero dot interference */
  --mc-dot-color-alt: transparent;
  --mc-pass-ind: #003366;      /* #FFFFFF text = 12.61:1 (AAA) */
  --mc-pass-fam: #5C1D00;      /* #FFFFFF text = 12.88:1 (AAA) */
}
```

**Design pairing note (from 2025–2026 healthcare UI & editorial trends):** Use `editorial-newsprint` with a clean humanist serif for headings (e.g., *Fraunces* or *Newsreader*) + high-legibility sans (*Plus Jakarta Sans* / *Inter*) for body & pricing, keeping `tabular-nums` on every ₹ figure so Indian clinic quotes align cleanly.

---

## 2. Next-Level Comic & Dotted CSS Pattern Recipes (Pure CSS)

All recipes avoid external raster images and inline SVG bloat. **Important:** Keep `filter: contrast()` isolated to a decorative `::before` pseudo-element—never on a text container—so fonts stay vector-sharp.

### A. Variable-Density Halftone Fade (True Shrinking/Growing Dots)
Combines a repeating soft radial screen with a linear luminance map blended via `multiply`, then snaps intermediate grays into crisp variable-size circles via `filter: contrast()`. Scope to **hero corners / card ribbons only** (not full-viewport scrolling wrappers on 4GB RAM Android).

```css
/* Place on a decorative corner band or banner, NEVER wrapping text nodes */
.mc-halftone-fade {
  position: relative;
  overflow: hidden;
  isolation: isolate;
}

.mc-halftone-fade::before {
  content: "";
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 0;
  /* Soft radial screen multiplied against fade map */
  background-image:
    radial-gradient(circle closest-side, #000 8%, #fff 92%),
    linear-gradient(180deg, #111 0%, #fff 88%);
  background-size: 10px 10px, 100% 100%;
  background-repeat: space, no-repeat;
  background-blend-mode: multiply;
  filter: contrast(22);
  opacity: 0.14; /* Tint subtly; or add mix-blend-mode: multiply on light canvases */
}

/* Zero-filter crisp alternative for text-heavy cards (opacity fade, vector sharp): */
.mc-halftone-fade-crisp::before {
  content: "";
  position: absolute;
  inset: 0;
  pointer-events: none;
  background-image:
    radial-gradient(circle, var(--mc-dot-color) 28%, transparent 30%),
    radial-gradient(circle, var(--mc-dot-color) 28%, transparent 30%);
  background-size: 14px 14px;
  background-position: 0 0, 7px 7px; /* True staggered Ben-Day offset */
  -webkit-mask-image: linear-gradient(to bottom, #000 0%, transparent 90%);
  mask-image: linear-gradient(to bottom, #000 0%, transparent 90%);
}
```

### B. Risograph / CMYK Offset Duotone Dot Overlay
Simulates slightly misregistered dual print drums using two offset `radial-gradient` layers. Apply `mix-blend-mode: multiply` **only** inside an `isolation: isolate` light-background card—never stacked with `backdrop-filter`.

```css
.mc-riso-duotone {
  position: relative;
  isolation: isolate;
  background-color: var(--mc-surface);
}

.mc-riso-duotone::before {
  content: "";
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 0;
  background-image:
    radial-gradient(circle, var(--mc-dot-color) 32%, transparent 34%),
    radial-gradient(circle, var(--mc-dot-color-alt) 32%, transparent 34%);
  background-size: 14px 14px;
  /* Intentional 5px/3px misregistration mimics real Risograph drums */
  background-position: 0 0, 5px 3px;
  mix-blend-mode: multiply;
  opacity: 0.7;
}
```

### C. Diagonal Ben-Day Comic Action Burst / Speed-Line Accent
Uses `repeating-conic-gradient` with a radial cutout mask so the center content (e.g., **"Save up to 40%"** or **Family Pass ₹999/yr**) stays clean and unclipped.

```css
.mc-speed-burst {
  position: relative;
  overflow: hidden;
  isolation: isolate;
}

.mc-speed-burst::before {
  content: "";
  position: absolute;
  inset: -40%;
  pointer-events: none;
  z-index: 0;
  background: repeating-conic-gradient(
    from -8deg at 50% 50%,
    transparent 0deg 6deg,
    var(--mc-dot-color) 6deg 9deg
  );
  /* Clear center reading zone */
  -webkit-mask-image: radial-gradient(circle, transparent 34%, #000 68%);
  mask-image: radial-gradient(circle, transparent 34%, #000 68%);
}
```

### D. Dotted Dividers & Interactive Dot-Scale Reveal
CSS `border-style: dotted` renders unevenly across Android Chrome vs iOS Safari. Use a `radial-gradient` dot track instead, plus a compositor-friendly `transform: scale()` dot reveal on hover/focus.

```css
/* Crisp uniform dotted ledger divider */
.mc-dotted-divider {
  height: 4px;
  width: 100%;
  background-image: radial-gradient(circle, var(--mc-border) 1.5px, transparent 1.7px);
  background-size: 10px 4px;
  background-repeat: repeat-x;
  background-position: center;
  opacity: 0.35;
}

/* Interactive dot-matrix reveal behind cards (compositor-only opacity + scale) */
.mc-dot-reveal {
  position: relative;
  overflow: hidden;
}
.mc-dot-reveal::after {
  content: "";
  position: absolute;
  inset: -6px;
  pointer-events: none;
  background-image: radial-gradient(circle, var(--mc-dot-color) 2.2px, transparent 2.4px);
  background-size: 12px 12px;
  opacity: 0;
  transform: scale(0.92);
  transition: opacity 220ms ease, transform 320ms cubic-bezier(0.22, 1, 0.36, 1);
}
@media (hover: hover) and (pointer: fine) {
  .mc-dot-reveal:hover::after,
  .mc-dot-reveal:focus-visible::after {
    opacity: 0.9;
    transform: scale(1);
  }
}
```

---

## 3. Lightweight Interactive & Reactive UI Elements

All patterns below keep motion on the **compositor thread** (`transform`, `opacity`), respect `prefers-reduced-motion`, and work cleanly on 4GB–6GB RAM Android devices.

### A. Magnetic Button + Native Spring Detent (`linear()` Easing)
CSS `linear()` spring physics is **Baseline Widely Available** (Chrome/Android Chrome 113+, Safari 17.2+, Firefox 112+). Fine-pointer devices get a subtle magnetic pull via `rAF`; touch devices get an instant tactile press detent.

```css
.mc-mag-btn {
  --mx: 0px;
  --my: 0px;
  transform: translate3d(var(--mx), var(--my), 0) scale(1);
  /* Fallback for older WebViews, then native spring overshoot */
  transition: transform 280ms cubic-bezier(0.22, 1, 0.36, 1);
  transition-timing-function: linear(
    0, 0.06 2%, 0.45 10%, 1.12 24%, 1.04 38%, 0.99 54%, 1.005 74%, 1
  );
  touch-action: manipulation;
  -webkit-tap-highlight-color: transparent;
  user-select: none;
}

.mc-mag-btn:active {
  transform: translate3d(0, 1px, 0) scale(0.96);
  transition-duration: 90ms;
}

@media (prefers-reduced-motion: reduce) {
  .mc-mag-btn {
    transition: none;
    transform: none !important;
  }
}
```

```ts
// Attach ONLY on fine-pointer desktop/laptop devices
export function attachMagnetic(el: HTMLElement, strength = 0.22) {
  if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return () => {};
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return () => {};

  let raf = 0;
  const onMove = (e: PointerEvent) => {
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left - r.width / 2) * strength;
    const y = (e.clientY - r.top - r.height / 2) * strength;
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      el.style.setProperty('--mx', `${x.toFixed(1)}px`);
      el.style.setProperty('--my', `${y.toFixed(1)}px`);
    });
  };
  const onLeave = () => {
    cancelAnimationFrame(raf);
    el.style.setProperty('--mx', '0px');
    el.style.setProperty('--my', '0px');
  };

  el.addEventListener('pointermove', onMove, { passive: true });
  el.addEventListener('pointerleave', onLeave, { passive: true });
  return () => {
    cancelAnimationFrame(raf);
    el.removeEventListener('pointermove', onMove);
    el.removeEventListener('pointerleave', onLeave);
  };
}
```

### B. Rotating Conic-Gradient Glowing Border Ring (`@property --angle`)
`@property` is **Baseline Widely Available**. **Critical fix:** Do *not* use `border-image` (it ignores `border-radius`!). Use `mask-composite: exclude` on `::before` so rounded pass cards keep crisp corners with a clean static fallback for legacy WebViews.

```css
/* Fallback border for older WebViews */
.mc-ring-card {
  position: relative;
  border-radius: 20px;
  border: 2px solid var(--mc-pass-ind);
  background: var(--mc-surface);
}

@supports (background: conic-gradient(from 0deg, #000, #fff)) and (mask-composite: exclude) {
  @property --mc-angle {
    syntax: '<angle>';
    initial-value: 0deg;
    inherits: false;
  }

  @keyframes mc-spin-ring {
    to { --mc-angle: 360deg; }
  }

  .mc-ring-card {
    border-color: transparent;
  }

  .mc-ring-card::before {
    content: "";
    position: absolute;
    inset: -2px;
    padding: 2px;
    border-radius: inherit;
    pointer-events: none;
    background: conic-gradient(
      from var(--mc-angle),
      var(--mc-pass-ind),
      transparent 35%,
      var(--mc-pass-fam) 70%,
      var(--mc-pass-ind)
    );
    -webkit-mask:
      linear-gradient(#000 0 0) content-box,
      linear-gradient(#000 0 0);
    -webkit-mask-composite: xor;
    mask-composite: exclude;
    animation: mc-spin-ring 5s linear infinite;
  }
}

@media (prefers-reduced-motion: reduce) {
  .mc-ring-card::before { animation: none; }
}
```
*(Reserve for 1 featured card on screen at a time—e.g. the active Family ₹999/yr pass or Membership Card—not entire Partner Directory grids.)*

### C. Reactive Animated Number Ticker & Milestone Glow Pulse
Uses `@property --num` + `tabular-nums` + a static `.sr-only` span so screen readers never spam intermediate digits (`aria-live` must *not* wrap rapidly ticking numbers).

```html
<div class="mc-savings">
  <span class="sr-only">Annual estimated savings ₹2,400</span>
  <span aria-hidden="true" class="mc-ticker-wrap">
    ₹<span class="mc-ticker" style="--to: 2400;"></span>
  </span>
</div>
```

```css
@property --mc-num {
  syntax: "<integer>";
  initial-value: 0;
  inherits: false;
}

.mc-ticker {
  font-variant-numeric: tabular-nums; /* Stops horizontal width jitter */
  counter-reset: mcnum var(--mc-num);
  animation: mc-count 900ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
}

.mc-ticker::after {
  content: counter(mcnum);
}

@keyframes mc-count {
  from { --mc-num: 0; }
  to { --mc-num: var(--to); }
}

/* Milestone glow pulse when Savings Estimator crosses break-even (₹499 / ₹999) */
.mc-milestone-hit {
  animation: mc-pulse-glow 700ms ease-out 1;
}
@keyframes mc-pulse-glow {
  0% { transform: scale(1); }
  40% { transform: scale(1.045); }
  100% { transform: scale(1); }
}

@media (prefers-reduced-motion: reduce) {
  .mc-ticker { animation: none; --mc-num: var(--to); }
  .mc-milestone-hit { animation: none; }
}
```
*(Tip: For Indian comma formatting like `₹1,25,000` on dynamic slider updates, format the final string in JS with `Intl.NumberFormat('en-IN')` and trigger only the `.mc-milestone-hit` scale pulse on threshold crossing.)*

### D. Compositor-Safe Shimmer Sweep & Tap-Friendly Pass Flip
Avoid animating `left` or `background-position` on large cards (triggers paint). Animate **`transform: translate3d()`** only:

```css
.mc-shimmer-card {
  position: relative;
  overflow: hidden;
}

.mc-shimmer-card::after {
  content: "";
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: linear-gradient(
    105deg,
    transparent 30%,
    rgba(255, 255, 255, 0.32) 50%,
    transparent 70%
  );
  transform: translate3d(-120%, 0, 0);
  transition: transform 650ms cubic-bezier(0.22, 1, 0.36, 1);
}

@media (hover: hover) and (pointer: fine) {
  .mc-shimmer-card:hover::after { transform: translate3d(120%, 0, 0); }
}
.mc-shimmer-card[data-active="true"]::after {
  transform: translate3d(120%, 0, 0);
}
```

### E. Touch-First Mobile Alternatives (No Dead Hover UX)
- **Guard every hover/tilt/magnetic effect** inside `@media (hover: hover) and (pointer: fine)`.
- **Replace hover reveals** on Partner Directory cards & Plan Comparisons with:
  - Explicit **`:active` spring press** (`scale(0.97)`) + tap-to-expand / tap-to-flip ("Tap pass to view QR").
  - Subtle **scroll-triggered highlight** (`IntersectionObserver`) so users still feel tactile life on mobile while scrolling.
  - Persistent pill labels for savings % and pass type (never hide price/discount behind hover).

---

## 4. Top 5 Concrete Taste & Craft Pitfalls to Avoid

1. **Inverting or tinting QR codes in dark/comic themes (`midnight-cyber`, `comic-halftone`, `risograph-manga`).**
   ISO/IEC 18004 scanners expect **dark modules on a light background** with a **minimum 4-module quiet zone** and **Error Correction Level H (30%)** for smudged/cracked screens. Always place the MediConnect QR inside a **fixed `#FFFFFF` island** (with `#111827` / `#000000` modules, zero borders/watermarks/shadows bleeding into the quiet zone, and never pure red/orange modules).
2. **Stacking `backdrop-filter` + `mix-blend-mode` + large `filter: contrast()` on budget Android WebViews.**
   Gaussian blurs are $O(r^2)$ and blend modes force offscreen intermediate surfaces; combining them triggers tile flickering, black-box glitches, and sub-30fps scroll jank on 4GB RAM Android Chrome/WebView. Cap `blur()` at `6px–10px` on small surfaces only, avoid stacking with `mix-blend-mode`, and provide an opaque `rgba()` fallback (optionally stripping blur when `navigator.deviceMemory <= 2`).
3. **Putting `filter: contrast()` on text containers or dense dot screens behind body copy.**
   Halftone contrast filters alias/blur font rendering and tank GPU readback. Always keep decorative halftones on an isolated `::before` pseudo-element, keep dot opacity **≤ 0.08–0.18** behind readable areas, and leave tables, QR cards, and Admin/BI numbers on clean solid `--mc-surface`.
4. **Over-gamifying healthcare UI until it loses clinical trust.**
   Speed-lines, harsh offset borders, and flashing conic rings are awesome as **accent moments** (hero badges, active digital pass, milestone pop), but hospital bills, family enrollment forms, and ₹499/₹999 payment flows need calm hierarchy, unmistakable contrast (WCAG AA/AAA), and `tabular-nums` alignment—especially for older Indian patients and cash-assisted Family enrollments.
5. **Shipping hover-only UX, `aria-live` ticker spam, or ignoring `prefers-reduced-motion`.**
   Unwrapped `:hover` rules cause sticky-hover taps on mobile; wrapping rapid number counters in `aria-live` overwhelms screen readers; and unguarded infinite animations drain battery and trigger vestibular discomfort. Gate pointer FX on `(hover: hover) and (pointer: fine)`, pair tickers with `.sr-only` final values, and flatten motion under `@media (prefers-reduced-motion: reduce)`.

---

### Research Sources Referenced
- Variable halftone CSS gradient/contrast & mask techniques: *leanrada.com*, *daily.dev*, *Ana Tudor halftone patterns (GitHub)*, *master.dev*
- Risograph / conic-gradient speed-lines: *magicpattern.design*, *master.dev*
- 2025–2026 Liquid Glass, Editorial Newsprint & Healthcare UI Trust: *juldesign.de*, *solguruz.com*, *designrush.com*, *envato.com*, *itsbuzzinteractive.com*
- `@property`, `conic-gradient`, and `linear()` spring Baseline / Android Chrome support: *web.dev*, *chrome.com*, *pqina.nl*, *MDN (mozilla.org)*
- Accessible `@property` counters & `tabular-nums`: *purecss.com*, *animationpatterns.art*, *crafttor.com*
- Healthcare QR dark-mode & ISO/IEC 18004 quiet zone rules: *qrtrac.com*, *dev.to*, *openqr.io*, *qrpress.in*
- Android Chrome / WebView compositor performance (`backdrop-filter`, `mix-blend-mode`): *mironsoft.de*, *MDN (mozilla.org)*, *testmuai.com*
- Level 4 media queries for mobile touch vs desktop hover: *MDN (mozilla.org)*, *itnext.io*
