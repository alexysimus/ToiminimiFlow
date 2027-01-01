export type UnitType = 'item' | 'hour' | 'day' | 'month' | 'km';

export enum ExpenseCategory {
  MATERIALS = 'Materials & Supplies (Aineet ja tarvikkeet)',
  SERVICE = 'Software & IT Services (Palvelut ja ohjelmistot)',
  PHONE_INTERNET = 'Phone & Internet (Puhelin ja netti)',
  TRAINING = 'Training & Education (Koulutus)',
  INSURANCE = 'YEL & Business Insurance (YEL ja vakuutukset)',
  MARKETING = 'Marketing & Advertising (Markkinointi)',
  TRAVEL_ACCOMMODATION = 'Travel & Accommodation (Matkakulut)',
  OTHER = 'Other Business Expenses (Muut kulut)',
  GRANT = 'Starttiraha & Grants (Saadut tuet - ALV 0%)'
}

export enum Tab {
  DASHBOARD = 'dashboard',
  TAXES = 'taxes',
  DEDUCTIONS = 'deductions',
  INVOICE = 'invoice',
  EXPENSE = 'expense',
  CUSTOMERS = 'customers',
  BUSINESS = 'business',
  BACKUP = 'backup'
}

export interface BankAccount {
  id: string;
  label: string;
  iban: string;
  bic: string;
  accountHolderName?: string; // Exact registered account holder name for EU VoP matching
}

export interface InvoiceItem {
  id: string;
  description: string;
  dateOfWork: string;
  quantity: number;
  unit: UnitType;
  unitPrice: number; // VAT-exclusive or VAT-inclusive depending on item.vatIncluded (falls back to Invoice.vatIncluded)
  vatRate: number; // e.g. 25.5, 13.5, 10, 0
  vatIncluded?: boolean; // false = unitPrice excludes VAT (default for new items); undefined falls back to Invoice.vatIncluded ?? true
}

export interface Invoice {
  id: string;
  invoiceNumber: string;
  invoiceDate: string;
  dueDate: string;
  paymentDuration: number;
  referenceNumber: string;
  referenceFormat?: 'fi' | 'rf' | 'unstructured';
  vatIncluded?: boolean; // false = unitPrice excludes VAT (default for new invoices); undefined/true = legacy VAT-inclusive
  isPaid?: boolean;
  paidDate?: string;
  
  senderName: string;
  senderBusinessId: string;
  senderAddress: string;
  senderEmail: string;
  senderPhone: string;
  senderIban: string;
  senderBic: string;
  senderAccountHolderName?: string; // Optional override for EU VoP account holder name

  recipientId?: string;
  recipientName: string;
  recipientBusinessId?: string;
  recipientEmail: string;
  recipientAddress: string;
  
  message: string;
  items: InvoiceItem[];
  createdAt: string;
  updatedAt?: string;
  deletedAt?: string | null;
  version?: number;
}

export interface ExpenseItem {
  id: string;
  description: string;
  amount: number; // Gross amount
  category: ExpenseCategory;
  vatRate?: number; // e.g. 25.5, 14, 10, 0
  isGrant?: boolean; // For Starttiraha / business subsidy
}

export interface Expense {
  id: string;
  receiptUrl?: string;
  receiptFileName?: string;
  paymentDate: string;
  items: ExpenseItem[];
  createdAt: string;
  updatedAt?: string;
  deletedAt?: string | null;
  version?: number;
}

export interface Customer {
  id: string;
  name: string;
  businessId: string;
  email: string;
  address: string;
  createdAt?: string;
  updatedAt?: string;
  deletedAt?: string | null;
  version?: number;
}

export interface BusinessInfo {
  name: string;
  businessId: string;
  address: string;
  email: string;
  phone: string;
  bankAccounts: BankAccount[];
  updatedAt?: string;
}

export interface TaxSettings {
  vatPeriod: 'year' | 'quarter' | 'month' | 'exempt';
  personalTaxRate: number; // e.g. 13.0 (%)
  prepaymentTaxAssessed: number; // Annual ennakkovero from Vero decision (eur)
  financialYear: number; // e.g. 2027
  incomeMode?: IncomeCalculationMode; // 'all_issued' (accrual) or 'paid_only' (cash-basis)
  updatedAt?: string;
}

export interface MileageEntry {
  id: string;
  date: string;
  route: string; // e.g., "Otaniemi - Pasila - Otaniemi"
  kilometers: number;
  purpose: string; // Client meeting, deliveries, etc.
  passengers: number;
  ratePerKm: number; // 0.58 for 2027, 0.55 for 2026, 0.59 for 2025
  createdAt: string;
  updatedAt?: string;
  deletedAt?: string | null;
  version?: number;
}

export interface HomeOfficeDeduction {
  year: number;
  method: 'tier_1' | 'tier_2' | 'tier_3' | 'actual'; // €980 / €490 / €245 / custom
  actualAmount?: number;
  notes?: string;
  updatedAt?: string;
}

export interface SalesSettlement {
  id: string;
  date: string;
  provider: 'Stripe' | 'iZettle' | 'SumUp' | 'Wolt' | 'Foodora' | 'Cash' | 'Other';
  grossAmount: number;
  feeAmount: number;
  netAmount: number;
  vatRate: number; // 25.5, 14, 10, 0
  description: string;
  createdAt: string;
  updatedAt?: string;
  deletedAt?: string | null;
  version?: number;
}

export interface SyncMetadata {
  deviceId: string;
  lastModifiedAt: string;
  lastBackupAt?: string;
  dirtyCount: number;
  schemaVersion: number;
  receiptDirectoryName?: string;
  headSnapshotId?: string;
  headShortHash?: string;
  lastSyncedSnapshotId?: string;
}

export type SnapshotChangeType = 'added' | 'modified' | 'deleted';

export interface EntityDiffItem {
  entityType: 'invoice' | 'expense' | 'settlement' | 'mileage' | 'homeOffice' | 'customer' | 'business' | 'taxSettings';
  changeType: SnapshotChangeType;
  id: string;
  title: string;           // e.g. "Invoice #2027-004 (Acme Oy)"
  subtitle?: string;       // e.g. "1 255,00 € · PAID"
  amountDelta?: number;    // Gross euro delta if applicable
}

export interface SnapshotKpiSummary {
  netTurnover: number;
  totalExpenses: number;
  vatPayable: number;
  safeToWithdraw: number;
  invoiceCount: number;
  expenseCount: number;
}

export interface SnapshotDiffSummary {
  addedCount: number;
  modifiedCount: number;
  deletedCount: number;
  totalChanges: number;
  items: EntityDiffItem[];
  kpiBefore?: SnapshotKpiSummary;
  kpiAfter?: SnapshotKpiSummary;
}

export interface LedgerSnapshot {
  id: string;                // UUIDv4
  shortHash: string;         // 6-char hex hash (e.g. "7f3a9c")
  parentSnapshotId?: string; // Previous snapshot ID (for lineage)
  createdAt: string;         // ISO timestamp
  note: string;              // User note or auto-generated summary
  tag: 'manual' | 'auto_safety' | 'milestone' | 'merged' | 'imported';
  isPinned?: boolean;
  deviceId: string;
  schemaVersion: number;
  kpiSummary: SnapshotKpiSummary;
  diffSummary: {
    addedCount: number;
    modifiedCount: number;
    deletedCount: number;
    items: EntityDiffItem[];
  };
  payload: string;           // Serialized full ledger JSON state
}

export interface MergeResolutionResult {
  mergedCount: number;
  addedCount: number;
  updatedCount: number;
  skippedCount: number;
  details: string[];
}

export type IncomeCalculationMode = 'paid_only' | 'all_issued';

export interface Form5Breakdown {
  turnoverNet: number;        // Net sales (Liikevaihto)
  grantsAndSubsidies: number; // Grants and subsidies (Saadut tuet ja avustukset)
  materialsSupplies: number;  // Materials and supplies (Aineet ja tarvikkeet)
  operatingExpenses: number;  // Other deductible expenses (Muut vähennyskelpoiset kulut)
  mileageDeduction: number;   // Additional deductions: mileage (Ajopäiväkirjan lisävähennys)
  homeOfficeDeduction: number;// Additional deductions: home office (Työhuonevähennys)
  totalLisavahennykset: number; // Total additional deductions
  businessResult: number;     // Business result before entrepreneur deduction (Liiketulos ennen yrittäjävähennystä)
  yrittajaVahennys: number;   // Entrepreneur deduction (Yrittäjävähennys: 5.5% from 2027, 5% in 2026)
  taxableBusinessIncome: number; // Business result after entrepreneur deduction (94.5% from 2027, 95% in 2026)
}

export interface LedgerSummary2026 {
  financialYear: number;
  incomeMode: IncomeCalculationMode;
  
  // Turnover & Inflows (Net sales & Grants and subsidies)
  invoiceNetTurnover: number;
  settlementNetTurnover: number;
  turnoverNet: number;              // Net sales (Liikevaihto ALV 0%)
  turnoverGross: number;            // Total gross invoice + settlements
  grantsAndSubsidies: number;       // Grants and subsidies (Saadut tuet - Starttiraha ALV 0%)
  totalGrossIncome: number;         // Total gross inflows in bank
  totalNetIncome: number;           // turnoverNet + grantsAndSubsidies
  
  // Direct Expenses (Materials and supplies & Other deductible expenses)
  materialsSuppliesNet: number;     // Materials and supplies (Aineet ja tarvikkeet ALV 0%)
  operatingExpensesNet: number;     // Other deductible expenses (Muut kulut + settlement fees ALV 0%)
  settlementFees: number;           // Card/POS gateway commission fees
  totalDirectExpensesNet: number;   // Materials and supplies + Other deductible expenses
  totalExpensesGross: number;       // Total gross expenses (excluding grants)
  
  // Additional Deductions (Lisävähennykset)
  mileageDeduction: number;         // Driver's log total deduction
  mileageKm: number;                // Total kilometers logged
  homeOfficeDeduction: number;      // Home office tier or actual deduction
  totalLisavahennykset: number;     // Total additional deductions
  
  // Profit & Tax Base
  operatingProfitNet: number;       // totalNetIncome - totalDirectExpensesNet
  businessResult: number;           // max(0, operatingProfitNet - totalLisavahennykset)
  yrittajaVahennys: number;         // Entrepreneur deduction (Yrittäjävähennys: 5.5% from 2027, 5% in 2026)
  taxableBusinessIncome: number;    // Business result after entrepreneur deduction (94.5% from 2027, 95% in 2026)
  
  // Value Added Tax (ALV-tase)
  vatCollected: number;             // Suoritettava ALV
  vatPaidOnPurchases: number;       // Vähennettävä ALV
  vatBalance: number;               // vatCollected - vatPaidOnPurchases
  vatPayable: number;               // Payable to Vero (0 if exempt)
  vatRefundable: number;            // Refundable from Vero (0 if exempt)
  isVatExempt: boolean;             // True if vatPeriod === 'exempt'
  
  // The Toiminimi Tax Safe (Verosuoja) & Cashflow
  estimatedIncomeTax: number;       // Prepayments reserve (Ennakkoverovaraus)
  totalTaxReserve: number;          // vatPayable + estimatedIncomeTax
  actualCashCollectedGross: number; // Paid invoices gross + settlements gross - settlement fees + grants
  netCashInBank: number;            // max(0, actualCashCollectedGross - totalExpensesGross)
  safeToWithdraw: number;           // max(0, netCashInBank - totalTaxReserve)
  
  // Metrics & Record Counts
  invoicesCount: number;
  paidInvoicesCount: number;
  unpaidInvoicesCount: number;
  unpaidGrossAmount: number;
  expensesCount: number;
  settlementsCount: number;
  
  // Nested Form 5 breakdown
  form5: Form5Breakdown;
}

export interface TaxDeadline {
  id: string;
  title: string;
  finnishTitle: string;
  dueDate: string;
  type: 'vat' | 'income_tax' | 'form5' | 'yel';
  estimatedAmount?: number;
  description: string;
  status: 'upcoming' | 'due_soon' | 'overdue' | 'filed';
  veroUrl: string;
}

export interface AuditLogEntry {
  id: string;
  entityId: string;
  entityType: 'invoice' | 'expense' | 'settlement' | 'mileage' | 'tax';
  action: 'create' | 'update' | 'delete';
  timestamp: string;
  details: string;
}
