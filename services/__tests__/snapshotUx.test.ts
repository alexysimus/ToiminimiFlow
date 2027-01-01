import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  BACKUP_APP_ID,
  MAX_BACKUP_FILE_BYTES,
  parseAndValidateBackupJson,
  validateBackupPayload,
} from '../backupValidation';
import { storageService } from '../storageService';
import {
  buildAutoSummaryNote,
  plural,
  selectSnapshotsToPrune,
  snapshotService,
} from '../snapshotService';
import type { HomeOfficeDeduction, Invoice } from '../../types';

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

const syntheticInvoice: Invoice = {
  id: 'inv-synthetic-1',
  invoiceNumber: '2027-001',
  invoiceDate: '2027-01-15',
  dueDate: '2027-01-29',
  paymentDuration: 14,
  referenceNumber: 'RF18 5390 0754 7034',
  referenceFormat: 'rf',
  senderName: 'Tmi Esimerkki',
  senderBusinessId: '1234567-8',
  senderAddress: 'Esimerkkikatu 1, 00100 Helsinki',
  senderIban: 'FI21 1234 5600 0007 85',
  senderBic: 'NDEAFIHH',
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
  isPaid: false,
};

const ho2027Tier1: HomeOfficeDeduction = {
  year: 2027,
  method: 'tier_1',
  actualAmount: 0,
  notes: 'Full-time remote',
  updatedAt: '2027-01-01T10:00:00.000Z',
};

const ho2027Tier2: HomeOfficeDeduction = {
  year: 2027,
  method: 'tier_2',
  actualAmount: 0,
  notes: 'Part-time remote',
  updatedAt: '2027-01-02T12:00:00.000Z',
};

describe('backupValidation', () => {
  it('accepts marked v2 export payload', () => {
    const res = validateBackupPayload({
      app: BACKUP_APP_ID,
      schemaVersion: 2,
      appVersion: '2.1-vero-2027',
      invoices: [syntheticInvoice],
      expenses: [],
      homeOffice: { 2027: ho2027Tier1 },
      taxSettings: { vatPeriod: 'year', personalTaxRate: 13, prepaymentTaxAssessed: 0, financialYear: 2027 },
    });
    expect(res.valid).toBe(true);
    if (res.valid) {
      expect(res.isMarkedBackup).toBe(true);
      expect(res.isLegacy).toBe(false);
    }
  });

  it('accepts unmarked legacy backup with recognized domain fields', () => {
    const res = validateBackupPayload({
      invoices: [syntheticInvoice],
      homeOffice: ho2027Tier1,
    });
    expect(res.valid).toBe(true);
    if (res.valid) {
      expect(res.isLegacy).toBe(true);
    }
  });

  it('accepts legacy backup with taxSettings or businessInfo only', () => {
    expect(validateBackupPayload({ taxSettings: { vatPeriod: 'quarter' } }).valid).toBe(true);
    expect(
      validateBackupPayload({
        businessInfo: { name: 'Tmi Esimerkki', businessId: '1234567-8', bankAccounts: [] },
      }).valid
    ).toBe(true);
  });

  it('rejects foreign app markers', () => {
    const res = validateBackupPayload({
      app: 'some-other-app',
      invoices: [syntheticInvoice],
    });
    expect(res.valid).toBe(false);
    if (!res.valid) {
      expect(res.reason).toContain('different app');
    }
  });

  it('rejects unrelated JSON files, empty objects, arrays, and primitives', () => {
    expect(validateBackupPayload({}).valid).toBe(false);
    expect(validateBackupPayload([]).valid).toBe(false);
    expect(validateBackupPayload('hello').valid).toBe(false);
    expect(validateBackupPayload(null).valid).toBe(false);
    expect(
      validateBackupPayload({ name: 'my-package', version: '1.0.0', dependencies: {} }).valid
    ).toBe(false);
    expect(
      validateBackupPayload({ businessInfo: { randomField: 'unrelated' } }).valid
    ).toBe(false);
  });

  it('rejects prototype-pollution keys and malformed collection types', () => {
    const protoJson = '{"__proto__": {"polluted": true}, "invoices": []}';
    expect(parseAndValidateBackupJson(protoJson).valid).toBe(false);

    const constructorJson = '{"invoices": [{"id": "1", "constructor": {}}]}';
    expect(parseAndValidateBackupJson(constructorJson).valid).toBe(false);

    expect(validateBackupPayload({ app: BACKUP_APP_ID, invoices: 'not-an-array' }).valid).toBe(false);
    expect(validateBackupPayload({ app: BACKUP_APP_ID, invoices: [123] }).valid).toBe(false);
    expect(validateBackupPayload({ app: BACKUP_APP_ID, taxSettings: [] }).valid).toBe(false);
  });

  it('rejects empty text, malformed JSON, and oversized files (>10 MB)', () => {
    expect(parseAndValidateBackupJson('').valid).toBe(false);
    expect(parseAndValidateBackupJson('{bad json').valid).toBe(false);
    const oversized = 'a'.repeat(MAX_BACKUP_FILE_BYTES + 1);
    const res = parseAndValidateBackupJson(oversized);
    expect(res.valid).toBe(false);
    if (!res.valid) {
      expect(res.reason).toContain('10 MB');
    }
  });
});

describe('snapshotService helpers & homeOffice diffing', () => {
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

  it('detects homeOffice method and actualAmount changes while ignoring updatedAt', () => {
    const base = {
      invoices: [],
      expenses: [],
      homeOffice: { 2027: ho2027Tier1 },
    };
    const timestampOnly = {
      invoices: [],
      expenses: [],
      homeOffice: { 2027: { ...ho2027Tier1, updatedAt: '2027-06-01T00:00:00.000Z' } },
    };
    expect(snapshotService.compareStates(base, timestampOnly).totalChanges).toBe(0);

    const tierChanged = {
      invoices: [],
      expenses: [],
      homeOffice: { 2027: ho2027Tier2 },
    };
    const diff = snapshotService.compareStates(base, tierChanged);
    expect(diff.totalChanges).toBe(1);
    expect(diff.items[0].entityType).toBe('homeOffice');
    expect(diff.items[0].title).toBe('Workspace deduction (2027)');
    expect(diff.items[0].subtitle).toContain('490 €');

    const actualChanged = {
      invoices: [],
      expenses: [],
      homeOffice: { 2027: { ...ho2027Tier1, method: 'actual', actualAmount: 1400 } },
    };
    const actualDiff = snapshotService.compareStates(base, actualChanged);
    expect(actualDiff.totalChanges).toBe(1);
    expect(actualDiff.items[0].subtitle).toContain('1400 €');
  });

  it('formats pluralization and smart auto-summary notes cleanly', () => {
    expect(plural(1, 'change')).toBe('change');
    expect(plural(0, 'change')).toBe('changes');
    expect(plural(3, 'snapshot')).toBe('snapshots');

    expect(
      buildAutoSummaryNote({ totalChanges: 0, addedCount: 0, modifiedCount: 0, deletedCount: 0, items: [] })
    ).toBe('Saved copy (no changes)');

    expect(
      buildAutoSummaryNote({
        totalChanges: 1,
        addedCount: 1,
        modifiedCount: 0,
        deletedCount: 0,
        items: [{ entityType: 'invoice', changeType: 'added', id: '1', title: 'Invoice #2027-001' }],
      })
    ).toBe('Invoice #2027-001 added');

    expect(
      buildAutoSummaryNote({
        totalChanges: 3,
        addedCount: 2,
        modifiedCount: 1,
        deletedCount: 0,
        items: [
          { entityType: 'invoice', changeType: 'added', id: '1', title: 'A' },
          { entityType: 'expense', changeType: 'added', id: '2', title: 'B' },
          { entityType: 'homeOffice', changeType: 'modified', id: '3', title: 'C' },
        ],
      })
    ).toBe('3 changes (2 added, 1 updated)');
  });

  it('prunes only oldest unpinned snapshots and never prunes pinned milestones', () => {
    const snapshots = Array.from({ length: 55 }, (_, i) => ({
      id: `snap-${i}`,
      createdAt: new Date(Date.UTC(2027, 0, 1 + i)).toISOString(),
      isPinned: i < 3, // oldest 3 are pinned milestones
    }));
    const toPrune = selectSnapshotsToPrune(snapshots, 50);
    // 52 unpinned total -> oldest 2 unpinned (snap-3, snap-4) should be pruned
    expect(toPrune).toEqual(['snap-4', 'snap-3']);
    expect(toPrune).not.toContain('snap-0');
    expect(toPrune).not.toContain('snap-1');
    expect(toPrune).not.toContain('snap-2');
  });
});

describe('storageService validation, app marker & dirtyCount healing', () => {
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

  it('stamps exportAllData and getRawLedgerState with app marker', () => {
    const exported = JSON.parse(storageService.exportAllData());
    expect(exported.app).toBe(BACKUP_APP_ID);

    const raw = storageService.getRawLedgerState();
    expect(raw.app).toBe(BACKUP_APP_ID);
  });

  it('rejects foreign or invalid JSON without modifying existing data', () => {
    storageService.saveInvoice(syntheticInvoice);
    expect(storageService.importAllData('{"app":"other-app","invoices":[]}')).toBe(false);
    expect(storageService.importAllData('{"name":"package-json"}')).toBe(false);
    expect(storageService.getInvoices()).toHaveLength(1);

    const mergeRes = storageService.smartMergeLedgerData('{"app":"other-app","invoices":[]}');
    expect(mergeRes.mergedCount).toBe(0);
    expect(storageService.getInvoices()).toHaveLength(1);
  });

  it('clearDirtyCount resets stale counter without altering records or audit logs', () => {
    storageService.saveInvoice(syntheticInvoice);
    const logsBefore = storageService.getAuditLogs().length;
    const modBefore = storageService.getSyncMetadata().lastModifiedAt;
    expect(storageService.getSyncMetadata().dirtyCount).toBeGreaterThan(0);

    storageService.clearDirtyCount();
    expect(storageService.getSyncMetadata().dirtyCount).toBe(0);
    expect(storageService.getSyncMetadata().lastModifiedAt).toBe(modBefore);
    expect(storageService.getAuditLogs().length).toBe(logsBefore);
    expect(storageService.getInvoices()).toHaveLength(1);
  });
});
