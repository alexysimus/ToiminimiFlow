/**
 * snapshotService.ts
 * 
 * Local Ledger Snapshot, Version History & Diff Engine for Toiminimi Flow.
 * 
 * Architecture:
 * 1. Active ledger = localStorage (fast synchronous local reads/writes).
 * 2. Version History = IndexedDB (toiminimi_snapshots_db): Keeps up to 50 unpinned
 *    snapshots plus unlimited pinned milestones without using localStorage quota.
 * 3. Deterministic Diff Engine: Computes added (+), modified (~), and deleted (-)
 *    records (including per-year homeOffice deductions) and KPI deltas.
 * 4. Zero Data Loss: Restoring, reverting, or importing saves a single safety copy
 *    first, while headSnapshotId tracks the true active baseline.
 */

import {
  storageService,
  normalizeHomeOfficeMap,
  areEntitiesSemanticallyEqual,
  normalizeInvoiceForDiff,
} from './storageService';
import { receiptFileService } from './receiptFileService';
import { veroTaxEngine, DEFAULT_FINANCIAL_YEAR } from './veroTaxEngine';
import { calculateInvoiceTotals } from './invoiceCalculations';
import { 
  LedgerSnapshot, SnapshotDiffSummary, EntityDiffItem, SnapshotKpiSummary,
  Invoice, Expense, SalesSettlement, MileageEntry, HomeOfficeDeduction, 
  Customer, TaxSettings
} from '../types';

const DB_NAME = 'toiminimi_snapshots_db';
const DB_VERSION = 1;
const STORE_NAME = 'snapshots';
export const MAX_UNPINNED_SNAPSHOTS = 50;

// In-memory cache of the parsed active HEAD snapshot payload so repeated toggles
// reconcile dirtyCount synchronously fast without re-reading IndexedDB each click.
let headPayloadCache: { id: string; payload: any } | null = null;
let reconcileSeq = 0;

/**
 * Simple singular/plural formatter for plain-English UI copy.
 */
export const plural = (count: number, singular: string, pluralForm?: string): string => {
  return count === 1 ? singular : (pluralForm || `${singular}s`);
};

/**
 * Build a readable default note for a snapshot based on its computed diff.
 */
export const buildAutoSummaryNote = (diff: Pick<SnapshotDiffSummary, 'totalChanges' | 'addedCount' | 'modifiedCount' | 'deletedCount' | 'items'>): string => {
  if (diff.totalChanges === 0) {
    return 'Saved copy (no changes)';
  }
  if (diff.items.length === 1) {
    const only = diff.items[0];
    const verb =
      only.changeType === 'added'
        ? 'added'
        : only.changeType === 'deleted'
          ? 'deleted'
          : 'updated';
    return `${only.title} ${verb}`;
  }
  const parts: string[] = [];
  if (diff.addedCount > 0) parts.push(`${diff.addedCount} added`);
  if (diff.modifiedCount > 0) parts.push(`${diff.modifiedCount} updated`);
  if (diff.deletedCount > 0) parts.push(`${diff.deletedCount} deleted`);
  return `${diff.totalChanges} ${plural(diff.totalChanges, 'change')} (${parts.join(', ')})`;
};

/**
 * Pure helper: return IDs of oldest unpinned snapshots exceeding `maxUnpinned`.
 * Pinned snapshots are never returned for pruning.
 */
export const selectSnapshotsToPrune = (
  snapshots: Pick<LedgerSnapshot, 'id' | 'createdAt' | 'isPinned'>[],
  maxUnpinned: number = MAX_UNPINNED_SNAPSHOTS
): string[] => {
  const unpinnedSorted = snapshots
    .filter((s) => !s.isPinned)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  if (unpinnedSorted.length <= maxUnpinned) return [];
  return unpinnedSorted.slice(maxUnpinned).map((s) => s.id);
};

// Helper: Open IndexedDB for Snapshots
const openSnapshotDB = (): Promise<IDBDatabase> => {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      return reject(new Error('IndexedDB is not available in this environment'));
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt', { unique: false });
        store.createIndex('isPinned', 'isPinned', { unique: false });
        store.createIndex('tag', 'tag', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
};

// Helper: Generate deterministic 6-character hex hash
const generateShortHash = (seed: string): string => {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    const char = seed.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash |= 0;
  }
  return Math.abs(hash).toString(16).padStart(6, '0').slice(0, 6);
};

// Helper: Calculate snapshot KPIs for any ledger state
const calculateStateKpis = (
  invoices: Invoice[] = [],
  expenses: Expense[] = [],
  settlements: SalesSettlement[] = [],
  mileage: MileageEntry[] = [],
  homeOfficeMap: Record<number, HomeOfficeDeduction> = {},
  taxSettings?: TaxSettings
): SnapshotKpiSummary => {
  const currentSettings = taxSettings || storageService.getTaxSettings();
  const yr = currentSettings.financialYear || DEFAULT_FINANCIAL_YEAR;
  const ho = homeOfficeMap[yr] || storageService.getHomeOfficeDeduction(yr);

  const activeInvoices = invoices.filter(i => !i.deletedAt);
  const activeExpenses = expenses.filter(e => !e.deletedAt);
  const activeSettlements = settlements.filter(s => !s.deletedAt);
  const activeMileage = mileage.filter(m => !m.deletedAt);

  const summary = veroTaxEngine.calculateLedgerSummary(
    activeInvoices,
    activeExpenses,
    activeSettlements,
    activeMileage,
    ho,
    currentSettings,
    currentSettings.incomeMode || 'all_issued',
    yr
  );

  return {
    netTurnover: summary.turnoverNet,
    totalExpenses: summary.totalDirectExpensesNet,
    vatPayable: summary.vatPayable,
    safeToWithdraw: summary.safeToWithdraw,
    invoiceCount: summary.invoicesCount,
    expenseCount: summary.expensesCount
  };
};

export const snapshotService = {
  /**
   * Clear the cached HEAD snapshot payload (called automatically on snapshot mutations
   * and exposed for isolated unit tests).
   */
  invalidateHeadCache: (): void => {
    headPayloadCache = null;
  },

  /**
   * List all saved LedgerSnapshots sorted newest first
   */
  listSnapshots: async (): Promise<LedgerSnapshot[]> => {
    try {
      const db = await openSnapshotDB();
      return new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.getAll();
        req.onsuccess = () => {
          const list: LedgerSnapshot[] = req.result || [];
          list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
          resolve(list);
        };
        req.onerror = () => resolve([]);
      });
    } catch {
      return [];
    }
  },

  /**
   * Get the most recent snapshot by timestamp
   */
  getLatestSnapshot: async (): Promise<LedgerSnapshot | null> => {
    const list = await snapshotService.listSnapshots();
    return list.length > 0 ? list[0] : null;
  },

  /**
   * Get the active baseline snapshot matching syncMeta.headSnapshotId,
   * falling back to the newest snapshot if the ID is unset or deleted.
   */
  getHeadSnapshot: async (): Promise<LedgerSnapshot | null> => {
    const syncMeta = storageService.getSyncMetadata();
    if (syncMeta.headSnapshotId) {
      const head = await snapshotService.getSnapshotById(syncMeta.headSnapshotId);
      if (head) return head;
    }
    return snapshotService.getLatestSnapshot();
  },

  /**
   * Retrieve a specific snapshot by its ID
   */
  getSnapshotById: async (id: string): Promise<LedgerSnapshot | null> => {
    try {
      const db = await openSnapshotDB();
      return new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.get(id);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });
    } catch {
      return null;
    }
  },

  /**
   * Deterministic Diff Engine: Compare two ledger states (Base vs Target)
   */
  compareStates: (baseState: any, targetState: any): SnapshotDiffSummary => {
    const items: EntityDiffItem[] = [];

    // Helper: Compare array of entities with id, updatedAt, deletedAt
    const diffEntityArray = <T extends { id: string; updatedAt?: string; createdAt?: string; deletedAt?: string | null }>(
      baseArr: T[] = [],
      targetArr: T[] = [],
      entityType: EntityDiffItem['entityType'],
      getTitle: (item: T) => string,
      getSubtitle: (item: T) => string,
      getAmountDelta?: (itemA?: T, itemB?: T) => number | undefined,
      normalizeForDiff?: (item: T) => unknown
    ) => {
      const baseMap = new Map<string, T>();
      baseArr.forEach(i => baseMap.set(i.id, i));

      const targetMap = new Map<string, T>();
      targetArr.forEach(i => targetMap.set(i.id, i));

      // Check additions & modifications in target
      targetMap.forEach((targetItem, id) => {
        const baseItem = baseMap.get(id);
        const isTargetActive = !targetItem.deletedAt;
        const isBaseActive = Boolean(baseItem && !baseItem.deletedAt);

        if (!baseItem || (!isBaseActive && isTargetActive)) {
          if (isTargetActive) {
            items.push({
              entityType,
              changeType: 'added',
              id,
              title: getTitle(targetItem),
              subtitle: getSubtitle(targetItem),
              amountDelta: getAmountDelta ? getAmountDelta(undefined, targetItem) : undefined
            });
          }
        } else if (isBaseActive && !isTargetActive) {
          items.push({
            entityType,
            changeType: 'deleted',
            id,
            title: getTitle(baseItem),
            subtitle: getSubtitle(baseItem),
            amountDelta: getAmountDelta ? getAmountDelta(baseItem, undefined) : undefined
          });
        } else if (isBaseActive && isTargetActive) {
          // Both active: compare semantically (ignore updatedAt, version, deletedAt: null, undefined, key order)
          const left = normalizeForDiff ? normalizeForDiff(baseItem) : baseItem;
          const right = normalizeForDiff ? normalizeForDiff(targetItem) : targetItem;
          if (!areEntitiesSemanticallyEqual(left, right)) {
            items.push({
              entityType,
              changeType: 'modified',
              id,
              title: getTitle(targetItem),
              subtitle: getSubtitle(targetItem),
              amountDelta: getAmountDelta ? getAmountDelta(baseItem, targetItem) : undefined
            });
          }
        }
      });

      // Check items deleted in target that were in base
      baseMap.forEach((baseItem, id) => {
        if (!targetMap.has(id) && !baseItem.deletedAt) {
          items.push({
            entityType,
            changeType: 'deleted',
            id,
            title: getTitle(baseItem),
            subtitle: getSubtitle(baseItem),
            amountDelta: getAmountDelta ? getAmountDelta(baseItem, undefined) : undefined
          });
        }
      });
    };

    // 1. Invoices
    diffEntityArray<Invoice>(
      baseState?.invoices,
      targetState?.invoices,
      'invoice',
      (i) => `Invoice #${i.invoiceNumber || 'Draft'} (${i.recipientName || 'No client'})`,
      (i) => {
        const total = calculateInvoiceTotals(i).total;
        return `${total.toFixed(2)} € · ${i.isPaid ? 'PAID' : 'UNPAID'}`;
      },
      (base, target) => {
        const getTot = (inv?: Invoice) => (inv ? calculateInvoiceTotals(inv).total : 0);
        return getTot(target) - getTot(base);
      },
      normalizeInvoiceForDiff
    );

    // 2. Expenses
    diffEntityArray<Expense>(
      baseState?.expenses,
      targetState?.expenses,
      'expense',
      (e) => e.items?.[0]?.description || 'Expense',
      (e) => {
        const total = (e.items || []).reduce((s, it) => s + it.amount, 0);
        return `${total.toFixed(2)} € · ${e.paymentDate || ''}`;
      },
      (base, target) => {
        const getTot = (exp?: Expense) => (exp?.items || []).reduce((s, it) => s + it.amount, 0);
        return getTot(target) - getTot(base);
      }
    );

    // 3. Settlements
    diffEntityArray<SalesSettlement>(
      baseState?.salesSettlements,
      targetState?.salesSettlements,
      'settlement',
      (s) => `${s.provider} Settlement`,
      (s) => `Net: ${s.netAmount} € (Fee: ${s.feeAmount} €)`,
      (base, target) => (target?.netAmount || 0) - (base?.netAmount || 0)
    );

    // 4. Mileage
    diffEntityArray<MileageEntry>(
      baseState?.mileageEntries,
      targetState?.mileageEntries,
      'mileage',
      (m) => `Trip: ${m.route || 'Business Drive'}`,
      (m) => `${m.kilometers} km · ${m.purpose || ''}`
    );

    // 5. Customers
    diffEntityArray<Customer>(
      baseState?.customers,
      targetState?.customers,
      'customer',
      (c) => c.name || 'Customer',
      (c) => c.businessId || c.email || ''
    );

    // 6. Tax Settings (ignore view-only incomeMode / financialYear preferences and updatedAt timestamp)
    if (!areEntitiesSemanticallyEqual(baseState?.taxSettings, targetState?.taxSettings, ['incomeMode', 'financialYear'])) {
      items.push({
        entityType: 'taxSettings',
        changeType: 'modified',
        id: 'taxSettings',
        title: 'Tax Settings',
        subtitle: `Rate: ${targetState?.taxSettings?.personalTaxRate || 13}% · Period: ${targetState?.taxSettings?.vatPeriod || 'year'}`
      });
    }

    // 7. Business Info (ignore updatedAt timestamp)
    if (!areEntitiesSemanticallyEqual(baseState?.businessInfo, targetState?.businessInfo)) {
      items.push({
        entityType: 'business',
        changeType: 'modified',
        id: 'businessInfo',
        title: 'Business Profile',
        subtitle: targetState?.businessInfo?.name || 'Company Details'
      });
    }

    // 8. Home Office / Workspace Deduction (per year, ignoring updatedAt timestamp)
    const baseHomeMap = normalizeHomeOfficeMap(baseState?.homeOffice);
    const targetHomeMap = normalizeHomeOfficeMap(targetState?.homeOffice);
    const homeYears = Array.from(new Set([...Object.keys(baseHomeMap), ...Object.keys(targetHomeMap)])).sort();
    const HOME_TIER_LABELS: Record<string, string> = {
      tier_1: 'Over 50% (980 €)',
      tier_2: 'Regular up to 50% (490 €)',
      tier_3: 'Occasional (245 €)',
      actual: 'Actual costs',
    };
    for (const yearKey of homeYears) {
      const yr = Number(yearKey);
      const baseEntry = baseHomeMap[yr];
      const targetEntry = targetHomeMap[yr];
      if (!areEntitiesSemanticallyEqual(baseEntry, targetEntry)) {
        const changeType = !baseEntry ? 'added' : !targetEntry ? 'deleted' : 'modified';
        const activeEntry = targetEntry || baseEntry;
        const subtitle =
          activeEntry?.method === 'actual'
            ? `Actual costs (${activeEntry.actualAmount || 0} €)`
            : HOME_TIER_LABELS[activeEntry?.method || ''] || activeEntry?.method;
        items.push({
          entityType: 'homeOffice',
          changeType,
          id: `homeOffice-${yr}`,
          title: `Workspace deduction (${yr})`,
          subtitle,
        });
      }
    }

    const addedCount = items.filter(i => i.changeType === 'added').length;
    const modifiedCount = items.filter(i => i.changeType === 'modified').length;
    const deletedCount = items.filter(i => i.changeType === 'deleted').length;

    const kpiBefore = calculateStateKpis(
      baseState?.invoices,
      baseState?.expenses,
      baseState?.salesSettlements,
      baseState?.mileageEntries,
      baseState?.homeOffice,
      baseState?.taxSettings
    );

    const kpiAfter = calculateStateKpis(
      targetState?.invoices,
      targetState?.expenses,
      targetState?.salesSettlements,
      targetState?.mileageEntries,
      targetState?.homeOffice,
      targetState?.taxSettings
    );

    return {
      addedCount,
      modifiedCount,
      deletedCount,
      totalChanges: items.length,
      items,
      kpiBefore,
      kpiAfter
    };
  },

  /**
   * Compare active working ledger (localStorage) against the active HEAD baseline snapshot
   */
  computeWorkingDiff: async (): Promise<SnapshotDiffSummary> => {
    const currentState = storageService.getRawLedgerState();
    const syncMeta = storageService.getSyncMetadata();

    if (syncMeta.headSnapshotId && headPayloadCache?.id === syncMeta.headSnapshotId) {
      return snapshotService.compareStates(headPayloadCache.payload, currentState);
    }

    const headSnapshot = await snapshotService.getHeadSnapshot();

    if (!headSnapshot) {
      headPayloadCache = null;
      // No snapshot exists yet: compare against default clean initial state so untouched
      // defaults (taxSettings, empty businessInfo) are not flagged as phantom unsaved edits.
      return snapshotService.compareStates(
        {
          invoices: [],
          expenses: [],
          salesSettlements: [],
          mileageEntries: [],
          customers: [],
          homeOffice: {},
          taxSettings: { vatPeriod: 'year', personalTaxRate: 13.0, prepaymentTaxAssessed: 0 },
          businessInfo: { name: '', businessId: '', address: '', email: '', phone: '', bankAccounts: [] },
        },
        currentState
      );
    }

    try {
      const basePayload = JSON.parse(headSnapshot.payload);
      headPayloadCache = { id: headSnapshot.id, payload: basePayload };
      return snapshotService.compareStates(basePayload, currentState);
    } catch {
      headPayloadCache = null;
      return snapshotService.compareStates({}, currentState);
    }
  },

  /**
   * Reconcile syncMeta.dirtyCount to the exact count of unique semantically changed
   * records versus the active HEAD snapshot. Monotonically sequenced so rapid clicks
   * can never overwrite a newer count with a stale async result.
   */
  reconcileDirtyCount: async (): Promise<number> => {
    const seq = ++reconcileSeq;
    try {
      const diff = await snapshotService.computeWorkingDiff();
      if (seq !== reconcileSeq) return diff.totalChanges;
      storageService.setDirtyCount(diff.totalChanges);
      return diff.totalChanges;
    } catch {
      return storageService.getSyncMetadata().dirtyCount || 0;
    }
  },

  /**
   * Save a new LedgerSnapshot into IndexedDB and prune old unpinned snapshots past MAX_UNPINNED_SNAPSHOTS.
   */
  createSnapshot: async (options?: {
    note?: string;
    tag?: LedgerSnapshot['tag'];
    isPinned?: boolean;
    syncToFolder?: boolean;
    updateHead?: boolean;
  }): Promise<LedgerSnapshot> => {
    const rawState = storageService.getRawLedgerState();
    const headSnapshot = await snapshotService.getHeadSnapshot();
    const diff = await snapshotService.computeWorkingDiff();
    const kpi = calculateStateKpis(
      rawState.invoices,
      rawState.expenses,
      rawState.salesSettlements,
      rawState.mileageEntries,
      rawState.homeOffice,
      rawState.taxSettings
    );

    const now = new Date().toISOString();
    const payload = JSON.stringify(rawState);
    const shortHash = generateShortHash(`${now}_${payload.length}_${rawState.syncMeta.deviceId}`);
    const id = storageService.generateId();

    const snapshot: LedgerSnapshot = {
      id,
      shortHash,
      parentSnapshotId: headSnapshot?.id,
      createdAt: now,
      note: options?.note?.trim() || buildAutoSummaryNote(diff),
      tag: options?.tag || 'manual',
      isPinned: Boolean(options?.isPinned),
      deviceId: rawState.syncMeta.deviceId,
      schemaVersion: 2,
      kpiSummary: kpi,
      diffSummary: {
        addedCount: diff.addedCount,
        modifiedCount: diff.modifiedCount,
        deletedCount: diff.deletedCount,
        items: diff.items
      },
      payload
    };

    // Save to IndexedDB
    const db = await openSnapshotDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(snapshot);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });

    // Enforce retention cap on oldest unpinned snapshots (pinned milestones are never pruned)
    const allSnapshots = await snapshotService.listSnapshots();
    const toPrune = selectSnapshotsToPrune(allSnapshots, MAX_UNPINNED_SNAPSHOTS).filter(
      (pruneId) => pruneId !== snapshot.id && pruneId !== headSnapshot?.id
    );
    if (toPrune.length > 0) {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        for (const pruneId of toPrune) {
          store.delete(pruneId);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    }

    // Update SyncMetadata in localStorage and trigger real-time storage event
    if (options?.updateHead !== false) {
      headPayloadCache = { id: snapshot.id, payload: JSON.parse(payload) };
      storageService.updateSyncMetadata({
        headSnapshotId: snapshot.id,
        headShortHash: snapshot.shortHash,
        lastBackupAt: snapshot.createdAt,
        dirtyCount: 0
      });
    }

    // Write copy to connected folder if requested and linked
    if (options?.syncToFolder) {
      const financialYear = rawState.taxSettings?.financialYear || new Date().getFullYear();
      await receiptFileService.writeBackupToFolder(financialYear, snapshot.payload, snapshot.createdAt);
    }

    storageService.addAuditLog('snapshot', 'tax', 'create', `Saved snapshot #${snapshot.shortHash}: ${snapshot.note}`);

    return snapshot;
  },

  /**
   * Safe Restore:
   * Saves one auto_safety copy of unsaved edits before restoring, preserves the user's
   * active incomeMode preference, and points headSnapshotId directly to the restored snapshot
   * (no duplicate "Restored to..." full-state copy).
   */
  restoreSnapshot: async (
    snapshotId: string,
    options?: { safetyNote?: string }
  ): Promise<{
    success: boolean;
    error?: string;
    autoSafetySnapshotId?: string;
  }> => {
    const targetSnapshot = await snapshotService.getSnapshotById(snapshotId);
    if (!targetSnapshot) {
      return { success: false, error: 'Snapshot not found' };
    }

    const syncMeta = storageService.getSyncMetadata();
    const workingDiff = await snapshotService.computeWorkingDiff();
    const currentIncomeMode = storageService.getTaxSettings().incomeMode || 'all_issued';

    let autoSafetySnapshotId: string | undefined;

    // Safety guardrail: save current unsaved edits before overwriting
    if (syncMeta.dirtyCount > 0 || workingDiff.totalChanges > 0) {
      const safety = await snapshotService.createSnapshot({
        note: options?.safetyNote || `Safety copy before restoring "${targetSnapshot.note}"`,
        tag: 'auto_safety',
        updateHead: false
      });
      autoSafetySnapshotId = safety.id;
    }

    // Restore data payload into localStorage
    const importOk = storageService.importAllData(targetSnapshot.payload);
    if (!importOk) {
      return { success: false, error: 'Failed to parse snapshot payload' };
    }

    // Preserve active viewing toggle preference
    storageService.saveIncomeModePreference(currentIncomeMode);

    // Point baseline directly to restored snapshot so diff is immediately clean (0 changes)
    snapshotService.invalidateHeadCache();
    storageService.updateSyncMetadata({
      headSnapshotId: targetSnapshot.id,
      headShortHash: targetSnapshot.shortHash,
      dirtyCount: 0
    });

    storageService.addAuditLog(
      'snapshot',
      'tax',
      'update',
      `Restored snapshot #${targetSnapshot.shortHash} (${targetSnapshot.note})`
    );

    return {
      success: true,
      autoSafetySnapshotId
    };
  },

  /**
   * Revert unsaved changes back to the active HEAD snapshot (with safety copy).
   */
  revertToHeadSnapshot: async (): Promise<{
    success: boolean;
    error?: string;
    autoSafetySnapshotId?: string;
    headShortHash?: string;
  }> => {
    const head = await snapshotService.getHeadSnapshot();
    if (!head) {
      return { success: false, error: 'No saved snapshot to revert to.' };
    }
    const res = await snapshotService.restoreSnapshot(head.id, {
      safetyNote: 'Safety copy of discarded unsaved changes'
    });
    return {
      ...res,
      headShortHash: head.shortHash
    };
  },

  /**
   * Delete a single snapshot from history (updating headSnapshotId if it pointed here)
   */
  deleteSnapshot: async (snapshotId: string): Promise<boolean> => {
    try {
      const db = await openSnapshotDB();
      const deleted = await new Promise<boolean>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const req = store.delete(snapshotId);
        req.onsuccess = () => resolve(true);
        req.onerror = () => resolve(false);
      });
      if (deleted) {
        if (headPayloadCache?.id === snapshotId) {
          snapshotService.invalidateHeadCache();
        }
        const meta = storageService.getSyncMetadata();
        if (meta.headSnapshotId === snapshotId) {
          const nextHead = await snapshotService.getLatestSnapshot();
          storageService.updateSyncMetadata({
            headSnapshotId: nextHead?.id,
            headShortHash: nextHead?.shortHash
          });
        }
      }
      return deleted;
    } catch {
      return false;
    }
  },

  /**
   * Permanently remove ALL saved snapshots from this browser (used only on explicit shared-PC wipe).
   */
  clearAllSnapshots: async (): Promise<boolean> => {
    try {
      const db = await openSnapshotDB();
      const cleared = await new Promise<boolean>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const req = store.clear();
        req.onsuccess = () => resolve(true);
        req.onerror = () => resolve(false);
      });
      if (cleared) snapshotService.invalidateHeadCache();
      return cleared;
    } catch {
      return false;
    }
  },

  /**
   * Toggle pinned status of a milestone snapshot
   */
  togglePinSnapshot: async (snapshotId: string): Promise<boolean> => {
    const snap = await snapshotService.getSnapshotById(snapshotId);
    if (!snap) return false;

    snap.isPinned = !snap.isPinned;
    const db = await openSnapshotDB();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(snap);
      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
    });
  }
};
