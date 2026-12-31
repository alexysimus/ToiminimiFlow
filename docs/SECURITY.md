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

- **Never Commit `.env` or `.env.local`**:
  - The repository's [`.gitignore`](../.gitignore) strictly ignores all `.env*` files except `.env.example`.
  - Always verify git staging with `git status` before committing.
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
- For local folder receipts, the app uses the modern W3C **File System Access API** (`window.showDirectoryPicker()`):
  - **Explicit User Consent**: The browser prompts the user explicitly before granting access to a designated folder.
  - **Scoped Directory Access**: The application cannot browse arbitrary system partitions or access directories beyond the user-selected folder handle.
  - **Secure Handle Persistence**: The `FileSystemDirectoryHandle` is stored securely within the browser's origin-isolated IndexedDB (`toiminimi_fs_db`), completely inaccessible to external origins or scripts.
  - **Memory-Safe Object URLs**: Temporary viewing utilizes `URL.createObjectURL(file)` held only in transient client memory, which is automatically revoked upon window closure.

### 3. URL Protocol Sanitization & XSS Defense
- URLs entered for cloud receipts (Google Drive, iCloud, Dropbox, OneDrive) undergo strict protocol validation via `new URL()`:
  - Only `http:` and `https:` protocols are accepted for outbound navigation (`rel="noopener noreferrer"`).
  - Dangerous protocols (`javascript:`, `vbscript:`, `file:`) are blocked to prevent cross-site scripting (XSS) or local security zone bypasses.
  - For local file paths, rather than attempting unsafe `file:///` hyperlinking (which is blocked by modern browser security models), the application provides a 1-click clipboard copy utility to let users locate the file via their operating system's native File Explorer or Finder.


