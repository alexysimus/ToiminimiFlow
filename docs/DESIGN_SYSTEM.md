# Design System & UI Specifications
## Project: Toiminimi Flow

---

## 1. Design Philosophy: Apple HIG × Finnish Minimalist Precision

Toiminimi Flow pairs the clarity and tactile elegance of **Apple Human Interface Guidelines (HIG)** with the uncluttered, functional precision of **Finnish design**.

### Core Tenets
1. **Clarity & Dignity**: Financial applications must convey trust and authority. No garish banner ads, no animated clutter, and no dark patterns.
2. **Tactile & Ergonomic**: Touch targets adhere to Apple's 44×44 pt minimum. Native spring drag gestures, haptic feedback pulses, and pull-to-refresh feel at home on mobile screens.
3. **Materials & Depth**: Subdued frosted glass (`ios-glass` backdrop blur 20px, saturation 180%), hairline 1px borders, and soft layered shadows create visual hierarchy without visual noise.
4. **Adaptive Tiered Density**: Layouts adapt dynamically to screen size, using progressive disclosure so dense tax tables never overwhelm small displays.

---

## 2. Color Palette (Finnish Flag Identity)

The palette is derived directly from the statutory colors of the **Finnish Flag (*Siniristilippu*)** and Nordic winter landscape:

| Token Name | Hex Code | Visual Swatch | Semantic Usage |
| :--- | :--- | :--- | :--- |
| **Finnish Flag Blue** | `#003580` / `#002F6C` | 🟦 Siniristi | Primary brand accent, primary CTA buttons, active sidebar tabs, key badges. |
| **Deep Flag Navy** | `#001D4A` | ⬛ Deep Navy | High-contrast header text, brand logo mark, dark button hover states. |
| **Ice Blue Tint** | `#EDF4FC` | 🧊 Ice Blue | Inset summary cards, info callout banners, secondary button backgrounds. |
| **Ice Border Blue** | `#BFDBFE` | 🔷 Ice Border | Hairline borders for tax callouts, active focus rings, selected card outlines. |
| **Snow White** | `#FFFFFF` | ⬜ Pure White | Card backgrounds, modal surfaces, table row backgrounds. |
| **Nordic Canvas Slate** | `#F8FAFC` / `#F2F2F7` | ◽ System Gray | Global viewport canvas (desktop slate `#F8FAFC`, iOS system gray `#F2F2F7`). |
| **Safe Emerald** | `#059669` / `#10B981` | 🟩 Green | "Safe to Withdraw" cash, paid invoice status, positive net margin. |
| **Tax Safe Amber** | `#D97706` / `#F59E0B` | 🟧 Amber | VAT reserve holdings, upcoming tax deadlines (within 14 days). |
| **Overdue Rose** | `#E11D48` / `#F43F5E` | 🟥 Rose | Overdue tax returns, unpaid invoices past due date, deletion actions. |

---

## 3. Typography: Inter & JetBrains Mono

### Primary Typeface: Inter (Variable Font)
- **Local Asset**: `public/fonts/Inter-VariableFont.ttf` (Preloaded & cached offline in PWA service worker)
- **Fallback / CDN**: [Google Fonts (Inter)](https://fonts.google.com/specimen/Inter)
- **License**: SIL Open Font License 1.1 (100% open-source safe for public OSS repository)
- **Role**: All application UI, navigation, buttons, modals, form inputs, headings, and data cards.
- **Why Inter**: Designed by Rasmus Andersson specifically for computer screens and user interfaces, Inter is one of the world's most legible and refined sans-serif UI typefaces. It provides:
  - **Tall X-Height & Disambiguation**: Crystal-clear legibility at small sizes (`11px` - `13px`) with unambiguous glyphs for numerals and Latin letters.
  - **Flawless Finnish Diacritics**: Native, balanced optical diacritic positioning for Finnish letters (`ä`, `ö`, `å`, `Ä`, `Ö`, `Å`).
  - **Variable Font Flexibility**: Smooth continuous interpolation from 100 (Thin) to 900 (Black) in a single compact 874 KB font binary.

### Minimum Font Size Scale (Apple HIG Alignment)
To preserve crisp legibility across phones, laptops, and Finnish diacritics (`ä`, `ö`, `å`), UI text follows Apple iOS HIG's **`11 pt` minimum floor** (Caption 2) mapped to Tailwind utilities:

| UI Role | Tailwind Class | Effective Size | Apple HIG Equivalent | Rule |
| :--- | :--- | :--- | :--- | :--- |
| **Eyebrows, badges, table headers, timestamps** | `text-[11px]` | `11 px` | Caption 2 (floor) | Hard minimum - never use `text-[10px]` or smaller anywhere. |
| **Secondary prose, helper notes, table cells, compact buttons** | `text-xs` | `12 px` | Caption 1 / Footnote | Default for dense bookkeeping metadata and hints. |
| **Primary UI text, nav links, modal prose, card actions** | `text-sm` | `14 px` | Subhead / Callout | Preferred for dialogs, confirmations, and reading flows. |
| **Touch form inputs (`<input>`, `<select>`, `<textarea>`)** | `text-base sm:text-sm` (or `sm:text-xs`) | `16 px` mobile | Body / Input | Prevents iOS Safari auto-zoom on focus. |
| **Section / modal headings** | `text-base` – `text-2xl` | `16–24 px` | Headline / Title | Clear visual hierarchy with tight tracking. |

### Monospace Typeface: JetBrains Mono
- **Role**: IBAN bank accounts, Finnish reference numbers (*viitenumero*), Y-tunnus, and currency displays.
- **Key Feature**: Enables `.tabular-nums` so numbers align vertically without layout jitter when sums update.

```css
@font-face {
  font-family: 'Inter';
  src: url('/fonts/Inter-VariableFont.ttf') format('truetype-variations'),
       url('/fonts/Inter-VariableFont.ttf') format('truetype');
  font-weight: 100 900;
  font-display: swap;
}

body {
  font-family: 'Inter', -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
}

.font-mono {
  font-family: 'JetBrains Mono', monospace;
  font-variant-numeric: tabular-nums;
}
```

---

## 4. Responsive Viewport Tiers & Adaptive Layouts

The application adapts across four screen-size tiers:

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                              RESPONSIVE VIEWPORT TIERS                                 │
└────────────────────────────────────────────────────────────────────────────────────────┘
 [Tier A: Mobile Phone]          [Tier B: Tablet / Foldable]       [Tier C: Desktop / Wide]
  320px – 767px                   768px – 1023px                    1024px – 2560px+
  ┌───────────────────┐           ┌───────────────────────┐         ┌────────────────────────┐
  │ [Header]          │           │ [Side] [Content]      │         │ [Sidebar] [2-Col Grid] │
  │ [Main Content]    │           │        [2-Col Grid]   │         │           [Tables]     │
  │                   │           │                       │         │           [Tax Safe]   │
  │ [Bottom Tab Bar]  │           └───────────────────────┘         └────────────────────────┘
  └───────────────────┘
```

### Tier A: Mobile (< 768px - Touch-First iPhone & Android)
- **Navigation**: Apple HIG bottom tab bar with 4 core tabs (Home, Invoices, Expenses, Taxes) + 5th tab opening an iOS "More" bottom sheet.
- **Touch Ergonomics**: All tappable elements adhere to `>= 44×44px` with active scale compression (`active:scale-95`).
- **Gestures**: Spring-based pull-to-refresh (`PullToRefresh.tsx`) with haptic pulse (12ms), and swipeable bottom sheets (`BottomSheet.tsx`).
- **Safe-Area Insets**: Incorporates `env(safe-area-inset-top)` and `env(safe-area-inset-bottom)` to protect against notch and home indicator cutoffs.

### Tier B: Tablet & Foldable (768px – 1023px)
- **Navigation**: Collapsible left navigation drawer.
- **Layout**: 2-column dashboard layout (Cashflow metrics on left, Tax Safe & Deadlines on right).

### Tier C: Desktop & Ultrawide (1024px+)
- **Navigation**: Persistent left sidebar with instant 1-click OmaVero external drawer.
- **Layout**: Full multi-column view with detailed data tables, month-by-month Recharts bar chart, and side-by-side tax calculators.

---

## 5. Tiered Density for Crowded Components

Financial applications become crowded very quickly. To prevent visual fatigue:

### 1. Progressive Disclosure
- **Dashboard**: High-level financial cards show the immediate takeaway ("Safe to Withdraw €3,450"). Clicking or expanding unveils the full breakdown (Gross Income → Expenses → VAT reserve → Income tax reserve).
- **Form 5 Assistant**: Summary totals are displayed first; users can drill down into individual expense categories or click "Copy" without reading 50 table rows.

### 2. Inspection Popover (`TextReveal.tsx`)
- Long Finnish compound words (*arvonlisäveroilmoitus*, *elinkeinotoiminnan tulos*) or long client addresses easily break card layouts on mobile.
- `TextReveal` renders clean 1-line or 2-line truncated text on mobile. Tapping it summons an iOS-style translucent floating popover displaying the full text with a 1-tap clipboard copy button.

### 3. Modal Workspaces & Viewport-Anchored Portals
- Complex calculations (e.g., Recording POS card batch settlements, consulting the beginner's tax guide, or filing Form 5) and confirmation/restore dialogs are isolated in dedicated `BottomSheet` / modal workspaces, keeping the primary viewport clean.
- **Portal Requirement**: Every modal, sheet, and dialog MUST render via `createPortal(..., document.body)` (built into `BottomSheet.tsx` and `Form5AssistantModal.tsx`). Never render raw `fixed inset-0` overlays directly inside tab views, because ancestor `transform` layers (such as active pull-to-refresh gestures) trap `position: fixed` elements relative to the full page height instead of the user's current viewport.
- **Immediate Visibility**: Confirmation, merge, restore, and task dialogs use `BottomSheet` with `position="top"` so they appear at the top of the current viewport without requiring scrolling.
- **Pull-to-Refresh Guard**: `PullToRefresh.tsx` keeps `transform: none` at rest (`pullY === 0 && !isRefreshing`) so it never creates an unnecessary CSS containing block or compositor layer.

---

## 6. Finnish Localization Standards (SFS 4175 Standard)

All numerical, temporal, and financial values must adhere to the Finnish national standard **SFS 4175** (`services/formatUtils.ts`):

| Format Type | Finnish SFS 4175 Standard | Incorrect / Non-Compliant | Utility Function |
| :--- | :--- | :--- | :--- |
| **Currency** | `18 255,00 €` (non-breaking space thousands, comma decimal, trailing €) | `€18,255.00` or `18.255,00 €` | `formatFinnishCurrency(num)` |
| **Decimals** | `25,5 %`, `0,58 €/km` (comma decimal separator) | `25.5%`, `0.58` | `formatFinnishPercent(num)` |
| **Dates** | `d.m.yyyy` (`23.10.2026`, `2.2.2026` no leading zero on day/month) | `2026-10-23`, `10/23/2026` | `formatFinnishDate(date)` |
| **Date Ranges** | `2.10.2026 – 15.1.2027` (en-dash with spaces) | `2.10.2026-15.1.2027` | `formatFinnishDateRange(s, e)` |
| **Time** | `klo 18.45` or `18.45` (24-hour clock, period separator) | `6:45 PM`, `18:45` | `formatFinnishTime(date)` |
| **IBAN** | `FI21 1234 5600 0007 85` (4-character space-separated blocks) | `FI2112345600000785` | `formatFinnishIban(iban)` (HTML NBSP) / `formatIbanForInput(iban)` (ASCII space for `<input>` & invoice PDFs; stored & encoded unspaced via `sanitizeIbanInput()`) |
| **Viitenumero / RF** | `12345 67890` (5-digit blocks right-to-left) or `RF18 5390 0754 7034` (4-char blocks) | `1234567890` | `formatReferenceNumber(ref)` |

---

## 7. Bilingual Hybrid Terminology Pattern & Official Authority Guidelines

### Design Rationale: Why English UI + Official Finnish Terms?
1. **Accessibility for International Entrepreneurs**: English UI makes the application accessible to non-native Finnish speakers operating a *toiminimi* in Finland.
2. **Statutory Alignment with OmaVero**: Sole traders must report their taxes in Finnish or English inside the official **MyTax (OmaVero)** portal. Pairing the official English and Finnish terms helps users locate the exact matching section.
3. **The Solution**: All essential financial and regulatory concepts use the **Official Bilingual Hybrid Pattern** (enforced in [`AGENTS.md`](../AGENTS.md)): both the English and Finnish terms must come from the responsible official Finnish authority.

### Official Authority Terminology Alignment Table

| Official English Term | Official Finnish Term | Authority / Source | Context / Field |
| :--- | :--- | :--- | :--- |
| **Business tax return - Business operators and self-employed persons (Form 5)** | *Elinkeinotoiminnan veroilmoitus - liikkeen- tai ammatinharjoittaja (Lomake 5 / 3049)* | Verohallinto (`vero.fi`) | Annual statutory business tax return |
| **Prepayment / Prepayments** | *Ennakkovero* | Verohallinto (`vero.fi`) | Advance income tax installments |
| **Additional prepayment** | *Lisäennakko* | Verohallinto (`vero.fi`) | Voluntary top-up to reduce back taxes and interest |
| **Back taxes** *(residual tax)* | *Jäännösvero* *(informal: mätkyt)* | Verohallinto (`vero.fi`) | Tax still owed after final tax assessment |
| **Entrepreneur deduction** | *Yrittäjävähennys* | Verohallinto (`vero.fi`) | Automatic deduction calculated by Vero: 5,5 % from 2027, 5 % in 2026 (not entered manually) |
| **Net sales** | *Liikevaihto (ALV 0 %)* | Verohallinto (`vero.fi`) | Regular sales revenue excluding VAT and discounts |
| **Grants and subsidies** | *Saadut tuet ja avustukset* | Verohallinto (`vero.fi`) | Public grants (e.g. *starttiraha*), ALV 0 % |
| **Start-up grant** | *Starttiraha* | Työmarkkinatori (`tyomarkkinatori.fi`) | Discretionary early-stage entrepreneur support |
| **Materials and supplies** | *Aineet ja tarvikkeet* | Verohallinto (`vero.fi`) | Raw materials, goods, and supplies |
| **Other deductible expenses** | *Muut vähennyskelpoiset kulut* | Verohallinto (`vero.fi`) | Software, marketing, insurance, fees, travel |
| **Additional deductions** | *Lisävähennykset* | Verohallinto (`vero.fi`) | Temporary business trips & workspace deductions |
| **Driver's log / Kilometre allowance** | *Ajopäiväkirja / Kilometrikorvaus* | Verohallinto (`vero.fi`) | Private car business trips (0,58 €/km in 2027; 0,55 €/km in 2026) |
| **Workspace deduction** | *Työhuonevähennys* | Verohallinto (`vero.fi`) | Formula tiers for sole traders (980 € / 490 € / 245 €) |
| **Self-employed persons' pension insurance (YEL)** | *Yrittäjän eläkevakuutus (YEL-vakuutus)* | ETK (`etk.fi`) / `tyoelake.fi` | Statutory self-employed pension |
| **Value added tax (VAT)** | *Arvonlisävero (ALV)* | Verohallinto (`vero.fi`) | Indirect consumption tax |
| **General VAT rate (25,5 %)** | *Yleinen verokanta (25,5 %)* | Verohallinto (`vero.fi`) | Most goods and services since 1.9.2024 |
| **Reduced VAT rate (13,5 % / 10 %)** | *Alennettu verokanta (13,5 % / 10 %)* | Verohallinto (`vero.fi`) | Food/books/transport (13,5 % from 1.1.2026); periodicals (10 %) |
| **VAT reverse charge** | *Käännetty verovelvollisuus* | Verohallinto (`vero.fi`) | Buyer liable for VAT (EU B2B, construction) |
| **Single-entry bookkeeping** | *Yhdenkertainen kirjanpito* | Finlex (`Kirjanpitolaki`) / `vero.fi` | Cash-basis daily tracking permitted for sole traders |
| **Cash basis / Accrual basis** | *Maksuperuste / Suoriteperuste* | Verohallinto (`vero.fi`) | Recognition timing for bookkeeping and VAT |
| **Private withdrawal** | *Yksityisotto* | Verohallinto (`vero.fi`) | Transfer from business account for personal use |
| **Business ID** | *Y-tunnus* | PRH / YTJ (`prh.fi`, `ytj.fi`) | Official Finnish business registration number |
| **Reference number** | *Viitenumero* | Finance Finland (`finanssiala.fi`) | Domestic bank invoice reference (7-3-1 check digit) |
| **Creditor Reference (RF)** | *RF-viite (ISO 11649)* | Finance Finland / European Payments Council | International SEPA payment reference (Mod-97-10 check digits) |
| **Bank bar code** | *Pankkiviivakoodi* | Finance Finland (`finanssiala.fi`) | 1D Code-128C payment bar code (`FI` IBANs only) |
| **Virtual bar code** | *Virtuaaliviivakoodi* | Finance Finland (`finanssiala.fi`) | 54-digit copyable payment string (`FI` IBANs only) |
| **Due date** | *Eräpäivä* | Finance Finland / `vero.fi` | Last payment date of an invoice |
| **Payment terms** | *Maksuehto* | `vero.fi` / Commercial invoicing | Payment window in days (e.g. 14 pv) |
| **Credit transfer form** | *Tilisiirtolomake* | Finance Finland (`finanssiala.fi`) | Standard invoice bottom payment slip |
| **Account Holder Name (VoP)** | *Maksunsaajan nimi (Verification of Payee)* | EU Instant Payments Regulation (Oct 2025) / EPC | Registered bank account holder name matched by payer banks |

> **App-specific concepts (no Finnish statutory bracket)**: `Safe to Withdraw` and `Tax Safe` are Toiminimi Flow product metrics, not official statutory terms. Do not pair them with Finnish statutory terms like *Yksityisotto* or *Verosuoja* as if they were official authority labels.

> **Note on Form 5 numbering**: The official Finnish Tax Administration Form 5 (*3049*) uses named sections rather than corporate 3-digit box codes (`300`, `340`, `350`, `374`, `378`, `380` originate from software transfer schemas / Form 6B). The **entrepreneur deduction (*yrittäjävähennys*)** is calculated automatically by Vero and is not entered manually on Form 5.

### C. Clean English-First UI Invariant for Non-Tax Action Controls
To prevent visual clutter and awkward compound translations:
1. **Generic Application Mechanics Use Clean English**:
   - Standard actions, buttons, toolbars, and modal titles use concise, modern English (e.g., `Save Snapshot`, `Version History`, `Compare Changes`, `Restore Snapshot`, `Smart Merge`, `Download Backup`, `Choose File`, `Unsaved Changes`).
   - Do NOT force Finnish translations onto generic UI controls where English is universally understood by creators and developers.
2. **Finnish Reserved Strictly for Statutory / Tax Concepts**:
   - Finnish terminology is preserved where it directly relates to legal, accounting, or governmental compliance (e.g., `OmaVero`, `ALV`, `Form 5 / Lomake 5`, `Y-tunnus`, `Viitenumero`, `YEL`, `Starttiraha`, `Maksuperuste`).
3. **Dynamic State-Driven Actions**:
   - Action buttons like `Save Snapshot` reflect real change state in plain English without exposing Git jargon (`HEAD`, commit hashes, tombstones):
     - **Dirty State (`dirtyCount > 0`)**: Visually prominent with a compact numeric counter (e.g., `Save Snapshot 3` in header, compact `3` pill in sidebar to prevent label truncation).
     - **Clean State (`dirtyCount === 0`)**: Calm status indicator (`Saved`) without redundant technical hashes.
   - **Compact Version History**: Shows the 3 most recent snapshots as slim expandable rows with SFS 4175 date + time (`d.m.yyyy klo HH.mm`), smart plain-English summaries, `All` / `Pinned` filter chips, and a `Show more (N older)` toggle. Secondary actions (`Pin to keep`, `Download (.json)`, `Delete`) live inside the expanded row.

## 8. Cross-OS Compatibility (iOS, Android, Windows, macOS, Linux)

While Toiminimi Flow embodies Apple HIG elegance, it is engineered for flawless cross-platform performance across all major operating systems:

| OS / Platform | Primary Input & Screen Trait | Optimization & Compatibility Guard |
| :--- | :--- | :--- |
| **iOS / iPadOS** | Touch screen, Safari engine (WebKit), notch/Dynamic Island | `min-h-[44px]` touch targets, `.pt-safe`/`.pb-safe` safe area insets, `text-base sm:text-sm` (16px minimum on touch) to prevent Safari viewport auto-zoom on input focus, haptic vibration support, smooth inertia scrolling. |
| **Android** | Touch screen, Chrome/Blink engine, hardware/gesture back nav | Chrome pull-to-refresh coordination (`touch-action: pan-y`), native PWA installation banner, scroll snap with standard touch resistance, `theme-color: #003580` address bar styling. |
| **macOS** | Mouse cursor, trackpad pinch/swipe, Retina displays | Discrete hover states (`hover:bg-slate-50`), smooth trackpad scrolling, Inter font rendering with subpixel antialiasing (`-webkit-font-smoothing: antialiased`). |
| **Windows** | Mouse cursor, high-DPI scaling, standard scrollbars | Custom minimal cross-browser scrollbars, standard keyboard accessibility (`Tab`, `Escape`, `Enter`), no horizontal overflow clipping on narrow windows. |
| **Linux** | Open-source desktop environments (GNOME, KDE) | System font fallbacks (`-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif`), cross-browser CSS variables. |

---

## 9. Mobile Metric Carousel & Table-to-Card Reflow

### Mobile Horizontal Scroll-Snap Carousel
On mobile viewports (`< 640px`):
- The top 4 KPI metric cards (Turnover, Expenses, Net Profit, Safe to Withdraw) reflow into a **CSS scroll-snap horizontal carousel** (`overflow-x-auto snap-x snap-mandatory scrollbar-none`).
- Each card occupies `82vw` to provide natural peek visibility for adjacent cards.
- Interactive and synchronized **dot indicators** below provide spatial orientation and 1-tap jumping.
- On tablet & desktop (`>= 640px`), the cards seamlessly render as a responsive 2-column or 4-column high-density grid.

### Mobile Table-to-Card Reflow
- Multi-column tables (Invoices, Expenses, Driver's log, Tax Deadlines) cause horizontal scrolling and layout breakage on mobile devices (`< 768px`).
- Below 768px, all tables automatically reflow into **Apple-style grouped inset cards** with clear primary typography, prominent euro numbers, high-contrast status pills, and minimum 44×44px touch targets.

---

## 10. Progressive Web App (PWA) & Offline Architecture

Toiminimi Flow operates as a native-grade Progressive Web App:
- **Web App Manifest** (`public/manifest.json`): Standalone display mode, Finnish flag theme `#003580`, 512×512 SVG app icon, Finnish localization descriptions.
- **Service Worker** (`public/sw.js`): Offline caching (`toiminimi-flow-v4`) with cache-first app shell and stale-while-revalidate static assets, registered from `index.tsx` (no inline `<script>` tags so strict CSP holds).
- **Zero Runtime Script CDNs**: Tailwind CSS v4 is compiled at build time via `@tailwindcss/vite` into local static CSS; zero third-party runtime JavaScript executes alongside on-device ledger storage.
- **SEO & Social Cards**: Semantic JSON-LD structured data (`WebApplication`), OpenGraph and Twitter cards, crawler-friendly `robots.txt`.


