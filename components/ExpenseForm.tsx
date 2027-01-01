import React, { useState, useRef, useEffect } from 'react';
import { 
  Plus, Trash2, Save, Upload, Sparkles, Check, Edit3, 
  CheckCircle2, Link2, ExternalLink, Copy, Eye, FileText, AlertCircle, FolderOutput 
} from 'lucide-react';
import { Expense, ExpenseItem, ExpenseCategory } from '../types';
import { storageService } from '../services/storageService';
import {
  receiptFileService,
  buildExpenseReceiptFileName,
  inferYearFromFileName,
} from '../services/receiptFileService';
import { formatFinnishCurrency } from '../services/formatUtils';
import { useArchiveFolder } from '../hooks/useArchiveFolder';
import { ArchiveFolderBadge } from './ui/ArchiveFolderBadge';
import { getVatOptionsWithLegacy, resolveTaxYearConfig } from '../services/taxYears';
import { extractPlainYear } from '../services/finnishCalendar';

const ExpenseForm: React.FC = () => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [receiptFeedback, setReceiptFeedback] = useState<{ text: string; type: 'info' | 'success' | 'error' } | null>(null);
  const [isCopied, setIsCopied] = useState(false);
  const [pendingReceiptFile, setPendingReceiptFile] = useState<File | null>(null);
  const [isSavingReceipt, setIsSavingReceipt] = useState(false);
  const [activeYear, setActiveYear] = useState<number>(
    () => storageService.getTaxSettings().financialYear || new Date().getFullYear()
  );

  useEffect(() => {
    const handleYearChanged = (e: Event) => {
      const yr = (e as CustomEvent<{ year?: number }>).detail?.year;
      setActiveYear(yr || storageService.getTaxSettings().financialYear || new Date().getFullYear());
    };
    window.addEventListener('toiminimi-year-changed', handleYearChanged);
    return () => window.removeEventListener('toiminimi-year-changed', handleYearChanged);
  }, []);

  const [expense, setExpense] = useState<Expense>(() => {
    const editId = localStorage.getItem('flow_edit_expense_id');
    const copyId = localStorage.getItem('flow_copy_expense_id');
    const expenses = storageService.getExpenses();

    if (editId) {
      const source = expenses.find(e => e.id === editId);
      if (source) return source;
    }

    if (copyId) {
      const source = expenses.find(e => e.id === copyId);
      if (source) {
        return {
          ...source,
          id: storageService.generateId(),
          items: source.items.map(i => ({ ...i, id: storageService.generateId() })),
          createdAt: new Date().toISOString()
        };
      }
    }

    return {
      id: storageService.generateId(),
      paymentDate: new Date().toISOString().split('T')[0],
      items: [],
      createdAt: new Date().toISOString()
    };
  });

  const [isEditingMode] = useState(() => !!localStorage.getItem('flow_edit_expense_id'));

  const expenseYear = inferYearFromFileName(expense.paymentDate || '', new Date().getFullYear());
  const { status: archiveStatus, layoutInfo: archiveLayout } = useArchiveFolder(expenseYear);

  useEffect(() => {
    localStorage.removeItem('flow_edit_expense_id');
    localStorage.removeItem('flow_copy_expense_id');
    if (expense.items.length === 0 && !isEditingMode) {
      addRow();
    }
  }, []);

  const totalExpense = expense.items.reduce((acc, item) => acc + (item.amount || 0), 0);

  const suggestedArchiveFileName = pendingReceiptFile
    ? buildExpenseReceiptFileName({
        date: expense.paymentDate,
        description: expense.items[0]?.description || pendingReceiptFile.name.replace(/\.[^.]+$/, ''),
        amount: totalExpense,
        category: expense.items[0]?.category,
        originalFileName: pendingReceiptFile.name,
      })
    : '';

  const showReceiptFeedback = (text: string, type: 'info' | 'success' | 'error' = 'info', duration = 4500) => {
    setReceiptFeedback({ text, type });
    setTimeout(() => setReceiptFeedback(null), duration);
  };

  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    // Keep File only in transient memory for optional 1-click copy into Archive Folder.
    // Only the filename string is stored in localStorage.
    setPendingReceiptFile(file);
    setExpense(prev => ({ ...prev, receiptUrl: file.name }));
    event.target.value = '';
  };

  const handleCopyReceiptToArchive = async () => {
    if (!pendingReceiptFile) return;
    setIsSavingReceipt(true);
    try {
      const targetName = suggestedArchiveFileName || pendingReceiptFile.name;
      const res = await receiptFileService.writeExpenseReceiptToFolder(expenseYear, targetName, pendingReceiptFile);
      if (res.success && res.fileName) {
        setExpense(prev => ({ ...prev, receiptUrl: res.fileName }));
        setPendingReceiptFile(null);
        showReceiptFeedback(
          `Saved copy to ${res.relativePath || res.fileName}. Your original file was kept untouched.`,
          'success',
          5500
        );
      } else if (res.error === 'NO_DIRECTORY_OR_PERMISSION') {
        showReceiptFeedback('Connect or reconnect your Archive Folder first to save a copy automatically.', 'error');
      } else {
        showReceiptFeedback(`Could not save copy to archive: ${res.error || 'Unknown error'}`, 'error');
      }
    } finally {
      setIsSavingReceipt(false);
    }
  };

  const handleOpenReceipt = async () => {
    if (!expense.receiptUrl) return;
    const res = await receiptFileService.openReceiptReference(expense.receiptUrl);
    if (!res.success) {
      if (res.error === 'NO_DIRECTORY') {
        showReceiptFeedback('Connect or reconnect your Archive Folder above to open local files in 1 click.', 'info');
      } else if (res.error === 'FILE_NOT_FOUND') {
        showReceiptFeedback(
          `File "${receiptFileService.extractFileName(expense.receiptUrl)}" not found in "${archiveStatus.dirName || 'Archive Folder'}".`,
          'error'
        );
      } else {
        showReceiptFeedback('Could not open file directly. Copying path to clipboard.', 'info');
        await receiptFileService.copyReceiptPath(expense.receiptUrl);
        setIsCopied(true);
        setTimeout(() => setIsCopied(false), 2000);
      }
    }
  };

  const handleCopyPath = async () => {
    if (!expense.receiptUrl) return;
    await receiptFileService.copyReceiptPath(expense.receiptUrl);
    setIsCopied(true);
    setTimeout(() => setIsCopied(false), 2000);
  };

  const addRow = () => {
    const newItem: ExpenseItem = { 
      id: storageService.generateId(), 
      description: '', 
      amount: 0, 
      category: ExpenseCategory.SERVICE,
      vatRate: resolveTaxYearConfig(extractPlainYear(expense.paymentDate)).defaultVatRate
    };
    setExpense(prev => ({ ...prev, items: [...prev.items, newItem] }));
  };

  const updateItem = (index: number, field: keyof ExpenseItem, value: any) => {
    const newItems = [...expense.items];
    newItems[index] = { ...newItems[index], [field]: value };
    setExpense({ ...expense, items: newItems });
  };

  const removeItem = (index: number) => {
    setExpense({
      ...expense,
      items: expense.items.filter((_, i) => i !== index)
    });
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (expense.items.length === 0) {
      alert("Please add at least one expense item.");
      return;
    }
    const hasInvalid = expense.items.some(i => !i.description.trim() || isNaN(i.amount) || i.amount <= 0);
    if (hasInvalid) {
      alert("Please ensure all items have a description and an amount greater than 0.");
      return;
    }

    storageService.saveExpense(expense);
    setSaveSuccess(true);
    setTimeout(() => setSaveSuccess(false), 3000);
  };

  return (
    <div className="space-y-4 md:space-y-6 animate-fadeIn max-w-4xl mx-auto pb-12">
      {/* Header bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200">
        <div className="flex items-center space-x-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[#003580] text-white flex items-center justify-center font-bold shadow-sm shrink-0">
            {isEditingMode ? <Edit3 size={18} /> : <Plus size={18} />}
          </div>
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight truncate">
              {isEditingMode ? 'Edit Expense' : 'Record Business Expense'}
            </h1>
            <p className="text-xs text-slate-500 font-medium truncate">
              Single-entry cash-basis bookkeeping (Finnish Tax Administration {activeYear})
            </p>
          </div>
        </div>
      </div>

      {saveSuccess && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 text-xs font-semibold flex items-center space-x-2 animate-in fade-in">
          <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
          <span>Expense voucher saved successfully! Updated in Tax Safe calculations.</span>
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-4">
        {/* Receipt Upload & Date Section */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Smart Receipt Section: Link/Path or File Upload */}
          <div className="p-5 bg-white border border-slate-200/80 rounded-2xl shadow-xs space-y-3.5 flex flex-col justify-between">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                <label className="block text-xs font-semibold text-slate-700">
                  Receipt Voucher
                </label>

                <ArchiveFolderBadge
                  variant="compact"
                  year={expenseYear}
                  contextHint="Connect your shared Archive Folder to copy & auto-rename receipts and open them in 1 click."
                  onStatusFeedback={(text, type) => showReceiptFeedback(text, type)}
                />
              </div>
              
              <div className="flex items-center space-x-2">
                <div className="relative flex-1">
                  <Link2 size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={expense.receiptUrl || ''}
                    onChange={(e) => setExpense({ ...expense, receiptUrl: e.target.value })}
                    placeholder="e.g. 2027-01_telia.pdf or https://drive.google.com/..."
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl text-slate-900 text-base sm:text-xs pl-8 pr-3 py-2.5 font-mono focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#003580] min-h-[44px]"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3.5 py-2.5 bg-slate-100 hover:bg-slate-200 active:scale-[0.98] text-slate-700 rounded-xl text-xs sm:text-sm font-semibold flex items-center space-x-1.5 shrink-0 transition min-h-[44px]"
                  title="Choose receipt file from device (saves name only, 0 bytes uploaded)"
                >
                  <Upload size={16} />
                  <span className="hidden sm:inline">Select File</span>
                </button>
              </div>

              <input 
                type="file" 
                ref={fileInputRef} 
                onChange={handleFileUpload} 
                accept="image/*,application/pdf" 
                className="hidden" 
              />
            </div>

            {/* Quick Action & Feedback Strip */}
            {expense.receiptUrl && (
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                <div className="flex items-center justify-between gap-2 min-w-0 text-xs">
                  <div className="flex items-center space-x-2 min-w-0">
                    <FileText size={15} className="text-[#003580] shrink-0" />
                    <span className="font-mono font-semibold text-slate-800 truncate" title={expense.receiptUrl}>
                      {expense.receiptUrl}
                    </span>
                  </div>
                </div>

                <div className="flex items-center space-x-2 pt-1 border-t border-slate-200/60">
                  <button
                    type="button"
                    onClick={handleOpenReceipt}
                    className="flex-1 py-1.5 px-3 bg-[#003580] hover:bg-[#002868] text-white text-xs font-semibold rounded-lg transition flex items-center justify-center space-x-1.5 min-h-[36px]"
                  >
                    {expense.receiptUrl.startsWith('http') ? <ExternalLink size={13} /> : <Eye size={13} />}
                    <span>{expense.receiptUrl.startsWith('http') ? 'Open Cloud Link' : 'Open Receipt'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleCopyPath}
                    className="py-1.5 px-3 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-semibold rounded-lg transition flex items-center justify-center space-x-1.5 min-h-[36px]"
                    title="Copy full path or filename to clipboard"
                  >
                    {isCopied ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
                    <span>{isCopied ? 'Copied!' : 'Copy Path'}</span>
                  </button>
                </div>
              </div>
            )}

            {/* 1-Click Auto-Rename & Copy into Archive Folder */}
            {pendingReceiptFile && (
              <div className="p-3 bg-[#EDF4FC]/70 border border-[#BFDBFE] rounded-xl space-y-2 text-xs">
                <div className="space-y-0.5 min-w-0">
                  <span className="font-bold text-[#003580] block">
                    Save copy to Archive Folder ({archiveLayout.receiptsPath})
                  </span>
                  <span className="text-[11px] text-slate-600 block break-all">
                    Suggested name: <code className="font-mono font-semibold text-slate-800">{suggestedArchiveFileName}</code>
                  </span>
                  <span className="text-[11px] text-slate-500 block">
                    Copies locally and keeps your original file untouched. Only the filename is stored in the browser.
                  </span>
                </div>
                {archiveStatus.state === 'connected' ? (
                  <button
                    type="button"
                    onClick={handleCopyReceiptToArchive}
                    disabled={isSavingReceipt}
                    className="w-full py-2 px-3 bg-[#003580] hover:bg-[#002868] text-white text-xs font-semibold rounded-lg transition flex items-center justify-center gap-1.5 min-h-[40px]"
                  >
                    <FolderOutput size={14} />
                    <span>{isSavingReceipt ? 'Saving copy...' : 'Save copy to Archive'}</span>
                  </button>
                ) : (
                  <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                    {archiveStatus.state === 'needs_permission'
                      ? 'Click Reconnect above to copy & auto-rename straight into your Archive Folder.'
                      : 'Optional: connect an Archive Folder above to copy & auto-rename receipts automatically.'}
                  </p>
                )}
              </div>
            )}

            {receiptFeedback && (
              <div className={`p-2.5 border rounded-xl text-xs flex items-center space-x-2 animate-in fade-in ${
                receiptFeedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : receiptFeedback.type === 'error'
                    ? 'bg-rose-50 border-rose-200 text-rose-800'
                    : 'bg-blue-50 border-blue-200 text-[#003580]'
              }`}>
                {receiptFeedback.type === 'success' ? (
                  <CheckCircle2 size={14} className="shrink-0 text-emerald-600" />
                ) : (
                  <AlertCircle size={14} className="shrink-0" />
                )}
                <span>{receiptFeedback.text}</span>
              </div>
            )}

            <p className="text-[11px] text-slate-500 leading-relaxed">
              <strong>Zero-Storage Privacy:</strong> Toiminimi Flow never uploads or stores binary images in your browser. Tip: fill Description and Amount first for the cleanest auto-renamed filename.
            </p>
          </div>

          {/* Payment Date & Bookkeeping Info */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-3 flex flex-col justify-between">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Payment Date *
              </label>
              <input 
                type="date" 
                value={expense.paymentDate} 
                onChange={(e) => setExpense({...expense, paymentDate: e.target.value})} 
                className="w-full bg-slate-50 border border-slate-200 rounded-xl text-slate-900 text-base sm:text-sm px-3.5 py-2.5 font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#003580] min-h-[44px]" 
                required
              />
            </div>

            <div className="p-3 bg-[#EDF4FC] rounded-xl border border-[#BFDBFE] space-y-1 text-xs">
              <h4 className="font-bold text-[#003580] flex items-center gap-1.5 text-xs">
                <Sparkles size={14} />
                <span>Accounting Act & Tax Rule</span>
              </h4>
              <p className="text-slate-600 leading-relaxed text-xs">
                Under single-entry cash-basis bookkeeping, an expense is recorded on the date funds leave your bank account or card. Keep all receipts for 6 years.
              </p>
            </div>
          </div>
        </div>

        {/* Expense Items Breakdown */}
        <div className="bg-white p-4 sm:p-6 rounded-2xl border border-slate-200/80 shadow-xs space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-[#003580] uppercase tracking-wider">
              Expense Items (Business Deductions)
            </h3>
            <span className="text-xs sm:text-sm font-mono font-bold text-slate-900 tabular-nums">
              Total: {formatFinnishCurrency(totalExpense)}
            </span>
          </div>

          <div className="space-y-3">
            {expense.items.map((item, index) => (
              <div 
                key={item.id} 
                className="bg-slate-50/70 p-3.5 sm:p-4 rounded-xl border border-slate-200 space-y-3"
              >
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-start">
                  <div className="sm:col-span-5">
                    <label className="text-xs font-semibold text-slate-700 block mb-1">Description / Item *</label>
                    <input 
                      placeholder="e.g. Adobe Creative Cloud or Office supplies" 
                      value={item.description} 
                      onChange={(e) => updateItem(index, 'description', e.target.value)} 
                      className="w-full bg-white border border-slate-200 rounded-xl text-base sm:text-sm text-slate-900 px-3 py-2 font-medium focus:outline-none focus:ring-2 focus:ring-[#003580] min-h-[44px]" 
                      required
                    />
                  </div>

                  <div className="sm:col-span-3">
                    <label className="text-xs font-semibold text-slate-700 block mb-1">Form 5 Category</label>
                    <select 
                      value={item.category} 
                      onChange={(e) => updateItem(index, 'category', e.target.value as ExpenseCategory)} 
                      className="w-full bg-white border border-slate-200 rounded-xl text-base sm:text-sm text-slate-900 px-2 py-2 font-medium focus:outline-none focus:ring-2 focus:ring-[#003580] min-h-[44px] truncate"
                    >
                      {Object.values(ExpenseCategory).map(cat => (
                        <option key={cat} value={cat}>
                          {cat === ExpenseCategory.GRANT ? 'Start-up grant & subsidies (Starttiraha / Saadut tuet - ALV 0 %)' : cat}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 sm:col-span-4 gap-2">
                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1">VAT Rate</label>
                      <select 
                        value={item.vatRate !== undefined ? item.vatRate : resolveTaxYearConfig(extractPlainYear(expense.paymentDate)).defaultVatRate} 
                        onChange={(e) => updateItem(index, 'vatRate', parseFloat(e.target.value))} 
                        className="w-full bg-white border border-slate-200 rounded-xl text-base sm:text-sm text-slate-900 px-2 py-2 font-medium focus:outline-none focus:ring-2 focus:ring-[#003580] min-h-[44px]"
                      >
                        {getVatOptionsWithLegacy(expense.paymentDate, item.vatRate).map((opt) => (
                          <option key={opt.rate} value={opt.rate}>{opt.label}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1">Amount (incl. VAT)</label>
                      <input 
                        type="number" 
                        step="0.01" 
                        value={item.amount || ''} 
                        onChange={(e) => updateItem(index, 'amount', parseFloat(e.target.value) || 0)} 
                        className="w-full bg-white border border-slate-200 rounded-xl text-base sm:text-sm font-mono font-bold text-right text-slate-900 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[#003580] min-h-[44px]" 
                        placeholder="0.00"
                        required
                      />
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-slate-200/60 text-xs sm:text-sm">
                  <span className="font-mono text-slate-600">
                    Row: <strong className="font-bold text-slate-900 tabular-nums">{formatFinnishCurrency(item.amount || 0)}</strong>
                  </span>
                  <button 
                    type="button"
                    onClick={() => removeItem(index)} 
                    className="p-2 text-slate-400 hover:text-rose-600 active:scale-95 transition min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg"
                    title="Delete row"
                  >
                    <Trash2 size={18} />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <button 
            type="button"
            onClick={addRow} 
            className="mt-3 flex items-center space-x-1.5 text-[#003580] hover:text-[#002255] font-semibold text-xs transition min-h-[40px]"
          >
            <Plus size={15} />
            <span>Add another item to this voucher</span>
          </button>
        </div>

        {/* Save CTA bar */}
        <div className="p-4 bg-white rounded-2xl border border-slate-200/80 shadow-xs flex items-center justify-between">
          <div className="text-xs text-slate-600">
            <span>Total Expenses: </span>
            <strong className="font-mono font-bold text-slate-900 text-sm tabular-nums">{formatFinnishCurrency(totalExpense)}</strong>
          </div>
          <button 
            type="submit" 
            className="px-6 py-2.5 bg-[#003580] hover:bg-[#002868] text-white text-xs font-semibold rounded-xl shadow-xs transition flex items-center space-x-2 min-h-[44px]"
          >
            <Save size={16} />
            <span>{isEditingMode ? 'Save Changes' : 'Save Expense'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};

export default ExpenseForm;
