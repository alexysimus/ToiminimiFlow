/**
 * receiptFileService.ts
 * 
 * Zero-Storage Local Archive Folder Manager for Finnish Sole Traders.
 * 
 * Philosophy:
 * 1. Privacy-First & 0MB Storage: Never upload or store base64 binary images in localStorage.
 * 2. One Unified Archive Folder: Stores a single FileSystemDirectoryHandle in IndexedDB
 *    shared across Invoices, Expenses, and Backup tabs.
 * 3. Transparent Permission State: Checks queryPermission() silently (no surprise prompts)
 *    and exposes true session state (connected / needs_permission / disconnected / unsupported).
 * 4. Safe Universal Opener: Safely validates cloud links and provides quick-copy fallbacks
 *    on browsers without File System Access API support.
 */

import { storageService } from './storageService';
import { sanitizeFileNameSegment } from './formatUtils';

const DB_NAME = 'toiminimi_fs_db';
const DB_VERSION = 1;
const STORE_NAME = 'handles';
const DIR_HANDLE_KEY = 'receipts_dir_handle';
const DIR_NAME_KEY = 'receipts_dir_name';
const AUTO_BACKUP_PREF_KEY = 'toiminimi_auto_backup_enabled';

export const ARCHIVE_UPDATED_EVENT = 'toiminimi-archive-updated';

export const ARCHIVE_YEAR_SUBFOLDERS = [
  '01_Invoices',
  '02_Expenses_Receipts',
  '03_Bank_Settlements',
  '04_Tax_OmaVero',
  '05_Backups',
] as const;

export type ArchiveLayout =
  | 'archive_root'
  | 'year_dir'
  | 'backups_dir'
  | 'invoices_dir'
  | 'receipts_dir'
  | 'flat';

export type ArchivePermissionState =
  | 'unsupported'
  | 'disconnected'
  | 'needs_permission'
  | 'connected';

export interface ArchiveFolderStatus {
  supported: boolean;
  state: ArchivePermissionState;
  dirName: string | null;
  layout: ArchiveLayout | null;
  autoBackupEnabled: boolean;
}

export interface ArchiveLayoutInfo {
  label: string;
  shortLabel: string;
  description: string;
  invoicesPath: string;
  receiptsPath: string;
  backupsPath: string;
  canCreateYearFolders: boolean;
}

export interface ReceiptOpenResult {
  success: boolean;
  type: 'url' | 'file' | 'path';
  message?: string;
  error?: string;
}

export interface FolderWriteResult {
  success: boolean;
  fileName?: string;
  relativePath?: string;
  error?: string;
}

export interface FolderReadResult {
  success: boolean;
  content?: string;
  fileName?: string;
  relativePath?: string;
  error?: string;
}

export interface CreateYearStructureResult {
  success: boolean;
  created: string[];
  layout?: ArchiveLayout;
  error?: string;
}

const DATED_BACKUP_REGEX = /^toiminimi-backup_(\d{4}-\d{2}-\d{2})\.json$/;
const LATEST_BACKUP_FILE = 'toiminimi_latest_backup.json';

const notifyArchiveUpdated = (): void => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(ARCHIVE_UPDATED_EVENT));
  }
};

// Helper: Open IndexedDB for storing DirectoryHandle
const openFSDB = (): Promise<IDBDatabase> => {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      return reject(new Error('IndexedDB not supported in this environment'));
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
};

// Helper: IDB Get
const idbGet = async <T>(key: string): Promise<T | undefined> => {
  try {
    const db = await openFSDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result as T);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return undefined;
  }
};

// Helper: IDB Set
const idbSet = async (key: string, value: any): Promise<void> => {
  const db = await openFSDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.put(value, key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
};

// Helper: IDB Delete
const idbDelete = async (key: string): Promise<void> => {
  const db = await openFSDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.delete(key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
};

/**
 * Pure helper: extract a 4-digit tax year (2000-2099) from standardized filenames
 * such as "INV-2027-001_Client_2027-01-15.pdf" or "2026-12-31_Vendor_50-00EUR.pdf".
 */
export const inferYearFromFileName = (fileName: string, fallbackYear: number): number => {
  const match = fileName.match(/(?:^|[^0-9])(20[0-9]{2})(?:[-_]|$)/);
  if (match) {
    const parsed = parseInt(match[1], 10);
    if (parsed >= 2000 && parsed <= 2099) return parsed;
  }
  return fallbackYear;
};

/**
 * Pure helper: choose the newest backup filename from a directory listing.
 * Priority: newest dated `toiminimi-backup_YYYY-MM-DD.json` -> `toiminimi_latest_backup.json`.
 */
export const pickLatestBackupFileName = (fileNames: string[]): string | null => {
  const dated = fileNames
    .filter((name) => DATED_BACKUP_REGEX.test(name))
    .sort((a, b) => b.localeCompare(a));
  if (dated.length > 0) return dated[0];
  if (fileNames.includes(LATEST_BACKUP_FILE)) return LATEST_BACKUP_FILE;
  return null;
};

/**
 * Pure helper: format canonical backup filename `toiminimi-backup_YYYY-MM-DD.json`.
 */
export const buildDatedBackupFileName = (dateIso?: string): string => {
  const datePart = (dateIso || new Date().toISOString()).split('T')[0];
  const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(datePart)
    ? datePart
    : new Date().toISOString().split('T')[0];
  return `toiminimi-backup_${safeDate}.json`;
};

/**
 * Pure helper: format canonical expense receipt filename:
 * `YYYY-MM-DD_Vendor_XX-XXEUR_Category.<ext>`
 */
export const buildExpenseReceiptFileName = (params: {
  date?: string;
  description?: string;
  amount?: number;
  category?: string;
  originalFileName?: string;
}): string => {
  const datePart = (params.date || new Date().toISOString()).split('T')[0];
  const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(datePart)
    ? datePart
    : new Date().toISOString().split('T')[0];

  const rawVendor = (params.description || '').trim() || 'Receipt';
  const safeVendor = sanitizeFileNameSegment(rawVendor, 32);

  const numericAmount = typeof params.amount === 'number' && !isNaN(params.amount) && params.amount > 0
    ? params.amount
    : 0;
  const amountSegment = `${numericAmount.toFixed(2).replace('.', '-')}EUR`;

  const rawCat = (params.category || '').split('(')[0].trim();
  const safeCat = rawCat ? sanitizeFileNameSegment(rawCat, 20) : '';

  const extMatch = (params.originalFileName || '').trim().match(/\.([A-Za-z0-9]{2,5})$/);
  const ext = extMatch ? extMatch[1].toLowerCase() : 'pdf';

  return safeCat
    ? `${safeDate}_${safeVendor}_${amountSegment}_${safeCat}.${ext}`
    : `${safeDate}_${safeVendor}_${amountSegment}.${ext}`;
};

/**
 * Pure helper: human-readable routing paths and cues for any detected folder layout.
 */
export const describeArchiveLayout = (
  layout: ArchiveLayout | null,
  year: number
): ArchiveLayoutInfo => {
  switch (layout) {
    case 'archive_root':
      return {
        label: 'Structured Archive Root',
        shortLabel: 'Archive Root',
        description: `Automatically routes files into ${year}/ subfolders.`,
        invoicesPath: `${year}/01_Invoices/`,
        receiptsPath: `${year}/02_Expenses_Receipts/`,
        backupsPath: `${year}/05_Backups/`,
        canCreateYearFolders: true,
      };
    case 'year_dir':
      return {
        label: 'Single-Year Folder',
        shortLabel: 'Year Folder',
        description: 'Routes files into bucket subfolders inside this year folder.',
        invoicesPath: '01_Invoices/',
        receiptsPath: '02_Expenses_Receipts/',
        backupsPath: '05_Backups/',
        canCreateYearFolders: true,
      };
    case 'backups_dir':
      return {
        label: 'Backups Subfolder Only',
        shortLabel: '05_Backups',
        description: 'Linked directly to 05_Backups/. Pick the parent archive folder to organize invoices and receipts too.',
        invoicesPath: '(root)',
        receiptsPath: '(root)',
        backupsPath: '(root)',
        canCreateYearFolders: false,
      };
    case 'invoices_dir':
      return {
        label: 'Invoices Subfolder Only',
        shortLabel: '01_Invoices',
        description: 'Linked directly to 01_Invoices/. Pick the parent archive folder to organize receipts and backups too.',
        invoicesPath: '(root)',
        receiptsPath: '(root)',
        backupsPath: '(root)',
        canCreateYearFolders: false,
      };
    case 'receipts_dir':
      return {
        label: 'Receipts Subfolder Only',
        shortLabel: '02_Expenses_Receipts',
        description: 'Linked directly to 02_Expenses_Receipts/. Pick the parent archive folder to organize invoices and backups too.',
        invoicesPath: '(root)',
        receiptsPath: '(root)',
        backupsPath: '(root)',
        canCreateYearFolders: false,
      };
    case 'flat':
      return {
        label: 'Flat Folder',
        shortLabel: 'Flat',
        description: 'Saves all files directly in this folder, or click Create Year Folders to organize by tax year.',
        invoicesPath: '(root)',
        receiptsPath: '(root)',
        backupsPath: '(root)',
        canCreateYearFolders: true,
      };
    default:
      return {
        label: 'Not Detected',
        shortLabel: 'Unverified',
        description: 'Reconnect folder to inspect layout and see exact destination paths.',
        invoicesPath: `${year}/01_Invoices/`,
        receiptsPath: `${year}/02_Expenses_Receipts/`,
        backupsPath: `${year}/05_Backups/`,
        canCreateYearFolders: false,
      };
  }
};

const hasSubdirectory = async (dirHandle: any, name: string): Promise<boolean> => {
  try {
    await dirHandle.getDirectoryHandle(name, { create: false });
    return true;
  } catch {
    return false;
  }
};

const detectLinkedLayout = async (dirHandle: any, year: number): Promise<ArchiveLayout> => {
  const name = String(dirHandle?.name || '');
  if (name === '05_Backups') return 'backups_dir';
  if (name === '01_Invoices') return 'invoices_dir';
  if (name === '02_Expenses_Receipts') return 'receipts_dir';
  if (/^20\d{2}$/.test(name)) return 'year_dir';

  if (await hasSubdirectory(dirHandle, '00_Admin')) return 'archive_root';
  if (await hasSubdirectory(dirHandle, String(year))) return 'archive_root';
  if (await hasSubdirectory(dirHandle, '05_Backups')) return 'year_dir';

  // Fallback check: any 4-digit year subfolder indicates a structured archive root
  if (typeof dirHandle?.entries === 'function') {
    try {
      for await (const [entryName, entryHandle] of dirHandle.entries()) {
        if (entryHandle?.kind === 'directory' && /^20\d{2}$/.test(entryName)) {
          return 'archive_root';
        }
      }
    } catch {
      // Ignore iteration errors and fall back to flat layout
    }
  }

  return 'flat';
};

const resolveSubdirSegments = (
  layout: ArchiveLayout,
  year: number,
  bucket: '01_Invoices' | '02_Expenses_Receipts' | '05_Backups'
): string[] => {
  if (layout === 'archive_root') return [String(year), bucket];
  if (layout === 'year_dir') return [bucket];
  if (layout === 'backups_dir' && bucket === '05_Backups') return [];
  if (layout === 'invoices_dir' && bucket === '01_Invoices') return [];
  if (layout === 'receipts_dir' && bucket === '02_Expenses_Receipts') return [];
  return [];
};

const listJsonFilesInDir = async (dirHandle: any): Promise<string[]> => {
  const names: string[] = [];
  if (typeof dirHandle?.entries === 'function') {
    try {
      for await (const [entryName, entryHandle] of dirHandle.entries()) {
        if (entryHandle?.kind === 'file' && entryName.endsWith('.json')) {
          names.push(entryName);
        }
      }
      return names;
    } catch {
      // Fall back to direct check below
    }
  }
  try {
    await dirHandle.getFileHandle(LATEST_BACKUP_FILE, { create: false });
    names.push(LATEST_BACKUP_FILE);
  } catch {
    // Ignore missing file
  }
  return names;
};

const traverseSubdirectory = async (
  rootHandle: any,
  segments: string[],
  create: boolean
): Promise<any | null> => {
  let current = rootHandle;
  for (const segment of segments) {
    if (!segment) continue;
    try {
      current = await current.getDirectoryHandle(segment, { create });
    } catch {
      return null;
    }
  }
  return current;
};

const writeFileContent = async (dirHandle: any, fileName: string, content: string | Blob): Promise<void> => {
  const fileHandle = await dirHandle.getFileHandle(fileName, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(content);
  await writable.close();
};

export const receiptFileService = {
  /**
   * Check if the File System Access API is supported (Chromium: Chrome, Edge, Opera)
   */
  isFileSystemAccessSupported: (): boolean => {
    return typeof window !== 'undefined' && 'showDirectoryPicker' in window;
  },

  /**
   * Read user preference for silent session auto-backup (`toiminimi_latest_backup.json`).
   * Defaults to true when not yet explicitly disabled.
   */
  getAutoBackupEnabled: (): boolean => {
    if (typeof localStorage === 'undefined') return true;
    const raw = localStorage.getItem(AUTO_BACKUP_PREF_KEY);
    if (raw === null) return true;
    return raw === 'true';
  },

  /**
   * Save user preference for silent session auto-backup and notify UI listeners.
   */
  setAutoBackupEnabled: (enabled: boolean): void => {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(AUTO_BACKUP_PREF_KEY, enabled ? 'true' : 'false');
    }
    notifyArchiveUpdated();
  },

  /**
   * Connect a local Archive Folder on the user's device.
   * Stores the FileSystemDirectoryHandle inside IndexedDB (0 bytes in localStorage).
   */
  linkReceiptDirectory: async (): Promise<{ success: boolean; dirName?: string; error?: string }> => {
    if (!receiptFileService.isFileSystemAccessSupported()) {
      return {
        success: false,
        error: 'NOT_SUPPORTED',
        dirName: undefined,
      };
    }

    try {
      const pickerFn = (window as any).showDirectoryPicker;
      const dirHandle = await pickerFn({
        mode: 'readwrite',
        startIn: 'documents',
      });

      if (!dirHandle) return { success: false };

      await idbSet(DIR_HANDLE_KEY, dirHandle);
      await idbSet(DIR_NAME_KEY, dirHandle.name);

      storageService.updateSyncMetadata({
        receiptDirectoryName: dirHandle.name,
      });
      notifyArchiveUpdated();

      return { success: true, dirName: dirHandle.name };
    } catch (err: any) {
      if (err.name === 'AbortError') {
        return { success: false, error: 'USER_CANCELLED' };
      }
      console.warn('Failed to link directory handle:', err);
      return { success: false, error: err.message || 'PERMISSION_DENIED' };
    }
  },

  /**
   * 1-click reconnect for a previously linked folder after browser restart.
   * MUST be called from a user gesture (button click). Falls back to picker if no handle exists.
   */
  reconnectArchiveFolder: async (): Promise<{ success: boolean; dirName?: string; error?: string }> => {
    if (!receiptFileService.isFileSystemAccessSupported()) {
      return { success: false, error: 'NOT_SUPPORTED' };
    }

    const handle = await idbGet<any>(DIR_HANDLE_KEY);
    if (!handle) {
      return receiptFileService.linkReceiptDirectory();
    }

    try {
      if (typeof handle.requestPermission === 'function') {
        const perm = await handle.requestPermission({ mode: 'readwrite' });
        if (perm !== 'granted') {
          notifyArchiveUpdated();
          return { success: false, error: 'PERMISSION_DENIED' };
        }
      }
      await idbSet(DIR_NAME_KEY, handle.name);
      storageService.updateSyncMetadata({ receiptDirectoryName: handle.name });
      notifyArchiveUpdated();
      return { success: true, dirName: handle.name };
    } catch (err: any) {
      console.warn('Failed to reconnect directory handle:', err);
      // Fallback: let user re-pick folder if handle became invalid
      return receiptFileService.linkReceiptDirectory();
    }
  },

  /**
   * Silently inspect current Archive Folder permission state & detected layout.
   * NEVER calls requestPermission(), so safe to run on mount, focus, and timers.
   */
  getArchiveStatus: async (year?: number): Promise<ArchiveFolderStatus> => {
    const supported = receiptFileService.isFileSystemAccessSupported();
    const autoBackupEnabled = receiptFileService.getAutoBackupEnabled();

    if (!supported) {
      return {
        supported: false,
        state: 'unsupported',
        dirName: null,
        layout: null,
        autoBackupEnabled,
      };
    }

    try {
      const handle = await idbGet<any>(DIR_HANDLE_KEY);
      if (!handle) {
        return {
          supported: true,
          state: 'disconnected',
          dirName: null,
          layout: null,
          autoBackupEnabled,
        };
      }

      const dirName = (await idbGet<string>(DIR_NAME_KEY)) || handle.name || null;
      let granted = true;
      if (typeof handle.queryPermission === 'function') {
        const perm = await handle.queryPermission({ mode: 'readwrite' });
        granted = perm === 'granted';
      }

      if (!granted) {
        return {
          supported: true,
          state: 'needs_permission',
          dirName,
          layout: null,
          autoBackupEnabled,
        };
      }

      const targetYear = year || storageService.getTaxSettings().financialYear || new Date().getFullYear();
      const layout = await detectLinkedLayout(handle, targetYear);
      return {
        supported: true,
        state: 'connected',
        dirName,
        layout,
        autoBackupEnabled,
      };
    } catch {
      return {
        supported: true,
        state: 'disconnected',
        dirName: null,
        layout: null,
        autoBackupEnabled,
      };
    }
  },

  /**
   * Silent handle getter: returns handle ONLY if permission is already granted this session.
   * Never triggers a browser permission dialog.
   */
  queryReceiptDirectoryHandle: async (mode: 'read' | 'readwrite' = 'readwrite'): Promise<any | null> => {
    try {
      const handle = await idbGet<any>(DIR_HANDLE_KEY);
      if (!handle) return null;
      if (typeof handle.queryPermission === 'function') {
        const perm = await handle.queryPermission({ mode });
        if (perm !== 'granted') return null;
      }
      return handle;
    } catch {
      return null;
    }
  },

  /**
   * Retrieve the linked FileSystemDirectoryHandle with permission check / prompt.
   * Use only in direct response to a user action.
   */
  getReceiptDirectoryHandle: async (mode: 'read' | 'readwrite' = 'read'): Promise<any | null> => {
    try {
      const handle = await idbGet<any>(DIR_HANDLE_KEY);
      if (!handle) return null;

      if (typeof handle.queryPermission === 'function') {
        let perm = await handle.queryPermission({ mode });
        if (perm === 'prompt') {
          perm = await handle.requestPermission({ mode });
          notifyArchiveUpdated();
        }
        if (perm !== 'granted') return null;
      }
      return handle;
    } catch {
      return null;
    }
  },

  /**
   * Get the saved name of the linked directory (from memory/IndexedDB/localStorage)
   */
  getReceiptDirectoryName: async (): Promise<string | null> => {
    try {
      const name = await idbGet<string>(DIR_NAME_KEY);
      if (name) return name;
      const syncMeta = storageService.getSyncMetadata();
      return syncMeta.receiptDirectoryName || null;
    } catch {
      return null;
    }
  },

  /**
   * Disconnect the linked local Archive Folder (files on disk stay untouched).
   */
  unlinkReceiptDirectory: async (): Promise<void> => {
    try {
      await idbDelete(DIR_HANDLE_KEY);
      await idbDelete(DIR_NAME_KEY);
      storageService.updateSyncMetadata({ receiptDirectoryName: undefined });
      notifyArchiveUpdated();
    } catch (e) {
      console.warn('Error unlinking directory:', e);
    }
  },

  /**
   * Create the standard Finnish bookkeeping folder structure inside the linked Archive Folder.
   * - Archive root / flat folder: `00_Admin/` + `<year>/01_Invoices..05_Backups/`
   * - Single year folder: `01_Invoices..05_Backups/` directly inside it
   */
  createYearArchiveStructure: async (year: number): Promise<CreateYearStructureResult> => {
    try {
      const rootHandle = await receiptFileService.getReceiptDirectoryHandle('readwrite');
      if (!rootHandle) {
        return { success: false, created: [], error: 'NO_DIRECTORY_OR_PERMISSION' };
      }

      const layout = await detectLinkedLayout(rootHandle, year);
      if (layout === 'backups_dir' || layout === 'invoices_dir' || layout === 'receipts_dir') {
        return {
          success: false,
          created: [],
          layout,
          error: 'Linked folder is a single bucket subfolder. Select the parent archive folder first.',
        };
      }

      const created: string[] = [];
      if (layout === 'year_dir') {
        for (const sub of ARCHIVE_YEAR_SUBFOLDERS) {
          await rootHandle.getDirectoryHandle(sub, { create: true });
          created.push(`${sub}/`);
        }
      } else {
        await rootHandle.getDirectoryHandle('00_Admin', { create: true });
        created.push('00_Admin/');
        const yearHandle = await rootHandle.getDirectoryHandle(String(year), { create: true });
        for (const sub of ARCHIVE_YEAR_SUBFOLDERS) {
          await yearHandle.getDirectoryHandle(sub, { create: true });
          created.push(`${year}/${sub}/`);
        }
      }

      const nextLayout = await detectLinkedLayout(rootHandle, year);
      notifyArchiveUpdated();
      return { success: true, created, layout: nextLayout };
    } catch (err: any) {
      console.warn('Failed to create archive folders:', err);
      return { success: false, created: [], error: err.message || 'CREATE_FAILED' };
    }
  },

  /**
   * Resolve a nested subdirectory handle inside the linked root folder.
   */
  getSubdirectoryHandle: async (
    segments: string[],
    create: boolean = false,
    mode: 'read' | 'readwrite' = create ? 'readwrite' : 'read'
  ): Promise<any | null> => {
    const rootHandle = await receiptFileService.getReceiptDirectoryHandle(mode);
    if (!rootHandle) return null;
    return traverseSubdirectory(rootHandle, segments, create);
  },

  /**
   * Write backup JSON directly to the linked local directory root (legacy helper)
   */
  writeBackupToDirectory: async (fileName: string, content: string): Promise<{ success: boolean; error?: string }> => {
    try {
      const dirHandle = await receiptFileService.getReceiptDirectoryHandle('readwrite');
      if (!dirHandle) {
        return { success: false, error: 'NO_DIRECTORY_OR_PERMISSION' };
      }
      await writeFileContent(dirHandle, fileName, content);
      return { success: true };
    } catch (err: any) {
      console.warn('Failed to write backup to directory:', err);
      return { success: false, error: err.message || 'WRITE_FAILED' };
    }
  },

  /**
   * Smart archive backup writer:
   * - Structured archive root (contains 00_Admin or YYYY/): writes to <year>/05_Backups/
   * - Year folder (YYYY): writes to 05_Backups/
   * - 05_Backups or flat folder: writes directly into linked folder
   * Saves both dated `toiminimi-backup_YYYY-MM-DD.json` and `toiminimi_latest_backup.json`.
   */
  writeBackupToFolder: async (
    year: number,
    content: string,
    dateIso?: string
  ): Promise<FolderWriteResult> => {
    try {
      const rootHandle = await receiptFileService.getReceiptDirectoryHandle('readwrite');
      if (!rootHandle) {
        return { success: false, error: 'NO_DIRECTORY_OR_PERMISSION' };
      }
      const layout = await detectLinkedLayout(rootHandle, year);
      const segments = resolveSubdirSegments(layout, year, '05_Backups');
      const targetDir = await traverseSubdirectory(rootHandle, segments, true);
      if (!targetDir) {
        return { success: false, error: 'SUBDIR_CREATE_FAILED' };
      }

      const datedFileName = buildDatedBackupFileName(dateIso);
      await writeFileContent(targetDir, datedFileName, content);
      await writeFileContent(targetDir, LATEST_BACKUP_FILE, content);

      const relativePath = segments.length > 0 ? `${segments.join('/')}/${datedFileName}` : datedFileName;
      return { success: true, fileName: datedFileName, relativePath };
    } catch (err: any) {
      console.warn('Failed to write backup to folder:', err);
      return { success: false, error: err.message || 'WRITE_FAILED' };
    }
  },

  /**
   * Silent session auto-backup writer:
   * Overwrites ONLY `toiminimi_latest_backup.json` when `readwrite` permission is
   * already granted this session. Never calls requestPermission().
   */
  writeLatestAutoBackup: async (year: number, content: string): Promise<FolderWriteResult> => {
    try {
      const rootHandle = await receiptFileService.queryReceiptDirectoryHandle('readwrite');
      if (!rootHandle) {
        return { success: false, error: 'PERMISSION_NOT_GRANTED' };
      }
      const layout = await detectLinkedLayout(rootHandle, year);
      const segments = resolveSubdirSegments(layout, year, '05_Backups');
      const targetDir = await traverseSubdirectory(rootHandle, segments, true);
      if (!targetDir) {
        return { success: false, error: 'SUBDIR_CREATE_FAILED' };
      }

      await writeFileContent(targetDir, LATEST_BACKUP_FILE, content);
      const relativePath = segments.length > 0 ? `${segments.join('/')}/${LATEST_BACKUP_FILE}` : LATEST_BACKUP_FILE;
      return { success: true, fileName: LATEST_BACKUP_FILE, relativePath };
    } catch (err: any) {
      return { success: false, error: err.message || 'WRITE_FAILED' };
    }
  },

  /**
   * Smart archive backup reader:
   * Checks `<year>/05_Backups/` -> `05_Backups/` -> linked root.
   * Prefers newest dated `toiminimi-backup_YYYY-MM-DD.json`, then `toiminimi_latest_backup.json`.
   */
  readLatestBackupFromFolder: async (year: number): Promise<FolderReadResult> => {
    try {
      const rootHandle = await receiptFileService.getReceiptDirectoryHandle('read');
      if (!rootHandle) {
        return { success: false, error: 'NO_DIRECTORY_OR_PERMISSION' };
      }

      const candidatePaths: string[][] = [
        [String(year), '05_Backups'],
        ['05_Backups'],
        [],
      ];

      const seen = new Set<string>();
      for (const segments of candidatePaths) {
        const key = segments.join('/');
        if (seen.has(key)) continue;
        seen.add(key);

        const dir = segments.length === 0
          ? rootHandle
          : await traverseSubdirectory(rootHandle, segments, false);
        if (!dir) continue;

        const jsonFiles = await listJsonFilesInDir(dir);
        const picked = pickLatestBackupFileName(jsonFiles);
        if (!picked) continue;

        const fileHandle = await dir.getFileHandle(picked, { create: false });
        const file = await fileHandle.getFile();
        const content = await file.text();
        const relativePath = segments.length > 0 ? `${segments.join('/')}/${picked}` : picked;
        return { success: true, content, fileName: picked, relativePath };
      }

      return { success: false, error: 'BACKUP_NOT_FOUND' };
    } catch (err: any) {
      console.warn('Failed to read latest backup from folder:', err);
      return { success: false, error: err.message || 'READ_FAILED' };
    }
  },

  /**
   * Write an invoice PDF into `<year>/01_Invoices/`
   * (or directly into the linked folder if using a flat/invoices folder).
   */
  writePdfToInvoicesFolder: async (
    year: number,
    fileName: string,
    blob: Blob
  ): Promise<FolderWriteResult> => {
    try {
      const rootHandle = await receiptFileService.getReceiptDirectoryHandle('readwrite');
      if (!rootHandle) {
        return { success: false, error: 'NO_DIRECTORY_OR_PERMISSION' };
      }
      const layout = await detectLinkedLayout(rootHandle, year);
      const segments = resolveSubdirSegments(layout, year, '01_Invoices');
      const targetDir = await traverseSubdirectory(rootHandle, segments, true);
      if (!targetDir) {
        return { success: false, error: 'SUBDIR_CREATE_FAILED' };
      }

      const safeName = receiptFileService.extractFileName(fileName);
      await writeFileContent(targetDir, safeName, blob);
      const relativePath = segments.length > 0 ? `${segments.join('/')}/${safeName}` : safeName;
      return { success: true, fileName: safeName, relativePath };
    } catch (err: any) {
      console.warn('Failed to write PDF to invoices folder:', err);
      return { success: false, error: err.message || 'WRITE_FAILED' };
    }
  },

  /**
   * Copy an expense receipt file into `<year>/02_Expenses_Receipts/`
   * (or directly into the linked folder if using a flat/receipts folder).
   */
  writeExpenseReceiptToFolder: async (
    year: number,
    fileName: string,
    blob: Blob
  ): Promise<FolderWriteResult> => {
    try {
      const rootHandle = await receiptFileService.getReceiptDirectoryHandle('readwrite');
      if (!rootHandle) {
        return { success: false, error: 'NO_DIRECTORY_OR_PERMISSION' };
      }
      const layout = await detectLinkedLayout(rootHandle, year);
      const segments = resolveSubdirSegments(layout, year, '02_Expenses_Receipts');
      const targetDir = await traverseSubdirectory(rootHandle, segments, true);
      if (!targetDir) {
        return { success: false, error: 'SUBDIR_CREATE_FAILED' };
      }

      const safeName = receiptFileService.extractFileName(fileName);
      await writeFileContent(targetDir, safeName, blob);
      const relativePath = segments.length > 0 ? `${segments.join('/')}/${safeName}` : safeName;
      return { success: true, fileName: safeName, relativePath };
    } catch (err: any) {
      console.warn('Failed to write receipt to archive folder:', err);
      return { success: false, error: err.message || 'WRITE_FAILED' };
    }
  },

  /**
   * Read backup JSON directly from the linked local directory
   */
  readBackupFromDirectory: async (fileName: string): Promise<{ success: boolean; content?: string; error?: string }> => {
    try {
      const dirHandle = await receiptFileService.getReceiptDirectoryHandle('read');
      if (!dirHandle) {
        return { success: false, error: 'NO_DIRECTORY_OR_PERMISSION' };
      }
      const fileHandle = await dirHandle.getFileHandle(fileName);
      const file = await fileHandle.getFile();
      const content = await file.text();
      return { success: true, content };
    } catch (err: any) {
      console.warn('Failed to read backup from directory:', err);
      return { success: false, error: err.message || 'READ_FAILED' };
    }
  },

  /**
   * Extract bare filename from any path (Windows or Unix)
   */
  extractFileName: (pathOrName: string): string => {
    if (!pathOrName) return '';
    const cleaned = pathOrName.trim().replace(/[\\/]+$/, '');
    const segments = cleaned.split(/[\\/]/);
    return segments[segments.length - 1] || cleaned;
  },

  /**
   * Sanitize receipt references before saving:
   * Strips Base64 payloads (to prevent 5MB localStorage overflow) and unsafe URI schemes.
   */
  sanitizeReceiptReference: (input?: string): string => {
    if (!input) return '';
    const trimmed = input.trim();

    if (trimmed.startsWith('data:image/') || trimmed.startsWith('data:application/')) {
      return 'receipt_voucher.pdf';
    }

    if (/^(javascript:|vbscript:|data:text\/html)/i.test(trimmed)) {
      return '';
    }

    return trimmed;
  },

  /**
   * Open a receipt or invoice file directly from the linked local directory.
   * Searches `<year>/02_Expenses_Receipts/`, `<year>/01_Invoices/`, `00_Admin/`,
   * single-year subfolders, and linked root for flat-folder compatibility.
   */
  openLocalFile: async (fileNameOrPath: string, year?: number): Promise<ReceiptOpenResult> => {
    const fileName = receiptFileService.extractFileName(fileNameOrPath);
    if (!fileName) {
      return { success: false, type: 'file', error: 'EMPTY_NAME', message: 'No file specified' };
    }

    const dirHandle = await receiptFileService.getReceiptDirectoryHandle('read');
    if (!dirHandle) {
      return {
        success: false,
        type: 'file',
        error: 'NO_DIRECTORY',
        message: 'No Archive Folder connected. Connect or reconnect your folder first.',
      };
    }

    const fallbackYear = storageService.getTaxSettings().financialYear || new Date().getFullYear();
    const targetYear = year || inferYearFromFileName(fileName, fallbackYear);
    const candidateDirs: string[][] = [
      [String(targetYear), '02_Expenses_Receipts'],
      [String(targetYear), '01_Invoices'],
      ['00_Admin'],
      ['02_Expenses_Receipts'],
      ['01_Invoices'],
      [],
    ];

    if (targetYear !== fallbackYear) {
      candidateDirs.splice(
        2,
        0,
        [String(fallbackYear), '02_Expenses_Receipts'],
        [String(fallbackYear), '01_Invoices']
      );
    }

    let foundHandle: any | null = null;
    try {
      for (const segments of candidateDirs) {
        const dir = segments.length === 0
          ? dirHandle
          : await traverseSubdirectory(dirHandle, segments, false);
        if (!dir) continue;
        try {
          foundHandle = await dir.getFileHandle(fileName, { create: false });
          break;
        } catch {
          // Continue searching remaining subfolders
        }
      }

      if (!foundHandle) {
        return {
          success: false,
          type: 'file',
          error: 'FILE_NOT_FOUND',
          message: `File "${fileName}" not found inside Archive Folder "${dirHandle.name}".`,
        };
      }

      const file = await foundHandle.getFile();
      const blobUrl = URL.createObjectURL(file);

      const win = window.open(blobUrl, '_blank');
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);

      if (!win) {
        return {
          success: false,
          type: 'file',
          error: 'POPUP_BLOCKED',
          message: 'Pop-up blocked by browser. Please allow pop-ups for Toiminimi Flow.',
        };
      }

      return { success: true, type: 'file' };
    } catch (err: any) {
      return { success: false, type: 'file', error: err.name, message: err.message };
    }
  },

  /**
   * Safe Universal Opener:
   * - If http(s) URL: Opens in new tab with rel="noopener noreferrer".
   * - If local file: Tries to read from connected Archive Folder.
   * - Fallback: Informs caller to offer "Copy Path".
   */
  openReceiptReference: async (refString?: string): Promise<ReceiptOpenResult> => {
    if (!refString) {
      return { success: false, type: 'path', error: 'EMPTY', message: 'No receipt reference attached.' };
    }

    const trimmed = refString.trim();

    if (/^https?:\/\//i.test(trimmed)) {
      try {
        const url = new URL(trimmed);
        if (url.protocol === 'http:' || url.protocol === 'https:') {
          window.open(url.href, '_blank', 'noopener,noreferrer');
          return { success: true, type: 'url' };
        }
      } catch {
        return { success: false, type: 'url', error: 'INVALID_URL', message: 'Invalid URL format' };
      }
    }

    if (receiptFileService.isFileSystemAccessSupported()) {
      const localResult = await receiptFileService.openLocalFile(trimmed);
      return localResult;
    }

    return {
      success: false,
      type: 'path',
      error: 'NOT_SUPPORTED',
      message: 'Browser does not support direct local file opening. Use "Copy Path" instead.',
    };
  },

  /**
   * 1-Click Copy Receipt Path to clipboard
   */
  copyReceiptPath: async (pathOrUrl: string): Promise<boolean> => {
    if (!pathOrUrl) return false;
    try {
      await navigator.clipboard.writeText(pathOrUrl.trim());
      return true;
    } catch {
      return false;
    }
  },
};
