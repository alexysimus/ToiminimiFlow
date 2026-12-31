import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { storageService, normalizeHomeOfficeMap } from '../storageService';
import {
  buildDatedBackupFileName,
  buildExpenseReceiptFileName,
  describeArchiveLayout,
  inferYearFromFileName,
  pickLatestBackupFileName,
  receiptFileService,
} from '../receiptFileService';
import type { HomeOfficeDeduction, Invoice, MileageEntry, SalesSettlement } from '../../types';

// Minimal in-memory localStorage polyfill for Node Vitest environment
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

const syntheticInvoice = (id: string, invoiceNumber: string): Invoice => ({
  id,
  invoiceNumber,
  invoiceDate: '2027-01-15',
  dueDate: '2027-01-29',
  paymentDuration: 14,
  referenceNumber: 'RF18 5390 0754 7034',
  referenceFormat: 'rf',
  senderName: 'Tmi Esimerkki',
  senderBusinessId: '1234567-8',
  senderAddress: 'Esimerkkikatu 1, 00100 Helsinki',
  senderIban: 'LT12 1000 0111 0100 1000',
  senderBic: 'REVOLT21',
  senderEmail: 'info@example.fi',
  senderPhone: '+358 40 123 4567',
  recipientName: 'Asiakas Oy',
  recipientBusinessId: '1234567-8',
  recipientEmail: 'billing@example.fi',
  recipientAddress: 'Testitie 2, 00200 Helsinki',
  message: '',
  vatIncluded: false,
  createdAt: '2027-01-15T10:00:00.000Z',
  items: [
    {
      id: `${id}-item-1`,
      description: 'Consulting',
      dateOfWork: '2027-01-15',
      quantity: 2,
      unit: 'hour',
      unitPrice: 100,
      vatRate: 25.5,
      vatIncluded: false,
    },
  ],
  isPaid: false,
});

const ho2026: HomeOfficeDeduction = {
  year: 2026,
  method: 'tier_2',
  actualAmount: 0,
  notes: 'Regular part-time remote work',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

const ho2027: HomeOfficeDeduction = {
  year: 2027,
  method: 'actual',
  actualAmount: 1250,
  notes: 'Dedicated studio room',
  updatedAt: '2027-01-10T12:00:00.000Z',
};

describe('normalizeHomeOfficeMap', () => {
  it('normalizes legacy single-year object into a year-keyed map', () => {
    expect(normalizeHomeOfficeMap(ho2026)).toEqual({ 2026: ho2026 });
  });

  it('preserves multi-year map cleanly', () => {
    expect(normalizeHomeOfficeMap({ 2026: ho2026, 2027: ho2027 })).toEqual({
      2026: ho2026,
      2027: ho2027,
    });
  });

  it('repairs corrupted nested map created by legacy snapshot restores', () => {
    const corrupted = { 2026: { 2026: ho2026, 2027: ho2027 } };
    expect(normalizeHomeOfficeMap(corrupted)).toEqual({
      2026: ho2026,
      2027: ho2027,
    });
  });

  it('returns empty object for null, array, or invalid values', () => {
    expect(normalizeHomeOfficeMap(null)).toEqual({});
    expect(normalizeHomeOfficeMap([])).toEqual({});
    expect(normalizeHomeOfficeMap('bad')).toEqual({});
  });
});

describe('storageService multi-year backup & restore round-trips', () => {
  const originalStorage = globalThis.localStorage;

  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: createMemoryStorage(),
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: originalStorage,
      configurable: true,
      writable: true,
    });
  });

  it('exports and restores multi-year homeOffice map alongside invoices', () => {
    storageService.saveHomeOfficeDeduction(ho2026);
    storageService.saveHomeOfficeDeduction(ho2027);
    storageService.saveInvoice(syntheticInvoice('inv-1', '1001'));

    const exported = storageService.exportAllData();
    const parsed = JSON.parse(exported);

    expect(Object.keys(parsed.homeOffice).sort()).toEqual(['2026', '2027']);
    expect(parsed.homeOffice['2026'].method).toBe('tier_2');
    expect(parsed.homeOffice['2027'].method).toBe('actual');
    expect(parsed.homeOffice['2027'].actualAmount).toBe(1250);

    storageService.clearAllLocalData();
    expect(storageService.getInvoices()).toHaveLength(0);
    expect(storageService.getHomeOfficeMap()).toEqual({});

    expect(storageService.importAllData(exported)).toBe(true);
    expect(storageService.getHomeOfficeDeduction(2026).method).toBe('tier_2');
    expect(storageService.getHomeOfficeDeduction(2027).method).toBe('actual');
    expect(storageService.getHomeOfficeDeduction(2027).actualAmount).toBe(1250);
    expect(storageService.getInvoices()).toHaveLength(1);
  });

  it('still imports legacy single-object homeOffice backups cleanly', () => {
    const legacyBackup = JSON.stringify({
      invoices: [syntheticInvoice('inv-legacy', '1000')],
      homeOffice: ho2026,
    });

    expect(storageService.importAllData(legacyBackup)).toBe(true);
    expect(storageService.getHomeOfficeDeduction(2026).method).toBe('tier_2');
  });

  it('restores raw snapshot state payload without nesting homeOffice map', () => {
    storageService.saveHomeOfficeDeduction(ho2026);
    storageService.saveHomeOfficeDeduction(ho2027);
    storageService.saveInvoice(syntheticInvoice('inv-snap', '1002'));

    const snapshotPayload = JSON.stringify(storageService.getRawLedgerState());
    storageService.clearAllLocalData();

    expect(storageService.importAllData(snapshotPayload)).toBe(true);
    const restoredMap = storageService.getHomeOfficeMap();
    expect(Object.keys(restoredMap).sort()).toEqual(['2026', '2027']);
    expect(restoredMap[2026].method).toBe('tier_2');
    expect(restoredMap[2027].method).toBe('actual');
  });

  it('smartMergeLedgerData merges multi-year homeOffice map and keeps newer timestamps', () => {
    storageService.saveHomeOfficeDeduction(ho2026);
    // Force deterministic older local updatedAt for 2026
    const localMap = storageService.getHomeOfficeMap();
    localMap[2026] = { ...ho2026, method: 'tier_3', updatedAt: '2026-11-01T10:00:00.000Z' };
    localStorage.setItem('toiminimi_home_office', JSON.stringify(localMap));

    const remoteBackup = JSON.stringify({
      homeOffice: {
        2026: { ...ho2026, method: 'tier_1', updatedAt: '2026-12-20T10:00:00.000Z' },
        2027: ho2027,
      },
    });

    const result = storageService.smartMergeLedgerData(remoteBackup);
    expect(result.addedCount).toBe(1);
    expect(result.updatedCount).toBe(1);
    expect(storageService.getHomeOfficeDeduction(2026).method).toBe('tier_1');
    expect(storageService.getHomeOfficeDeduction(2027).method).toBe('actual');
  });

  it('smartMergeLedgerData preserves soft-delete tombstones on settlements and mileage', () => {
    const settlement: SalesSettlement = {
      id: 'set-1',
      date: '2026-01-05',
      provider: 'Stripe',
      grossAmount: 100,
      feeAmount: 3,
      netAmount: 97,
      vatRate: 25.5,
      description: 'Payout',
      createdAt: '2026-01-05T10:00:00.000Z',
      updatedAt: '2026-01-05T10:00:00.000Z',
    };
    const mileage: MileageEntry = {
      id: 'mil-1',
      date: '2026-01-05',
      route: 'Helsinki - Espoo',
      kilometers: 20,
      purpose: 'Client meeting',
      passengers: 0,
      ratePerKm: 0.55,
      createdAt: '2026-01-05T10:00:00.000Z',
      updatedAt: '2026-01-05T10:00:00.000Z',
    };

    storageService.saveSalesSettlement(settlement);
    storageService.saveMileageEntry(mileage);
    storageService.deleteSalesSettlement('set-1');
    storageService.deleteMileageEntry('mil-1');

    // Remote has older pre-deletion copies (must not resurrect deleted records)
    const oldRemote = JSON.stringify({
      salesSettlements: [settlement],
      mileageEntries: [mileage],
    });

    const result = storageService.smartMergeLedgerData(oldRemote);
    expect(result.addedCount).toBe(0);
    expect(result.updatedCount).toBe(0);
    expect(storageService.getSalesSettlements()).toHaveLength(0);
    expect(storageService.getMileageEntries()).toHaveLength(0);
  });
});

describe('receiptFileService archive helpers', () => {
  it('builds standardized ISO-dated backup filenames', () => {
    expect(buildDatedBackupFileName('2027-02-15T10:30:00.000Z')).toBe(
      'toiminimi-backup_2027-02-15.json'
    );
  });

  it('picks newest dated backup before falling back to toiminimi_latest_backup.json', () => {
    expect(
      pickLatestBackupFileName([
        'toiminimi_latest_backup.json',
        'toiminimi-backup_2027-01-05.json',
        'toiminimi-backup_2027-02-10.json',
        'notes.json',
      ])
    ).toBe('toiminimi-backup_2027-02-10.json');

    expect(pickLatestBackupFileName(['toiminimi_latest_backup.json'])).toBe(
      'toiminimi_latest_backup.json'
    );

    expect(pickLatestBackupFileName(['unrelated.json'])).toBeNull();
  });

  it('infers 4-digit tax year from standardized invoice and receipt filenames', () => {
    expect(inferYearFromFileName('INV-2027-001_Asiakas_2027-01-15.pdf', 2026)).toBe(2027);
    expect(inferYearFromFileName('2026-12-31_Vendor_50-00EUR_Software.pdf', 2027)).toBe(2026);
    expect(inferYearFromFileName('receipt.pdf', 2027)).toBe(2027);
  });

  it('sanitizes base64 payloads and unsafe URI schemes from receipt references', () => {
    expect(receiptFileService.sanitizeReceiptReference('data:image/png;base64,abc')).toBe(
      'receipt_voucher.pdf'
    );
    expect(receiptFileService.sanitizeReceiptReference('data:application/pdf;base64,xyz')).toBe(
      'receipt_voucher.pdf'
    );
    expect(receiptFileService.sanitizeReceiptReference('javascript:alert(1)')).toBe('');
    expect(receiptFileService.sanitizeReceiptReference('https://example.fi/receipt.pdf')).toBe(
      'https://example.fi/receipt.pdf'
    );
  });

  it('builds canonical ISO expense receipt filenames with safe ASCII segments', () => {
    expect(
      buildExpenseReceiptFileName({
        date: '2027-01-14',
        description: 'Sähkö & Verkko Oy',
        amount: 49.9,
        category: 'Software (Ohjelmistot)',
        originalFileName: 'invoice_scan.JPG',
      })
    ).toBe('2027-01-14_Sahko-Verkko-Oy_49-90EUR_Software.jpg');

    expect(
      buildExpenseReceiptFileName({
        date: '2027-02-01',
        description: '',
        amount: 0,
        originalFileName: 'receipt',
      })
    ).toBe('2027-02-01_Receipt_0-00EUR.pdf');
  });

  it('describes routing paths and year-folder creation rules per archive layout', () => {
    const rootInfo = describeArchiveLayout('archive_root', 2027);
    expect(rootInfo.invoicesPath).toBe('2027/01_Invoices/');
    expect(rootInfo.receiptsPath).toBe('2027/02_Expenses_Receipts/');
    expect(rootInfo.backupsPath).toBe('2027/05_Backups/');
    expect(rootInfo.canCreateYearFolders).toBe(true);

    const yearInfo = describeArchiveLayout('year_dir', 2027);
    expect(yearInfo.invoicesPath).toBe('01_Invoices/');
    expect(yearInfo.canCreateYearFolders).toBe(true);

    const bucketInfo = describeArchiveLayout('backups_dir', 2027);
    expect(bucketInfo.backupsPath).toBe('(root)');
    expect(bucketInfo.canCreateYearFolders).toBe(false);

    const flatInfo = describeArchiveLayout('flat', 2027);
    expect(flatInfo.invoicesPath).toBe('(root)');
    expect(flatInfo.canCreateYearFolders).toBe(true);
  });
});
