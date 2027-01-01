import React, { useState, useEffect } from 'react';
import { Plus, Trash2, Save, Download, Edit3, CheckCircle2, AlertTriangle, QrCode, Barcode } from 'lucide-react';
import { Invoice, InvoiceItem, Customer } from '../types';
import { storageService } from '../services/storageService';
import { generateInvoicePDF } from '../services/pdfService';
import { formatFinnishCurrency, formatFinnishIban, formatFinnishPercent, formatReferenceNumber, INVOICE_UNIT_OPTIONS } from '../services/formatUtils';
import { calculateInvoiceItemTotals, calculateInvoiceTotals } from '../services/invoiceCalculations';
import { calculateRfReference, isFinnishIban, normalizeIban, validateIban, validateRfReference, calculateFinnishReference, validateFinnishReference } from '../services/paymentCodeService';
import { inferYearFromFileName } from '../services/receiptFileService';
import { useArchiveFolder } from '../hooks/useArchiveFolder';
import { ArchiveFolderBadge } from './ui/ArchiveFolderBadge';
import { PaymentCodePanel } from './ui/PaymentCodePanel';
import { getVatOptionsWithLegacy, resolveTaxYearConfig } from '../services/taxYears';
import { extractPlainYear } from '../services/finnishCalendar';

const InvoiceForm: React.FC = () => {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const businessInfo = storageService.getBusinessInfo();
  const taxSettings = storageService.getTaxSettings();
  const isVatExempt = taxSettings.vatPeriod === 'exempt';

  const [invoice, setInvoice] = useState<Invoice>(() => {
    const editId = localStorage.getItem('flow_edit_invoice_id');
    const copyId = localStorage.getItem('flow_copy_invoice_id');
    const invoices = storageService.getInvoices();

    if (editId) {
      const source = invoices.find(i => i.id === editId);
      if (source) return source;
    }

    if (copyId) {
      const source = invoices.find(i => i.id === copyId);
      if (source) {
        return {
          ...source,
          id: '',
          invoiceNumber: '',
          invoiceDate: new Date().toISOString().split('T')[0],
          dueDate: '',
          referenceNumber: '',
          vatIncluded: source.vatIncluded ?? true,
          isPaid: false,
          items: source.items.map(i => ({
            ...i,
            id: storageService.generateId(),
            vatIncluded: i.vatIncluded ?? source.vatIncluded ?? true,
          })),
          createdAt: new Date().toISOString()
        };
      }
    }

    // Default Empty Invoice (new invoices default to prices excluding VAT)
    return {
      id: '',
      invoiceNumber: '',
      invoiceDate: new Date().toISOString().split('T')[0],
      dueDate: '',
      paymentDuration: 14,
      referenceNumber: '',
      vatIncluded: false,
      isPaid: false,
      
      senderName: businessInfo.name,
      senderBusinessId: businessInfo.businessId,
      senderAddress: businessInfo.address,
      senderEmail: businessInfo.email,
      senderPhone: businessInfo.phone,
      senderIban: businessInfo.bankAccounts[0]?.iban || '',
      senderBic: businessInfo.bankAccounts[0]?.bic || '',
      senderAccountHolderName: businessInfo.bankAccounts[0]?.accountHolderName || '',

      recipientName: '',
      recipientEmail: '',
      recipientAddress: '',
      
      message: '',
      items: [],
      createdAt: new Date().toISOString()
    };
  });

  const [isEditingMode] = useState(() => !!localStorage.getItem('flow_edit_invoice_id'));
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [pdfFeedback, setPdfFeedback] = useState<{ text: string; type: 'success' | 'info' } | null>(null);
  const invoiceYear = inferYearFromFileName(invoice.invoiceDate || '', new Date().getFullYear());
  const { status: archiveStatus, layoutInfo: archiveLayout } = useArchiveFolder(invoiceYear);
  const [refManuallyEdited, setRefManuallyEdited] = useState(() => !!localStorage.getItem('flow_edit_invoice_id'));
  const vatIncluded = invoice.vatIncluded ?? true;
  const totals = calculateInvoiceTotals(invoice);
  const hasNonZeroVatWhileExempt = isVatExempt && invoice.items.some(item => (item.vatRate || 0) > 0);
  const hasIban = invoice.senderIban.trim().length > 0;
  const isFiBank = isFinnishIban(invoice.senderIban);
  const ibanValid = hasIban && validateIban(invoice.senderIban);

  useEffect(() => {
    setCustomers(storageService.getCustomers());
    
    localStorage.removeItem('flow_edit_invoice_id');
    localStorage.removeItem('flow_copy_invoice_id');

    if (!invoice.id && !isEditingMode) {
      const nextNum = storageService.getNextInvoiceNumber();
      const date = new Date(invoice.invoiceDate);
      date.setDate(date.getDate() + invoice.paymentDuration);
      
      const currentYear = new Date().getFullYear();
      const refBase = `${currentYear}${nextNum.padStart(4, '0')}`;
      const fiRef = storageService.calculateFinnishReference(refBase);
      const useRf = invoice.senderIban.trim().length > 0 && !isFinnishIban(invoice.senderIban);
      const finalRef = useRf ? calculateRfReference(fiRef) : fiRef;
      
      setInvoice(prev => ({ 
        ...prev, 
        id: storageService.generateId(),
        invoiceNumber: nextNum,
        referenceNumber: finalRef,
        referenceFormat: useRf ? 'rf' : 'fi',
        dueDate: date.toISOString().split('T')[0]
      }));
    } else if (invoice.id === '' && !isEditingMode) {
      setInvoice(prev => ({ ...prev, id: storageService.generateId() }));
    }
  }, []);

  const handleDateOrDurationChange = (field: 'invoiceDate' | 'paymentDuration', val: any) => {
    const newDateStr = field === 'invoiceDate' ? val : invoice.invoiceDate;
    const newDur = field === 'paymentDuration' ? parseInt(val) || 0 : invoice.paymentDuration;

    const d = new Date(newDateStr);
    d.setDate(d.getDate() + newDur);

    setInvoice(prev => ({
      ...prev,
      [field]: val,
      dueDate: !isNaN(d.getTime()) ? d.toISOString().split('T')[0] : prev.dueDate
    }));
  };

  const handleDueDateChange = (newDueDate: string) => {
    const start = new Date(invoice.invoiceDate);
    const end = new Date(newDueDate);
    const diffTime = end.getTime() - start.getTime();
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

    setInvoice(prev => ({
      ...prev,
      dueDate: newDueDate,
      paymentDuration: diffDays >= 0 ? diffDays : 0
    }));
  };

  const addItem = () => {
    const newItem: InvoiceItem = {
      id: storageService.generateId(),
      description: '',
      dateOfWork: invoice.invoiceDate,
      quantity: 1,
      unit: 'item',
      unitPrice: 0,
      vatRate: isVatExempt ? 0 : resolveTaxYearConfig(extractPlainYear(invoice.invoiceDate)).defaultVatRate,
      vatIncluded: false,
    };
    setInvoice(prev => ({ ...prev, items: [...prev.items, newItem] }));
  };

  const updateItem = (index: number, field: keyof InvoiceItem, value: any) => {
    const newItems = [...invoice.items];
    newItems[index] = { ...newItems[index], [field]: value };
    setInvoice(prev => ({ ...prev, items: newItems }));
  };

  const removeItem = (index: number) => {
    setInvoice(prev => ({
      ...prev,
      items: prev.items.filter((_, i) => i !== index)
    }));
  };

  const handleSave = () => {
    if (!invoice.recipientName.trim()) {
      alert("Please enter the recipient name.");
      return;
    }
    if (invoice.items.length === 0) {
      alert("Please add at least one invoice line item.");
      return;
    }

    storageService.saveInvoice(invoice);
    setSaveSuccess(true);
    setTimeout(() => setSaveSuccess(false), 3000);
  };

  const handleExport = async (forceBrowserDownload = false) => {
    const res = await generateInvoicePDF(
      invoice,
      forceBrowserDownload ? { skipArchive: true } : undefined
    );
    if (res.savedToArchive) {
      setPdfFeedback({
        text: `Saved PDF directly to ${res.relativePath || res.fileName} in "${archiveStatus.dirName}".`,
        type: 'success',
      });
    } else {
      setPdfFeedback({
        text: `Downloaded ${res.fileName} to your browser Downloads folder.`,
        type: 'info',
      });
    }
    setTimeout(() => setPdfFeedback(null), 5000);
  };

  const handleCustomerSelect = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const custId = e.target.value;
    const customer = customers.find(c => c.id === custId);
    if (customer) {
      setInvoice(prev => ({
        ...prev,
        recipientId: customer.id,
        recipientName: customer.name,
        recipientBusinessId: customer.businessId,
        recipientEmail: customer.email,
        recipientAddress: customer.address
      }));
    }
  };

  const convertReferenceFormat = (currentRef: string, target: 'rf' | 'fi'): { referenceNumber: string; referenceFormat: 'rf' | 'fi' } => {
    const compact = (currentRef || '').replace(/[\s\u00A0-]+/g, '').toUpperCase();
    if (target === 'rf') {
      if (compact.startsWith('RF') && validateRfReference(compact)) {
        return { referenceNumber: compact, referenceFormat: 'rf' };
      }
      const digits = compact.replace(/\D+/g, '');
      const base = digits || `${new Date().getFullYear()}${(invoice.invoiceNumber || '1').padStart(4, '0')}`;
      const fiBase = validateFinnishReference(base) ? base : calculateFinnishReference(base);
      return { referenceNumber: calculateRfReference(fiBase), referenceFormat: 'rf' };
    }
    if (compact.startsWith('RF') && compact.length > 4) {
      const body = compact.slice(4).replace(/\D+/g, '');
      if (body && validateFinnishReference(body)) {
        return { referenceNumber: body, referenceFormat: 'fi' };
      }
      if (body) {
        return { referenceNumber: calculateFinnishReference(body), referenceFormat: 'fi' };
      }
    }
    const digits = compact.replace(/\D+/g, '');
    if (digits && validateFinnishReference(digits)) {
      return { referenceNumber: digits, referenceFormat: 'fi' };
    }
    const fallbackBase = digits || `${new Date().getFullYear()}${(invoice.invoiceNumber || '1').padStart(4, '0')}`;
    return { referenceNumber: calculateFinnishReference(fallbackBase), referenceFormat: 'fi' };
  };

  const handleBankSelect = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const bankId = e.target.value;
    const bank = businessInfo.bankAccounts.find(b => b.id === bankId);
    if (bank) {
      const targetFormat: 'rf' | 'fi' = bank.iban.trim() && !isFinnishIban(bank.iban) ? 'rf' : 'fi';
      const nextRef = !refManuallyEdited
        ? convertReferenceFormat(invoice.referenceNumber, targetFormat)
        : { referenceNumber: invoice.referenceNumber, referenceFormat: invoice.referenceFormat };

      setInvoice({
        ...invoice,
        senderIban: bank.iban,
        senderBic: bank.bic,
        senderAccountHolderName: bank.accountHolderName || '',
        ...nextRef,
      });
    }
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
              {isEditingMode ? 'Edit Invoice' : 'New Invoice'}
            </h1>
            <p className="text-xs text-slate-500 font-medium truncate">
              Finnish Sales Invoice (Compliant with Accounting Act)
            </p>
          </div>
        </div>

        <div className="flex items-center space-x-2 self-start sm:self-auto">
          <label className="flex items-center space-x-2 cursor-pointer bg-white px-3 py-2 rounded-xl border border-slate-200 shadow-2xs hover:bg-slate-50 transition min-h-[44px]">
            <input 
              type="checkbox" 
              checked={invoice.isPaid} 
              onChange={(e) => setInvoice({...invoice, isPaid: e.target.checked})}
              className="w-4 h-4 rounded border-slate-300 text-[#003580] focus:ring-[#003580]"
            />
            <span className="text-xs font-bold text-slate-700">Marked as Paid</span>
          </label>
        </div>
      </div>

      {saveSuccess && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 text-xs font-semibold flex items-center space-x-2 animate-in fade-in">
          <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
          <span>Invoice saved successfully! You can download the PDF or view it on the Dashboard.</span>
        </div>
      )}

      {/* Grouped Inset Section 1: Basic Invoice Identifiers */}
      <div className="bg-white rounded-2xl p-4 sm:p-6 border border-slate-200/80 shadow-xs space-y-4">
        <h3 className="text-xs font-bold text-[#003580] uppercase tracking-wider">
          1. Basic Invoice Details
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Invoice Number</label>
            <input 
              type="text" 
              value={invoice.invoiceNumber}
              onChange={(e) => setInvoice({...invoice, invoiceNumber: e.target.value})}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-base sm:text-sm font-mono font-bold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#003580] min-h-[44px]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Invoice Date</label>
            <input 
              type="date" 
              value={invoice.invoiceDate}
              onChange={(e) => handleDateOrDurationChange('invoiceDate', e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-base sm:text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#003580] min-h-[44px]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Due Date</label>
            <input 
              type="date" 
              value={invoice.dueDate}
              onChange={(e) => handleDueDateChange(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-base sm:text-sm font-bold text-[#003580] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#003580] min-h-[44px]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Payment Terms (days)</label>
            <input 
              type="number" 
              value={invoice.paymentDuration}
              onChange={(e) => handleDateOrDurationChange('paymentDuration', e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-base sm:text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#003580] min-h-[44px]"
            />
          </div>
        </div>
      </div>

      {/* Grouped Inset Section 2: Recipient and Bank Account */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Recipient */}
        <div className="bg-white rounded-2xl p-4 sm:p-6 border border-slate-200/80 shadow-xs space-y-3.5">
          <div className="flex items-center justify-between pb-1">
            <h3 className="text-xs font-bold text-[#003580] uppercase tracking-wider">
              2. Recipient (Customer)
            </h3>
            {customers.length > 0 && (
              <select 
                className="text-xs bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-700 cursor-pointer min-h-[36px] max-w-[170px] truncate"
                onChange={handleCustomerSelect}
                defaultValue=""
              >
                <option value="" disabled>Saved customer...</option>
                {customers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            )}
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Customer / Company Name *</label>
              <input 
                placeholder="e.g. Acme Oy or Jane Doe" 
                value={invoice.recipientName} 
                onChange={(e) => setInvoice({...invoice, recipientName: e.target.value})} 
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-base sm:text-sm text-slate-900 font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#003580] min-h-[44px]" 
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Invoice Email</label>
              <input 
                placeholder="billing@client.com" 
                value={invoice.recipientEmail} 
                onChange={(e) => setInvoice({...invoice, recipientEmail: e.target.value})} 
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-base sm:text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#003580] min-h-[44px]" 
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Billing Address</label>
              <textarea 
                placeholder="Street address, postal code and city" 
                rows={2} 
                value={invoice.recipientAddress} 
                onChange={(e) => setInvoice({...invoice, recipientAddress: e.target.value})} 
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-base sm:text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#003580]" 
              />
            </div>
          </div>
        </div>

        {/* Bank & Reference */}
        <div className="bg-white rounded-2xl p-4 sm:p-6 border border-slate-200/80 shadow-xs space-y-3.5">
          <h3 className="text-xs font-bold text-[#003580] uppercase tracking-wider">
            3. Bank Details & Reference
          </h3>

          <div className="space-y-3">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                <label className="block text-xs font-semibold text-slate-700">
                  {invoice.referenceFormat === 'rf' || invoice.referenceNumber.trim().toUpperCase().startsWith('RF')
                    ? 'RF Reference (ISO 11649)'
                    : 'Reference Number (Viitenumero)'}
                </label>
                <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-semibold">
                  <button
                    type="button"
                    onClick={() => {
                      const next = convertReferenceFormat(invoice.referenceNumber, 'rf');
                      setInvoice(prev => ({ ...prev, ...next }));
                      setRefManuallyEdited(false);
                    }}
                    className={`px-2 py-1 rounded-md min-h-[28px] transition ${
                      invoice.referenceNumber.trim().toUpperCase().startsWith('RF')
                        ? 'bg-[#003580] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    RF Ref
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const next = convertReferenceFormat(invoice.referenceNumber, 'fi');
                      setInvoice(prev => ({ ...prev, ...next }));
                      setRefManuallyEdited(false);
                    }}
                    className={`px-2 py-1 rounded-md min-h-[28px] transition ${
                      !invoice.referenceNumber.trim().toUpperCase().startsWith('RF')
                        ? 'bg-[#003580] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    FI Ref
                  </button>
                </div>
              </div>
              <input 
                type="text" 
                value={invoice.referenceNumber}
                onChange={(e) => {
                  setRefManuallyEdited(true);
                  setInvoice({ ...invoice, referenceNumber: e.target.value, referenceFormat: e.target.value.trim().toUpperCase().startsWith('RF') ? 'rf' : 'fi' });
                }}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-base sm:text-sm font-mono font-bold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#003580] min-h-[44px]"
              />
              {invoice.referenceNumber && (
                <p className="mt-1 text-[11px] font-mono text-slate-500">
                  Formatted: {formatReferenceNumber(invoice.referenceNumber)}
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Billing Bank Account</label>
              <select 
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-base sm:text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#003580] min-h-[44px]"
                onChange={handleBankSelect}
                value={businessInfo.bankAccounts.find(b => normalizeIban(b.iban) === normalizeIban(invoice.senderIban))?.id || ''}
              >
                {businessInfo.bankAccounts.length === 0 && (
                  <option value="">No saved accounts (add in Business Details)</option>
                )}
                {businessInfo.bankAccounts.map(b => (
                  <option key={b.id} value={b.id}>{b.label} ({normalizeIban(b.iban).slice(-4)})</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Account Holder Name (VoP)</label>
              <input
                type="text"
                placeholder={invoice.senderName || 'Exact registered bank account holder'}
                value={invoice.senderAccountHolderName || ''}
                onChange={(e) => setInvoice({ ...invoice, senderAccountHolderName: e.target.value })}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-base sm:text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#003580] min-h-[44px]"
              />
            </div>

            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/70 text-xs text-slate-600 space-y-1">
              <div className="flex justify-between gap-2">
                <span>IBAN:</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900 break-anywhere text-right">{formatFinnishIban(invoice.senderIban) || '-'}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span>BIC:</span>
                <span className="font-mono text-slate-700">{invoice.senderBic || '-'}</span>
              </div>
              {ibanValid && (
                <div className="flex items-center gap-1.5 pt-1 text-[11px] font-semibold text-[#003580]">
                  {isFiBank ? <Barcode size={13} /> : <QrCode size={13} />}
                  <span>
                    {isFiBank ? 'Finnish Bank Barcode + EU SEPA QR' : 'EU SEPA QR (EPC069-12) active'}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Grouped Inset Section 3: Services / Products Line Items */}
      <div className="bg-white rounded-2xl p-4 sm:p-6 border border-slate-200/80 shadow-xs space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-bold text-[#003580] uppercase tracking-wider">
            4. Line Items (Goods & Services)
          </h3>
          <span className="text-xs font-mono font-bold text-slate-900 tabular-nums">
            {formatFinnishCurrency(totals.total)}
          </span>
        </div>

        {hasNonZeroVatWhileExempt && (
          <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-800 text-xs flex items-start space-x-2" role="alert">
            <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" />
            <span>
              Your Tax Settings are set to <strong>VAT-exempt (ALV-vapautettu)</strong>. Line items with non-zero VAT should normally only be used if you are registered for VAT in OmaVero.
            </span>
          </div>
        )}

        <div className="space-y-3">
          {invoice.items.map((item, index) => {
            const itemVatIncluded = item.vatIncluded ?? vatIncluded;
            const lineTotals = calculateInvoiceItemTotals(item, vatIncluded);
            return (
            <div 
              key={item.id} 
              className="bg-slate-50/70 p-3.5 sm:p-4 rounded-xl border border-slate-200 space-y-3"
            >
              {/* Responsive Line Item: 2-row balanced grid (no label wrapping, no select truncation) */}
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                  <div className="sm:col-span-8">
                    <label className="text-xs font-semibold text-slate-700 mb-1 block">Description / Specification *</label>
                    <input 
                      placeholder="e.g. Web development services" 
                      value={item.description} 
                      onChange={(e) => updateItem(index, 'description', e.target.value)} 
                      className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-base sm:text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#003580] min-h-[44px]" 
                    />
                  </div>

                  <div className="sm:col-span-4">
                    <label className="text-xs font-semibold text-slate-700 mb-1 block">Date of Work</label>
                    <input 
                      type="date" 
                      value={item.dateOfWork} 
                      onChange={(e) => updateItem(index, 'dateOfWork', e.target.value)} 
                      className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-base sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#003580] min-h-[44px]" 
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 lg:grid-cols-12 gap-3 items-end">
                  <div className="col-span-1 lg:col-span-2">
                    <label className="text-xs font-semibold text-slate-700 mb-1 block">Quantity</label>
                    <input 
                      type="number" 
                      inputMode="decimal"
                      step="0.5" 
                      min="0"
                      placeholder="1"
                      value={item.quantity === 0 ? '' : item.quantity} 
                      onChange={(e) => updateItem(index, 'quantity', e.target.value === '' ? 0 : parseFloat(e.target.value) || 0)} 
                      className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-base sm:text-sm text-center font-mono font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#003580] min-h-[44px]" 
                    />
                  </div>

                  <div className="col-span-1 lg:col-span-2">
                    <label className="text-xs font-semibold text-slate-700 mb-1 block">Unit</label>
                    <select
                      value={item.unit || 'item'}
                      onChange={(e) => updateItem(index, 'unit', e.target.value)}
                      className="w-full bg-white border border-slate-200 rounded-xl pl-3 pr-7 py-2 text-base sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#003580] min-h-[44px]"
                    >
                      {INVOICE_UNIT_OPTIONS.map(opt => (
                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                      ))}
                    </select>
                  </div>

                  <div className="col-span-2 sm:col-span-1 lg:col-span-2">
                    <label className="text-xs font-semibold text-slate-700 mb-1 block whitespace-nowrap">
                      {itemVatIncluded ? 'Price (incl. VAT)' : 'Price (excl. VAT)'}
                    </label>
                    <input 
                      type="number" 
                      inputMode="decimal"
                      step="0.01" 
                      min="0"
                      placeholder="0"
                      value={item.unitPrice === 0 ? '' : item.unitPrice} 
                      onChange={(e) => updateItem(index, 'unitPrice', e.target.value === '' ? 0 : parseFloat(e.target.value) || 0)} 
                      className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-base sm:text-sm text-right font-mono font-bold text-slate-900 placeholder:text-slate-400 placeholder:font-normal focus:outline-none focus:ring-2 focus:ring-[#003580] min-h-[44px]" 
                    />
                  </div>

                  <div className="col-span-2 sm:col-span-1 lg:col-span-3">
                    <span className="text-xs font-semibold text-slate-700 mb-1 block">Price Basis</span>
                    <div className="grid grid-cols-2 rounded-xl border border-slate-200 bg-white p-0.5 min-h-[44px]" role="group" aria-label="Item VAT pricing mode">
                      <button
                        type="button"
                        aria-pressed={!itemVatIncluded}
                        onClick={() => updateItem(index, 'vatIncluded', false)}
                        className={`px-2 py-1.5 rounded-lg text-[11px] font-semibold transition whitespace-nowrap ${
                          !itemVatIncluded
                            ? 'bg-[#003580] text-white shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Excl. VAT
                      </button>
                      <button
                        type="button"
                        aria-pressed={itemVatIncluded}
                        onClick={() => updateItem(index, 'vatIncluded', true)}
                        className={`px-2 py-1.5 rounded-lg text-[11px] font-semibold transition whitespace-nowrap ${
                          itemVatIncluded
                            ? 'bg-[#003580] text-white shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Incl. VAT
                      </button>
                    </div>
                  </div>

                  <div className="col-span-2 lg:col-span-3">
                    <label className="text-xs font-semibold text-slate-700 mb-1 block">VAT Rate (ALV)</label>
                    <select 
                      value={item.vatRate} 
                      onChange={(e) => updateItem(index, 'vatRate', parseFloat(e.target.value))} 
                      className="w-full bg-white border border-slate-200 rounded-xl pl-3 pr-8 py-2 text-base sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#003580] min-h-[44px]"
                    >
                      {getVatOptionsWithLegacy(invoice.invoiceDate, item.vatRate).map((opt) => (
                        <option key={opt.rate} value={opt.rate}>{opt.shortLabel}</option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* Row Total & Delete button */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/60 text-xs">
                <div className="font-mono text-slate-600 tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span>Net {formatFinnishCurrency(lineTotals.netTotal)}</span>
                  <span className="text-slate-300">·</span>
                  <span>+VAT {formatFinnishCurrency(lineTotals.vatAmount)}</span>
                  <span className="text-slate-300">·</span>
                  <strong className="font-bold text-slate-900">Gross {formatFinnishCurrency(lineTotals.grossTotal)}</strong>
                </div>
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
            );
          })}

          {invoice.items.length === 0 && (
            <div className="py-8 text-center text-slate-400 text-xs border border-dashed border-slate-200 rounded-xl">
              No line items. Click the button below to add goods or services.
            </div>
          )}
        </div>

        <button 
          onClick={addItem} 
          className="flex items-center text-[#003580] hover:text-[#002255] font-semibold text-xs transition min-h-[40px]"
        >
          <Plus size={16} className="mr-1" />
          <span>Add Line Item</span>
        </button>
      </div>

      {/* Collapsible Live Payment QR / Barcode Preview */}
      <details className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        <summary className="px-4 sm:px-6 py-3.5 cursor-pointer flex items-center justify-between gap-2 text-xs font-bold text-[#003580] uppercase tracking-wider hover:bg-slate-50 transition min-h-[48px] select-none">
          <span className="flex items-center gap-2">
            {isFiBank ? <Barcode size={16} /> : <QrCode size={16} />}
            <span>5. Payment Code Preview (QR / Barcode)</span>
          </span>
          <span className="text-[11px] font-medium normal-case text-slate-500">
            {isFiBank ? 'FI Barcode + EPC QR' : 'EU SEPA QR (EPC069-12)'}
          </span>
        </summary>
        <div className="px-4 sm:px-6 pb-5 pt-1">
          <PaymentCodePanel invoice={invoice} />
        </div>
      </details>

      {/* Summary & Save Action Bar */}
      <div className="bg-[#EDF4FC]/80 rounded-2xl p-5 sm:p-6 border border-[#BFDBFE] space-y-4">
        <div className="flex flex-col md:flex-row justify-between items-stretch md:items-center gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex justify-between text-xs text-slate-600">
              <span>Total (excl. VAT / net):</span>
              <span className="font-mono font-medium tabular-nums ml-4">{formatFinnishCurrency(totals.exclVat)}</span>
            </div>
            {totals.byRate.map(row => (
              <div key={row.vatRate} className="flex justify-between text-xs text-slate-600">
                <span>VAT {formatFinnishPercent(row.vatRate)} (base {formatFinnishCurrency(row.taxableBase)}):</span>
                <span className="font-mono font-medium tabular-nums ml-4">{formatFinnishCurrency(row.vatAmount)}</span>
              </div>
            ))}
            {totals.byRate.length === 0 && (
              <div className="flex justify-between text-xs text-slate-600">
                <span>Total VAT:</span>
                <span className="font-mono font-medium tabular-nums ml-4">{formatFinnishCurrency(totals.vat)}</span>
              </div>
            )}
            <div className="flex justify-between text-base font-bold text-slate-900 pt-1 border-t border-[#BFDBFE]">
              <span>Total Payable:</span>
              <span className="font-mono text-[#003580] tabular-nums ml-4">{formatFinnishCurrency(totals.total)}</span>
            </div>
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 pt-2 md:pt-0">
            <button 
              onClick={handleSave} 
              className="flex-1 md:flex-initial flex items-center justify-center px-5 py-2.5 bg-white text-[#003580] font-semibold text-xs rounded-xl hover:bg-slate-50 transition shadow-xs border border-slate-200 min-h-[44px]"
            >
              <Save size={16} className="mr-1.5" /> 
              <span>{isEditingMode ? 'Update Invoice' : 'Save Invoice'}</span>
            </button>
            <button 
              onClick={() => handleExport(false)} 
              className="flex-1 md:flex-initial flex items-center justify-center px-5 py-2.5 bg-[#003580] hover:bg-[#002868] text-white font-semibold text-xs rounded-xl transition shadow-xs min-h-[44px]"
              title={
                archiveStatus.state === 'connected'
                  ? `Saves directly into ${archiveLayout.invoicesPath} in "${archiveStatus.dirName}"`
                  : 'Downloads PDF to your browser Downloads folder'
              }
            >
              <Download size={16} className="mr-1.5" /> 
              <span>{archiveStatus.state === 'connected' ? 'Save PDF to Archive' : 'Download PDF'}</span>
            </button>
          </div>
        </div>

        {/* Archive Folder status & cue row */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#BFDBFE]/70 text-[11px] text-slate-600">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <ArchiveFolderBadge
              variant="compact"
              year={invoiceYear}
              contextHint="Connect your shared Archive Folder to save invoice PDFs straight into <Year>/01_Invoices/."
              onStatusFeedback={(text, type) => setPdfFeedback({ text, type: type === 'success' ? 'success' : 'info' })}
            />
            <span>
              {archiveStatus.state === 'connected'
                ? <>PDF saves to <code className="font-mono font-semibold text-slate-800">{archiveLayout.invoicesPath}</code>.</>
                : archiveStatus.state === 'needs_permission'
                  ? 'Reconnect folder to save directly, or click Download PDF.'
                  : 'PDF goes to your browser Downloads folder.'}
            </span>
          </div>
          {archiveStatus.state === 'connected' && (
            <button
              type="button"
              onClick={() => handleExport(true)}
              className="text-[#003580] font-semibold hover:underline min-h-[32px]"
            >
              Download copy instead
            </button>
          )}
        </div>

        {pdfFeedback && (
          <div className={`p-2.5 rounded-xl border text-xs font-medium flex items-center gap-2 ${
            pdfFeedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-white border-blue-200 text-[#003580]'
          }`}>
            <CheckCircle2 size={14} className="shrink-0" />
            <span>{pdfFeedback.text}</span>
          </div>
        )}
      </div>
    </div>
  );
};

export default InvoiceForm;
