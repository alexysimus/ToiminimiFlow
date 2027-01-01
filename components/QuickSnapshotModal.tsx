import React, { useState, useEffect } from 'react';
import {
  Bookmark, Check, Plus, Edit2, Trash2, History, RotateCcw, AlertCircle
} from 'lucide-react';
import { BottomSheet } from './ui/BottomSheet';
import { snapshotService, MAX_UNPINNED_SNAPSHOTS, plural } from '../services/snapshotService';
import { storageService } from '../services/storageService';
import { formatFinnishCurrency, formatFinnishDateTime } from '../services/formatUtils';
import { useArchiveFolder } from '../hooks/useArchiveFolder';
import { SnapshotDiffSummary, LedgerSnapshot } from '../types';

interface QuickSnapshotModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigateToHistory?: () => void;
}

const PRESET_NOTES = [
  'Monthly Bookkeeping',
  'VAT Return Filed',
  'Invoice Batch',
  'Before Adjustments'
];

export const QuickSnapshotModal: React.FC<QuickSnapshotModalProps> = ({
  isOpen,
  onClose,
  onNavigateToHistory
}) => {
  const [note, setNote] = useState('');
  const [isPinned, setIsPinned] = useState(false);
  const [syncToFolder, setSyncToFolder] = useState(true);
  const { status: archiveStatus, layoutInfo: archiveLayout } = useArchiveFolder();
  const linkedFolder = archiveStatus.state === 'connected' ? archiveStatus.dirName : null;

  const [diff, setDiff] = useState<SnapshotDiffSummary | null>(null);
  const [headSnapshot, setHeadSnapshot] = useState<LedgerSnapshot | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isReverting, setIsReverting] = useState(false);
  const [showRevertConfirm, setShowRevertConfirm] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [resultMessage, setResultMessage] = useState<{ title: string; subtitle: string } | null>(null);

  useEffect(() => {
    if (isOpen) {
      loadState();
    }
  }, [isOpen]);

  const loadState = async () => {
    setIsLoading(true);
    setResultMessage(null);
    setErrorText(null);
    setShowRevertConfirm(false);
    setNote('');
    setIsPinned(false);
    try {
      const [workingDiff, head] = await Promise.all([
        snapshotService.computeWorkingDiff(),
        snapshotService.getHeadSnapshot(),
      ]);
      setDiff(workingDiff);
      setHeadSnapshot(head);
      setSyncToFolder(archiveStatus.state === 'connected');

      // Self-heal stale dirtyCount if working data already matches the last saved snapshot
      const meta = storageService.getSyncMetadata();
      if (workingDiff.totalChanges === 0 && meta.dirtyCount > 0) {
        storageService.clearDirtyCount();
      }
    } catch (err) {
      console.warn('Failed to load snapshot diff:', err);
      setErrorText('Could not check recent changes. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleSave = async () => {
    setIsSaving(true);
    setErrorText(null);
    try {
      const newSnap = await snapshotService.createSnapshot({
        note: note.trim() || undefined,
        tag: 'manual',
        isPinned,
        syncToFolder: Boolean(syncToFolder && linkedFolder)
      });
      setResultMessage({
        title: 'Snapshot Saved',
        subtitle: `${newSnap.note} · Saved to Version History.`
      });
      setTimeout(() => {
        onClose();
      }, 1300);
    } catch (err) {
      console.error('Failed to save snapshot:', err);
      setErrorText('Could not save snapshot. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleRevertToLastSave = async () => {
    setIsReverting(true);
    setErrorText(null);
    try {
      const res = await snapshotService.revertToHeadSnapshot();
      if (!res.success) {
        setErrorText(res.error || 'Could not revert unsaved changes.');
        setShowRevertConfirm(false);
        return;
      }
      setResultMessage({
        title: 'Reverted to Last Save',
        subtitle: res.autoSafetySnapshotId
          ? 'A safety copy of your discarded edits was saved in Version History.'
          : 'Your data now matches the last saved snapshot.'
      });
      setTimeout(() => {
        onClose();
      }, 1500);
    } catch (err) {
      console.error('Failed to revert snapshot:', err);
      setErrorText('Could not revert unsaved changes. Please try again.');
    } finally {
      setIsReverting(false);
    }
  };

  const hasChanges = Boolean(diff && diff.totalChanges > 0);
  const changeCount = diff?.totalChanges || 0;

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      position="top"
      maxWidthClass="max-w-lg"
      title="Save Snapshot"
      subtitle={
        headSnapshot
          ? `Last saved: ${formatFinnishDateTime(headSnapshot.createdAt)}`
          : 'Your first backup snapshot'
      }
      icon={<Bookmark size={20} />}
    >
      <div className="space-y-4 text-xs">
        {resultMessage ? (
          <div className="py-8 text-center space-y-2 animate-fadeIn">
            <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto shadow-2xs">
              <Check size={24} />
            </div>
            <h3 className="text-base font-bold text-slate-900">{resultMessage.title}</h3>
            <p className="text-xs text-slate-600 max-w-xs mx-auto">
              {resultMessage.subtitle}
            </p>
          </div>
        ) : isLoading ? (
          <div className="py-12 text-center text-slate-400 space-y-2">
            <div className="w-6 h-6 border-2 border-[#003580] border-t-transparent rounded-full animate-spin mx-auto"></div>
            <p>Checking recent changes...</p>
          </div>
        ) : (
          <>
            {errorText && (
              <div className="p-3 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 flex items-start gap-2">
                <AlertCircle size={15} className="text-rose-600 shrink-0 mt-0.5" />
                <span>{errorText}</span>
              </div>
            )}

            {/* Status & Change Counter */}
            <div className="flex flex-wrap items-center justify-between gap-2 p-3.5 rounded-2xl border bg-slate-50 border-slate-200/80 shadow-2xs">
              <div className="flex items-center space-x-2">
                <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${hasChanges ? 'bg-amber-500 animate-pulse' : 'bg-emerald-500'}`}></span>
                <span className="font-semibold text-slate-800">
                  {hasChanges
                    ? `${changeCount} unsaved ${plural(changeCount, 'change')}`
                    : 'All changes are already saved'}
                </span>
              </div>
              {hasChanges && diff && (
                <div className="flex items-center space-x-1.5 font-mono text-[11px] font-bold">
                  {diff.addedCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">
                      +{diff.addedCount}
                    </span>
                  )}
                  {diff.modifiedCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                      ~{diff.modifiedCount}
                    </span>
                  )}
                  {diff.deletedCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800">
                      -{diff.deletedCount}
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Inline Revert Confirmation */}
            {showRevertConfirm && headSnapshot && (
              <div className="p-3.5 rounded-2xl border border-rose-200 bg-rose-50 space-y-2.5 animate-fadeIn">
                <p className="text-rose-900 font-semibold leading-snug">
                  Discard {changeCount} unsaved {plural(changeCount, 'change')} and go back to your save from {formatFinnishDateTime(headSnapshot.createdAt)}?
                </p>
                <p className="text-[11px] text-rose-800/80">
                  A safety copy of your current edits will be kept in Version History just in case.
                </p>
                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowRevertConfirm(false)}
                    disabled={isReverting}
                    className="px-3 py-1.5 bg-white border border-rose-200 hover:bg-rose-100/50 text-slate-700 font-semibold rounded-lg min-h-[38px]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleRevertToLastSave}
                    disabled={isReverting}
                    className="px-3.5 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-semibold rounded-lg flex items-center gap-1.5 min-h-[38px]"
                  >
                    {isReverting ? (
                      <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <RotateCcw size={13} />
                    )}
                    <span>Revert</span>
                  </button>
                </div>
              </div>
            )}

            {/* Change List */}
            {hasChanges && diff && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    What changed
                  </span>
                  {headSnapshot && !showRevertConfirm && (
                    <button
                      type="button"
                      onClick={() => setShowRevertConfirm(true)}
                      className="text-[11px] font-semibold text-rose-600 hover:text-rose-700 hover:underline flex items-center gap-1 min-h-[32px]"
                    >
                      <RotateCcw size={12} />
                      <span>Revert to Last Save</span>
                    </button>
                  )}
                </div>
                <div className="max-h-48 overflow-y-auto space-y-1.5 rounded-2xl border border-slate-200/80 p-2 bg-slate-50/50">
                  {diff.items.map((item, idx) => (
                    <div
                      key={`${item.id}-${idx}`}
                      className="p-2.5 bg-white rounded-xl border border-slate-100 flex items-center justify-between gap-2 shadow-2xs"
                    >
                      <div className="flex items-center space-x-2.5 min-w-0">
                        {item.changeType === 'added' && (
                          <span className="w-5 h-5 rounded-md bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                            <Plus size={12} strokeWidth={2.5} />
                          </span>
                        )}
                        {item.changeType === 'modified' && (
                          <span className="w-5 h-5 rounded-md bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                            <Edit2 size={12} strokeWidth={2.5} />
                          </span>
                        )}
                        {item.changeType === 'deleted' && (
                          <span className="w-5 h-5 rounded-md bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                            <Trash2 size={12} strokeWidth={2.5} />
                          </span>
                        )}
                        <div className="min-w-0">
                          <span className="font-semibold text-slate-900 block truncate leading-tight">
                            {item.title}
                          </span>
                          {item.subtitle && (
                            <span className="text-[11px] text-slate-500 block truncate">
                              {item.subtitle}
                            </span>
                          )}
                        </div>
                      </div>

                      {item.amountDelta !== undefined && item.amountDelta !== 0 && (
                        <span className={`font-mono font-bold shrink-0 text-[11px] ${
                          item.amountDelta > 0 ? 'text-emerald-700' : 'text-slate-600'
                        }`}>
                          {item.amountDelta > 0 ? '+' : ''}{formatFinnishCurrency(item.amountDelta)}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Note Input & Preset Chips */}
            <div className="space-y-2">
              <label htmlFor="snapshot-note-input" className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
                Note (Optional)
              </label>
              <input
                id="snapshot-note-input"
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g. January expenses, Q1 VAT filed..."
                className="w-full text-base sm:text-xs bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#003580] min-h-[44px]"
              />

              {/* Preset Chips */}
              <div className="flex flex-wrap gap-1.5 pt-1">
                {PRESET_NOTES.map(preset => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setNote(preset)}
                    className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-medium rounded-lg transition min-h-[34px]"
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            {/* Options */}
            <div className="pt-2 space-y-2.5 border-t border-slate-100">
              {linkedFolder ? (
                <label className="flex items-start space-x-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={syncToFolder}
                    onChange={(e) => setSyncToFolder(e.target.checked)}
                    className="mt-0.5 rounded text-[#003580] focus:ring-[#003580] h-4 w-4 shrink-0"
                  />
                  <span className="text-slate-700 leading-snug">
                    Also save a backup file to <code className="font-mono text-[#003580]">{archiveLayout.backupsPath}</code> in {linkedFolder}
                  </span>
                </label>
              ) : archiveStatus.state === 'needs_permission' ? (
                <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                  Reconnect folder ({archiveStatus.dirName}) in Backup &amp; Export to also save a file copy on disk.
                </p>
              ) : null}

              <label className="flex items-start space-x-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isPinned}
                  onChange={(e) => setIsPinned(e.target.checked)}
                  className="mt-0.5 rounded text-[#003580] focus:ring-[#003580] h-4 w-4 shrink-0"
                />
                <span className="text-slate-700 leading-snug">
                  Pin to keep (never auto-cleaned; keeps latest {MAX_UNPINNED_SNAPSHOTS} unpinned)
                </span>
              </label>
            </div>

            {/* Actions */}
            <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  if (onNavigateToHistory) onNavigateToHistory();
                }}
                className="text-xs text-[#003580] font-semibold hover:underline flex items-center space-x-1 min-h-[36px]"
              >
                <History size={14} />
                <span>View Version History</span>
              </button>

              <div className="flex items-center space-x-2 w-full sm:w-auto justify-end">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-xl transition min-h-[44px] sm:min-h-[40px] flex-1 sm:flex-initial"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={isSaving || isReverting || (Boolean(diff) && !hasChanges)}
                  className={`px-5 py-2 text-white text-xs font-semibold rounded-xl transition flex items-center justify-center space-x-1.5 min-h-[44px] sm:min-h-[40px] flex-1 sm:flex-initial shadow-xs ${
                    !hasChanges && Boolean(diff)
                      ? 'bg-slate-400 cursor-not-allowed'
                      : 'bg-[#003580] hover:bg-[#002868] active:scale-95'
                  }`}
                >
                  {isSaving ? (
                    <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                  ) : (
                    <>
                      <Check size={14} />
                      <span>Save Snapshot</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </BottomSheet>
  );
};
