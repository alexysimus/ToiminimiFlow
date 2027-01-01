import React, { useRef, useState, useEffect } from 'react';
import {
  Download, Upload, ShieldAlert, Database, Check, CheckCircle2,
  AlertCircle, Trash2, Bookmark, FolderOpen,
  History, RotateCcw, Pin, ChevronDown, ChevronRight,
  Plus, Edit2, Layers, Settings2
} from 'lucide-react';
import { storageService } from '../services/storageService';
import { receiptFileService, buildDatedBackupFileName } from '../services/receiptFileService';
import { snapshotService, MAX_UNPINNED_SNAPSHOTS, plural } from '../services/snapshotService';
import { parseAndValidateBackupJson, MAX_BACKUP_FILE_BYTES } from '../services/backupValidation';
import { formatFinnishDateTime, formatFinnishCurrency } from '../services/formatUtils';
import { useArchiveFolder } from '../hooks/useArchiveFolder';
import { ArchiveFolderBadge } from './ui/ArchiveFolderBadge';
import { BottomSheet } from './ui/BottomSheet';
import { SyncMetadata, LedgerSnapshot, SnapshotDiffSummary } from '../types';

const VISIBLE_SNAPSHOT_LIMIT = 3;

interface DataBackupProps {
  onOpenSnapshotModal?: () => void;
}

type ConfirmAction =
  | { type: 'restore'; snapshot: LedgerSnapshot }
  | { type: 'delete_snapshot'; snapshot: LedgerSnapshot }
  | { type: 'purge_deleted' }
  | { type: 'clear_browser' };

const DataBackup: React.FC<DataBackupProps> = ({ onOpenSnapshotModal }) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const refreshSeqRef = useRef(0);
  const [statusMessage, setStatusMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null);
  const [syncMeta, setSyncMeta] = useState<SyncMetadata>(() => storageService.getSyncMetadata());
  const { status: archiveStatus, layoutInfo: archiveLayout, activeYear } = useArchiveFolder();
  const linkedFolder = archiveStatus.dirName;

  // Version History State
  const [snapshots, setSnapshots] = useState<LedgerSnapshot[]>([]);
  const [headSnapshot, setHeadSnapshot] = useState<LedgerSnapshot | null>(null);
  const [expandedSnapshotId, setExpandedSnapshotId] = useState<string | null>(null);
  const [workingDiff, setWorkingDiff] = useState<SnapshotDiffSummary | null>(null);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [historyFilter, setHistoryFilter] = useState<'all' | 'pinned'>('all');
  const [showAllSnapshots, setShowAllSnapshots] = useState(false);

  // Import Review Modal State
  const [pendingImportContent, setPendingImportContent] = useState<string | null>(null);
  const [importDiffSummary, setImportDiffSummary] = useState<SnapshotDiffSummary | null>(null);
  const [importBadgeText, setImportBadgeText] = useState<string | null>(null);

  // In-App Confirmation Modal State
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);
  const [alsoClearHistory, setAlsoClearHistory] = useState(false);

  const showStatus = (text: string, type: 'success' | 'error', ms: number = 4500) => {
    setStatusMessage({ text, type });
    if (ms > 0) {
      window.setTimeout(() => {
        setStatusMessage((curr) => (curr?.text === text ? null : curr));
      }, ms);
    }
  };

  useEffect(() => {
    refreshState();

    const handleStorageUpdated = () => {
      refreshState();
    };
    window.addEventListener('toiminimi-storage-updated', handleStorageUpdated);
    return () => window.removeEventListener('toiminimi-storage-updated', handleStorageUpdated);
  }, []);

  const refreshState = async () => {
    const seq = ++refreshSeqRef.current;
    const currentMeta = storageService.getSyncMetadata();
    setSyncMeta(currentMeta);

    setIsLoadingHistory(true);
    try {
      const [list, head, diff] = await Promise.all([
        snapshotService.listSnapshots(),
        snapshotService.getHeadSnapshot(),
        snapshotService.computeWorkingDiff()
      ]);
      if (seq !== refreshSeqRef.current) return;
      setSnapshots(list);
      setHeadSnapshot(head);
      setWorkingDiff(diff);

      // Heal stale dirtyCount if working data already matches the saved snapshot
      if (diff.totalChanges === 0 && currentMeta.dirtyCount > 0) {
        storageService.clearDirtyCount();
      }
    } catch (e) {
      console.warn('Failed to refresh history:', e);
    } finally {
      if (seq === refreshSeqRef.current) {
        setIsLoadingHistory(false);
      }
    }
  };

  const handleSaveBackupToArchive = async () => {
    const data = storageService.exportAllData();
    const res = await receiptFileService.writeBackupToFolder(activeYear, data);
    if (res.success) {
      refreshState();
      showStatus(
        `Unencrypted backup saved to ${res.relativePath || res.fileName}.`,
        'success'
      );
    } else {
      showStatus(
        'Could not write to Archive Folder. Reconnect the folder or use Download Copy (.json).',
        'error'
      );
    }
  };

  const handleExport = () => {
    const data = storageService.exportAllData();
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = buildDatedBackupFileName();
    link.click();
    URL.revokeObjectURL(url);
    refreshState();
    showStatus('Unencrypted backup (.json) downloaded to your device.', 'success', 4000);
  };

  const openImportReviewFromText = (rawText: string, sourceLabel: string) => {
    const validation = parseAndValidateBackupJson(rawText);
    if (!validation.valid) {
      showStatus(validation.reason, 'error', 6000);
      return;
    }

    const currentState = storageService.getRawLedgerState();
    const diff = snapshotService.compareStates(currentState, validation.data);
    setPendingImportContent(rawText);
    setImportDiffSummary(diff);
    setImportBadgeText(
      validation.isMarkedBackup
        ? `Verified Toiminimi Flow backup (${sourceLabel})`
        : `Older backup format recognized (${sourceLabel})`
    );
  };

  const handleSelectImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';

    if (file.size > MAX_BACKUP_FILE_BYTES) {
      showStatus('This file is too large (maximum backup size is 10 MB).', 'error', 6000);
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result;
      if (typeof content !== 'string') {
        showStatus('Could not read the selected file.', 'error', 5000);
        return;
      }
      openImportReviewFromText(content, file.name);
    };
    reader.onerror = () => {
      showStatus('Could not read the selected file.', 'error', 5000);
    };
    reader.readAsText(file);
  };

  const handleExecuteMerge = async (mode: 'smart_merge' | 'replace') => {
    if (!pendingImportContent) return;

    try {
      await snapshotService.createSnapshot({
        note: `Safety copy before ${mode === 'smart_merge' ? 'Smart Merge' : 'replacing data'}`,
        tag: 'auto_safety',
        updateHead: false
      });

      if (mode === 'smart_merge') {
        const res = storageService.smartMergeLedgerData(pendingImportContent);
        await snapshotService.createSnapshot({
          note: `Merged backup (+${res.addedCount} added, ~${res.updatedCount} updated)`,
          tag: 'merged'
        });
        showStatus(
          `Smart Merge complete: ${res.addedCount} added, ${res.updatedCount} updated.`,
          'success'
        );
      } else {
        const ok = storageService.importAllData(pendingImportContent);
        if (!ok) {
          showStatus('Import failed: backup file could not be loaded.', 'error', 6000);
          return;
        }
        await snapshotService.createSnapshot({
          note: 'Replaced data from backup file',
          tag: 'imported'
        });
        showStatus('Backup restored. Your previous data is saved in Version History.', 'success');
      }

      setPendingImportContent(null);
      setImportDiffSummary(null);
      setImportBadgeText(null);
      refreshState();
    } catch (e: any) {
      showStatus('Import failed: ' + (e?.message || 'Unknown error'), 'error', 6000);
    }
  };

  const handleLoadLatestFromFolder = async () => {
    if (!linkedFolder) return;
    const financialYear = storageService.getTaxSettings().financialYear || new Date().getFullYear();
    showStatus(`Checking "${linkedFolder}" for your latest backup...`, 'success', 2000);

    const res = await receiptFileService.readLatestBackupFromFolder(financialYear);
    if (res.success && res.content) {
      openImportReviewFromText(res.content, res.relativePath || res.fileName || 'Archive Folder');
    } else {
      showStatus(
        `No backup found in "${linkedFolder}" (checked ${financialYear}/05_Backups/, 05_Backups/, and root).`,
        'error'
      );
    }
  };

  const handleSaveSnapshotClick = async () => {
    if (onOpenSnapshotModal) {
      onOpenSnapshotModal();
      return;
    }
    try {
      const snap = await snapshotService.createSnapshot({
        tag: 'manual',
        syncToFolder: archiveStatus.state === 'connected'
      });
      showStatus(
        archiveStatus.state === 'connected'
          ? `Saved "${snap.note}" and copied to ${archiveLayout.backupsPath}.`
          : `Saved "${snap.note}" to Version History.`,
        'success',
        3500
      );
      refreshState();
    } catch {
      showStatus('Could not save snapshot. Please try again.', 'error');
    }
  };

  const handleTogglePin = async (id: string) => {
    await snapshotService.togglePinSnapshot(id);
    refreshState();
  };

  const handleDownloadSnapshotJson = (snap: LedgerSnapshot) => {
    const blob = new Blob([snap.payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `toiminimi_snapshot_${snap.shortHash}_${snap.createdAt.split('T')[0]}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleConfirmExecute = async () => {
    if (!confirmAction) return;
    const action = confirmAction;
    setConfirmAction(null);

    if (action.type === 'restore') {
      const res = await snapshotService.restoreSnapshot(action.snapshot.id);
      if (res.success) {
        showStatus(
          res.autoSafetySnapshotId
            ? `Restored "${action.snapshot.note}". Safety copy saved in Version History.`
            : `Restored "${action.snapshot.note}".`,
          'success',
          4000
        );
        refreshState();
      } else {
        showStatus('Restore failed: ' + (res.error || 'Unknown error'), 'error');
      }
    } else if (action.type === 'delete_snapshot') {
      const ok = await snapshotService.deleteSnapshot(action.snapshot.id);
      if (ok) {
        if (expandedSnapshotId === action.snapshot.id) setExpandedSnapshotId(null);
        showStatus('Removed snapshot from Version History.', 'success', 3000);
        refreshState();
      } else {
        showStatus('Could not delete snapshot.', 'error');
      }
    } else if (action.type === 'purge_deleted') {
      const purged = storageService.purgeTombstones();
      refreshState();
      showStatus(
        `Cleaned up ${purged} deleted ${plural(purged, 'record')} from this browser.`,
        'success',
        3500
      );
    } else if (action.type === 'clear_browser') {
      storageService.clearAllLocalData();
      if (alsoClearHistory) {
        await snapshotService.clearAllSnapshots();
      }
      setAlsoClearHistory(false);
      refreshState();
      showStatus(
        alsoClearHistory
          ? 'Cleared active data and Version History from this browser.'
          : 'Cleared active data from this browser. Version History was kept.',
        'success',
        4000
      );
    }
  };

  const hasWorkingChanges = Boolean(workingDiff && workingDiff.totalChanges > 0);
  const workingCount = workingDiff?.totalChanges || 0;
  const pinnedCount = snapshots.filter((s) => s.isPinned).length;
  const activeFilter = historyFilter === 'pinned' && pinnedCount === 0 ? 'all' : historyFilter;
  const filteredSnapshots = activeFilter === 'pinned'
    ? snapshots.filter((s) => s.isPinned)
    : snapshots;
  const visibleSnapshots = showAllSnapshots
    ? filteredSnapshots
    : filteredSnapshots.slice(0, VISIBLE_SNAPSHOT_LIMIT);
  const hiddenCount = Math.max(0, filteredSnapshots.length - visibleSnapshots.length);

  return (
    <div className="max-w-4xl mx-auto space-y-4 md:space-y-6 animate-fadeIn pb-16">
      {/* Header */}
      <div className="pb-3 border-b border-slate-200">
        <span className="text-[11px] font-bold text-[#003580] uppercase tracking-wider block">
          Private &amp; Stored on This Device
        </span>
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
          Backup &amp; Export
        </h1>
        <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
          Your bookkeeping stays on this device. Save snapshots before big changes, or download a backup file to keep a safe copy.
        </p>
      </div>

      {statusMessage && (
        <div
          className={`p-3.5 rounded-2xl border text-xs font-semibold flex items-start space-x-2 animate-in fade-in shadow-2xs ${
            statusMessage.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
          role="status"
        >
          {statusMessage.type === 'success' ? (
            <CheckCircle2 size={16} className="text-emerald-600 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle size={16} className="text-rose-600 shrink-0 mt-0.5" />
          )}
          <span className="leading-snug">{statusMessage.text}</span>
        </div>
      )}

      {/* 1. Current Data & Save Snapshot Card */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-center space-x-3 min-w-0">
            <div className={`w-10 h-10 rounded-xl text-white flex items-center justify-center shrink-0 shadow-2xs ${
              hasWorkingChanges ? 'bg-amber-500' : 'bg-[#003580]'
            }`}>
              <Database size={18} />
            </div>
            <div className="min-w-0">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
                Current Data
              </span>
              <h2 className="text-base font-bold text-slate-900 tracking-tight truncate">
                {hasWorkingChanges
                  ? `${workingCount} unsaved ${plural(workingCount, 'change')}`
                  : 'All changes saved'}
              </h2>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            <button
              type="button"
              onClick={handleSaveSnapshotClick}
              disabled={!hasWorkingChanges}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition flex items-center space-x-1.5 min-h-[44px] sm:min-h-[38px] shadow-2xs ${
                hasWorkingChanges
                  ? 'bg-[#003580] hover:bg-[#002868] text-white active:scale-95'
                  : 'bg-slate-100 text-slate-400 cursor-not-allowed'
              }`}
            >
              <Bookmark size={14} />
              <span>Save Snapshot</span>
            </button>

            {linkedFolder && (
              <button
                type="button"
                onClick={handleLoadLatestFromFolder}
                className="px-3 py-2 bg-[#EDF4FC] hover:bg-blue-100/70 text-[#003580] text-xs font-semibold rounded-xl border border-blue-200/70 transition flex items-center space-x-1.5 min-h-[44px] sm:min-h-[38px]"
                title="Load the newest backup file from your connected folder"
              >
                <FolderOpen size={13} />
                <span>Load Latest Backup</span>
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-xl space-y-0.5">
            <span className="text-slate-500 font-medium block text-[11px]">Last Saved</span>
            <span className="font-mono font-bold text-slate-800 block">
              {headSnapshot ? formatFinnishDateTime(headSnapshot.createdAt) : 'Not saved yet'}
            </span>
          </div>

          <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-xl space-y-0.5">
            <span className="text-slate-500 font-medium block text-[11px]">Last Edited</span>
            <span className="font-mono font-bold text-slate-800 block">
              {formatFinnishDateTime(syncMeta.lastModifiedAt)}
            </span>
          </div>
        </div>
      </div>

      {/* 2. Compact Version History */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="p-5 sm:px-6 sm:py-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100">
          <div className="flex items-center space-x-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-purple-50 text-purple-700 flex items-center justify-center shrink-0">
              <History size={17} />
            </div>
            <div className="min-w-0">
              <span className="text-[11px] font-bold uppercase tracking-wider text-purple-700 block">
                Saved Restore Points
              </span>
              <h2 className="text-base font-bold text-slate-900 tracking-tight truncate">
                Version History ({snapshots.length})
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {pinnedCount > 0 && (
              <div className="inline-flex bg-slate-100 p-0.5 rounded-lg text-[11px] font-semibold">
                <button
                  type="button"
                  onClick={() => {
                    setHistoryFilter('all');
                    setShowAllSnapshots(false);
                  }}
                  className={`px-2.5 py-1 rounded-md transition min-h-[30px] ${
                    activeFilter === 'all'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  All
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setHistoryFilter('pinned');
                    setShowAllSnapshots(false);
                  }}
                  className={`px-2.5 py-1 rounded-md transition min-h-[30px] ${
                    activeFilter === 'pinned'
                      ? 'bg-white text-amber-800 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Pinned ({pinnedCount})
                </button>
              </div>
            )}
            <span className="text-[11px] text-slate-400 font-medium hidden sm:inline">
              Stored privately in this browser
            </span>
          </div>
        </div>

        {isLoadingHistory && snapshots.length === 0 ? (
          <div className="py-10 text-center text-slate-400 space-y-2">
            <div className="w-5 h-5 border-2 border-purple-600 border-t-transparent rounded-full animate-spin mx-auto"></div>
            <p className="text-xs">Loading version history...</p>
          </div>
        ) : snapshots.length === 0 ? (
          <div className="p-8 text-center text-slate-500 space-y-3">
            <History size={24} className="mx-auto text-slate-300" />
            <div className="space-y-1">
              <p className="font-semibold text-slate-800 text-xs">No snapshots saved yet.</p>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                Save your first snapshot so you can always go back if you make a mistake.
              </p>
            </div>
            <button
              type="button"
              onClick={handleSaveSnapshotClick}
              className="px-4 py-2 bg-[#003580] hover:bg-[#002868] text-white text-xs font-semibold rounded-xl transition min-h-[44px] inline-flex items-center gap-1.5 shadow-2xs"
            >
              <Bookmark size={14} />
              <span>Save First Snapshot</span>
            </button>
          </div>
        ) : (
          <>
            <div className="divide-y divide-slate-100">
              {visibleSnapshots.map((snap) => {
                const isExpanded = expandedSnapshotId === snap.id;
                const isCurrentHead = headSnapshot?.id === snap.id;
                return (
                  <div
                    key={snap.id}
                    className={`transition-colors ${
                      isExpanded ? 'bg-purple-50/30' : 'hover:bg-slate-50/70'
                    }`}
                  >
                    {/* Compact Row */}
                    <div className="px-4 sm:px-6 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => setExpandedSnapshotId(isExpanded ? null : snap.id)}
                        className="flex items-start sm:items-center gap-2.5 min-w-0 flex-1 text-left py-1"
                        aria-expanded={isExpanded}
                      >
                        <span className="text-slate-400 shrink-0 mt-0.5 sm:mt-0">
                          {isExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                        </span>
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                            <span className="font-semibold text-slate-900 truncate max-w-full">
                              {snap.note}
                            </span>
                            {isCurrentHead && (
                              <span className="px-1.5 py-0.5 rounded bg-blue-50 text-[#003580] border border-blue-200/70 font-bold text-[11px] shrink-0">
                                Current
                              </span>
                            )}
                            {snap.isPinned && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 font-bold text-[11px] shrink-0">
                                Pinned
                              </span>
                            )}
                            {snap.tag === 'auto_safety' && (
                              <span className="px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 font-medium text-[11px] shrink-0">
                                Safety copy
                              </span>
                            )}
                            {snap.tag === 'merged' && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 font-medium text-[11px] shrink-0">
                                Merged
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-slate-500 font-mono">
                            <span>{formatFinnishDateTime(snap.createdAt)}</span>
                            <span className="text-slate-300">·</span>
                            <span>{formatFinnishCurrency(snap.kpiSummary.netTurnover)}</span>
                            {(snap.diffSummary.addedCount > 0 ||
                              snap.diffSummary.modifiedCount > 0 ||
                              snap.diffSummary.deletedCount > 0) && (
                              <>
                                <span className="text-slate-300">·</span>
                                <span className="inline-flex items-center gap-1 font-bold">
                                  {snap.diffSummary.addedCount > 0 && (
                                    <span className="text-emerald-700">+{snap.diffSummary.addedCount}</span>
                                  )}
                                  {snap.diffSummary.modifiedCount > 0 && (
                                    <span className="text-amber-700">~{snap.diffSummary.modifiedCount}</span>
                                  )}
                                  {snap.diffSummary.deletedCount > 0 && (
                                    <span className="text-rose-700">-{snap.diffSummary.deletedCount}</span>
                                  )}
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      </button>

                      {/* Primary Row Action */}
                      <div className="flex items-center gap-1.5 shrink-0 pl-6 sm:pl-0">
                        <button
                          type="button"
                          onClick={() => handleTogglePin(snap.id)}
                          className={`p-2 rounded-lg border transition min-h-[40px] min-w-[40px] sm:min-h-[32px] sm:min-w-[32px] flex items-center justify-center ${
                            snap.isPinned
                              ? 'bg-amber-100 text-amber-800 border-amber-300'
                              : 'bg-white text-slate-400 hover:text-slate-700 border-slate-200'
                          }`}
                          title={snap.isPinned ? 'Unpin' : 'Pin to keep'}
                          aria-label={snap.isPinned ? 'Unpin snapshot' : 'Pin snapshot to keep'}
                        >
                          <Pin size={13} className={snap.isPinned ? 'fill-amber-600' : ''} />
                        </button>

                        <button
                          type="button"
                          onClick={() => setConfirmAction({ type: 'restore', snapshot: snap })}
                          className="px-3 py-1.5 bg-[#003580] hover:bg-[#002868] text-white rounded-lg font-semibold transition flex items-center gap-1 min-h-[40px] sm:min-h-[32px] shadow-2xs active:scale-95"
                          title="Go back to this saved state"
                        >
                          <RotateCcw size={12} />
                          <span>Restore</span>
                        </button>
                      </div>
                    </div>

                    {/* Expanded Details Drawer */}
                    {isExpanded && (
                      <div className="px-4 sm:px-6 pb-4 pt-2 border-t border-purple-100/80 bg-slate-50/80 space-y-3 animate-fadeIn text-xs">
                        {/* KPI strip */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                          <div className="p-2 bg-white rounded-lg border border-slate-200/70">
                            <span className="text-slate-400 block">Net sales</span>
                            <span className="font-mono font-bold text-slate-800">
                              {formatFinnishCurrency(snap.kpiSummary.netTurnover)}
                            </span>
                          </div>
                          <div className="p-2 bg-white rounded-lg border border-slate-200/70">
                            <span className="text-slate-400 block">Safe to withdraw</span>
                            <span className="font-mono font-bold text-emerald-700">
                              {formatFinnishCurrency(snap.kpiSummary.safeToWithdraw)}
                            </span>
                          </div>
                          <div className="p-2 bg-white rounded-lg border border-slate-200/70">
                            <span className="text-slate-400 block">Invoices</span>
                            <span className="font-mono font-bold text-slate-800">
                              {snap.kpiSummary.invoiceCount}
                            </span>
                          </div>
                          <div className="p-2 bg-white rounded-lg border border-slate-200/70">
                            <span className="text-slate-400 block">Expenses</span>
                            <span className="font-mono font-bold text-slate-800">
                              {snap.kpiSummary.expenseCount}
                            </span>
                          </div>
                        </div>

                        {/* Itemized changes */}
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-bold uppercase tracking-wider text-slate-500 text-[11px]">
                              What changed
                            </span>
                            <span className="font-mono text-[11px] text-slate-400">
                              ID: #{snap.shortHash}
                            </span>
                          </div>

                          {snap.diffSummary.items.length === 0 ? (
                            <p className="text-slate-500 italic text-xs">
                              No individual item changes recorded for this save.
                            </p>
                          ) : (
                            <div className="space-y-1 max-h-48 overflow-y-auto">
                              {snap.diffSummary.items.map((it, idx) => (
                                <div
                                  key={`${it.id}-${idx}`}
                                  className="p-2 bg-white rounded-lg border border-slate-200/70 flex items-center justify-between gap-2 text-xs"
                                >
                                  <div className="flex items-center space-x-2 min-w-0">
                                    {it.changeType === 'added' && <Plus size={12} className="text-emerald-600 shrink-0" />}
                                    {it.changeType === 'modified' && <Edit2 size={12} className="text-amber-600 shrink-0" />}
                                    {it.changeType === 'deleted' && <Trash2 size={12} className="text-rose-600 shrink-0" />}
                                    <span className="font-semibold text-slate-800 truncate">{it.title}</span>
                                    {it.subtitle && (
                                      <span className="text-slate-400 text-[11px] truncate hidden sm:inline">
                                        ({it.subtitle})
                                      </span>
                                    )}
                                  </div>
                                  {it.amountDelta !== undefined && it.amountDelta !== 0 && (
                                    <span className="font-mono font-bold text-slate-700 shrink-0 text-[11px]">
                                      {it.amountDelta > 0 ? '+' : ''}{formatFinnishCurrency(it.amountDelta)}
                                    </span>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* Secondary Actions */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleDownloadSnapshotJson(snap)}
                              className="px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg font-medium flex items-center gap-1.5 min-h-[40px] sm:min-h-[32px]"
                            >
                              <Download size={13} />
                              <span>Download (.json)</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleTogglePin(snap.id)}
                              className="px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg font-medium flex items-center gap-1.5 min-h-[40px] sm:min-h-[32px]"
                            >
                              <Pin size={13} />
                              <span>{snap.isPinned ? 'Unpin' : 'Pin to keep'}</span>
                            </button>
                          </div>

                          <button
                            type="button"
                            disabled={Boolean(snap.isPinned)}
                            onClick={() => setConfirmAction({ type: 'delete_snapshot', snapshot: snap })}
                            className={`px-3 py-1.5 rounded-lg font-medium flex items-center gap-1.5 min-h-[40px] sm:min-h-[32px] ${
                              snap.isPinned
                                ? 'text-slate-300 cursor-not-allowed'
                                : 'text-rose-600 hover:bg-rose-50'
                            }`}
                            title={snap.isPinned ? 'Unpin before deleting' : 'Delete this snapshot'}
                          >
                            <Trash2 size={13} />
                            <span>Delete</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {filteredSnapshots.length > VISIBLE_SNAPSHOT_LIMIT && (
              <div className="px-4 py-2.5 border-t border-slate-100 bg-slate-50/50 text-center">
                <button
                  type="button"
                  onClick={() => setShowAllSnapshots((prev) => !prev)}
                  className="text-xs font-semibold text-[#003580] hover:underline min-h-[44px] sm:min-h-[36px] px-3"
                >
                  {showAllSnapshots
                    ? 'Show fewer'
                    : `Show more (${hiddenCount} older)`}
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* 3. Export & Import JSON Backup */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
        <div className="p-5 sm:p-6 bg-white rounded-2xl border border-slate-200/80 shadow-xs flex flex-col justify-between space-y-4">
          <div className="space-y-2">
            <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#003580] flex items-center justify-center">
              <Download size={20} />
            </div>
            <h3 className="font-bold text-slate-900 text-sm">
              {archiveStatus.state === 'connected' ? 'Save or Download Backup (.json)' : 'Download Backup (.json)'}
            </h3>
            <p className="text-xs text-slate-500 leading-relaxed">
              Unencrypted local file (<code>toiminimi-backup_YYYY-MM-DD.json</code>) containing all invoices, expenses, tax settings, and mileage logs. Keep it in a private folder.
            </p>
          </div>
          <div className="space-y-2">
            {archiveStatus.state === 'connected' && (
              <button
                type="button"
                onClick={handleSaveBackupToArchive}
                className="w-full py-2.5 bg-[#003580] hover:bg-[#002868] active:scale-[0.98] text-white rounded-xl text-xs font-semibold shadow-xs transition min-h-[44px] flex items-center justify-center space-x-1.5"
              >
                <FolderOpen size={15} />
                <span>Save to {archiveLayout.backupsPath}</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleExport}
              className={`w-full py-2.5 active:scale-[0.98] rounded-xl text-xs font-semibold transition min-h-[44px] flex items-center justify-center space-x-1.5 ${
                archiveStatus.state === 'connected'
                  ? 'bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 shadow-2xs'
                  : 'bg-[#003580] hover:bg-[#002868] text-white shadow-xs'
              }`}
            >
              <Download size={15} />
              <span>{archiveStatus.state === 'connected' ? 'Download Copy (.json)' : 'Download Backup (.json)'}</span>
            </button>
          </div>
        </div>

        <div className="p-5 sm:p-6 bg-white rounded-2xl border border-slate-200/80 shadow-xs flex flex-col justify-between space-y-4">
          <div className="space-y-2">
            <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center">
              <Upload size={20} />
            </div>
            <h3 className="font-bold text-slate-900 text-sm">Restore from Backup</h3>
            <p className="text-xs text-slate-500 leading-relaxed">
              Import a saved Toiminimi Flow backup file. Files are checked automatically before anything changes, and Smart Merge combines edits from another device safely.
            </p>
          </div>
          <div>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full py-2.5 bg-white border border-slate-200 hover:bg-slate-50 active:scale-[0.98] rounded-xl text-xs font-semibold text-slate-700 shadow-2xs transition min-h-[44px] flex items-center justify-center space-x-1.5"
            >
              <Upload size={15} />
              <span>Choose Backup File</span>
            </button>
            <input
              type="file"
              ref={fileInputRef}
              className="hidden"
              accept=".json,application/json"
              onChange={handleSelectImportFile}
            />
          </div>
        </div>
      </div>

      {/* 4. Shared Archive Folder Connector */}
      <ArchiveFolderBadge
        variant="full"
        onStatusFeedback={(text, type) => showStatus(text, type, 4500)}
      />

      {/* 5. Statutory 6-Year Retention Reminder */}
      <div className="flex items-start bg-amber-50 p-4 rounded-2xl border border-amber-200/80 space-x-3">
        <ShieldAlert className="text-amber-700 shrink-0 mt-0.5" size={20} />
        <div className="space-y-1 min-w-0">
          <h4 className="font-bold text-amber-800 text-xs uppercase tracking-wider">
            6-Year Record Keeping Rule (Kirjanpitolaki)
          </h4>
          <p className="text-xs text-amber-900/80 leading-relaxed">
            Under Finnish accounting law (Kirjanpitolaki 1336/1997), sole traders must keep accounting records and receipts for at least <strong>6 years</strong> from the end of the financial year.
          </p>
        </div>
      </div>

      {/* 6. Advanced & Cleanup (Collapsed by Default) */}
      <details className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs group">
        <summary className="px-5 py-3.5 cursor-pointer list-none flex items-center justify-between text-xs font-semibold text-slate-600 hover:text-slate-900 min-h-[44px]">
          <span className="flex items-center gap-2">
            <Settings2 size={15} className="text-slate-400" />
            <span>Advanced &amp; Cleanup</span>
          </span>
          <ChevronDown size={15} className="text-slate-400 transition-transform group-open:rotate-180" />
        </summary>
        <div className="px-5 pb-5 pt-3 border-t border-slate-100 space-y-4 text-xs">
          <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-xl flex flex-wrap items-center justify-between gap-2">
            <span className="text-slate-500">Device ID</span>
            <span className="font-mono text-[11px] font-semibold text-slate-700 break-all">
              {syncMeta.deviceId}
            </span>
          </div>

          <p className="text-xs text-slate-500 leading-relaxed">
            Version History keeps up to {MAX_UNPINNED_SNAPSHOTS} unpinned snapshots automatically. Pinned snapshots are never removed.
          </p>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <button
              type="button"
              onClick={() => setConfirmAction({ type: 'purge_deleted' })}
              className="text-left text-slate-600 hover:text-slate-900 font-medium flex items-center gap-1.5 hover:underline min-h-[40px]"
            >
              <Trash2 size={14} className="shrink-0" />
              <span>Clean up deleted item history</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setAlsoClearHistory(false);
                setConfirmAction({ type: 'clear_browser' });
              }}
              className="text-left text-rose-600 hover:text-rose-700 font-semibold flex items-center gap-1.5 hover:underline min-h-[40px]"
            >
              <RotateCcw size={14} className="shrink-0" />
              <span>Clear data from this browser</span>
            </button>
          </div>
        </div>
      </details>

      {/* Smart Merge Selection Modal (portaled to viewport top via BottomSheet) */}
      <BottomSheet
        isOpen={Boolean(pendingImportContent && importDiffSummary)}
        onClose={() => {
          setPendingImportContent(null);
          setImportDiffSummary(null);
          setImportBadgeText(null);
        }}
        position="top"
        maxWidthClass="max-w-lg"
        title="Backup Ready to Import"
        subtitle={importBadgeText || undefined}
        icon={<CheckCircle2 size={20} />}
      >
        {importDiffSummary && (
          <div className="space-y-4 text-sm">
            <p className="text-slate-600 leading-relaxed">
              {importDiffSummary.totalChanges} {plural(importDiffSummary.totalChanges, 'difference')} found between this device and the backup file.
            </p>

            <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-2.5">
              <span className="font-semibold text-slate-700 block text-xs">How would you like to apply this file?</span>

              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => handleExecuteMerge('smart_merge')}
                  className="w-full p-3 bg-white hover:bg-emerald-50/50 border-2 border-emerald-500 rounded-xl text-left transition flex items-start space-x-3 group min-h-[44px]"
                >
                  <div className="w-6 h-6 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0 mt-0.5">
                    <Check size={14} strokeWidth={2.5} />
                  </div>
                  <div className="min-w-0">
                    <span className="font-bold text-slate-900 block group-hover:text-emerald-800 text-sm">
                      Smart Merge (Recommended)
                    </span>
                    <span className="text-slate-500 text-xs block leading-snug mt-0.5">
                      Keeps the newest version of each invoice, expense, and setting from both devices. Nothing is overwritten blindly.
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => handleExecuteMerge('replace')}
                  className="w-full p-3 bg-white hover:bg-rose-50/50 border border-slate-200 hover:border-rose-300 rounded-xl text-left transition flex items-start space-x-3 group min-h-[44px]"
                >
                  <div className="w-6 h-6 rounded-full bg-slate-100 group-hover:bg-rose-100 text-slate-600 group-hover:text-rose-700 flex items-center justify-center shrink-0 mt-0.5">
                    <Layers size={14} />
                  </div>
                  <div className="min-w-0">
                    <span className="font-bold text-slate-900 block group-hover:text-rose-800 text-sm">
                      Replace This Device&apos;s Data
                    </span>
                    <span className="text-slate-500 text-xs block leading-snug mt-0.5">
                      Overwrites current data with the backup file. A safety copy is saved in Version History first.
                    </span>
                  </div>
                </button>
              </div>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => {
                  setPendingImportContent(null);
                  setImportDiffSummary(null);
                  setImportBadgeText(null);
                }}
                className="px-4 py-2 text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition min-h-[44px]"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </BottomSheet>

      {/* In-App Confirmation Modal (portaled to viewport top via BottomSheet) */}
      <BottomSheet
        isOpen={Boolean(confirmAction)}
        onClose={() => setConfirmAction(null)}
        position="top"
        maxWidthClass="max-w-md"
        title={
          confirmAction?.type === 'restore'
            ? 'Restore this snapshot?'
            : confirmAction?.type === 'delete_snapshot'
              ? 'Delete snapshot?'
              : confirmAction?.type === 'purge_deleted'
                ? 'Clean up deleted item history?'
                : confirmAction?.type === 'clear_browser'
                  ? 'Clear data from this browser?'
                  : ''
        }
        icon={
          confirmAction?.type === 'restore'
            ? <RotateCcw size={18} />
            : confirmAction?.type === 'delete_snapshot' || confirmAction?.type === 'purge_deleted'
              ? <Trash2 size={18} />
              : <ShieldAlert size={18} />
        }
      >
        {confirmAction && (
          <div className="space-y-4 text-sm">
            {confirmAction.type === 'restore' && (
              <>
                <p className="text-slate-700 leading-relaxed">
                  Go back to <strong>{confirmAction.snapshot.note}</strong> ({formatFinnishDateTime(confirmAction.snapshot.createdAt)})?
                </p>
                <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-xl p-3 leading-relaxed">
                  If you have unsaved edits, a safety copy will be saved in Version History automatically first.
                </p>
              </>
            )}

            {confirmAction.type === 'delete_snapshot' && (
              <p className="text-slate-700 leading-relaxed">
                Remove <strong>{confirmAction.snapshot.note}</strong> ({formatFinnishDateTime(confirmAction.snapshot.createdAt)}) from Version History? Your current bookkeeping data will not be changed.
              </p>
            )}

            {confirmAction.type === 'purge_deleted' && (
              <>
                <p className="text-slate-700 leading-relaxed">
                  This permanently removes markers for previously deleted items to free browser storage.
                </p>
                <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3 leading-relaxed">
                  If you merge an older backup from another device later, deleted items could reappear. Only run this after your other devices are synced.
                </p>
              </>
            )}

            {confirmAction.type === 'clear_browser' && (
              <>
                <p className="text-slate-700 leading-relaxed">
                  This removes your active invoices, expenses, customers, and settings from this browser. Download a backup file first if you still need them.
                </p>
                <label className="flex items-start gap-2.5 p-3 bg-rose-50 border border-rose-200 rounded-xl cursor-pointer">
                  <input
                    type="checkbox"
                    checked={alsoClearHistory}
                    onChange={(e) => setAlsoClearHistory(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded text-rose-600 focus:ring-rose-600 shrink-0"
                  />
                  <span className="text-xs text-rose-900 leading-snug">
                    <strong>Also delete Version History from this browser</strong>
                    <span className="block text-rose-800/80 mt-0.5">
                      Recommended on shared or public computers so saved snapshots cannot be viewed by the next person.
                    </span>
                  </span>
                </label>
              </>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-semibold rounded-xl transition min-h-[44px]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmExecute}
                className={`px-5 py-2 text-white text-sm font-semibold rounded-xl transition min-h-[44px] ${
                  confirmAction.type === 'restore'
                    ? 'bg-[#003580] hover:bg-[#002868]'
                    : 'bg-rose-600 hover:bg-rose-700'
                }`}
              >
                {confirmAction.type === 'restore'
                  ? 'Restore'
                  : confirmAction.type === 'delete_snapshot'
                    ? 'Delete'
                    : confirmAction.type === 'purge_deleted'
                      ? 'Clean Up'
                      : 'Clear Data'}
              </button>
            </div>
          </div>
        )}
      </BottomSheet>
    </div>
  );
};

export default DataBackup;
