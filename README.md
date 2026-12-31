<div align="center">

# 🇫🇮 Toiminimi Flow
### Privacy-First Finnish Sole Trader Accounting & Invoicing Suite

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![React 19](https://img.shields.io/badge/React-19.2-61dafb.svg)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178c6.svg)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-6.4-646cff.svg)](https://vite.dev/)
[![Tax Year](https://img.shields.io/badge/Vero%20Compliance-2027%20Statutes-003580.svg)](https://www.vero.fi)

**A 100% free, open-source single-entry bookkeeping (*maksuperusteinen yhdenkertainen kirjanpito*) and invoicing suite built specifically for Finnish sole traders (*toiminimiyrittäjät / yksityiset elinkeinonharjoittajat*).**

[Features](#-key-features) • [Local-First Privacy](#-local-first-privacy-architecture) • [Architecture Guide](docs/ARCHITECTURE.md) • [Design System (Apple HIG)](docs/DESIGN_SYSTEM.md) • [2027 Tax Engine](docs/FINNISH_TAX_ENGINE.md) • [Security Policy](docs/SECURITY.md) • [Contributing](CONTRIBUTING.md)

</div>

---

## 💡 Why Toiminimi Flow?

Finland has over 240,000 registered sole traders. Most freelancers, IT consultants, and gig workers face a harsh dilemma:

| Model | Players | Cost | Trade-offs | Toiminimi Flow Advantage |
| :--- | :--- | :--- | :--- | :--- |
| **Percentage Platforms** | OP Kevytyrittäjä | **5% of turnover** | Costs €1,000–€3,000+/year; locks you into one bank. | **€0/month**. Keep 100% of what you bill; use any bank. |
| **SaaS Light Accounting** | UKKO Toiminimi, Holvi Zen | **€15 – €95 / month** | Hidden fees for mileage logs and depreciation. | **100% Free & Open Source**. No monthly subscriptions. |
| **Accounting Agencies** | Tilitoimistot | **€100 – €250 / month** | Overkill for consultants with 5–30 monthly transactions. | Guided, self-serve single-entry cash-basis ledger. |
| **DIY Spreadsheets** | Excel / Google Sheets | **Free** | Anxiety over OmaVero box numbers and entrepreneur deduction. | **Spreadsheet-level privacy with accountant-level tax guidance.** |

---

## 🛡️ Local-First Privacy Architecture

Toiminimi Flow is **100% local-first with zero backend, zero accounts, and zero tracking**:

- **Zero Signup or Backend**: No login, no password database, no cloud servers, and no analytics cookies. Open the app and start invoicing and bookkeeping immediately.
- **On-Device Storage**: All ledger records stay inside your browser (`localStorage` for active state, IndexedDB for git-like snapshots and your linked folder handle).
- **Zero-Binary Receipt References & Unified Archive Folder**: Because browser `localStorage` has a ~5MB quota, receipts are never stored as Base64 strings (0 bytes binary). Connect one shared **Archive Folder** via the **W3C File System Access API** to save invoice PDFs, copy/auto-rename expense receipts, save JSON backups, and open files in 1 click, or store external links (for example your own Google Drive, iCloud, Dropbox, or OneDrive link).
- **Zero Third-Party Runtime Scripts & Strict CSP**: All JS and CSS (including build-time Tailwind CSS v4) are bundled locally with zero runtime CDN scripts, zero inline executable `<script>` tags, and defense-in-depth HTTP headers (`CSP`, `HSTS`, `COOP`, `CORP`, `X-Frame-Options`, `nosniff`) configured in `firebase.json`.
- **User-Owned Multi-Device Backups**: Move or merge data between computers using **unencrypted local JSON backups** (`toiminimi-backup_YYYY-MM-DD.json`) stored in your own private folder or personal cloud client with the built-in Smart Merge engine. No third-party app ever gets access to your files.

---

## ⚡ Key Features

- **Finnish Invoicing & SEPA Payment Engine**:
  - Automatic sequential invoice numbering and **per-item VAT pricing toggle** (`Excl. VAT` / `Incl. VAT`) supporting all four official Finnish VAT rates (`25,5 %`, `13,5 %`, `10 %`, `0 %`) and standard invoice units (`item`, `hour`, `day`, `month`, `km`).
  - Domestic **Finnish reference number (*viitenumero*)** (7-3-1 modulo 10) and **ISO 11649 `RF` Creditor Reference** generator with automatic switching based on the selected IBAN country.
  - **Automatic payment code switching**:
    - **Non-`FI` IBANs (e.g., `LT`, `BE`, `DE`)**: Vector **EPC069-12 v3.1 SEPA QR code**, auto-suggested `RF` reference, EU **Verification of Payee (VoP)** `Account Holder Name` field, and 1-click copy payment fields (omits the domestic Finnish barcode).
    - **`FI` IBANs**: Vector **Finnish Bank Bar Code (*pankkiviivakoodi*, Code-128C)** sized to Finance Finland (*Finanssiala ry*) specifications (`105 mm` bars, `12 mm` height, `>= 20 mm` quiet zones) + copyable **54-digit virtual bar code (*virtuaaliviivakoodi*)**, alongside the EPC SEPA QR code.
  - SFS 4175 Finnish currency & number formatting (`18 255,00 €`, `25,5 %`).
  - Professional PDF invoice export compliant with **Value Added Tax Act (*Arvonlisäverolaki*) § 209 e** (net unit price, net total, per-rate VAT breakdown, gross payable) and standardized `INV-YYYY-NNN_Client_YYYY-MM-DD.pdf` filenames.
- **The "Toiminimi Tax Safe" (*Verosuoja*)**:
  - Real-time calculation of **Safe-to-Withdraw Cash (*Turvallinen nostovara*)**.
  - Automatically isolates deductible business expenses and reserves both VAT payable and personal income tax buffer, preventing unexpected year-end back taxes (*jäännösvero*).
- **Form 5 Assistant (*Lomake 5 -apuri*)**:
  - Automatically maps your transactions to official Finnish Tax Administration (Vero) Form 5 sections:
    - **Net sales** (*Liikevaihto ALV 0%*)
    - **Grants and subsidies** (*Saadut tuet ja avustukset*, Starttiraha)
    - **Materials and supplies** (*Aineet ja tarvikkeet*)
    - **Other deductible expenses** (*Muut vähennyskelpoiset kulut*, including payment gateway fees)
    - **Additional deductions** (*Lisävähennykset* - Mileage & Home Office)
    - **Entrepreneur deduction (*Yrittäjävähennys*)**: Calculated automatically by the Finnish Tax Administration (Vero) from positive business profit (**5.5 %** from 2027; **5 %** in 2026)!
  - 1-click clipboard copy buttons with Finnish comma decimal notation for pasting directly into MyTax (*OmaVero*).
- **Driver's Log (*Ajopäiväkirja*)**:
  - Log business travel in personal vehicles (date, route, kilometers, purpose, passengers).
  - Automatically computes Form 5 additional deductions using statutory 2027 rates (**€0.58 / km** + **€0.04 / passenger**; 2026: **€0.55 / km**).
- **Home Office Deduction (*Työhuonevähennys*)**:
  - Toggle between statutory standard deduction tiers (Tier 1: €980 for >50% remote work; Tier 2: €490 for 25–50%; Tier 3: €245 for occasional) or actual expenses.
- **Merchant & POS Settlements**:
  - Record payouts from card terminals and payment gateways (Zettle, SumUp, Stripe, Wolt, Foodora) tracking gross sales and deductible commission fees.
- **Tax Calendar Sync (.ics)**:
  - Computes statutory deadlines for VAT, Form 5, prepayments (*ennakkovero*), and additional prepayment (*lisäennakko*).
  - Export standard RFC 5545 `.ics` iCalendar files with built-in alarms (7 days and 2 days before) for Google Calendar, Apple Calendar, and Outlook.
- **Apple HIG & Cross-OS Ergonomics**:
  - Touch-friendly 44×44px minimum targets, spring drag gestures, and pull-to-refresh with subtle haptic vibration.
  - Mobile CSS scroll-snap horizontal carousel with active dot indicators for top cashflow & tax metrics.
  - Responsive table-to-card reflow preventing horizontal overflow on phones and tablets.
  - Input auto-zoom prevention (16px touch scale) on iOS Safari.
- **Progressive Web App (PWA) Offline Architecture**:
  - Installable on iOS (Safari Home Screen), Android (Chrome), Windows, and macOS.
  - Service worker caching (`public/sw.js`) guarantees 100% offline functionality without internet connectivity.
- **Git-Like Ledger Snapshot, Version History & Multi-Device Smart Merge**:
  - **Global Header Quick-Save Trigger**: Dynamic header pill displays unsaved mutations counter (`Save Snapshot · 3`) and switches to a calm status (`✓ Saved · #7f3a9c`) when clean.
  - **Git-Like Immutable Checkpoints**: Snapshots are saved to an isolated IndexedDB store (`toiminimi_snapshots_db`) using 0 bytes of `localStorage` quota.
  - **Deterministic Diff Engine**: Line-by-line visual inspector showing exact additions (`+`), modifications (`~`), and deletions (`-`) across invoices, expenses, travel records, and business settings with financial KPI deltas.
  - **Multi-Device Smart Merge Engine**: Seamlessly combine changes across multiple PCs/laptops (e.g. desktop at office and laptop at home) using UUID matching and timestamp resolution with zero lost edits.
  - **Auto-Safety Restores**: Generates an automatic safety snapshot prior to restoring older checkpoints or importing backup files so no work is ever lost.
  - **Unified Archive Folder Routing & Tips**: Connect one local folder (shared across **Backup**, **Expense**, and **Invoice** tabs) via the W3C File System Access API. When connected with active read/write permission, the app detects your folder layout (`Archive Root`, `Year Folder`, single bucket, or `Flat`), offers a 1-click **Create `<Year>` Folders** helper, and routes:
  - Outgoing invoice PDFs → `<Year>/01_Invoices/INV-YYYY-NNN_Client_YYYY-MM-DD.pdf` (falls back to normal browser download if disconnected or needing reconnect)
  - Expense receipts → optional 1-click copy & auto-rename to `<Year>/02_Expenses_Receipts/YYYY-MM-DD_Vendor_XX-XXEUR_Category.<ext>` (keeps original file untouched)
  - Backups → `toiminimi-backup_YYYY-MM-DD.json` and `toiminimi_latest_backup.json` in `<Year>/05_Backups/`, plus optional silent session auto-backup (updates `toiminimi_latest_backup.json` 8 seconds after edits stop without popup prompts)
  - **1-click reconnect after browser restart**: Chromium resets folder write permissions on restart; status badges show when a single click is needed to resume direct writes.
  - **Zero-backend cloud backup tip**: To keep private cloud copies automatically without connecting any app account or OAuth, link a local folder managed by your OS desktop sync client (such as Google Drive for Desktop, OneDrive, iCloud Drive, or Dropbox). The app remains 100% local while your OS syncs saved files in the background.

---

## 🏛️ 2027 Finnish Tax Compliance Engine

All tax parameters are centralized in [`services/veroTaxEngine.ts`](services/veroTaxEngine.ts) via `getTaxRatesForYear(year)` reflecting official Verohallinto, ETK, and Kela statutes (preserving 2026 rates for closing returns):

```typescript
export const VERO_CONSTANTS = {
  MILEAGE_RATE_2027: 0.58,                    // €/km in 2027 (2026: 0.55)
  PASSENGER_RATE_2027: 0.04,                  // €/km per extra passenger
  TRAILER_RATE_2027: 0.10,                    // €/km with work trailer (2026: 0.09)
  HOME_OFFICE_TIER_1: 980,                    // Over 50% home working days
  HOME_OFFICE_TIER_2: 490,                    // 25% - 50% home working days
  HOME_OFFICE_TIER_3: 245,                    // Occasional remote work
  STANDARD_VAT_RATE: 25.5,                    // General VAT rate in Finland (since 1.9.2024)
  REDUCED_VAT_RATE_2026: 13.5,                // Reduced VAT (unchanged in 2027)
  VAT_EXEMPTION_THRESHOLD: 20000,             // Small business threshold (€20,000)
  YEL_MANDATORY_THRESHOLD_2027: 9758.84,      // 2027 statutory minimum annual YEL income (2026: 9423.09)
  YEL_UNEMPLOYMENT_THRESHOLD_2027: 16033,     // 2027 Yrittäjäkassa / Kela threshold (2026: 15481)
  YEL_BASE_RATE_2027: 24.4,                   // Uniform across all ages (22% discount first 48 mo)
  ENTREPRENEURIAL_DEDUCTION_RATE_2027: 0.055  // 5.5% Entrepreneur deduction from 2027 (2026: 5%)
};
```

---

## 🚀 Quick Start

### Prerequisites
- [Node.js](https://nodejs.org/) (version 18 or higher; Node 20+ recommended)
- `npm` or `pnpm`

### Installation & Local Run

```bash
# 1. Clone the repository
git clone https://github.com/alexysimus/ToiminimiFlow.git
cd ToiminimiFlow

# 2. Install dependencies
npm install

# 3. Start local development server
npm run dev
```

Visit `http://localhost:3000` in your browser.

### Building & Testing

```bash
# Run unit tests (Vitest, synthetic data only)
npm test

# Type check and build optimized bundle
npm run lint
npm run build

# Preview production build locally
npm run preview
```

The production output is placed in `dist/` ready to be served by any static host.

---

## 🌐 Deployment

Because Toiminimi Flow runs completely client-side in the browser, it costs **€0 / month** to host on:

- **Cloudflare Pages**: Connect your GitHub repository; framework preset: `Vite`; build command: `npm run build`; output directory: `dist`.
- **Vercel**: Import repository; build command: `npm run build`; output directory: `dist`.
- **GitHub Pages**: Add a standard GitHub Action to deploy `dist/` on push to `main`.

---

## 🗺️ Roadmap

- [x] **EPC069-12 v3.1 SEPA QR Code**: Crisp vector QR codes on invoice previews and PDFs for Finnish and non-`FI` SEPA IBANs (`LT`, `BE`, `DE`, etc.).
- [x] **ISO 11649 `RF` Reference Generator**: Auto-switching + 1-tap toggle between domestic Finnish *viitenumero* and international `RF` Creditor References.
- [x] **Finnish Bank Bar Code (*Pankkiviivakoodi*, Code-128C)**: Vector 1D barcode + copyable 54-digit *virtuaaliviivakoodi* for `FI` IBANs.
- [x] **Per-Item VAT Pricing Toggle**: Mix VAT-exclusive and VAT-inclusive line items accurately across UI, tax engine, and PDFs.
- [ ] **Periodic VAT Return Helper**: Dedicated quarterly/monthly OmaVero ALV modal for Box 301, Box 307, and Box 308.
- [ ] **Asset Depreciation (*Poistot*)**: Tracking capital investments over €1,200 depreciated at 25% reducing balance under Form 5 depreciation.

---

## 🤝 Open Source & Contributing

Contributions, bug reports, and feature requests are very welcome!

1. Fork the Project
2. Create your Feature Branch (`git checkout -b feature/AmazingFeature`)
3. Commit your Changes (`git commit -m 'feat: add amazing feature'`)
4. Push to the Branch (`git push origin feature/AmazingFeature`)
5. Open a Pull Request

---

## ⚖️ Legal Disclaimer

*Toiminimi Flow is an independent open-source software project and calculation aid. It is not affiliated with or endorsed by the Finnish Tax Administration (Verohallinto / Vero). This software is provided for informational and record-keeping purposes and does not constitute formal legal, accounting, or tax advice. Always review your final figures in MyTax (OmaVero) before official submission.*

---

## 📄 License

Distributed under the **MIT License**. See [`LICENSE`](LICENSE) for more information.
