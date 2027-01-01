import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  sanitizeIbanInput,
  formatIbanForInput,
  caretIndexAfterAlnumCount,
  formatFinnishIban,
} from '../formatUtils';
import { calculateFinnishReference, getPaymentCodeSummary, normalizeIban, validateIban } from '../paymentCodeService';
import { storageService } from '../storageService';
import { snapshotService } from '../snapshotService';
import type { Invoice } from '../../types';

const SYNTHETIC_FI_IBAN = 'FI2112345600000785';
const SYNTHETIC_LT_IBAN = 'LT121000011101001000';

const createMemoryStorage = (): Storage => {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
};

describe('IBAN input sanitization & 4-char grouping', () => {
  it('sanitizes messy input into uppercase alphanumeric canonical form', () => {
    expect(sanitizeIbanInput('')).toBe('');
    expect(sanitizeIbanInput('fi21 1234\u00A05600-0007 85')).toBe(SYNTHETIC_FI_IBAN);
    expect(sanitizeIbanInput('lt12!@#1000_0111 0100 1000')).toBe(SYNTHETIC_LT_IBAN);
  });

  it('caps sanitized IBAN length at ISO 13616 maximum (34 chars)', () => {
    const overlong = 'MT84MALT011000012345MTLCAST001S123456789';
    expect(sanitizeIbanInput(overlong)).toHaveLength(34);
    expect(formatIbanForInput(overlong).replace(/ /g, '')).toHaveLength(34);
  });

  it('groups characters in 4-char blocks with regular ASCII spaces (never NBSP)', () => {
    expect(formatIbanForInput('')).toBe('');
    expect(formatIbanForInput('FI2')).toBe('FI2');
    expect(formatIbanForInput('FI21')).toBe('FI21');
    expect(formatIbanForInput('FI211')).toBe('FI21 1');
    expect(formatIbanForInput(SYNTHETIC_FI_IBAN)).toBe('FI21 1234 5600 0007 85');
    expect(formatIbanForInput(SYNTHETIC_LT_IBAN)).toBe('LT12 1000 0111 0100 1000');
    expect(formatIbanForInput(SYNTHETIC_FI_IBAN)).not.toContain('\u00A0');
    // Confirm existing HTML typography helper remains NBSP-based
    expect(formatFinnishIban(SYNTHETIC_FI_IBAN)).toContain('\u00A0');
  });

  it('does not leave trailing spaces on exact multiples of 4', () => {
    expect(formatIbanForInput('LT12')).toBe('LT12');
    expect(formatIbanForInput(SYNTHETIC_LT_IBAN).endsWith(' ')).toBe(false);
  });

  it('computes accurate caret positions across group boundaries', () => {
    const formatted = 'FI21 1234 5600 0007 85';
    expect(caretIndexAfterAlnumCount(formatted, 0)).toBe(0);
    expect(caretIndexAfterAlnumCount(formatted, 2)).toBe(2);
    expect(caretIndexAfterAlnumCount(formatted, 4)).toBe(4);
    expect(caretIndexAfterAlnumCount(formatted, 5)).toBe(6);
    expect(caretIndexAfterAlnumCount(formatted, 8)).toBe(9);
    expect(caretIndexAfterAlnumCount(formatted, 9)).toBe(11);
    expect(caretIndexAfterAlnumCount(formatted, 18)).toBe(formatted.length);
    expect(caretIndexAfterAlnumCount(formatted, 99)).toBe(formatted.length);
  });

  it('keeps payment code payloads strictly unspaced when invoice uses formatted IBAN', () => {
    const invoice: Pick<
      Invoice,
      | 'invoiceNumber'
      | 'senderIban'
      | 'senderBic'
      | 'senderName'
      | 'senderAccountHolderName'
      | 'referenceNumber'
      | 'dueDate'
      | 'vatIncluded'
      | 'items'
    > = {
      invoiceNumber: '2027-001',
      senderIban: formatIbanForInput(SYNTHETIC_FI_IBAN),
      senderBic: 'OKOYFIHH',
      senderName: 'Tmi Esimerkki',
      senderAccountHolderName: 'Tmi Esimerkki',
      referenceNumber: calculateFinnishReference('20271001'),
      dueDate: '2027-02-01',
      vatIncluded: false,
      items: [
        {
          id: 'item-1',
          description: 'Consulting',
          dateOfWork: '2027-01-15',
          quantity: 1,
          unit: 'hour',
          unitPrice: 100,
          vatRate: 25.5,
          vatIncluded: false,
        },
      ],
    };

    expect(validateIban(invoice.senderIban)).toBe(true);
    expect(normalizeIban(invoice.senderIban)).toBe(SYNTHETIC_FI_IBAN);

    const summary = getPaymentCodeSummary(invoice);
    expect(summary.ibanNormalized).toBe(SYNTHETIC_FI_IBAN);
    expect(summary.epcPayload).toContain(`\n${SYNTHETIC_FI_IBAN}\n`);
    expect(summary.finnishBarcode54).toBeTruthy();
    expect(summary.finnishBarcode54).toHaveLength(54);
    expect(summary.finnishBarcode54).not.toContain(' ');

    const ltSummary = getPaymentCodeSummary({
      ...invoice,
      senderIban: formatIbanForInput(SYNTHETIC_LT_IBAN),
      senderBic: 'REVOLT21',
    });
    expect(ltSummary.ibanNormalized).toBe(SYNTHETIC_LT_IBAN);
    expect(ltSummary.epcPayload).toContain(`\n${SYNTHETIC_LT_IBAN}\n`);
    expect(ltSummary.finnishBarcode54).toBeNull();
  });
});

describe('View-mode toggle dirtyCount & Snapshot diff isolation', () => {
  const originalLocalStorage = globalThis.localStorage;

  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: createMemoryStorage(),
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: originalLocalStorage,
      configurable: true,
      writable: true,
    });
  });

  it('persists incomeMode preference without bumping dirtyCount, updatedAt, or audit logs', () => {
    storageService.saveTaxSettings({
      vatPeriod: 'year',
      personalTaxRate: 13.0,
      prepaymentTaxAssessed: 0,
      financialYear: 2027,
      incomeMode: 'all_issued',
    });
    storageService.recordBackupExported();

    const beforeSettings = storageService.getTaxSettings();
    const beforeDirty = storageService.getSyncMetadata().dirtyCount;
    const beforeLogs = storageService.getAuditLogs().length;

    expect(beforeDirty).toBe(0);

    // Toggle back and forth multiple times
    storageService.saveIncomeModePreference('paid_only');
    expect(storageService.getTaxSettings().incomeMode).toBe('paid_only');
    expect(storageService.getSyncMetadata().dirtyCount).toBe(0);
    expect(storageService.getTaxSettings().updatedAt).toBe(beforeSettings.updatedAt);
    expect(storageService.getAuditLogs().length).toBe(beforeLogs);

    // Clicking same mode is a no-op
    storageService.saveIncomeModePreference('paid_only');
    expect(storageService.getSyncMetadata().dirtyCount).toBe(0);

    storageService.saveIncomeModePreference('all_issued');
    expect(storageService.getTaxSettings().incomeMode).toBe('all_issued');
    expect(storageService.getSyncMetadata().dirtyCount).toBe(0);
    expect(storageService.getTaxSettings().updatedAt).toBe(beforeSettings.updatedAt);
    expect(storageService.getAuditLogs().length).toBe(beforeLogs);
  });

  it('snapshotService.compareStates ignores incomeMode and updatedAt changes', () => {
    const baseState = {
      invoices: [],
      expenses: [],
      salesSettlements: [],
      mileageEntries: [],
      customers: [],
      taxSettings: {
        vatPeriod: 'year',
        personalTaxRate: 13.0,
        prepaymentTaxAssessed: 0,
        financialYear: 2027,
        incomeMode: 'all_issued',
        updatedAt: '2027-01-01T10:00:00.000Z',
      },
      businessInfo: {
        name: 'Tmi Esimerkki',
        businessId: '1234567-8',
        address: 'Esimerkkikatu 1',
        email: 'info@example.fi',
        phone: '+358 40 123 4567',
        bankAccounts: [{ id: '1', label: 'Primary', iban: SYNTHETIC_FI_IBAN, bic: 'OKOYFIHH' }],
        updatedAt: '2027-01-01T10:00:00.000Z',
      },
    };

    const viewOnlyTarget = {
      ...baseState,
      taxSettings: {
        ...baseState.taxSettings,
        incomeMode: 'paid_only',
        financialYear: 2026,
        updatedAt: '2027-01-02T12:00:00.000Z',
      },
      businessInfo: {
        ...baseState.businessInfo,
        updatedAt: '2027-01-02T12:00:00.000Z',
      },
    };

    const noDiff = snapshotService.compareStates(baseState, viewOnlyTarget);
    expect(noDiff.totalChanges).toBe(0);

    // Real statutory change MUST still be flagged
    const taxChangedTarget = {
      ...viewOnlyTarget,
      taxSettings: {
        ...viewOnlyTarget.taxSettings,
        personalTaxRate: 18.5,
      },
    };
    const taxDiff = snapshotService.compareStates(baseState, taxChangedTarget);
    expect(taxDiff.totalChanges).toBe(1);
    expect(taxDiff.items[0].entityType).toBe('taxSettings');

    // Real business info change MUST still be flagged
    const bizChangedTarget = {
      ...viewOnlyTarget,
      businessInfo: {
        ...viewOnlyTarget.businessInfo,
        bankAccounts: [{ id: '1', label: 'Primary', iban: SYNTHETIC_LT_IBAN, bic: 'REVOLT21' }],
      },
    };
    const bizDiff = snapshotService.compareStates(baseState, bizChangedTarget);
    expect(bizDiff.totalChanges).toBe(1);
    expect(bizDiff.items[0].entityType).toBe('business');
  });

  it('saveFinancialYearPreference switches tax year without bumping dirtyCount or audit logs', () => {
    storageService.saveTaxSettings({
      vatPeriod: 'year',
      personalTaxRate: 13,
      prepaymentTaxAssessed: 0,
      financialYear: 2026,
      incomeMode: 'all_issued',
    });
    storageService.clearDirtyCount();
    const auditBefore = storageService.getAuditLogs().length;

    storageService.saveFinancialYearPreference(2027);
    expect(storageService.getTaxSettings().financialYear).toBe(2027);
    expect(storageService.getSyncMetadata().dirtyCount).toBe(0);
    expect(storageService.getAuditLogs().length).toBe(auditBefore);

    // Same-year no-op
    storageService.saveFinancialYearPreference(2027);
    expect(storageService.getSyncMetadata().dirtyCount).toBe(0);

    // Available years includes both 2026 and 2027 descending
    const years = storageService.getAvailableFinancialYears();
    expect(years).toContain(2026);
    expect(years).toContain(2027);
    expect(years[0]).toBeGreaterThanOrEqual(2027);
  });

  it('isHomeOfficeConfigured distinguishes silent Tier 1 default from saved choice', () => {
    expect(storageService.isHomeOfficeConfigured(2026)).toBe(false);
    expect(storageService.getHomeOfficeDeduction(2026).method).toBe('tier_1');

    storageService.saveHomeOfficeDeduction({ year: 2026, method: 'tier_2', actualAmount: 0 });
    expect(storageService.isHomeOfficeConfigured(2026)).toBe(true);
    expect(storageService.isHomeOfficeConfigured(2027)).toBe(false);
  });
});
