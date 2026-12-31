import { useState, useEffect, useCallback } from 'react';
import {
  ARCHIVE_UPDATED_EVENT,
  ArchiveFolderStatus,
  ArchiveLayoutInfo,
  CreateYearStructureResult,
  describeArchiveLayout,
  receiptFileService,
} from '../services/receiptFileService';
import { storageService } from '../services/storageService';

export interface UseArchiveFolderReturn {
  status: ArchiveFolderStatus;
  layoutInfo: ArchiveLayoutInfo;
  activeYear: number;
  isBusy: boolean;
  connect: () => Promise<{ success: boolean; dirName?: string; error?: string }>;
  reconnect: () => Promise<{ success: boolean; dirName?: string; error?: string }>;
  disconnect: () => Promise<void>;
  createYearStructure: (year?: number) => Promise<CreateYearStructureResult>;
  setAutoBackupEnabled: (enabled: boolean) => void;
  refresh: () => Promise<void>;
}

const INITIAL_STATUS: ArchiveFolderStatus = {
  supported: true,
  state: 'disconnected',
  dirName: null,
  layout: null,
  autoBackupEnabled: true,
};

export function useArchiveFolder(yearOverride?: number): UseArchiveFolderReturn {
  const activeYear = yearOverride || storageService.getTaxSettings().financialYear || new Date().getFullYear();
  const [status, setStatus] = useState<ArchiveFolderStatus>(INITIAL_STATUS);
  const [isBusy, setIsBusy] = useState(false);

  const refresh = useCallback(async () => {
    const next = await receiptFileService.getArchiveStatus(activeYear);
    setStatus(next);
  }, [activeYear]);

  useEffect(() => {
    refresh();

    const handleRefresh = () => {
      refresh();
    };

    window.addEventListener(ARCHIVE_UPDATED_EVENT, handleRefresh);
    window.addEventListener('toiminimi-storage-updated', handleRefresh);
    window.addEventListener('focus', handleRefresh);
    return () => {
      window.removeEventListener(ARCHIVE_UPDATED_EVENT, handleRefresh);
      window.removeEventListener('toiminimi-storage-updated', handleRefresh);
      window.removeEventListener('focus', handleRefresh);
    };
  }, [refresh]);

  const connect = useCallback(async () => {
    setIsBusy(true);
    try {
      const res = await receiptFileService.linkReceiptDirectory();
      await refresh();
      return res;
    } finally {
      setIsBusy(false);
    }
  }, [refresh]);

  const reconnect = useCallback(async () => {
    setIsBusy(true);
    try {
      const res = await receiptFileService.reconnectArchiveFolder();
      await refresh();
      return res;
    } finally {
      setIsBusy(false);
    }
  }, [refresh]);

  const disconnect = useCallback(async () => {
    setIsBusy(true);
    try {
      await receiptFileService.unlinkReceiptDirectory();
      await refresh();
    } finally {
      setIsBusy(false);
    }
  }, [refresh]);

  const createYearStructure = useCallback(async (year?: number) => {
    setIsBusy(true);
    try {
      const res = await receiptFileService.createYearArchiveStructure(year || activeYear);
      await refresh();
      return res;
    } finally {
      setIsBusy(false);
    }
  }, [activeYear, refresh]);

  const setAutoBackupEnabled = useCallback((enabled: boolean) => {
    receiptFileService.setAutoBackupEnabled(enabled);
  }, []);

  const layoutInfo = describeArchiveLayout(status.layout, activeYear);

  return {
    status,
    layoutInfo,
    activeYear,
    isBusy,
    connect,
    reconnect,
    disconnect,
    createYearStructure,
    setAutoBackupEnabled,
    refresh,
  };
}
