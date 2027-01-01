import React, { useState } from 'react';
import {
  Folder,
  FolderOpen,
  FolderPlus,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Unlink,
} from 'lucide-react';
import { useArchiveFolder } from '../../hooks/useArchiveFolder';
import { ARCHIVE_YEAR_SUBFOLDERS } from '../../services/receiptFileService';

interface ArchiveFolderBadgeProps {
  variant?: 'compact' | 'full';
  year?: number;
  contextHint?: string;
  onStatusFeedback?: (text: string, type: 'success' | 'error') => void;
}

export const ArchiveFolderBadge: React.FC<ArchiveFolderBadgeProps> = ({
  variant = 'compact',
  year,
  contextHint,
  onStatusFeedback,
}) => {
  const {
    status,
    layoutInfo,
    activeYear,
    isBusy,
    connect,
    reconnect,
    disconnect,
    createYearStructure,
    setAutoBackupEnabled,
  } = useArchiveFolder(year);

  const [inlineMsg, setInlineMsg] = useState<{ text: string; type: 'success' | 'error' } | null>(null);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);

  const emitFeedback = (text: string, type: 'success' | 'error') => {
    setInlineMsg({ text, type });
    onStatusFeedback?.(text, type);
    setTimeout(() => setInlineMsg(null), 4500);
  };

  const handleConnect = async () => {
    const res = await connect();
    if (res.success && res.dirName) {
      emitFeedback(`Connected Archive Folder "${res.dirName}". Files stay 100% local on your device.`, 'success');
    } else if (res.error && res.error !== 'USER_CANCELLED') {
      if (res.error === 'NOT_SUPPORTED') {
        emitFeedback('Direct folder access requires Chrome, Edge, or Opera. Normal downloads and Copy Path still work.', 'error');
      } else {
        emitFeedback(`Could not connect folder: ${res.error}`, 'error');
      }
    }
  };

  const handleReconnect = async () => {
    const res = await reconnect();
    if (res.success && res.dirName) {
      emitFeedback(`Reconnected Archive Folder "${res.dirName}" for this session.`, 'success');
    } else if (res.error && res.error !== 'USER_CANCELLED') {
      emitFeedback(`Could not reconnect folder: ${res.error}`, 'error');
    }
  };

  const handleDisconnect = async () => {
    setConfirmDisconnect(false);
    await disconnect();
    emitFeedback('Archive Folder disconnected. Your files on disk were not touched.', 'success');
  };

  const handleCreateStructure = async () => {
    const res = await createYearStructure(activeYear);
    if (res.success) {
      emitFeedback(`Created ${res.created.length} archive folders for ${activeYear}.`, 'success');
    } else {
      emitFeedback(res.error || 'Could not create archive folders.', 'error');
    }
  };

  if (variant === 'compact') {
    if (!status.supported) {
      return (
        <span
          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-slate-500 bg-slate-100 rounded-lg max-w-full"
          title="Direct Archive Folder saving works in Chromium browsers (Chrome, Edge, Opera). Normal downloads and Copy Path work everywhere."
        >
          <Folder size={13} className="shrink-0 text-slate-400" />
          <span className="truncate">Browser downloads mode</span>
        </span>
      );
    }

    if (status.state === 'connected') {
      return (
        <button
          type="button"
          onClick={handleConnect}
          disabled={isBusy}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition max-w-full min-h-[30px]"
          title={`Archive Folder "${status.dirName}" (${layoutInfo.label}) is connected with read/write access this session. Click to change folder.`}
        >
          <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" aria-hidden="true" />
          <FolderOpen size={13} className="shrink-0" />
          <span className="truncate max-w-[140px]">{status.dirName}</span>
          <span className="text-[10px] font-medium text-emerald-700/80 hidden sm:inline shrink-0">
            {layoutInfo.shortLabel}
          </span>
        </button>
      );
    }

    if (status.state === 'needs_permission') {
      return (
        <button
          type="button"
          onClick={handleReconnect}
          disabled={isBusy}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-300 rounded-lg transition max-w-full min-h-[30px]"
          title={`Your browser resets folder permission after restarting. Click once to reconnect "${status.dirName}".`}
        >
          <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" aria-hidden="true" />
          <RefreshCw size={12} className={`shrink-0 ${isBusy ? 'animate-spin' : ''}`} />
          <span className="truncate max-w-[160px]">Reconnect: {status.dirName}</span>
        </button>
      );
    }

    return (
      <button
        type="button"
        onClick={handleConnect}
        disabled={isBusy}
        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg transition min-h-[30px]"
        title={contextHint || 'Optional: connect one local Archive Folder to save invoices, receipts, and backups directly into organized subfolders.'}
      >
        <span className="w-2 h-2 rounded-full bg-slate-400 shrink-0" aria-hidden="true" />
        <Folder size={13} className="shrink-0" />
        <span>Connect Archive Folder</span>
      </button>
    );
  }

  // Full management card (Backup & Export view)
  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 shadow-xs space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center space-x-3 min-w-0">
          <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
            status.state === 'connected'
              ? 'bg-emerald-50 text-emerald-700'
              : status.state === 'needs_permission'
                ? 'bg-amber-50 text-amber-700'
                : 'bg-[#EDF4FC] text-[#003580]'
          }`}>
            {status.state === 'connected' ? <FolderOpen size={18} /> : <Folder size={18} />}
          </div>
          <div className="min-w-0">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#003580] block">
              One Shared Local Folder · Invoices, Receipts & Backups
            </span>
            <h3 className="text-base font-bold text-slate-900 tracking-tight truncate">
              Archive Folder
            </h3>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!status.supported ? (
            <span className="text-xs font-medium text-slate-500 bg-slate-100 px-3 py-1.5 rounded-xl">
              Not supported in this browser
            </span>
          ) : status.state === 'connected' ? (
            confirmDisconnect ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-semibold text-rose-700">Files stay safe.</span>
                <button
                  type="button"
                  onClick={handleDisconnect}
                  disabled={isBusy}
                  className="px-3 py-2 bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold rounded-xl transition min-h-[40px]"
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDisconnect(false)}
                  className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-xl transition min-h-[40px]"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleConnect}
                  disabled={isBusy}
                  className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-xl transition min-h-[40px]"
                >
                  Change Folder
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDisconnect(true)}
                  disabled={isBusy}
                  className="px-3.5 py-2 bg-rose-50 hover:bg-rose-100 text-rose-600 text-xs font-semibold rounded-xl transition flex items-center gap-1.5 min-h-[40px]"
                >
                  <Unlink size={14} />
                  <span>Disconnect</span>
                </button>
              </>
            )
          ) : status.state === 'needs_permission' ? (
            confirmDisconnect ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-semibold text-rose-700">Files stay safe.</span>
                <button
                  type="button"
                  onClick={handleDisconnect}
                  disabled={isBusy}
                  className="px-3 py-2 bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold rounded-xl transition min-h-[44px]"
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDisconnect(false)}
                  className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-xl transition min-h-[44px]"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleReconnect}
                  disabled={isBusy}
                  className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold rounded-xl shadow-xs transition flex items-center gap-1.5 min-h-[44px]"
                >
                  <RefreshCw size={14} className={isBusy ? 'animate-spin' : ''} />
                  <span>Reconnect (1 click)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDisconnect(true)}
                  disabled={isBusy}
                  className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-semibold rounded-xl transition min-h-[44px]"
                >
                  Disconnect
                </button>
              </>
            )
          ) : (
            <button
              type="button"
              onClick={handleConnect}
              disabled={isBusy}
              className="px-4 py-2 bg-[#003580] hover:bg-[#002868] text-white text-xs font-semibold rounded-xl shadow-xs transition flex items-center gap-1.5 min-h-[44px]"
            >
              <Folder size={15} />
              <span>Connect Archive Folder</span>
            </button>
          )}
        </div>
      </div>

      {/* Live status & routing summary */}
      <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-slate-600 font-medium">Connection Status:</span>
          <div className="flex flex-wrap items-center gap-2">
            {status.state === 'connected' && (
              <>
                <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-800 bg-emerald-100/80 px-2.5 py-0.5 rounded-md">
                  <span className="w-2 h-2 rounded-full bg-emerald-500" aria-hidden="true" />
                  Connected (ready to save)
                </span>
                <span className="font-mono font-bold text-[#003580] bg-blue-100/70 px-2.5 py-0.5 rounded-md">
                  {status.dirName}
                </span>
                <span className="text-[11px] font-semibold text-slate-600 bg-white border border-slate-200 px-2 py-0.5 rounded-md">
                  {layoutInfo.label}
                </span>
              </>
            )}
            {status.state === 'needs_permission' && (
              <>
                <span className="inline-flex items-center gap-1.5 font-semibold text-amber-800 bg-amber-100 px-2.5 py-0.5 rounded-md">
                  <span className="w-2 h-2 rounded-full bg-amber-500" aria-hidden="true" />
                  Needs 1-Click Reconnect
                </span>
                <span className="font-mono font-bold text-slate-700 bg-white border border-slate-200 px-2.5 py-0.5 rounded-md">
                  {status.dirName}
                </span>
              </>
            )}
            {status.state === 'disconnected' && (
              <span className="inline-flex items-center gap-1.5 text-slate-500 font-medium">
                <span className="w-2 h-2 rounded-full bg-slate-400" aria-hidden="true" />
                Not connected (browser downloads mode)
              </span>
            )}
            {status.state === 'unsupported' && (
              <span className="text-slate-500 font-medium">
                Direct folder saving works in Chrome, Edge, and Opera
              </span>
            )}
          </div>
        </div>

        {status.state === 'needs_permission' && (
          <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-[11px] text-amber-900 leading-relaxed">
            For security, browsers reset folder write permission when you restart the browser. Click <strong>Reconnect (1 click)</strong> above to resume direct saving without picking the folder again.
          </div>
        )}

        {status.state === 'connected' && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
              <div className="p-2.5 bg-white border border-slate-200/80 rounded-lg">
                <span className="text-[10px] uppercase tracking-wider font-bold text-slate-400 block">Invoice PDFs</span>
                <code className="text-[11px] font-semibold text-slate-800 break-all">{layoutInfo.invoicesPath}</code>
              </div>
              <div className="p-2.5 bg-white border border-slate-200/80 rounded-lg">
                <span className="text-[10px] uppercase tracking-wider font-bold text-slate-400 block">Expense Receipts</span>
                <code className="text-[11px] font-semibold text-slate-800 break-all">{layoutInfo.receiptsPath}</code>
              </div>
              <div className="p-2.5 bg-white border border-slate-200/80 rounded-lg">
                <span className="text-[10px] uppercase tracking-wider font-bold text-slate-400 block">JSON Backups</span>
                <code className="text-[11px] font-semibold text-slate-800 break-all">{layoutInfo.backupsPath}</code>
              </div>
            </div>

            <p className="text-[11px] text-slate-600 leading-relaxed">
              {layoutInfo.description} <strong>Open Receipt</strong> also searches <code>00_Admin/</code> and the folder root.
            </p>

            {/* Optional Create Year Folders + Session Auto-backup toggle */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-200/80">
              <label className="flex items-start gap-2.5 cursor-pointer min-w-0">
                <input
                  type="checkbox"
                  checked={status.autoBackupEnabled}
                  onChange={(e) => setAutoBackupEnabled(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#003580] focus:ring-[#003580] shrink-0"
                />
                <span className="text-[11px] text-slate-700 leading-snug">
                  <strong>Auto-backup latest JSON during this session</strong>
                  <span className="block text-slate-500">
                    Overwrites <code>toiminimi_latest_backup.json</code> 8 seconds after edits stop (only while connected; never shows permission popups or clears your Snapshot badge).
                  </span>
                </span>
              </label>

              {layoutInfo.canCreateYearFolders && (
                <button
                  type="button"
                  onClick={handleCreateStructure}
                  disabled={isBusy}
                  className="px-3.5 py-2 bg-white hover:bg-[#EDF4FC] text-[#003580] border border-[#BFDBFE] rounded-xl text-xs font-semibold transition flex items-center justify-center gap-1.5 shrink-0 min-h-[40px]"
                  title={`Creates 00_Admin/ and ${activeYear}/${ARCHIVE_YEAR_SUBFOLDERS.join(', ')}`}
                >
                  <FolderPlus size={14} />
                  <span>Create {activeYear} Folders</span>
                </button>
              )}
            </div>
          </>
        )}

        <p className="text-[11px] text-slate-500 leading-relaxed pt-1 border-t border-slate-200/70">
          Connecting a folder is optional and stays 100% local on your device (this same connection is shared across Backup, Expense, and Invoice tabs). <strong>Tip:</strong> For automatic private cloud backup without signing into any app account, connect a folder synced by your OS client (such as Google Drive for Desktop, OneDrive, or iCloud Drive).
        </p>
      </div>

      {inlineMsg && (
        <div
          className={`p-2.5 rounded-xl border text-xs font-medium flex items-center gap-2 ${
            inlineMsg.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {inlineMsg.type === 'success' ? (
            <CheckCircle2 size={14} className="shrink-0 text-emerald-600" />
          ) : (
            <AlertCircle size={14} className="shrink-0 text-rose-600" />
          )}
          <span>{inlineMsg.text}</span>
        </div>
      )}
    </div>
  );
};
