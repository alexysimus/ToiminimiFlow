import { 
  Invoice, Expense, Customer, BusinessInfo, AuditLogEntry, 
  MileageEntry, HomeOfficeDeduction, SalesSettlement, TaxSettings, 
  SyncMetadata, MergeResolutionResult, IncomeCalculationMode 
} from '../types';
import { BACKUP_APP_ID, parseAndValidateBackupJson } from './backupValidation';
import { DEFAULT_FINANCIAL_YEAR, EARLIEST_REGISTERED_YEAR, LATEST_VERIFIED_YEAR } from './taxYears';

/**
 * Volatile metadata keys excluded when comparing two records semantically.
 * `deletedAt` is checked separately on active-vs-deleted transitions.
 */
const VOLATILE_ENTITY_KEYS = new Set(['updatedAt', 'version', 'deletedAt']);

/**
 * Produce a canonical JSON-safe copy with sorted keys, volatile metadata stripped,
 * and `undefined` properties dropped so semantic comparisons never drift on key order.
 */
export function canonicalizeForDiff(value: unknown, extraStripKeys?: readonly string[]): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => canonicalizeForDiff(item, extraStripKeys));
  }
  if (value && typeof value === 'object') {
    const src = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    const skip = extraStripKeys ? new Set([...VOLATILE_ENTITY_KEYS, ...extraStripKeys]) : VOLATILE_ENTITY_KEYS;
    for (const key of Object.keys(src).sort()) {
      if (skip.has(key)) continue;
      const v = src[key];
      if (v === undefined) continue;
      sorted[key] = canonicalizeForDiff(v, extraStripKeys);
    }
    return sorted;
  }
  return value;
}

/**
 * True when two entities have identical business data (ignoring updatedAt/version/key order/undefined).
 */
export function areEntitiesSemanticallyEqual(
  a: unknown,
  b: unknown,
  extraStripKeys?: readonly string[]
): boolean {
  return (
    JSON.stringify(canonicalizeForDiff(a, extraStripKeys)) ===
    JSON.stringify(canonicalizeForDiff(b, extraStripKeys))
  );
}

/**
 * Normalize Invoice before semantic diffing so omitted `isPaid` matches `isPaid: false`.
 */
export function normalizeInvoiceForDiff(inv: Invoice): Record<string, unknown> {
  const { paidDate, ...rest } = inv;
  const normalized: Record<string, unknown> = {
    ...rest,
    isPaid: Boolean(inv.isPaid),
  };
  if (inv.isPaid && paidDate) {
    normalized.paidDate = paidDate;
  }
  return normalized;
}

const INVOICE_KEY = 'toiminimi_invoices';
const EXPENSE_KEY = 'toiminimi_expenses';
const CUSTOMER_KEY = 'toiminimi_customers';
const BUSINESS_INFO_KEY = 'toiminimi_business_info';
const AUDIT_LOG_KEY = 'toiminimi_audit_logs';
const MILEAGE_KEY = 'toiminimi_mileage_entries';
const HOME_OFFICE_KEY = 'toiminimi_home_office';
const SETTLEMENTS_KEY = 'toiminimi_sales_settlements';
const TAX_SETTINGS_KEY = 'toiminimi_tax_settings';
const SYNC_META_KEY = 'toiminimi_sync_meta';

// Helper: Synchronous CustomEvent for real-time header & cross-tab reactivity
const notifyStorageUpdated = (meta: SyncMetadata) => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('toiminimi-storage-updated', { detail: meta }));
  }
};

// Helper: Normalize either a legacy single-year HomeOfficeDeduction object
// or a multi-year Record<number, HomeOfficeDeduction> map into a clean map.
export const normalizeHomeOfficeMap = (input: unknown): Record<number, HomeOfficeDeduction> => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return {};
  }

  const record = input as Record<string, unknown>;

  // Legacy single object shape: { year, method, actualAmount, ... }
  if (typeof record.method === 'string' && typeof record.year === 'number') {
    const entry = record as unknown as HomeOfficeDeduction;
    return { [entry.year]: entry };
  }

  const result: Record<number, HomeOfficeDeduction> = {};
  for (const [key, value] of Object.entries(record)) {
    const yearNum = Number(key);
    if (!Number.isInteger(yearNum) || yearNum < 2000 || yearNum > 2100) continue;
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue;

    const candidate = value as Record<string, unknown>;
    // Repair previously corrupted nested shape `{ "2026": { "2026": { year, method } } }`
    if (typeof candidate.method !== 'string') {
      const nested = normalizeHomeOfficeMap(candidate);
      Object.assign(result, nested);
      continue;
    }

    const entry = candidate as unknown as HomeOfficeDeduction;
    result[entry.year || yearNum] = { ...entry, year: entry.year || yearNum };
  }

  return result;
};

export const storageService = {
  // --- SYNC METADATA & 2026 LOCAL-FIRST CONFLICT MANAGEMENT ---
  getSyncMetadata: (): SyncMetadata => {
    const data = localStorage.getItem(SYNC_META_KEY);
    if (data) {
      try {
        const parsed: SyncMetadata = JSON.parse(data);
        return {
          ...parsed,
          schemaVersion: 2
        };
      } catch {}
    }
    const newMeta: SyncMetadata = {
      deviceId: storageService.generateId(),
      lastModifiedAt: new Date().toISOString(),
      dirtyCount: 0,
      schemaVersion: 2
    };
    localStorage.setItem(SYNC_META_KEY, JSON.stringify(newMeta));
    return newMeta;
  },

  updateSyncMetadata: (partial: Partial<SyncMetadata>): SyncMetadata => {
    const current = storageService.getSyncMetadata();
    const updated: SyncMetadata = {
      ...current,
      ...partial,
      lastModifiedAt: new Date().toISOString()
    };
    localStorage.setItem(SYNC_META_KEY, JSON.stringify(updated));
    notifyStorageUpdated(updated);
    return updated;
  },

  incrementDirtyCount: (): void => {
    const current = storageService.getSyncMetadata();
    current.dirtyCount = (current.dirtyCount || 0) + 1;
    current.lastModifiedAt = new Date().toISOString();
    localStorage.setItem(SYNC_META_KEY, JSON.stringify(current));
    notifyStorageUpdated(current);
  },

  /**
   * Update lastModifiedAt after a ledger write without blindly inflating dirtyCount.
   * Exact unique changed-record count is reconciled against the HEAD snapshot.
   */
  markLedgerMutated: (optimisticIncrement: boolean = false): void => {
    const current = storageService.getSyncMetadata();
    if (optimisticIncrement) {
      current.dirtyCount = (current.dirtyCount || 0) + 1;
    }
    current.lastModifiedAt = new Date().toISOString();
    localStorage.setItem(SYNC_META_KEY, JSON.stringify(current));
    notifyStorageUpdated(current);
  },

  /**
   * Idempotently store the exact unsaved change count computed against HEAD snapshot.
   * Does not modify lastModifiedAt or auditLogs, and skips emitting when unchanged.
   */
  setDirtyCount: (count: number): void => {
    const next = Math.max(0, Math.floor(count));
    const current = storageService.getSyncMetadata();
    if ((current.dirtyCount || 0) === next) return;
    current.dirtyCount = next;
    localStorage.setItem(SYNC_META_KEY, JSON.stringify(current));
    notifyStorageUpdated(current);
  },

  recordBackupExported: (): void => {
    const current = storageService.getSyncMetadata();
    current.lastBackupAt = new Date().toISOString();
    current.dirtyCount = 0;
    localStorage.setItem(SYNC_META_KEY, JSON.stringify(current));
    notifyStorageUpdated(current);
  },

  /**
   * Reset a stale non-zero dirtyCount when the working ledger already matches the saved snapshot.
   * Does not modify lastModifiedAt or auditLogs.
   */
  clearDirtyCount: (): void => {
    const current = storageService.getSyncMetadata();
    if (!current.dirtyCount) return;
    current.dirtyCount = 0;
    localStorage.setItem(SYNC_META_KEY, JSON.stringify(current));
    notifyStorageUpdated(current);
  },

  // --- AUDIT LOGS ---
  getAuditLogs: (entityId?: string): AuditLogEntry[] => {
    const data = localStorage.getItem(AUDIT_LOG_KEY);
    const logs: AuditLogEntry[] = data ? JSON.parse(data) : [];
    if (entityId) {
      return logs.filter(log => log.entityId === entityId).sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
    }
    return logs;
  },

  addAuditLog: (entityId: string, entityType: 'invoice' | 'expense' | 'settlement' | 'mileage' | 'tax', action: 'create' | 'update' | 'delete', details: string) => {
    const logs = storageService.getAuditLogs();
    const newLog: AuditLogEntry = {
      id: storageService.generateId(),
      entityId,
      entityType,
      action,
      timestamp: new Date().toISOString(),
      details
    };
    logs.push(newLog);
    localStorage.setItem(AUDIT_LOG_KEY, JSON.stringify(logs));
  },

  // --- INVOICES (WITH SOFT-DELETE TOMBSTONE SUPPORT) ---
  getRawInvoices: (): Invoice[] => {
    const data = localStorage.getItem(INVOICE_KEY);
    return data ? JSON.parse(data) : [];
  },

  getInvoices: (): Invoice[] => {
    return storageService.getRawInvoices().filter(inv => !inv.deletedAt);
  },

  saveInvoice: (invoice: Invoice): void => {
    const now = new Date().toISOString();
    const raw = storageService.getRawInvoices();
    const existingIndex = raw.findIndex((i) => i.id === invoice.id);
    const existing = existingIndex >= 0 ? raw[existingIndex] : null;

    if (
      existing &&
      !existing.deletedAt &&
      areEntitiesSemanticallyEqual(normalizeInvoiceForDiff(existing), normalizeInvoiceForDiff(invoice))
    ) {
      return;
    }

    const { paidDate, ...restInvoice } = invoice;
    const updatedInvoice: Invoice = {
      ...restInvoice,
      ...(invoice.isPaid && paidDate ? { paidDate } : {}),
      createdAt: existing?.createdAt || invoice.createdAt || now,
      updatedAt: now,
      version: (existing?.version || invoice.version || 0) + 1,
      deletedAt: null
    };
    
    if (existingIndex >= 0) {
      raw[existingIndex] = updatedInvoice;
      storageService.addAuditLog(invoice.id, 'invoice', 'update', `Invoice #${invoice.invoiceNumber} updated`);
    } else {
      raw.push(updatedInvoice);
      storageService.addAuditLog(invoice.id, 'invoice', 'create', `Invoice #${invoice.invoiceNumber} created`);
    }
    localStorage.setItem(INVOICE_KEY, JSON.stringify(raw));
    storageService.markLedgerMutated(existingIndex < 0);
  },

  deleteInvoice: (id: string): void => {
    const raw = storageService.getRawInvoices();
    const invoice = raw.find(i => i.id === id);
    if (invoice) {
      const now = new Date().toISOString();
      invoice.deletedAt = now;
      invoice.updatedAt = now;
      storageService.addAuditLog(id, 'invoice', 'delete', `Invoice #${invoice.invoiceNumber} deleted`);
      localStorage.setItem(INVOICE_KEY, JSON.stringify(raw));
      storageService.incrementDirtyCount();
    }
  },

  // --- EXPENSES (ZERO-BINARY / ZERO-BASE64 QUOTA PROTECTION) ---
  getRawExpenses: (): Expense[] => {
    const data = localStorage.getItem(EXPENSE_KEY);
    return data ? JSON.parse(data) : [];
  },

  getExpenses: (): Expense[] => {
    return storageService.getRawExpenses().filter(exp => !exp.deletedAt);
  },

  saveExpense: (expense: Expense): void => {
    const now = new Date().toISOString();
    const raw = storageService.getRawExpenses();
    const existingIndex = raw.findIndex((e) => e.id === expense.id);
    
    // Sanitize receipt url: block base64 from polluting localStorage
    let sanitizedReceipt = expense.receiptUrl;
    if (sanitizedReceipt && (sanitizedReceipt.startsWith('data:image/') || sanitizedReceipt.startsWith('data:application/'))) {
      sanitizedReceipt = 'receipt_voucher.pdf';
    }

    const existing = existingIndex >= 0 ? raw[existingIndex] : null;
    if (existing && !existing.deletedAt && areEntitiesSemanticallyEqual(existing, { ...expense, receiptUrl: sanitizedReceipt })) {
      return;
    }

    const updatedExpense: Expense = {
      ...expense,
      receiptUrl: sanitizedReceipt,
      createdAt: existing?.createdAt || expense.createdAt || now,
      updatedAt: now,
      version: (existing?.version || expense.version || 0) + 1,
      deletedAt: null
    };

    if (existingIndex >= 0) {
      raw[existingIndex] = updatedExpense;
      storageService.addAuditLog(expense.id, 'expense', 'update', `Expense updated (${expense.items.length} items)`);
    } else {
      raw.push(updatedExpense);
      storageService.addAuditLog(expense.id, 'expense', 'create', `Expense created (${expense.items.length} items)`);
    }
    localStorage.setItem(EXPENSE_KEY, JSON.stringify(raw));
    storageService.markLedgerMutated(existingIndex < 0);
  },

  deleteExpense: (id: string): void => {
    const raw = storageService.getRawExpenses();
    const expense = raw.find(e => e.id === id);
    if (expense) {
      const now = new Date().toISOString();
      expense.deletedAt = now;
      expense.updatedAt = now;
      storageService.addAuditLog(id, 'expense', 'delete', 'Expense deleted');
      localStorage.setItem(EXPENSE_KEY, JSON.stringify(raw));
      storageService.incrementDirtyCount();
    }
  },

  // --- SALES SETTLEMENTS (STRIPE / SUMUP / WOLT / CASH) ---
  getRawSalesSettlements: (): SalesSettlement[] => {
    const data = localStorage.getItem(SETTLEMENTS_KEY);
    return data ? JSON.parse(data) : [];
  },

  getSalesSettlements: (): SalesSettlement[] => {
    return storageService.getRawSalesSettlements().filter(s => !s.deletedAt);
  },

  saveSalesSettlement: (settlement: SalesSettlement): void => {
    const now = new Date().toISOString();
    const raw = storageService.getRawSalesSettlements();
    const index = raw.findIndex(s => s.id === settlement.id);
    const existing = index >= 0 ? raw[index] : null;
    if (existing && !existing.deletedAt && areEntitiesSemanticallyEqual(existing, settlement)) {
      return;
    }

    const updated: SalesSettlement = {
      ...settlement,
      createdAt: existing?.createdAt || settlement.createdAt || now,
      updatedAt: now,
      version: (existing?.version || settlement.version || 0) + 1,
      deletedAt: null
    };

    if (index >= 0) {
      raw[index] = updated;
      storageService.addAuditLog(settlement.id, 'settlement', 'update', `Settlement ${settlement.provider} updated`);
    } else {
      raw.push(updated);
      storageService.addAuditLog(settlement.id, 'settlement', 'create', `Settlement ${settlement.provider} added (€${settlement.grossAmount})`);
    }
    localStorage.setItem(SETTLEMENTS_KEY, JSON.stringify(raw));
    storageService.markLedgerMutated(index < 0);
  },

  deleteSalesSettlement: (id: string): void => {
    const raw = storageService.getRawSalesSettlements();
    const settlement = raw.find(s => s.id === id);
    if (settlement) {
      const now = new Date().toISOString();
      settlement.deletedAt = now;
      settlement.updatedAt = now;
      storageService.addAuditLog(id, 'settlement', 'delete', 'Sales settlement deleted');
      localStorage.setItem(SETTLEMENTS_KEY, JSON.stringify(raw));
      storageService.incrementDirtyCount();
    }
  },

  // --- MILEAGE ENTRIES (AJOPÄIVÄKIRJA) ---
  getRawMileageEntries: (): MileageEntry[] => {
    const data = localStorage.getItem(MILEAGE_KEY);
    return data ? JSON.parse(data) : [];
  },

  getMileageEntries: (): MileageEntry[] => {
    return storageService.getRawMileageEntries().filter(m => !m.deletedAt);
  },

  saveMileageEntry: (entry: MileageEntry): void => {
    const now = new Date().toISOString();
    const raw = storageService.getRawMileageEntries();
    const index = raw.findIndex(e => e.id === entry.id);
    const existing = index >= 0 ? raw[index] : null;
    if (existing && !existing.deletedAt && areEntitiesSemanticallyEqual(existing, entry)) {
      return;
    }

    const updated: MileageEntry = {
      ...entry,
      createdAt: existing?.createdAt || entry.createdAt || now,
      updatedAt: now,
      version: (existing?.version || entry.version || 0) + 1,
      deletedAt: null
    };

    if (index >= 0) {
      raw[index] = updated;
      storageService.addAuditLog(entry.id, 'mileage', 'update', `Trip ${entry.route} updated (${entry.kilometers} km)`);
    } else {
      raw.push(updated);
      storageService.addAuditLog(entry.id, 'mileage', 'create', `Trip ${entry.route} added (${entry.kilometers} km)`);
    }
    localStorage.setItem(MILEAGE_KEY, JSON.stringify(raw));
    storageService.markLedgerMutated(index < 0);
  },

  deleteMileageEntry: (id: string): void => {
    const raw = storageService.getRawMileageEntries();
    const entry = raw.find(e => e.id === id);
    if (entry) {
      const now = new Date().toISOString();
      entry.deletedAt = now;
      entry.updatedAt = now;
      storageService.addAuditLog(id, 'mileage', 'delete', 'Trip log entry deleted');
      localStorage.setItem(MILEAGE_KEY, JSON.stringify(raw));
      storageService.incrementDirtyCount();
    }
  },

  // --- HOME OFFICE DEDUCTION (TYÖHUONEVÄHENNYS) ---
  getHomeOfficeMap: (): Record<number, HomeOfficeDeduction> => {
    const data = localStorage.getItem(HOME_OFFICE_KEY);
    if (!data) return {};
    try {
      return normalizeHomeOfficeMap(JSON.parse(data));
    } catch {
      return {};
    }
  },

  isHomeOfficeConfigured: (year: number): boolean => {
    const map = storageService.getHomeOfficeMap();
    return Boolean(map[year]);
  },

  getHomeOfficeDeduction: (year: number = DEFAULT_FINANCIAL_YEAR): HomeOfficeDeduction => {
    const map = storageService.getHomeOfficeMap();
    if (map[year]) return map[year];
    return {
      year,
      method: 'tier_1', // default over 50% home office
      actualAmount: 0,
      notes: 'Full-time remote work / principal place of business'
    };
  },

  saveHomeOfficeDeduction: (deduction: HomeOfficeDeduction): void => {
    const parsed = storageService.getHomeOfficeMap();
    if (parsed[deduction.year] && areEntitiesSemanticallyEqual(parsed[deduction.year], deduction)) {
      return;
    }
    const updated: HomeOfficeDeduction = {
      ...deduction,
      updatedAt: new Date().toISOString()
    };
    parsed[deduction.year] = updated;
    localStorage.setItem(HOME_OFFICE_KEY, JSON.stringify(parsed));
    storageService.addAuditLog(deduction.year.toString(), 'tax', 'update', `Home office deduction set to ${deduction.method}`);
    storageService.markLedgerMutated(false);
  },

  // --- TAX SETTINGS (ALV-KAUSI & ENNAKKOVEROPROSENTTI) ---
  getTaxSettings: (): TaxSettings => {
    const data = localStorage.getItem(TAX_SETTINGS_KEY);
    if (data) {
      const parsed: TaxSettings = JSON.parse(data);
      return {
        ...parsed,
        incomeMode: parsed.incomeMode || 'all_issued',
      };
    }
    return {
      vatPeriod: 'year', // Standard for small toiminimi under €30k
      personalTaxRate: 13.0, // Default 13.0%
      prepaymentTaxAssessed: 0,
      financialYear: DEFAULT_FINANCIAL_YEAR,
      incomeMode: 'all_issued'
    };
  },

  saveTaxSettings: (settings: TaxSettings): void => {
    const current = storageService.getTaxSettings();
    if (areEntitiesSemanticallyEqual(current, settings, ['incomeMode', 'financialYear'])) {
      return;
    }
    const updated: TaxSettings = {
      ...settings,
      updatedAt: new Date().toISOString()
    };
    localStorage.setItem(TAX_SETTINGS_KEY, JSON.stringify(updated));
    storageService.addAuditLog('settings', 'tax', 'update', `Tax settings updated: rate ${settings.personalTaxRate}%, period ${settings.vatPeriod}`);
    storageService.markLedgerMutated(false);
  },

  /**
   * Persist viewing/calculation preference (all_issued vs paid_only) without bumping
   * updatedAt, writing an audit log, or incrementing dirtyCount.
   */
  saveIncomeModePreference: (mode: IncomeCalculationMode): void => {
    const current = storageService.getTaxSettings();
    if (current.incomeMode === mode) return;
    localStorage.setItem(TAX_SETTINGS_KEY, JSON.stringify({ ...current, incomeMode: mode }));
  },

  /**
   * Persist active tax year view preference (e.g. 2026 vs 2027) without bumping
   * updatedAt, writing an audit log, or incrementing dirtyCount.
   * Dispatches `toiminimi-year-changed` so mounted chrome and tabs sync immediately.
   */
  saveFinancialYearPreference: (year: number): void => {
    if (!Number.isInteger(year) || year < 2000 || year > 2100) return;
    const current = storageService.getTaxSettings();
    if (current.financialYear === year) return;
    localStorage.setItem(TAX_SETTINGS_KEY, JSON.stringify({ ...current, financialYear: year }));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('toiminimi-year-changed', { detail: { year } }));
    }
  },

  /**
   * Return sorted (newest first) list of selectable tax years based on current date,
   * saved financialYear, and any records in the ledger (always including 2026+).
   */
  getAvailableFinancialYears: (): number[] => {
    const currentMax = Math.max(LATEST_VERIFIED_YEAR, new Date().getFullYear());
    const startYear = Math.max(2026, EARLIEST_REGISTERED_YEAR);
    const years = new Set<number>([startYear, currentMax]);
    for (let y = startYear; y <= currentMax; y++) years.add(y);

    const addYearFromDate = (dateStr?: string) => {
      const m = dateStr?.match(/^(\d{4})/);
      if (!m) return;
      const y = parseInt(m[1], 10);
      if (y >= 2000 && y <= 2100) years.add(y);
    };

    const settings = storageService.getTaxSettings();
    if (settings.financialYear) years.add(settings.financialYear);

    storageService.getInvoices().forEach(inv => addYearFromDate(inv.invoiceDate));
    storageService.getExpenses().forEach(exp => addYearFromDate(exp.paymentDate));
    storageService.getSalesSettlements().forEach(s => addYearFromDate(s.date));
    storageService.getMileageEntries().forEach(m => addYearFromDate(m.date));
    Object.keys(storageService.getHomeOfficeMap()).forEach(k => {
      const y = Number(k);
      if (Number.isInteger(y) && y >= 2000 && y <= 2100) years.add(y);
    });

    return Array.from(years).sort((a, b) => b - a);
  },

  // --- CUSTOMERS ---
  getRawCustomers: (): Customer[] => {
    const data = localStorage.getItem(CUSTOMER_KEY);
    return data ? JSON.parse(data) : [];
  },

  getCustomers: (): Customer[] => {
    return storageService.getRawCustomers().filter(c => !c.deletedAt);
  },

  saveCustomer: (customer: Customer): void => {
    const now = new Date().toISOString();
    const raw = storageService.getRawCustomers();
    const existingIndex = raw.findIndex((c) => c.id === customer.id);
    const existing = existingIndex >= 0 ? raw[existingIndex] : null;
    if (existing && !existing.deletedAt && areEntitiesSemanticallyEqual(existing, customer)) {
      return;
    }

    const updated: Customer = {
      ...customer,
      createdAt: existing?.createdAt || customer.createdAt || now,
      updatedAt: now,
      version: (existing?.version || customer.version || 0) + 1,
      deletedAt: null
    };

    if (existingIndex >= 0) {
      raw[existingIndex] = updated;
    } else {
      raw.push(updated);
    }
    localStorage.setItem(CUSTOMER_KEY, JSON.stringify(raw));
    storageService.markLedgerMutated(existingIndex < 0);
  },

  deleteCustomer: (id: string): void => {
    const raw = storageService.getRawCustomers();
    const customer = raw.find(c => c.id === id);
    if (customer) {
      const now = new Date().toISOString();
      customer.deletedAt = now;
      customer.updatedAt = now;
      localStorage.setItem(CUSTOMER_KEY, JSON.stringify(raw));
      storageService.incrementDirtyCount();
    }
  },

  // --- BUSINESS INFO ---
  getBusinessInfo: (): BusinessInfo => {
    const data = localStorage.getItem(BUSINESS_INFO_KEY);
    if (!data) return {
      name: '', businessId: '', address: '', email: '', phone: '',
      bankAccounts: []
    };
    const parsed = JSON.parse(data);
    if (parsed.iban && (!parsed.bankAccounts || parsed.bankAccounts.length === 0)) {
        parsed.bankAccounts = [{ id: '1', label: 'Primary', iban: parsed.iban, bic: parsed.bic }];
        delete parsed.iban;
        delete parsed.bic;
    }
    return parsed;
  },

  saveBusinessInfo: (info: BusinessInfo): void => {
    const current = storageService.getBusinessInfo();
    if (areEntitiesSemanticallyEqual(current, info)) {
      return;
    }
    const updated: BusinessInfo = {
      ...info,
      updatedAt: new Date().toISOString()
    };
    localStorage.setItem(BUSINESS_INFO_KEY, JSON.stringify(updated));
    storageService.markLedgerMutated(false);
  },

  // --- COMPLETE BACKUP & RESTORE ENGINE ---
  exportAllData: (): string => {
    const syncMeta = storageService.getSyncMetadata();
    const data = {
      app: BACKUP_APP_ID,
      schemaVersion: 2,
      appVersion: '2.2',
      deviceId: syncMeta.deviceId,
      exportedAt: new Date().toISOString(),
      invoices: storageService.getInvoices(),
      expenses: storageService.getExpenses(),
      salesSettlements: storageService.getSalesSettlements(),
      mileageEntries: storageService.getMileageEntries(),
      homeOffice: storageService.getHomeOfficeMap(),
      taxSettings: storageService.getTaxSettings(),
      customers: storageService.getCustomers(),
      businessInfo: storageService.getBusinessInfo(),
      auditLogs: storageService.getAuditLogs()
    };
    storageService.recordBackupExported();
    return JSON.stringify(data, null, 2);
  },

  importAllData: (jsonString: string): boolean => {
    try {
      const validation = parseAndValidateBackupJson(jsonString);
      if (!validation.valid) {
        console.error('Import rejected:', validation.reason);
        return false;
      }
      const data = validation.data;

      // Sanitize legacy base64 in expenses if importing an older backup
      if (Array.isArray(data.expenses)) {
        data.expenses = data.expenses.map((e: Expense) => ({
          ...e,
          receiptUrl: e.receiptUrl?.startsWith('data:') ? 'legacy_receipt.pdf' : e.receiptUrl
        }));
      }

      if (data.invoices) localStorage.setItem(INVOICE_KEY, JSON.stringify(data.invoices));
      if (data.expenses) localStorage.setItem(EXPENSE_KEY, JSON.stringify(data.expenses));
      if (data.salesSettlements) localStorage.setItem(SETTLEMENTS_KEY, JSON.stringify(data.salesSettlements));
      if (data.mileageEntries) localStorage.setItem(MILEAGE_KEY, JSON.stringify(data.mileageEntries));
      if (data.homeOffice) {
        const normalizedHome = normalizeHomeOfficeMap(data.homeOffice);
        if (Object.keys(normalizedHome).length > 0) {
          localStorage.setItem(HOME_OFFICE_KEY, JSON.stringify(normalizedHome));
        }
      }
      if (data.taxSettings) localStorage.setItem(TAX_SETTINGS_KEY, JSON.stringify(data.taxSettings));
      if (data.customers) localStorage.setItem(CUSTOMER_KEY, JSON.stringify(data.customers));
      if (data.businessInfo) localStorage.setItem(BUSINESS_INFO_KEY, JSON.stringify(data.businessInfo));
      if (data.auditLogs) localStorage.setItem(AUDIT_LOG_KEY, JSON.stringify(data.auditLogs));

      storageService.updateSyncMetadata({
        lastModifiedAt: new Date().toISOString(),
        dirtyCount: 0
      });
      storageService.addAuditLog('backup', 'tax', 'create', 'Data restored from JSON backup archive');
      return true;
    } catch (e) {
      console.error("Import failed:", e);
      return false;
    }
  },

  // --- TOMBSTONE PURGE (FOR RECLAIMING LOCAL STORAGE IF NEEDED) ---
  purgeTombstones: (): number => {
    let purgedCount = 0;
    const filterAndSave = (key: string) => {
      const data = localStorage.getItem(key);
      if (data) {
        const items = JSON.parse(data);
        if (Array.isArray(items)) {
          const active = items.filter((i: any) => !i.deletedAt);
          purgedCount += items.length - active.length;
          localStorage.setItem(key, JSON.stringify(active));
        }
      }
    };
    filterAndSave(INVOICE_KEY);
    filterAndSave(EXPENSE_KEY);
    filterAndSave(SETTLEMENTS_KEY);
    filterAndSave(MILEAGE_KEY);
    filterAndSave(CUSTOMER_KEY);
    return purgedCount;
  },

  calculateFinnishReference: (base: string): string => {
    const weights = [7, 3, 1];
    let sum = 0;
    const reversedBase = base.split('').reverse().join('');
    
    for (let i = 0; i < reversedBase.length; i++) {
      const digit = parseInt(reversedBase[i], 10);
      sum += digit * weights[i % 3];
    }
    
    const checksum = (10 - (sum % 10)) % 10;
    return base + checksum;
  },

  generateId: (): string => {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return 'flow_' + Date.now().toString(36) + '_' + Math.random().toString(36).substring(2, 9);
  },
  
  getNextInvoiceNumber: (): string => {
    const invoices = storageService.getInvoices();
    const maxNum = invoices.reduce((max, inv) => {
      const num = parseInt(inv.invoiceNumber);
      return isNaN(num) ? max : Math.max(max, num);
    }, 999);
    return (maxNum + 1).toString();
  },

  // --- RAW WORKING LEDGER STATE (FOR SNAPSHOTS & DIFFS) ---
  getRawLedgerState: () => {
    const parse = (key: string, fallback: any) => {
      const d = localStorage.getItem(key);
      return d ? JSON.parse(d) : fallback;
    };
    return {
      app: BACKUP_APP_ID,
      invoices: parse(INVOICE_KEY, []) as Invoice[],
      expenses: parse(EXPENSE_KEY, []) as Expense[],
      salesSettlements: parse(SETTLEMENTS_KEY, []) as SalesSettlement[],
      mileageEntries: parse(MILEAGE_KEY, []) as MileageEntry[],
      homeOffice: storageService.getHomeOfficeMap(),
      taxSettings: storageService.getTaxSettings(),
      customers: parse(CUSTOMER_KEY, []) as Customer[],
      businessInfo: storageService.getBusinessInfo(),
      auditLogs: parse(AUDIT_LOG_KEY, []) as AuditLogEntry[],
      syncMeta: storageService.getSyncMetadata()
    };
  },

  // --- SMART MULTI-DEVICE / MULTI-PC MERGE (BY UUID + UPDATEDAT) ---
  smartMergeLedgerData: (incomingJson: string): MergeResolutionResult => {
    try {
      const validation = parseAndValidateBackupJson(incomingJson);
      if (!validation.valid) {
        throw new Error(validation.reason);
      }
      const incoming = validation.data;

      let addedCount = 0;
      let updatedCount = 0;
      let skippedCount = 0;
      const details: string[] = [];

      // Generic entity merger for collections with { id, createdAt, updatedAt, deletedAt }
      const mergeEntities = <T extends { id: string; createdAt?: string; updatedAt?: string; deletedAt?: string | null }>(
        localList: T[],
        incomingList: T[] | undefined,
        entityLabel: string,
        getTitle: (item: T) => string
      ): T[] => {
        if (!Array.isArray(incomingList)) return localList;
        const localMap = new Map<string, { item: T; index: number }>();
        localList.forEach((item, index) => localMap.set(item.id, { item, index }));

        const result = [...localList];

        for (const inc of incomingList) {
          if (!inc || !inc.id) continue;
          const existing = localMap.get(inc.id);

          if (!existing) {
            // Item does not exist locally -> add it!
            result.push(inc);
            addedCount++;
            details.push(`Added ${entityLabel} "${getTitle(inc)}"`);
          } else {
            // Item exists in both -> compare timestamps
            const incTime = new Date(inc.updatedAt || inc.createdAt || 0).getTime();
            const locTime = new Date(existing.item.updatedAt || existing.item.createdAt || 0).getTime();

            if (incTime > locTime) {
              result[existing.index] = inc;
              updatedCount++;
              details.push(`Updated ${entityLabel} "${getTitle(inc)}" (newer from remote)`);
            } else {
              skippedCount++;
            }
          }
        }
        return result;
      };

      // 1. Invoices
      const currentInvoices = storageService.getRawInvoices();
      const mergedInvoices = mergeEntities(
        currentInvoices,
        incoming.invoices,
        'Invoice',
        (i) => `#${i.invoiceNumber || i.id.slice(0, 6)}`
      );
      localStorage.setItem(INVOICE_KEY, JSON.stringify(mergedInvoices));

      // 2. Expenses (with base64 sanitization)
      const currentExpenses = storageService.getRawExpenses();
      const sanitizedIncomingExpenses = Array.isArray(incoming.expenses)
        ? incoming.expenses.map((e: Expense) => ({
            ...e,
            receiptUrl: e.receiptUrl?.startsWith('data:') ? 'legacy_receipt.pdf' : e.receiptUrl
          }))
        : [];
      const mergedExpenses = mergeEntities(
        currentExpenses,
        sanitizedIncomingExpenses,
        'Expense',
        (e) => e.items?.[0]?.description || e.id.slice(0, 6)
      );
      localStorage.setItem(EXPENSE_KEY, JSON.stringify(mergedExpenses));

      // 3. Sales Settlements
      const currentSettlements = storageService.getRawSalesSettlements();
      const mergedSettlements = mergeEntities(
        currentSettlements,
        incoming.salesSettlements,
        'Settlement',
        (s) => `${s.provider} (${s.netAmount} €)`
      );
      localStorage.setItem(SETTLEMENTS_KEY, JSON.stringify(mergedSettlements));

      // 4. Mileage Entries
      const currentMileage = storageService.getRawMileageEntries();
      const mergedMileage = mergeEntities(
        currentMileage,
        incoming.mileageEntries,
        'Mileage',
        (m) => `${m.route} (${m.kilometers} km)`
      );
      localStorage.setItem(MILEAGE_KEY, JSON.stringify(mergedMileage));

      // 5. Customers
      const currentCustomers = storageService.getRawCustomers();
      const mergedCustomers = mergeEntities(
        currentCustomers,
        incoming.customers,
        'Customer',
        (c) => c.name || c.id.slice(0, 6)
      );
      localStorage.setItem(CUSTOMER_KEY, JSON.stringify(mergedCustomers));

      // 6. Home Office (supports both multi-year map and legacy single-year object)
      if (incoming.homeOffice) {
        const localHomeMap = storageService.getHomeOfficeMap();
        const incomingHomeMap = normalizeHomeOfficeMap(incoming.homeOffice);
        let homeChanged = false;

        for (const [yearKey, incomingEntry] of Object.entries(incomingHomeMap)) {
          const yr = Number(yearKey);
          const loc = localHomeMap[yr];
          if (!loc) {
            localHomeMap[yr] = incomingEntry;
            addedCount++;
            homeChanged = true;
            details.push(`Added Home Office deduction (${yr})`);
          } else {
            const incTime = new Date(incomingEntry.updatedAt || 0).getTime();
            const locTime = new Date(loc.updatedAt || 0).getTime();
            if (incTime > locTime) {
              localHomeMap[yr] = incomingEntry;
              updatedCount++;
              homeChanged = true;
              details.push(`Updated Home Office deduction (${yr}, newer from remote)`);
            } else {
              skippedCount++;
            }
          }
        }

        if (homeChanged) {
          localStorage.setItem(HOME_OFFICE_KEY, JSON.stringify(localHomeMap));
        }
      }

      // 7. Tax Settings
      if (incoming.taxSettings) {
        const localSettings = storageService.getTaxSettings();
        const incTime = new Date(incoming.taxSettings.updatedAt || 0).getTime();
        const locTime = new Date(localSettings.updatedAt || 0).getTime();
        if (incTime > locTime) {
          storageService.saveTaxSettings(incoming.taxSettings);
          updatedCount++;
          details.push('Updated Tax Settings');
        }
      }

      // 8. Business Info
      if (incoming.businessInfo) {
        const localBiz = storageService.getBusinessInfo();
        const incTime = new Date(incoming.businessInfo.updatedAt || 0).getTime();
        const locTime = new Date(localBiz.updatedAt || 0).getTime();
        if (incTime > locTime) {
          storageService.saveBusinessInfo(incoming.businessInfo);
          updatedCount++;
          details.push('Updated Business Details');
        }
      }

      // 9. Audit Logs
      if (Array.isArray(incoming.auditLogs)) {
        const localLogs = storageService.getAuditLogs();
        const logMap = new Set(localLogs.map(l => l.id));
        for (const log of incoming.auditLogs) {
          if (!logMap.has(log.id)) {
            localLogs.push(log);
          }
        }
        localStorage.setItem(AUDIT_LOG_KEY, JSON.stringify(localLogs));
      }

      const totalMerged = addedCount + updatedCount;
      if (totalMerged > 0) {
        storageService.incrementDirtyCount();
        storageService.addAuditLog('merge', 'tax', 'update', `Smart merge: +${addedCount} added, ~${updatedCount} updated`);
      }

      return {
        mergedCount: totalMerged,
        addedCount,
        updatedCount,
        skippedCount,
        details
      };
    } catch (err: any) {
      console.error('Smart merge error:', err);
      return {
        mergedCount: 0,
        addedCount: 0,
        updatedCount: 0,
        skippedCount: 0,
        details: [`Error: ${err?.message || 'Failed to merge data'}`]
      };
    }
  },

  // --- CLEAR LOCAL DEVICE WORKING DATA (FOR SIGN-OUT ON SHARED PCS) ---
  clearAllLocalData: (): void => {
    const keys = [
      INVOICE_KEY, EXPENSE_KEY, CUSTOMER_KEY, BUSINESS_INFO_KEY,
      AUDIT_LOG_KEY, MILEAGE_KEY, HOME_OFFICE_KEY, SETTLEMENTS_KEY,
      TAX_SETTINGS_KEY
    ];
    keys.forEach(k => localStorage.removeItem(k));
    const newMeta: SyncMetadata = {
      deviceId: storageService.generateId(),
      lastModifiedAt: new Date().toISOString(),
      dirtyCount: 0,
      schemaVersion: 2
    };
    localStorage.setItem(SYNC_META_KEY, JSON.stringify(newMeta));
    notifyStorageUpdated(newMeta);
  }
};
