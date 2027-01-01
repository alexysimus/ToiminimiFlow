# System Architecture & Technical Specifications
## Project: Toiminimi Flow

---

## 1. Architectural Philosophy: Local-First, Zero-Backend Privacy

Toiminimi Flow is designed for Finnish sole traders (*toiminimiyrittäjät / yksityiset elinkeinonharjoittajat*). Accounting data contains sensitive personal income, billing rates, client identities, and profit margins.

The application runs strictly as a **local-first, zero-backend client app**:

- **Zero Signup & Zero Backend**: No user accounts, no authentication servers, no cloud databases, and no telemetry or ad tracking.
- **Client-Side Storage**: Ledger data stays strictly in browser storage (`localStorage` for active state, IndexedDB for snapshots and File System Access API folder handles).
- **External Receipt Links & Local Folder Access**: Because browser `localStorage` is capped at ~5MB, receipts are referenced as URLs (for example your own Google Drive, iCloud, Dropbox, or OneDrive share link) or local file names/paths resolved via the W3C File System Access API.
- **User-Owned Multi-Device Workflows**: Complete invoicing, PDF generation, tax calculations, Form 5 mapping, and JSON backup/restore work 100% offline. Multi-device transfers use exported JSON backups (or a local folder synced by your own OS cloud client) merged safely via the Smart Merge engine.

---

## 2. Component Hierarchy & Module Map

```mermaid
graph TD
    Root["index.tsx (Entry Point)"]
    App["App.tsx (Navigation Shell & Responsive Layout)"]
    
    subgraph Views ["Core Application Views"]
        Dash["Dashboard.tsx (Cashflow, Tax Safe, Recharts)"]
        TaxC["TaxCenter.tsx (VAT & Tax Deadlines)"]
        Deduct["DeductionsView.tsx (Mileage 378 & Home Office)"]
        InvForm["InvoiceForm.tsx (Invoicing & Itemization)"]
        ExpForm["ExpenseForm.tsx (Expense Vouchers & Links)"]
        CustMgr["CustomerManager.tsx (Client Directory)"]
        BizForm["BusinessInfoForm.tsx (Business Profile & IBANs)"]
        DataBak["DataBackup.tsx (JSON Export & Restore)"]
    end

    subgraph Modals ["Specialized Assisted Modals"]
        F5Modal["Form5AssistantModal.tsx (Form 5 Helper)"]
        PrepModal["PrepaymentGuideModal.tsx (Ennakkovero Guide)"]
        SettModal["SalesSettlementModal.tsx (Card/POS Payouts)"]
    end

    subgraph Primitives ["Apple HIG UI Primitives"]
        BSheet["components/ui/BottomSheet.tsx (Gesture Modal)"]
        PullRef["components/ui/PullToRefresh.tsx (iOS Haptic Pull)"]
        TextRev["components/ui/TextReveal.tsx (Inspection Popover)"]
        CopyBtn["components/ui/CopyButton.tsx (Invoker Clipboard)"]
        PayPanel["components/ui/PaymentCodePanel.tsx (SEPA QR & FI Barcode)"]
    end

    subgraph Services ["Domain Engines"]
        Vero["services/veroTaxEngine.ts (Finnish Tax Rules)"]
        InvCalc["services/invoiceCalculations.ts (Cent-Accurate VAT Engine)"]
        PayCode["services/paymentCodeService.ts (IBAN, RF, EPC QR, Code-128C)"]
        Format["services/formatUtils.ts (SFS 4175 Formatting)"]
        Store["services/storageService.ts (CRUD & Reference Gen)"]
        PDF["services/pdfService.ts (jsPDF § 209 e & Payment Codes)"]
        Cal["services/calendarService.ts (RFC 5545 .ics Export)"]
    end

    Root --> App
    App --> Dash & TaxC & Deduct & InvForm & ExpForm & CustMgr & BizForm & DataBak
    TaxC --> F5Modal
    Dash --> PrepModal & SettModal
    App -.-> BSheet & PullRef
    Dash & CustMgr -.-> TextRev

    Dash & TaxC & Deduct --> Vero
    InvForm & ExpForm & Dash & TaxC --> Format
    InvForm --> PDF
    Dash & TaxC --> Cal
    Dash & TaxC & Deduct & InvForm & ExpForm & CustMgr & BizForm & DataBak --> Store
```

---

## 3. Data Models (`types.ts`)

### Metadata & Sync Primitives
- **`SyncMetadata`**:
  - `schemaVersion`: Numeric data schema version (`2`).
  - `deviceId`: Cryptographically strong UUIDv4 identifier (`crypto.randomUUID()`).
  - `lastModified`: ISO 8601 timestamp of latest local modification.
  - `dirtyCount`: Integer counter of unbacked/unsynced mutations.
  - `lastBackupAt`: ISO 8601 timestamp of last exported JSON backup.
- **`BaseSyncEntity`** (applied across all core entities):
  - `id`: Unique identifier (UUIDv4).
  - `createdAt`: ISO 8601 creation timestamp.
  - `updatedAt`: ISO 8601 modification timestamp.
  - `deletedAt`: Optional ISO 8601 timestamp for soft-deletion / tombstones (enables conflict-free eventual sync).
  - `version`: Monotonic revision number for conflict resolution.

### Primary Entities
1. **`Invoice`**:
   - `id`, `invoiceNumber`, `invoiceDate`, `dueDate`, `paymentDuration`, `referenceNumber`, `referenceFormat` (`'fi' | 'rf' | 'unstructured'`).
   - Sender & recipient contact details, IBAN, BIC, optional `senderAccountHolderName` (EU Verification of Payee override).
   - `vatIncluded?: boolean` (legacy invoice fallback; new invoices default to `false`).
   - `items: InvoiceItem[]` (`quantity`, `unit`, `unitPrice`, `vatRate`, optional per-item `vatIncluded` override).
   - `isPaid`, `paidDate`, `message`, `updatedAt`, `deletedAt`, `version`.
   - **`BankAccount`** (inside `BusinessInfo`): `id`, `label`, `iban`, `bic`, optional `accountHolderName` (exact registered holder name for EU VoP matching).
2. **`Expense`**:
   - `id`, `paymentDate`, `notes`, `updatedAt`, `deletedAt`, `version`.
   - `receiptUrl` (Sanitized HTTP/HTTPS URL, cloud sharing link, or local path).
   - `receiptFileName` (Original receipt file name for 0-storage local folder matching).
   - `items: ExpenseItem[]` (`description`, `amount` gross, `vatRate`, `category: ExpenseCategory`).
3. **`SalesSettlement`**:
   - Provider (`iZettle`, `SumUp`, `Stripe`, `Wolt`, `Foodora`, `Cash`, `Other`).
   - `grossAmount`, `feeAmount` (deductible business operating expense), `netAmount`.
   - `date`, `description`, `reference`, `updatedAt`, `deletedAt`.
4. **`MileageEntry`**:
   - `date`, `route`, `kilometers`, `purpose`, `passengers`, `ratePerKm` (€0.58 standard 2027; €0.55 in 2026).
   - `deductionAmount`, `updatedAt`, `deletedAt`.
5. **`HomeOfficeDeduction`**:
   - `method` (`tier_1` €980, `tier_2` €490, `tier_3` €245, or `actual`).
   - `year`, `actualExpensesAmount`, `calculatedDeduction`, `updatedAt`, `deletedAt`.
6. **`TaxSettings`**:
   - `vatPeriod` (`year`, `quarter`, `month`, `exempt`).
   - `personalTaxRate` (e.g. 13.0%), `prepaymentTaxAssessed` (annual ennakkovero decision).
   - `updatedAt`, `deletedAt`.

---

## 4. Single-Entry Cash-Basis Bookkeeping Flow (*Maksuperusteinen*)

Under Chapter 7 of the Finnish Accounting Act (*Kirjanpitolaki*) and the Business Tax Act (*EVL*), sole traders are legally entitled to single-entry cash-basis bookkeeping:
- **Income Recognition**: Recorded when funds hit your bank account or payment terminal settlement.
- **Expense Recognition**: Recorded when payment is transacted from business card or bank account.
- **Receipt Archival**: All vouchers and receipts must be preserved for **6 years** from the end of the financial year.

---

## 5. Progressive Web App (PWA) & Offline Runtime Architecture

```mermaid
flowchart TD
    Browser["Client Browser / WebView"]
    SW["Service Worker (public/sw.js)"]
    CacheStorage["Browser Cache Storage ('toiminimi-flow-v4')"]
    Net["Network / CDN"]
    LocalStorage["On-Device LocalStorage (Unencrypted Local JSON Ledger)"]

    Browser -->|Resource Request| SW
    SW -->|App Shell / Static Assets| CacheStorage
    CacheStorage -.->|Fallback to Network| Net
    Browser <-->|CRUD Operations| LocalStorage
```

### Key Technical Aspects
1. **Zero-Network Availability**: The service worker (`public/sw.js`, registered from `index.tsx` in production builds) intercepts requests for the HTML app shell, bundled CSS/JS (including build-time Tailwind CSS v4), and the local Inter variable font binary, serving them immediately from cache.
2. **Data Resiliency**: All business ledger data is stored in synchronous on-device `localStorage` (`flow_invoices`, `flow_expenses`, `flow_settings`, etc.). An internet outage or dead-zone in Lapland never impedes invoice drafting, mileage logging, or tax reserve calculations.
3. **Cross-OS Installability**:
   - iOS: "Add to Home Screen" operates with full standalone status bar treatment, safe-area insets (`env(safe-area-inset-top)` / `bottom`), and disabled elastic bounce on root containers.
   - Android & Desktop (Chrome/Edge): Native install prompt support, custom launcher squircle icons (`public/icons/icon.svg`), and background sync readiness.

---

## 6. Open-Source Configuration & Environment Architecture

To keep the open-source codebase modular, forkable, and strictly decoupled from instance-specific deployments, configuration is handled across three layers:

```mermaid
flowchart LR
    subgraph Layer1 ["1. Public Source Code"]
        Brand["config/brand.ts"]
        EnvEx[".env.example"]
        Funding[".github/FUNDING.yml"]
        FirebaseJson["firebase.json (Static Hosting)"]
    end

    subgraph Layer2 ["2. Local Development (Ignored)"]
        EnvLocal[".env / .env.local"]
    end

    subgraph Layer3 ["3. Static Build & Deploy"]
        StaticHost["Static Host (dist/)"]
    end

    EnvLocal -->|Vite Dev Build| Runtime["App Client Runtime"]
    Brand --> Runtime
    StaticHost -->|HTTPS Static Assets| Runtime
```

### 1. Centralized Brand & Metadata Hub (`config/brand.ts`)
- Manages creator attribution, Ko-fi coffee sponsorship links, GitHub repository URLs, and instance production domains (configured via `VITE_APP_URL`, e.g., `example.fi`).
- Contains reactive getters (`isCustomDomainConfigured`, `hasSponsorLink`) ensuring UI cards gracefully hide or display sponsor links without code edits.

### 2. Static Hosting, Strict CSP & Zero Analytics
- `firebase.json` configures static file hosting, strict security headers (`Strict-Transport-Security`, `Content-Security-Policy` with `script-src 'self'`, `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`), and caching for `dist/` only. No Firebase Auth, Firestore, Cloud Storage, or backend functions are used.
- Tailwind CSS v4 is compiled at build time via `@tailwindcss/vite`, and zero inline executable `<script>` tags exist in `index.html`. No third-party runtime JavaScript executes alongside `localStorage` or IndexedDB.
- No analytics SDKs or tracking scripts are loaded, so zero cookies or cross-session identifiers are created and no cookie consent banner is required.

---

## 7. Local Folder & Zero-Storage Receipt Architecture

To support multi-device JSON backups and linked OS-synced folders (for example a local Google Drive, OneDrive, or iCloud folder) without introducing backend accounts or `localStorage` bloat, storage services operate under the following engineering specifications:

```
┌───────────────────────────────────────────────────────────────────────────────────────┐
│                    ZERO-STORAGE RECEIPT REFERENCE ARCHITECTURE                        │
└───────────────────────────────────────────────────────────────────────────────────────┘
                                   User Attaches Receipt
                                             │
                       ┌─────────────────────┴─────────────────────┐
                       ▼                                           ▼
            Local Receipt File (.pdf/.jpg)               Cloud / Web URL Link
                       │                                           │
         Extract File Name & Local Path               Validate Protocol (http/https)
         (0 bytes stored in localStorage)             (0 binary data stored)
                       │                                           │
                       ├─────────────────────┬─────────────────────┤
                       ▼                                           ▼
             Chromium Browsers                           Other Platforms
     (File System Access API Directory)            (Clipboard OS Lookup Fallback)
                       │                                           │
         IndexedDB: toiminimi_fs_db                   1-Click Copy Exact Path
         Direct 1-Click File Open via                 to Clipboard for File Explorer
         Ephemeral URL.createObjectURL                / macOS Spotlight Search
```

### 1. Zero-Binary Storage Policy
- **The Problem**: Web applications that encode image/PDF attachments as Base64 strings immediately saturate the browser's ~5MB `localStorage` limit after 10–20 receipt scans, causing fatal `QuotaExceededError` crashes.
- **The Solution**: Toiminimi Flow stores **strictly 0 bytes** of binary image data in `localStorage`.
- Only reference metadata is recorded:
  - `receiptUrl`: Cloud link (Google Drive, iCloud, Dropbox, OneDrive) or relative/absolute local file path (`Documents/Receipts/2026/01.pdf` or `receipts/alv_2026.pdf`).
  - `receiptFileName`: Clean original file name (`kuitti_04112026.pdf`) used for smart local folder lookup.
- Strict input sanitization in `services/receiptFileService.ts` rejects any Base64 strings (`data:image/...`), stripping unauthorized payloads automatically.

### 2. High-Performance Local Folder Integration
- Supported Chromium browsers (Chrome, Edge, Opera, Brave) leverage the **File System Access API** (`window.showDirectoryPicker()`):
  1. The user connects one shared **Archive Folder** (managed via `useArchiveFolder()` and `<ArchiveFolderBadge />` across Backup, Expense, and Invoice tabs). The secure `FileSystemDirectoryHandle` is stored in IndexedDB (`toiminimi_fs_db`).
  2. Status checks use `queryPermission({ mode: 'readwrite' })` silently (no surprise prompts) and show exact session state (`Connected`, `Needs 1-Click Reconnect` after browser restart, or `Not Connected`).
  3. **Layout detection & setup**: Automatically detects `archive_root`, `year_dir`, single bucket, or `flat` layout and offers a 1-click **Create `<Year>` Folders** helper (`00_Admin/`, `<Year>/01_Invoices..05_Backups/`).
  4. **Automated subfolder routing**:
     - Outgoing invoice PDFs save directly to `<Year>/01_Invoices/` when connected (falling back to normal browser download if disconnected or needing reconnect).
     - Expense receipts offer 1-click local copy + ISO auto-rename (`YYYY-MM-DD_Vendor_XX-XXEUR_Category.<ext>`) into `<Year>/02_Expenses_Receipts/`, leaving the original file untouched.
     - Clicking **"Open Receipt"** searches `<Year>/02_Expenses_Receipts/`, `<Year>/01_Invoices/`, `00_Admin/`, single-year subfolders, and the linked root directory, generates an ephemeral `URL.createObjectURL(file)` in memory, and opens the PDF or image in a dedicated browser tab.
     - Snapshot & Backup saves write `toiminimi-backup_YYYY-MM-DD.json` + `toiminimi_latest_backup.json` into `<Year>/05_Backups/`.
  5. **Recommended cloud-sync workflow**: Without adding any backend or OAuth, users can connect a local folder synced by their OS client (Google Drive for Desktop, OneDrive, iCloud Drive, or Dropbox) so every archived PDF, receipt, and JSON backup syncs privately in the background.
  6. Ephemeral URLs are automatically revoked when the window unloads, preventing memory leakage.
- For browsers without File System Access API support (Firefox, Safari iOS), the app provides a **1-click "Copy Path"** action with clear toast feedback, allowing instant lookup via OS File Explorer / Finder / Spotlight.

### 3. Sync-Ready Metadata & Tombstones (Schema v2)
- **Cryptographic UUIDv4 Identifiers**: All entities use `crypto.randomUUID()` guaranteeing globally unique keys across distributed devices.
- **Soft Deletion & Tombstones**: Record deletions set a `deletedAt: string` ISO timestamp rather than immediately deleting records from storage. This ensures that when merging two JSON backups across devices, a deletion on Device A correctly propagates to Device B instead of being resurrected as a "new" record.
- **Dirty Tracking**: `dirtyCount` increments on genuine data creates, updates, or soft-deletes (with no-op guards on unchanged settings/tiers and `BusinessInfoForm` saves), tracking unsynced mutations and warning users in the Data Backup view when unexported ledger changes exist. Viewing/calculation preferences such as Dashboard `incomeMode` (`all_issued` vs `paid_only`) persist via `storageService.saveIncomeModePreference()` without incrementing `dirtyCount`, modifying `updatedAt`, writing audit logs, or triggering the 8 s auto-backup.
- **Purge Utility**: `storageService.purgeTombstones()` provides an on-demand maintenance action in Data Backup to permanently clean up deleted records when desired.

### 4. Multi-Device Smart Merge Engine (`storageService.smartMergeLedgerData`)
When multiple devices (e.g. desktop PC and laptop) create or edit records offline and subsequently sync:
- Rather than executing naive whole-file overwrites (which erase offline records from the other machine), the Smart Merge engine performs deterministic entity-level merging by UUID across all collections.
- **New items** added on either device are automatically preserved in the union set.
- **Concurrent edits** to the same record resolve via timestamp arbitration (`updatedAt`), taking the newer revision while preserving the pre-merge state in Version History.
- **Deletions** are respected via `deletedAt` tombstones, preventing deleted records from resurrecting when an older device syncs.

### 5. Real-Time Storage Event Bus (`toiminimi-storage-updated`)
To eliminate manual polling or stale UI across navigation bars, headers, and tabs:
- Any mutation (`saveInvoice`, `deleteExpense`, `importAllData`, `smartMergeLedgerData`, `updateSyncMetadata`) dispatches a synchronous `CustomEvent('toiminimi-storage-updated', { detail: SyncMetadata })`.
- Listeners across the application (such as the global top-right header `Save Snapshot` counter) update instantaneously with `0ms` latency.

### 6. Local Ledger Snapshots & Version History Engine (`services/snapshotService.ts`)
To allow sole traders to inspect past states, compare modifications, and recover from accidental mistakes or bad imports:
- **IndexedDB Isolation (`toiminimi_snapshots_db`)**: Snapshots are saved to an isolated object store in IndexedDB so they do not consume `localStorage` quota. Keeps up to **50 unpinned snapshots** automatically (oldest unpinned pruned on save); pinned milestones (`isPinned`) are never pruned.
- **Active Baseline Tracking (`getHeadSnapshot`)**: Tracks the active baseline via `syncMeta.headSnapshotId` (falling back to the newest snapshot if missing or deleted), so saving an `auto_safety` copy during `restoreSnapshot()` or `revertToHeadSnapshot()` never creates a false post-restore dirty diff.
- **Deterministic Diff Engine**: Computes entity-level differences (`+ added`, `~ modified`, `- deleted`) across invoices, expenses, settlements, mileage, customers, tax settings, business info, and per-year `homeOffice` deductions, plus financial KPI deltas. Volatile timestamps (`updatedAt`) and view-only preferences (`taxSettings.incomeMode`) are stripped to eliminate false-positive diffs. Stale `dirtyCount` values self-heal via `storageService.clearDirtyCount()` when the working ledger matches the baseline.
- **Smart Auto-Summaries & Restore**: Default snapshot notes summarize the actual change (e.g., `Invoice #2027-001 added`, `3 changes (2 added, 1 updated)`). Restoring or clicking **Revert to Last Save** saves one `auto_safety` copy of unsaved edits, preserves the active `incomeMode` toggle, updates `headSnapshotId` directly, and logs the restore event in the audit trail (without creating a duplicate full-state copy).
- **Backup File Verification (`services/backupValidation.ts`)**: Exports and raw ledger states carry `app: "toiminimi-flow"`. All imports (UI picker, folder loader, `importAllData`, and `smartMergeLedgerData`) enforce a 10 MB size cap, prototype-pollution key checks (`__proto__`, `constructor`, `prototype`), foreign-app rejection, and backward-compatible schema/type checks so unrelated JSON files are rejected before changing any data.
- **Archive Folder & Session Auto-Backup**: When a local Archive Folder is connected with active `readwrite` permission, snapshots and manual archive saves write `toiminimi-backup_YYYY-MM-DD.json` and `toiminimi_latest_backup.json` into `<Year>/05_Backups/` (falling back to the linked folder root for flat folders). An optional debounced session auto-backup (8 s after edits stop) updates `toiminimi_latest_backup.json` silently via `queryPermission()` without triggering permission dialogs or resetting the Snapshot dirty counter.


