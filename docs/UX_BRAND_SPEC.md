# MediConnect V2 — UX, Brand & Customer Journey Specification

> **Positioning Guardrail:** MediConnect is a **healthcare membership & partner-benefits platform** for Indore (multi-city ready). It is **not** an appointment booking engine, diagnostic/medical advice provider, referral commission scheme, or cashback wallet.

---

## 1. Information Architecture & Sitemap

### Route Map (Mobile-First, Role-Gated)

| Area | Route | Primary Purpose | Auth / Role |
| :--- | :--- | :--- | :--- |
| **Public** | `/` | Honest value prop, approved discount schedule (10%–30%), Indore launch partner preview, Individual online CTA, Family cash-assisted explainer | Public |
| | `/partners` | Searchable/filterable directory by city (Indore default), category (Pathology, Radiology, Cardiac, LPD/Admission), & exact approved discount | Public |
| | `/plans` | Side-by-side plan comparison: Individual (₹499/yr, online) vs. Family (₹999/yr, cash-assisted via representative) | Public |
| | `/how-it-works` | 3-step physical clinic visit flow (Show Digital Pass → Receptionist Scans QR → Instant Bill Discount) + non-medical disclaimer | Public |
| **Auth** | `/login` | Phone/OTP or Email/Password login (no hardcoded admin emails; dynamic RBAC redirect) | Public |
| | `/register` | Account creation leading into Individual checkout or cash-assisted callback request | Public |
| **Checkout** | `/checkout/individual` | **Strict Individual-only** Razorpay online checkout (₹499/yr configurable; no client-side simulator fallback) | Authenticated / Registering |
| **Member** | `/member` | Digital Membership Pass (Hero), active validity, quick-action "Upgrade to Family (Cash)" card, recent benefit usage | `member` |
| | `/member/family` | View up to 4 covered family members (when on Family plan) or Cash Upgrade guide/request form (when on Individual) | `member` |
| | `/member/requests` | Status tracker for Family cash-upgrade / representative callback requests | `member` |
| **Verify** | `/verify` | Dedicated <3s QR scanner + fallback Pass ID / Phone lookup entry point | `receptionist`, `partner` |
| | `/verify/:token` | Instant verification result card (Active/Expired, Member + Family roster, Partner's approved discount tiers) | `receptionist`, `partner` |
| **Staff & Partner Dashboards (5)** | `/receptionist` | High-contrast 2-tab desk tool: **Scan QR / Verify Pass** (default) + **Today's Walk-in Log** | `receptionist` |
| | `/partner` | Partner clinic/lab view: **Quick Verify**, **My Approved Rates** (read-only/governed), **Visit & Savings Log** | `partner` |
| | `/employee` | Field-rep hub: **Record Direct Cash Membership** (Indore cash onboarding), **Process Cash Upgrade**, **Assigned Leads** | `employee` |
| | `/admin` | City Operations: **Member & Family Audit**, **Cash Reconciliation Ledger**, **Partner Onboarding**, **Upgrade Requests** | `admin` |
| | `/super-admin` | Platform Governance: **Plan Price Config** (₹499/₹999), **Discount Policy Caps**, **Multi-City Rollout**, **Staff/Role RBAC** | `super_admin` |

### Navigation Architecture
* **Public Mobile Header (360px):** Brand mark (left) + `Partners` link + Primary `Get Pass` CTA (right) + Hamburger drawer (`Plans`, `How It Works`, `Partner Login`).
* **Member Bottom Tab Bar (Mobile):** `My Pass` (QR) | `Partners` | `Family` | `Profile` (48px+ touch targets, sticky bottom).
* **Staff/Partner Shell:** Compact top bar with Role Badge (e.g., `Field Rep • Indore`) + single primary task button (`+ Record Cash` for `employee`, `Scan Pass` for `receptionist`/`partner`) + side/bottom nav limited to 3–4 items.

---

## 2. Design System Tokens

### Color Palette (V1 Heritage + V2 Precision)

| Token Name | Hex | Role / Usage |
| :--- | :--- | :--- |
| `--mc-teal-600` | `#0d9488` | Primary brand accent, active focus rings, verified icons |
| `--mc-teal-700` | `#0f766e` | Primary CTA button fill (≥4.5:1 contrast with white text) |
| `--mc-blue-600` | `#2563eb` | Interactive links, secondary action highlights, info badges |
| `--mc-blue-900` | `#1e3a8a` | Trust headers, institutional banners, cash-assisted callouts |
| `--mc-emerald-500` | `#10b981` | **Verified / Active Pass** confirmation state, savings highlights |
| `--mc-slate-900` | `#0f172a` | Primary body headings, Digital Pass obsidian base |
| `--mc-slate-600` | `#475569` | Secondary labels, helper text, metadata |
| `--mc-slate-50` | `#f8fafc` | Page canvas background (light mode clinical cleanliness) |
| `--mc-amber-600` | `#d97706` | Pending cash verification / Expiring soon (<15 days) |
| `--mc-rose-600` | `#dc2626` | Expired / Invalid / Rejected pass state |

### Typography & Scale (360px Mobile-First)
* **Display Font:** `Outfit` (Weights: `600`, `700`) — tight tracking (`-0.02em`) for hero headlines, plan prices (`₹499`), and Member IDs.
* **Body Font:** `Plus Jakarta Sans` (Weights: `400`, `500`, `600`) + `'Noto Sans Devanagari', sans-serif` fallback for crisp Hindi rendering on Android WebViews.
* **Scale:**
  * `Display H1`: `28px / 34px` (mobile) → `40px / 48px` (desktop)
  * `Section H2`: `20px / 26px`
  * `Card Title`: `16px / 22px` (`600`)
  * `Body`: `14px / 20px` (minimum `14px` for Hindi/English legibility)
  * `Micro / Badge`: `12px / 16px` (`600`, uppercase tracking `0.04em`)
  * `Tabular Numerals`: `font-variant-numeric: tabular-nums` mandatory on all prices (`₹499`), dates, Member IDs, and discounts (`30%`).

### Spacing, Radius & Elevation
* **4px Base Grid:** `4, 8, 12, 16, 20, 24, 32, 48px`.
* **Page Gutter (360px):** `16px` horizontal padding (`328px` safe content width).
* **Touch Targets:** Minimum `48×48px` for all buttons, tabs, and QR/ID copy triggers.
* **Radius:** `12px` cards, `10px` buttons/inputs, `9999px` status pills, `20px` Digital Membership Pass.

### Status Badges

| State | Surface | Text & Border | Label Pattern |
| :--- | :--- | :--- | :--- |
| **Active / Verified** | `#ecfdf5` | `#065f46` / `1px #10b981` | `● ACTIVE` / `● VERIFIED` |
| **Pending Cash** | `#fffbeb` | `#92400e` / `1px #f59e0b` | `◷ CASH PENDING` |
| **Expiring Soon** | `#fff7ed` | `#9a3412` / `1px #fb923c` | `! EXPIRES IN 7D` |
| **Expired / Invalid** | `#fef2f2` | `#991b1b` / `1px #ef4444` | `✕ EXPIRED` / `✕ NOT FOUND` |
| **Plan Tier** | `#eff6ff` (Ind) / `#0f172a` (Fam) | `#1e3a8a` / `#f8fafc` | `INDIVIDUAL` / `FAMILY (UP TO 5)` |

### Dark-Card Metallic Digital Pass Aesthetic
Designed to look authoritative to clinic receptionists in bright daylight or low-light counters:
* **Surface:** Linear gradient `135deg, #0f172a 0%, #1e293b 55%, #0f766e 100%` with subtle diagonal metallic sheen (`rgba(255,255,255,0.06)` hairline border `1px solid rgba(255,255,255,0.16)`).
* **Top Strip:** MediConnect Teal emblem (left) + Plan Pill (`INDIVIDUAL` or metallic gold-accented `FAMILY • 5 MEMBERS` on right).
* **Center Focus (Scannable):** High-contrast white rounded container (`#ffffff`, `12px` padding, `14px` radius) housing a crisp **200×200px QR code** (quiet zone guaranteed, immune to dark-mode inversion).
* **Identity Strip:** Primary Holder Name (`Outfit 18px #ffffff`), Tabular Member ID (`MC-IND-XXXX` with 1-tap copy), Valid Until date (`DD MMM YYYY`), and `ACTIVE` emerald dot.
* **Family Roster Strip (Family Plan only):** Expandable/inline pill count (`Primary + 3 Covered Members`) so receptionists immediately know whether to tap to check dependents.

---

## 3. Core Customer & Staff UX Flows

### (a) Online Individual Purchase (Strictly Individual Only)
1. **Plan Selection (`/plans` or `/`):**
   * Two clear cards:
     * **Individual Pass — ₹499/year:** 1 person • Instant Online Activation • Primary CTA: `Buy Individual Pass — ₹499` (`#0f766e`).
     * **Family Pass — ₹999/year:** Primary + up to 4 family members (5 total) • **Cash-Assisted Only** badge (`#1e3a8a`) • No Razorpay button; Secondary CTA: `Request Family Pass (Cash-Assisted)`.
   * Inline clarity note under Family card: *"Family plans are activated in-person via our Indore representative with cash payment — no online checkout needed."*
2. **Pre-Checkout Summary (`/checkout/individual`):**
   * Confirms **Plan: Individual (1 Member)**, **Validity: 365 days**, **Total: ₹499** (pulled dynamically from backend config).
   * Explicitly states: *"Buying for family? Do not pay ₹499 twice — request a cash-assisted Family plan or upgrade later by paying only the difference."*
   * Collects required pass-holder details: Full Name (as on Govt ID at clinics), Mobile Number (verified), City (default `Indore`).
3. **Payment Execution:**
   * Single button: `Pay ₹499 via UPI / Card / NetBanking` → opens **live Razorpay Checkout modal**.
   * **Zero client-side simulator fallback:** If Razorpay script fails to load or gateway errors, show a clean retry + WhatsApp/support fallback message; never fake a `payment_success`.
4. **Verification & Instant Pass:**
   * Server verifies webhook/signature → displays `Processing payment verification...` spinner (max 5s polling) → redirects to `/member` with confetti-free crisp **Emerald Confirmation Banner** and live Digital Pass ready immediately.

### (b) Member Requesting / Learning About Cash Upgrade to Family
1. **Discovery on `/member` Dashboard:**
   * Active Individual members see a subtle non-intrusive banner below their Digital Pass:
     * Title: `Cover up to 4 Family Members`
     * Subtitle: `Upgrade via Cash — Pay only the ₹500 difference. Your current expiry date stays intact.` (Values computed dynamically: `FamilyPrice - IndividualPrice`).
2. **Upgrade Explainer & Request Sheet (`/member/family`):**
   * **Visual Breakdown Card:**
     * Current Plan: `Individual (₹499 paid)` — Valid till `[Expiry Date]`
     * Family Plan Value: `₹999/year (5 total members)`
     * **Payable in Cash to Representative:** **`₹500`** *(Difference only)*
     * **Validity Rule Highlight:** *"Remaining validity preserved — you keep your full year until [Expiry Date]."*
   * **Action:** `Request Cash Upgrade` → asks only for **Preferred Locality/Area in Indore** & **Optional Time Window** (or shows assigned representative / office drop-in info).
3. **Post-Request State:**
   * Status card on `/member/requests`: `Upgrade Requested • Pending ₹500 Cash Collection` with Request Reference ID (e.g., `UPG-2041`).
   * Once staff records the cash upgrade, `/member/family` unlocks `+ Add Family Member (up to 4)` (Name, Relation, Age/DOB/Gender for clinic ID matching).

### (c) Staff Recording Direct Cash Membership vs. Cash Upgrade (`/employee` & `/admin`)
To eliminate accounting errors, the staff action screen uses a **mandatory two-mode segmented control** at the top: `[ New Cash Membership ]` | `[ Cash Upgrade (Indore) ]`.

1. **Mode 1: Record Direct Cash Membership (Individual ₹499 or Family ₹999)**
   * **Step 1 — Lookup / Prevent Duplicate:** Enter Member Mobile Number → instant check (`No active pass` vs `Active pass found — Switch to Cash Upgrade?`).
   * **Step 2 — Plan & Amount:** Select `Individual (₹499)` or `Family (₹999)` — amount auto-fills from backend plan config (locked/read-only unless `super_admin` discount rule applies).
   * **Step 3 — Member & Family Roster (if Family):** Primary holder details + optional immediate entry of up to 4 family members (can also be added later by member).
   * **Step 4 — Cash Receipt Confirmation:** Mandatory checkbox: `I confirm ₹[Amount] cash collected` + optional physical receipt/notes → `Activate Pass Now`.
   * **Output:** Generates Cash Ledger ID (`CASH-XXXX`), sets validity `Today + 365 days`, immediately activates member's Digital Pass.

2. **Mode 2: Record Cash Upgrade (Individual → Family)**
   * **Step 1 — Lookup Active Individual Member:** Search by Mobile Number or Member ID (`MC-IND-XXXX`).
   * **Guardrails (Hard Blocks):**
     * If no active Individual pass → block upgrade with prompt to use **New Cash Membership**.
     * If already Family plan → block upgrade (`Already on Family Plan`).
     * If Individual pass is expired → block upgrade (`Pass expired — renew as New Family Cash Membership`).
   * **Step 2 — Auto-Calculated Upgrade Summary (Read-Only):**
     * Current Plan: `Individual` | Current Expiry: `14 Aug 2027`
     * Calculated Difference Due: **`₹500`** (`Family ₹999 - Individual ₹499`)
     * **New Expiry Date:** **`14 Aug 2027` (Preserved)**
   * **Step 3 — Confirm Cash Collection:** Mandatory checkbox: `I confirm ₹500 cash upgrade difference collected` → `Confirm Family Upgrade`.
   * **Output:** Upgrades pass tier atomically, preserves exact `valid_until` timestamp, records ₹500 in Cash Ledger, and unlocks 4 dependent slots.

### (d) Receptionist / Partner QR Verification (<3 Seconds UX)
Designed for noisy hospital/lab front desks on low-end Android phones:
* **T+0.0s (Landing on `/verify` or `/receptionist`):** Camera QR viewfinder opens **immediately** (no extra "Start Scan" click after initial permission grant). Directly below viewfinder: 1-line `Enter Member ID or Mobile` input for damaged screens/verbal lookup.
* **T+0.8s (QR Scan):** Auto-captures QR token → immediate subtle vibration (`navigator.vibrate(50)` if supported) + loading skeleton (<300ms).
* **T+1.2s (Result Screen — High Contrast):**
  * **Full-Width Status Header:**
    * **ACTIVE (Emerald `#10b981`):** Giant `✓ VERIFIED ACTIVE` + Plan Tier (`INDIVIDUAL` or `FAMILY`).
    * **INVALID / EXPIRED (Rose `#dc2626`):** Giant `✕ DO NOT APPLY DISCOUNT` + clear reason (`Expired on 12 Oct 2026` / `Unrecognized Pass`).
  * **Identity Block (Who is standing at the desk?):**
    * Primary Holder Name + Masked Phone (`••••• 8421`) + Expiry Date.
    * **If Family Plan:** Clearly lists **All Covered Members (Primary + up to 4)** as tappable chips/rows with Relation (`Spouse`, `Child`, `Parent`) so the receptionist verifies the patient in front of them in 1 glance.
  * **Partner's Approved Discount Card (Actionable):**
    * Shows **only this partner's applicable approved rates** in bold tabular text (e.g., for a Diagnostic Lab: `Pathology: 30% OFF`, `Radiology: 20% OFF`; for a Hospital: `LPD / Admission: 10% OFF`, `Cardiac: 20% OFF`).
  * **One-Tap Log (Optional/Non-blocking):**
    * Single `Log Patient Visit` button (pre-selects patient + category) or `Scan Next Patient` sticky bottom CTA (`48px` height) to reset in 1 tap.

---

## 4. Mobile Ergonomics, States & Honest Data Governance

### 360px Indian Android Ergonomics
* **Low-RAM / Low-Bandwidth Discipline:** Keep public & `/verify` payloads light; inline SVG icons; avoid heavy background videos or blurred glassmorphism gradients that lag on budget Android WebViews.
* **One-Thumb Reachability:** Primary actions (`Scan Next`, `Buy Individual Pass`, `Activate Cash Pass`) pinned within the bottom thumb zone on mobile viewports.
* **Offline / Slow 3G Resilience:** On `/member`, cache the last verified Digital Pass metadata + QR payload locally in storage/state with a `"Last synced [time]"` micro-label (while clearly noting clinic receptionists verify live status via `/verify`).
* **Accessibility (WCAG AA):** Minimum `4.5:1` contrast on all body/badge text; never rely on color alone (pair Emerald/Rose with `✓` / `✕` icons and explicit text); `aria-live="polite"` on QR verification results and payment status polling.

### Empty, Loading & Error States

| Surface | Loading State | Empty State | Error State |
| :--- | :--- | :--- | :--- |
| **Partner Directory** | 3 clean card skeletons (matching card height to prevent CLS) | `"No partners in [Selected Filter] yet. Reset filters to view all Indore partners."` | `"Could not load Indore partners. Check connection & tap Retry."` |
| **Member Pass** | Dark metallic card shimmer | (New unpaid user) `"No active pass yet"` → Direct CTA to `Get Individual Pass (₹499)` or `Request Family Cash Pass` | `"Unable to refresh pass status"` + Retry button |
| **Family Roster** | 2 row skeletons | `"0 of 4 family members added"` + prominent `+ Add Family Member` button | Inline field validation (`Max 4 family members allowed`) |
| **QR Verification** | Instant viewfinder freeze + `"Verifying Pass..."` pill | Camera prompt with 1-tap `Enter Mobile / Member ID manually` fallback | Camera denied → auto-focuses Manual ID/Phone input; Network error → `"Verification failed — retry or check network"` |

### Resolving V1 Discrepancies (Honest Claims & Approved Discounts)

| V1 Issue | V2 UX & Copy Standard |
| :--- | :--- |
| **Hero claimed `"15% to 40%"`** | Replace with **`"Save 10% to 30% on Diagnostics & Hospital Care"`** + exact category breakdown strip: `Pathology 30%` • `Radiology 20%` • `Cardiac 20%` • `LPD / Admission 10%`. |
| **Hero claimed `"500+ Partner Labs/Clinics"`** | Remove all inflated static numbers. Render **dynamic live count** from DB (e.g., `"20+ Verified Partners in Indore"` or exact `"{count} Verified Healthcare Partners in Indore"`), plus `"Launch Cohort • Expanding Weekly"` when under 25. |
| **Seed doctors showed `20–40%`** | Enforce backend/UI cap so partner directory cards only display approved category percentages (`30%` Pathology, `20%` Radiology, `20%` Cardiac, `10%` LPD/Admission). |
| **Hardcoded admin emails & client-side Razorpay simulator** | Zero hardcoded credentials in UI hints or forms. Zero "Simulate Success" buttons anywhere in checkout. Real Razorpay only for Individual; server-verified webhook/signature state machine. |
| **Online Family purchase allowed** | Removed completely from Razorpay flow. Family card always routes to Cash-Assisted workflow with transparent explanation. |

---

## 5. Key Bilingual (EN / HI) Microcopy Recommendations

Use clean, respectful English as the primary UI language with **light, natural Hindi (Devanagari) cues** in secondary helper lines for trust and zero-confusion on cash/clinic workflows:

| Context | English Primary | Light Hindi Touch (Helper / Subtext) |
| :--- | :--- | :--- |
| **Hero Sub-caption** | *Verified partner discounts across Indore — Pathology 30%, Radiology 20%, Cardiac 20%, Admission 10%.* | *इंदौर के विश्वसनीय लैब और अस्पतालों में 10% से 30% तक सीधी बचत।* |
| **Online Individual Rule** | *Online payment is for Individual Pass (₹499/yr) only.* | *ऑनलाइन पेमेंट केवल इंडिविजुअल प्लान (₹499/साल) के लिए है।* |
| **Family Cash-Assisted** | *Family Pass (₹999/yr • up to 5 members) is activated via cash with our representative.* | *फैमिली प्लान (5 सदस्य) हमारे प्रतिनिधि के माध्यम से कैश द्वारा सक्रिय किया जाता है।* |
| **Cash Upgrade Banner** | *Upgrade to Family by paying only ₹500 cash difference — your existing expiry date stays the same.* | *सिर्फ ₹500 का अंतर कैश देकर फैमिली प्लान में अपग्रेड करें — आपकी वैधता वही रहेगी।* |
| **Digital Pass Show Cue** | *Show this QR at the partner reception desk before billing.* | *बिल बनने से पहले रिसेप्शन पर यह QR कार्ड दिखाएं।* |
| **Receptionist Verified** | *VERIFIED ACTIVE — Apply approved MediConnect discount.* | *कार्ड सक्रिय है — निर्धारित छूट लागू करें।* |
| **Receptionist Invalid** | *PASS EXPIRED / INVALID — Standard clinic charges apply.* | *कार्ड समाप्त या अमान्य है — छूट लागू नहीं होगी।* |
| **Non-Medical Disclaimer** | *Membership benefits apply only on partner billing. Not an insurance or medical booking service.* | *यह केवल पार्टनर बिलिंग छूट सदस्यता है; बीमा या अपॉइंटमेंट सेवा नहीं।* |