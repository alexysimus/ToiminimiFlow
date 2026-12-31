# Security Policy & Open Source Guidelines
## Project: Toiminimi Flow

---

## 1. Security Philosophy: Zero-Knowledge by Design

Because Toiminimi Flow manages business invoicing, client databases, and tax data for Finnish sole traders, security and privacy are treated as first-order architectural invariants:

1. **Client-Side Data Ownership**: No financial data, invoice details, client names, or profit numbers are ever sent to an external server. Everything runs and stays locally in the user's browser.
2. **No Data Mining or Tracking**: Zero analytics trackers, zero advertisement SDKs, zero cookies, and zero telemetry.
3. **User-Managed Backups**: Multi-device transfers use exported local JSON backups or a user-selected local folder synced by the user's own OS cloud client (Drive / iCloud / OneDrive). The app has zero OAuth credentials or backend access to any cloud account.
4. **Local Snapshot & History Privacy**: Version history checkpoints, diff summaries, and ledger snapshots reside in client-side IndexedDB (`toiminimi_snapshots_db`). Restoring, comparing, or inspecting snapshots happens entirely in-memory with zero network calls.

---

## 2. Secrets & Credential Management (Zero-Leak Policy)

When contributing or developing locally:

- **Never Commit `.env`, Backups, or Exported PDFs**:
  - The repository's [`.gitignore`](../.gitignore) ignores `.env*` (except `.env.example`), `*backup*.json`, `*snapshot*.json`, `*varmuuskopio*.json`, `INV-*.pdf`, `Lasku_*.pdf`, `*.p8`, `*.p12`, `*.pfx`, `*.key`, `*.pem`, `*credential*`, and `coverage/`.
  - Always verify git staging with `git status` and `git diff --cached` before committing (consider running a local pre-commit leak check hook).
- **Never Hardcode Secrets**:
  - API keys, tokens, or private credentials must never appear in `.ts`, `.tsx`, `.json`, or markdown files.
- **Enable GitHub Push Protection**:
  - In your GitHub repository settings, navigate to **Settings > Code security and analysis > Secret scanning** and ensure **Push protection** is enabled. GitHub will automatically block pushes that contain detected secrets.

---

## 3. Privacy & Test Data Hygiene

When creating test cases, screenshots, or documentation:
- **Never Use Real Financial Data**: Never commit personal Y-tunnus (business IDs), personal bank account numbers (IBANs), personal home addresses, or actual customer contact details.
- **Official Finnish Placeholders**: Always use synthetic, standardized placeholders:
  - Business Name: `Tmi Esimerkki` or `Tmi Alex Developer`
  - Business ID: `1234567-8`
  - IBAN: `FI21 1234 5600 0007 85` (Finnish valid test IBAN) or `LT12 1000 0111 0100 1000` (non-`FI` valid test IBAN)
  - Reference Number: `12345 67890`

---

## 4. Reporting a Security Vulnerability

If you discover a security vulnerability in Toiminimi Flow, please do not open a public issue.

Instead, report it privately via GitHub:
1. Go to **Security > Advisories** on the GitHub repository: [github.com/alexysimus/ToiminimiFlow/security/advisories](https://github.com/alexysimus/ToiminimiFlow/security/advisories).
2. Click **New draft security advisory**.
3. Detail the nature of the issue and steps to reproduce.

We will review reports promptly and publish patches with appropriate attribution.

---

## 5. Open-Source Environment Variables & Secret Separation Standard

To adhere to industry-standard open-source governance and Twelve-Factor App principles, all project configuration follows strict classification:

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                        OPEN-SOURCE CREDENTIAL CLASSIFICATION                           │
└────────────────────────────────────────────────────────────────────────────────────────┘
  [Public in Git]                [Local / Env Override]            [Never in Git / Client]
  • .env.example (template)      • .env / .env.local               • Deployment API tokens
  • config/brand.ts              • Custom VITE_APP_URL / branding  • Service Account JSONs
  • .github/FUNDING.yml          • Local development overrides     • DNS Registrar API tokens
  • firebase.json (static host)
```

### 1. Client-Only Runtime & No Secrets in Browser Bundles
- Toiminimi Flow has **no backend, no user authentication, and no cloud database**. No API keys, OAuth tokens, or secrets are required to run or build the app.
- Any future static-hosting deployment tokens or registrar credentials stay strictly outside Git and outside client `.env` files.
- All configuration overrides in `.env.local` use `import.meta.env.VITE_*` and are strictly optional branding metadata.

---

## 6. GDPR Compliance & Zero Analytics

Under the EU **General Data Protection Regulation (GDPR)** and **ePrivacy Directive** (enforced in Finland by *Traficom* and the Office of the Data Protection Ombudsman *Tietosuojavaltuutettu*):

- Toiminimi Flow loads **zero analytics trackers, zero advertising SDKs, and zero third-party telemetry scripts**.
- No tracking cookies or cross-session identifiers are created on the user's device.
- No cookie consent banner is required because the app only uses strictly necessary on-device browser storage (`localStorage` and IndexedDB) to save the user's own bookkeeping ledger and snapshots locally.

---

## 7. Zero-Binary Storage & Receipt File Handling Security

Handling financial receipts and invoices entails stringent data privacy, quota constraints, and browser sandboxing safeguards:

### 1. Storage Quota Protection (Zero Binary Storage)
- Browser `localStorage` is subject to a strict hard limit (~5MB across the entire origin).
- Storing Base64-encoded PDF documents or high-resolution camera photos causes rapid quota exhaustion (`QuotaExceededError`) and risks corrupted write operations.
- Toiminimi Flow enforces a **Zero-Binary Storage invariant**:
  - No binary blobs or Base64 image payloads are allowed in `localStorage`.
  - When a user attaches a receipt file, only its `name` and local/cloud reference paths are recorded.
  - The storage service and sanitizers actively reject and strip Base64 strings (`data:image/...`).

### 2. Browser Sandboxing & File System Access API
- For the shared local **Archive Folder**, the app uses the modern W3C **File System Access API** (`window.showDirectoryPicker()`):
  - **Explicit User Consent & Honest Session State**: The browser prompts before granting access and resets write permission after browser restarts; the app checks `queryPermission()` silently and never triggers surprise permission prompts in background timers (silent session auto-backup runs only when `readwrite` is already granted).
  - **Scoped Directory Access**: The application cannot browse arbitrary system partitions or access directories beyond the user-selected folder handle.
  - **Original Files Untouched**: Copying an expense receipt creates a renamed copy inside `<Year>/02_Expenses_Receipts/` without deleting or modifying the source file.
  - **Secure Handle Persistence**: The `FileSystemDirectoryHandle` is stored securely within the browser's origin-isolated IndexedDB (`toiminimi_fs_db`), completely inaccessible to external origins or scripts.
  - **Memory-Safe Object URLs**: Temporary viewing utilizes `URL.createObjectURL(file)` held only in transient client memory, which is automatically revoked upon window closure.
  - **No In-App Cloud OAuth**: To keep private cloud copies without expanding attack surface or adding third-party tokens, users can optionally link a local folder synced by their OS desktop client (Google Drive for Desktop, OneDrive, iCloud Drive, or Dropbox).

### 3. URL Protocol Sanitization & XSS Defense
- URLs entered for cloud receipts (Google Drive, iCloud, Dropbox, OneDrive) undergo strict protocol validation via `new URL()`:
  - Only `http:` and `https:` protocols are accepted for outbound navigation (`rel="noopener noreferrer"`).
  - Dangerous protocols (`javascript:`, `vbscript:`, `file:`) are blocked to prevent cross-site scripting (XSS) or local security zone bypasses.
  - For local file paths, rather than attempting unsafe `file:///` hyperlinking (which is blocked by modern browser security models), the application provides a 1-click clipboard copy utility to let users locate the file via their operating system's native File Explorer or Finder.

---

## 8. Runtime Security, Build-Time Bundling & Strict CSP

Because ledger records reside in browser `localStorage` and IndexedDB on the app's origin, runtime script isolation is mandatory:

1. **Zero Third-Party Runtime Scripts**:
   - All JavaScript and CSS (including **Tailwind CSS v4** via `@tailwindcss/vite`) are compiled into local static bundles at build time. No runtime CDN scripts (such as `cdn.tailwindcss.com`) are loaded.
   - `index.html` contains zero inline executable `<script>` tags; the Service Worker (`public/sw.js`) is registered from `index.tsx` in production builds only. (Only static `application/ld+json` metadata remains in `index.html`, which is non-executable data.)
2. **Defense-in-Depth HTTP Headers (`firebase.json`)**:
   - `Strict-Transport-Security: max-age=31536000; includeSubDomains`
   - `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`
   - `Cross-Origin-Opener-Policy: same-origin-allow-popups`
   - `Cross-Origin-Resource-Policy: same-origin`
   - `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Permissions-Policy: camera=(), microphone=(), geolocation=()`
   - Trusted Types (`require-trusted-types-for 'script'`) can be evaluated in report-only mode before enforcing alongside third-party PDF and chart libraries (`jspdf`, `recharts`).
3. **Payment & Identifier Input Hardening**:
   - `services/paymentCodeService.ts` validates IBANs via ISO 7064 Mod-97-10 (`BigInt`), BICs via ISO 9362 format, and `RF` references via ISO 11649 Mod-97-10.
   - EPC069-12 v3.1 QR payloads strip ASCII control characters (`[\x00-\x1F\x7F]`) to prevent line-injection attacks and truncate safely on UTF-8 byte boundaries (`<= 331` bytes).
4. **Honest Storage & Backup Privacy**:
   - Browser `localStorage`, IndexedDB snapshots, and exported JSON archives (`toiminimi-backup_YYYY-MM-DD.json`) are **unencrypted** plaintext files. Keep exported backups in a private local folder or personal cloud drive under your own account security.


