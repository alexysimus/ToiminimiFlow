import React, { useEffect, useState } from 'react';
import { 
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer 
} from 'recharts';
import { 
  TrendingUp, TrendingDown, Wallet, FileText, Receipt, 
  Copy, Trash2, Search, Eye, X, Download, Calendar, 
  CreditCard, Tag, ArrowRight, ExternalLink, Edit3, CheckCircle2, 
  Circle, Clock, History, Plus, ShieldCheck, HelpCircle, ArrowUpRight,
  ChevronRight, Check, Info, FolderOpen
} from 'lucide-react';
import { storageService } from '../services/storageService';
import { receiptFileService } from '../services/receiptFileService';
import { veroTaxEngine, resolveTaxYearConfig, getTaxRatesForYear, DEFAULT_FINANCIAL_YEAR, VERO_LINKS } from '../services/veroTaxEngine';
import { todayPlainDateIso } from '../services/finnishCalendar';
import { calculateInvoiceItemTotals, calculateInvoiceTotals } from '../services/invoiceCalculations';
import { generateInvoicePDF } from '../services/pdfService';
import { PrepaymentGuideModal } from './PrepaymentGuideModal';
import { SalesSettlementModal } from './SalesSettlementModal';
import { TextReveal } from './ui/TextReveal';
import { BottomSheet } from './ui/BottomSheet';
import { PaymentCodePanel } from './ui/PaymentCodePanel';
import { 
  formatFinnishCurrency, formatFinnishDate, formatFinnishPercent, formatFinnishNumber, formatFinnishIban, formatFinnishReference, formatInvoiceUnit 
} from '../services/formatUtils';
import { 
  Invoice, Expense, SalesSettlement, Tab, AuditLogEntry, TaxSettings, IncomeCalculationMode 
} from '../types';
import { calendarService } from '../services/calendarService';

interface DashboardProps {
  onNavigate: (tab: Tab) => void;
}

export const Dashboard: React.FC<DashboardProps> = ({ onNavigate }) => {
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [settlements, setSettlements] = useState<SalesSettlement[]>([]);
  const [taxSettings, setTaxSettings] = useState<TaxSettings>(storageService.getTaxSettings());
  
  // Controls & Toggles
  const [vatViewMode, setVatViewMode] = useState<'vat_0' | 'vat_incl'>('vat_0');
  const [incomeMode, setIncomeMode] = useState<IncomeCalculationMode>(taxSettings.incomeMode || 'all_issued');
  const [isCalculationBreakdownOpen, setIsCalculationBreakdownOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'invoices' | 'expenses' | 'settlements'>('invoices');
  const [search, setSearch] = useState('');
  const [invoiceFilter, setInvoiceFilter] = useState<'all' | 'unpaid' | 'paid'>('all');
  
  // Modals
  const [selectedItem, setSelectedItem] = useState<{ item: Invoice | Expense | SalesSettlement, type: 'invoice' | 'expense' | 'settlement' } | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [isPrepaymentGuideOpen, setIsPrepaymentGuideOpen] = useState(false);
  const [isSettlementModalOpen, setIsSettlementModalOpen] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [isCalendarDownloaded, setIsCalendarDownloaded] = useState(false);
  const [isDeadlineBannerDismissed, setIsDeadlineBannerDismissed] = useState(false);
  const [pdfToast, setPdfToast] = useState<{ text: string; savedToArchive: boolean } | null>(null);

  const handleInvoicePdf = async (inv: Invoice) => {
    const res = await generateInvoicePDF(inv);
    setPdfToast({
      text: res.savedToArchive
        ? `Saved PDF to ${res.relativePath || res.fileName}`
        : `Downloaded ${res.fileName}`,
      savedToArchive: res.savedToArchive,
    });
    setTimeout(() => setPdfToast(null), 4000);
  };
  const [copiedReceiptPath, setCopiedReceiptPath] = useState(false);
  const [receiptFeedback, setReceiptFeedback] = useState<string | null>(null);
  const [activeCardIndex, setActiveCardIndex] = useState(0);
  const carouselRef = React.useRef<HTMLDivElement>(null);

  const handleCarouselScroll = () => {
    if (!carouselRef.current) return;
    const { scrollLeft, clientWidth } = carouselRef.current;
    if (clientWidth > 0) {
      const idx = Math.round(scrollLeft / (clientWidth * 0.85));
      setActiveCardIndex(Math.min(3, Math.max(0, idx)));
    }
  };

  const scrollToIndex = (idx: number) => {
    if (!carouselRef.current) return;
    const itemWidth = carouselRef.current.clientWidth * 0.86;
    carouselRef.current.scrollTo({ left: idx * itemWidth, behavior: 'smooth' });
    setActiveCardIndex(idx);
  };

  useEffect(() => {
    refreshData();
    const handleYearChanged = () => refreshData();
    window.addEventListener('toiminimi-year-changed', handleYearChanged);
    return () => window.removeEventListener('toiminimi-year-changed', handleYearChanged);
  }, []);

  const refreshData = () => {
    setInvoices(storageService.getInvoices());
    setExpenses(storageService.getExpenses());
    setSettlements(storageService.getSalesSettlements());
    const settings = storageService.getTaxSettings();
    setTaxSettings(settings);
    if (settings.incomeMode && settings.incomeMode !== incomeMode) {
      setIncomeMode(settings.incomeMode);
    }
  };

  const handleYearChange = (year: number) => {
    storageService.saveFinancialYearPreference(year);
    setTaxSettings((prev) => ({ ...prev, financialYear: year }));
  };

  const handleIncomeModeChange = (mode: IncomeCalculationMode) => {
    if (mode === incomeMode) return;
    setIncomeMode(mode);
    const updated = { ...taxSettings, incomeMode: mode };
    storageService.saveIncomeModePreference(mode);
    setTaxSettings(updated);
  };

  useEffect(() => {
    if (selectedItem) {
      setAuditLogs(storageService.getAuditLogs(selectedItem.item.id));
    }
  }, [selectedItem]);

  // Real-time Finnish Vero Tax & Accounting Engine
  const currentYear = taxSettings.financialYear || DEFAULT_FINANCIAL_YEAR;
  const calendarYear = new Date().getFullYear();
  const yearConfig = resolveTaxYearConfig(currentYear);
  const yearRates = yearConfig.rates;
  const mileageEntries = storageService.getMileageEntries();
  const homeOffice = storageService.getHomeOfficeDeduction(currentYear);
  const isHomeOfficeDefault = !storageService.isHomeOfficeConfigured(currentYear) && homeOffice.method === 'tier_1';

  const ledgerSummary = veroTaxEngine.calculateLedgerSummary(
    invoices,
    expenses,
    settlements,
    mileageEntries,
    homeOffice,
    taxSettings,
    incomeMode,
    currentYear
  );

  const displayedIncome = vatViewMode === 'vat_0' ? ledgerSummary.totalNetIncome : ledgerSummary.totalGrossIncome;
  const displayedExpense = vatViewMode === 'vat_0' ? ledgerSummary.totalDirectExpensesNet : ledgerSummary.totalExpensesGross;

  const deadlines = veroTaxEngine.generateDeadlines(
    taxSettings,
    currentYear,
    ledgerSummary.vatPayable,
    ledgerSummary.estimatedIncomeTax
  );

  const upcomingDeadlines = deadlines.filter(d => veroTaxEngine.getDaysRemaining(d.dueDate) >= 0);
  const nextDeadline = upcomingDeadlines.length > 0 ? upcomingDeadlines[0] : deadlines[0];
  const daysRemaining = nextDeadline ? veroTaxEngine.getDaysRemaining(nextDeadline.dueDate) : 0;
  const isOverdue = daysRemaining < 0;
  const isDueSoon = daysRemaining >= 0 && daysRemaining <= 14;

  // Quick Actions Handlers
  const handleTogglePaid = (e: React.MouseEvent, inv: Invoice) => {
    e.stopPropagation();
    const isNowPaid = !inv.isPaid;
    const { paidDate: existingPaidDate, ...rest } = inv;
    const updatedInvoice: Invoice = {
      ...rest,
      isPaid: isNowPaid,
      ...(isNowPaid ? { paidDate: existingPaidDate || todayPlainDateIso() } : {}),
    };
    storageService.saveInvoice(updatedInvoice);
    refreshData();
    if (selectedItem?.item.id === inv.id) {
      setSelectedItem({
        item: updatedInvoice,
        type: 'invoice'
      });
    }
  };

  const handleCopy = (id: string, type: 'invoice' | 'expense') => {
    localStorage.setItem(`flow_copy_${type}_id`, id);
    onNavigate(type === 'invoice' ? Tab.INVOICE : Tab.EXPENSE);
  };

  const handleEdit = (id: string, type: 'invoice' | 'expense') => {
    localStorage.setItem(`flow_edit_${type}_id`, id);
    setSelectedItem(null);
    onNavigate(type === 'invoice' ? Tab.INVOICE : Tab.EXPENSE);
  };

  const handleDelete = (id: string, type: 'invoice' | 'expense' | 'settlement') => {
    if (confirm(`Are you sure you want to delete this ${type}?`)) {
      if (type === 'invoice') storageService.deleteInvoice(id);
      else if (type === 'expense') storageService.deleteExpense(id);
      else storageService.deleteSalesSettlement(id);
      setSelectedItem(null);
      refreshData();
    }
  };

  // Filter lists
  const filteredInvoices = invoices.filter(inv => {
    const matchesSearch = inv.recipientName.toLowerCase().includes(search.toLowerCase()) || 
                          inv.invoiceNumber.includes(search);
    if (!matchesSearch) return false;
    if (invoiceFilter === 'unpaid') return !inv.isPaid;
    if (invoiceFilter === 'paid') return !!inv.isPaid;
    return true;
  }).sort((a, b) => b.invoiceDate.localeCompare(a.invoiceDate));

  const filteredExpenses = expenses.filter(exp => 
    exp.items.some(i => i.description.toLowerCase().includes(search.toLowerCase()))
  ).sort((a, b) => b.paymentDate.localeCompare(a.paymentDate));

  const filteredSettlements = settlements.filter(s =>
    s.provider.toLowerCase().includes(search.toLowerCase()) ||
    s.description.toLowerCase().includes(search.toLowerCase())
  ).sort((a, b) => b.date.localeCompare(a.date));

  return (
    <div className="space-y-4 md:space-y-6 animate-fadeIn max-w-6xl mx-auto">
      {pdfToast && (
        <div
          className={`p-3 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 shadow-xs ${
            pdfToast.savedToArchive
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-blue-50 border-blue-200 text-[#003580]'
          }`}
        >
          <span className="flex items-center gap-2 min-w-0 truncate">
            <CheckCircle2 size={15} className="shrink-0" />
            <span className="truncate">{pdfToast.text}</span>
          </span>
          <button
            type="button"
            onClick={() => setPdfToast(null)}
            className="p-1 opacity-60 hover:opacity-100 shrink-0"
            aria-label="Dismiss notification"
          >
            <X size={14} />
          </button>
        </div>
      )}
      {/* 1. TOP ACTION STRIP (Apple HIG Inset Hero Card) */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 md:p-5 shadow-xs flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="flex items-center space-x-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[#003580] text-white flex items-center justify-center font-bold text-base shadow-sm shrink-0">
            🇫🇮
          </div>
          <div className="min-w-0">
            <h1 className="text-base font-bold text-slate-900 tracking-tight truncate">Toiminimi Flow</h1>
            <p className="text-[11px] text-slate-500 font-medium truncate">Tax Year 1.1.{currentYear} - 31.12.{currentYear} · Finnish Tax Administration</p>
          </div>
        </div>

        {/* Primary Action Buttons (44px min touch target) */}
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
          <button 
            onClick={() => onNavigate(Tab.INVOICE)}
            className="flex-1 sm:flex-initial px-3.5 py-2.5 bg-[#003580] hover:bg-[#002868] text-white text-xs font-semibold rounded-xl shadow-xs transition flex items-center justify-center space-x-1.5 min-h-[44px]"
          >
            <Plus size={16} />
            <span className="whitespace-nowrap">New Invoice</span>
          </button>

          <button 
            onClick={() => onNavigate(Tab.EXPENSE)}
            className="flex-1 sm:flex-initial px-3.5 py-2.5 bg-white hover:bg-slate-50 text-slate-800 border border-slate-200 text-xs font-semibold rounded-xl shadow-2xs transition flex items-center justify-center space-x-1.5 min-h-[44px]"
          >
            <Receipt size={16} className="text-slate-500" />
            <span className="whitespace-nowrap">Add Expense</span>
          </button>

          <button 
            onClick={() => setIsSettlementModalOpen(true)}
            className="w-full sm:w-auto px-3.5 py-2.5 bg-white hover:bg-slate-50 text-slate-800 border border-slate-200 text-xs font-semibold rounded-xl shadow-2xs transition flex items-center justify-center space-x-1.5 min-h-[44px]"
          >
            <CreditCard size={16} className="text-[#003580]" />
            <span className="whitespace-nowrap">Record Settlement</span>
          </button>
        </div>
      </div>

      {/* 2. GRACEFUL TAX DEADLINE ALERT BANNER */}
      {nextDeadline && !isDeadlineBannerDismissed && (
        <div className={`rounded-2xl border p-4 sm:p-5 shadow-xs transition ${
          isOverdue 
            ? 'bg-rose-50/90 border-rose-200 text-rose-950'
            : isDueSoon 
              ? 'bg-amber-50/90 border-amber-200 text-amber-950'
              : 'bg-white border-slate-200/80 text-slate-900'
        }`}>
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-start space-x-3 min-w-0">
              <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                isOverdue 
                  ? 'bg-rose-600 text-white' 
                  : isDueSoon 
                    ? 'bg-amber-600 text-white' 
                    : 'bg-[#003580] text-white'
              }`}>
                <Calendar size={18} />
              </div>
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] uppercase font-bold tracking-wider opacity-70">
                    Tax Calendar · Due Date Reminder
                  </span>
                  {isOverdue ? (
                    <span className="text-[11px] font-bold text-rose-700 bg-rose-100/80 px-2 py-0.5 rounded">
                      Overdue ({Math.abs(daysRemaining)} days ago)
                    </span>
                  ) : isDueSoon ? (
                    <span className="text-[11px] font-bold text-amber-800 bg-amber-100/80 px-2 py-0.5 rounded">
                      Due soon · {daysRemaining} days left
                    </span>
                  ) : (
                    <span className="text-[11px] font-medium text-slate-500">
                      {daysRemaining} days remaining
                    </span>
                  )}
                </div>
                <h3 className="text-sm sm:text-base font-bold tracking-tight truncate">
                  {nextDeadline.title}
                </h3>
                <p className="text-xs opacity-80 leading-relaxed max-w-xl">
                  Due date: <strong className="font-mono">{formatFinnishDate(nextDeadline.dueDate)}</strong>
                  {nextDeadline.estimatedAmount !== undefined && nextDeadline.estimatedAmount > 0 && (
                    <> · Estimated tax payable: <strong className="font-mono tabular-nums">{formatFinnishCurrency(nextDeadline.estimatedAmount)}</strong></>
                  )}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto justify-between sm:justify-end pt-3 sm:pt-0 border-t sm:border-t-0 border-slate-200/50">
              <div className="flex items-center gap-2 flex-1 sm:flex-initial">
                <button
                  onClick={() => {
                    calendarService.exportTaxCalendar(deadlines, currentYear);
                    setIsCalendarDownloaded(true);
                    setTimeout(() => setIsCalendarDownloaded(false), 3000);
                  }}
                  className="flex-1 sm:flex-initial px-3.5 py-2.5 text-xs font-semibold bg-white hover:bg-slate-50 active:scale-[0.98] text-slate-700 border border-slate-200 rounded-xl transition flex items-center justify-center space-x-1.5 shadow-2xs min-h-[44px]"
                  title="Download and sync tax deadlines into your calendar"
                >
                  {isCalendarDownloaded ? (
                    <>
                      <Check size={15} className="text-emerald-600" />
                      <span className="text-emerald-700">Calendar Saved!</span>
                    </>
                  ) : (
                    <>
                      <Download size={15} className="text-slate-500" />
                      <span>Sync Calendar (.ics)</span>
                    </>
                  )}
                </button>

                <button
                  onClick={() => onNavigate(Tab.TAXES)}
                  className="flex-1 sm:flex-initial px-4 py-2.5 text-xs font-semibold bg-[#003580] hover:bg-[#002868] active:scale-[0.98] text-white rounded-xl transition flex items-center justify-center space-x-1.5 shadow-2xs min-h-[44px]"
                >
                  <span>Tax Center</span>
                  <ArrowRight size={15} />
                </button>
              </div>

              <button
                onClick={() => setIsDeadlineBannerDismissed(true)}
                className="w-11 h-11 text-slate-400 hover:text-slate-700 active:scale-95 rounded-full hover:bg-slate-100 transition flex items-center justify-center shrink-0"
                title="Dismiss reminder for now"
                aria-label="Dismiss"
              >
                <X size={18} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 3. THE TOIMINIMI TAX SAFE (Apple HIG Metric Cards with Tabular Numerals) */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-6 shadow-xs space-y-4 sm:space-y-6">
        <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="min-w-0">
            <span className="text-[11px] font-bold text-[#003580] uppercase tracking-wider block">
              Tax Year 1.1.{currentYear} - 31.12.{currentYear} · Verohallinto Rules
            </span>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight truncate">Toiminimi Tax Safe</h2>
          </div>

          {/* Mode Controls: VAT & Accounting Inflows */}
          <div className="flex flex-wrap items-center gap-2 self-stretch lg:self-auto">
            {/* Income Calculation Mode Toggle (Cash vs Accrual) */}
            <div className="flex items-center space-x-1 bg-slate-100 p-1 rounded-xl flex-1 sm:flex-initial justify-center" title="Finnish Accounting Act: Single-entry sole traders can recognize revenue upon receipt in bank (maksuperusteinen) or upon invoice issuance (suoriteperusteinen)">
              <button
                onClick={() => handleIncomeModeChange('all_issued')}
                className={`flex-1 sm:flex-initial px-3 py-1.5 text-xs font-semibold rounded-lg transition min-h-[36px] flex items-center justify-center space-x-1 ${
                  incomeMode === 'all_issued'
                    ? 'bg-white text-[#003580] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span>All Invoiced</span>
              </button>
              <button
                onClick={() => handleIncomeModeChange('paid_only')}
                className={`flex-1 sm:flex-initial px-3 py-1.5 text-xs font-semibold rounded-lg transition min-h-[36px] flex items-center justify-center space-x-1 ${
                  incomeMode === 'paid_only'
                    ? 'bg-white text-[#003580] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span>Paid Only (Cash)</span>
              </button>
            </div>

            {/* Interactive VAT Toggle (44px min touch target) */}
            <div className="flex items-center space-x-1 bg-slate-100 p-1 rounded-xl flex-1 sm:flex-initial justify-center">
              <button
                onClick={() => setVatViewMode('vat_0')}
                className={`flex-1 sm:flex-initial px-3 py-1.5 text-xs font-semibold rounded-lg transition min-h-[36px] flex items-center justify-center ${
                  vatViewMode === 'vat_0'
                    ? 'bg-white text-[#003580] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                VAT 0% (Net)
              </button>
              <button
                onClick={() => setVatViewMode('vat_incl')}
                className={`flex-1 sm:flex-initial px-3 py-1.5 text-xs font-semibold rounded-lg transition min-h-[36px] flex items-center justify-center ${
                  vatViewMode === 'vat_incl'
                    ? 'bg-white text-[#003580] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Incl. VAT (Gross)
              </button>
            </div>
          </div>
        </div>

        {/* Provisional Tax Year Notice (unpublished future year or archived fallback) */}
        {yearConfig.status === 'fallback' && (
          <div className="px-3.5 py-2.5 bg-amber-50/90 border border-amber-200 rounded-xl text-xs text-amber-950 flex items-start sm:items-center gap-2">
            <Info size={15} className="text-amber-700 shrink-0 mt-0.5 sm:mt-0" />
            <span className="leading-relaxed">
              {currentYear > yearConfig.effectiveFromYear ? (
                <>Tax rates for <strong>{currentYear}</strong> are not published yet. Showing <strong>{yearConfig.effectiveFromYear}</strong> rates as an estimate.</>
              ) : (
                <>Tax rates for <strong>{currentYear}</strong> are outside the verified archive. Showing <strong>{yearConfig.effectiveFromYear}</strong> rates as an estimate.</>
              )}
            </span>
          </div>
        )}

        {/* Active Tax Year Advisory (when viewing a prior year) */}
        {currentYear < calendarYear && (
          <div className="px-3.5 py-2.5 bg-[#EDF4FC]/80 border border-[#BFDBFE] rounded-xl text-xs text-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-start sm:items-center gap-2 min-w-0">
              <Info size={15} className="text-[#003580] shrink-0 mt-0.5 sm:mt-0" />
              <span className="leading-relaxed">
                Viewing <strong>Tax Year {currentYear}</strong> ({formatFinnishPercent(yearRates.entrepreneurDeductionRate * 100)} entrepreneur deduction). Your {currentYear} records stay safely under {currentYear} when you switch.
              </span>
            </div>
            <button
              type="button"
              onClick={() => handleYearChange(calendarYear)}
              className="text-xs font-semibold text-[#003580] hover:underline shrink-0 text-left sm:text-right min-h-[32px]"
            >
              Switch to {calendarYear} ({formatFinnishPercent(getTaxRatesForYear(calendarYear).entrepreneurDeductionRate * 100)}) →
            </button>
          </div>
        )}

        {/* Cash-basis pending receipt advisory */}
        {incomeMode === 'paid_only' && ledgerSummary.unpaidInvoicesCount > 0 && (
          <div className="px-3.5 py-2.5 bg-amber-50/80 border border-amber-200/80 rounded-xl text-xs text-amber-900 flex items-center justify-between gap-2">
            <div className="flex items-center space-x-2 min-w-0">
              <Clock size={15} className="text-amber-700 shrink-0" />
              <span className="truncate">
                Cash-basis active: <strong>{ledgerSummary.unpaidInvoicesCount} unpaid invoice(s)</strong> ({formatFinnishCurrency(ledgerSummary.unpaidGrossAmount)}) are excluded until payment is received.
              </span>
            </div>
            <button
              onClick={() => handleIncomeModeChange('all_issued')}
              className="text-xs font-semibold text-amber-800 hover:underline shrink-0"
            >
              Count all
            </button>
          </div>
        )}

        {/* Mobile Metric Swipeable Carousel (Visible on <640px) */}
        <div className="sm:hidden space-y-2">
          <div 
            ref={carouselRef}
            onScroll={handleCarouselScroll}
            className="flex overflow-x-auto snap-x snap-mandatory scrollbar-none gap-3 -mx-4 px-4 pb-1"
          >
            {/* Card 1: Total Revenue */}
            <div className="w-[82vw] shrink-0 snap-center p-4 bg-slate-50 border border-slate-200/80 rounded-2xl space-y-1.5 shadow-2xs">
              <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider block truncate">
                Net Sales ({vatViewMode === 'vat_0' ? 'VAT 0 %' : 'Incl. VAT'})
              </span>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 tracking-tight">
                {formatFinnishCurrency(displayedIncome)}
              </div>
              <p className="text-xs text-slate-500">
                {incomeMode === 'paid_only' 
                  ? `${ledgerSummary.paidInvoicesCount} paid invoices · ${ledgerSummary.settlementsCount} settlements`
                  : `${ledgerSummary.invoicesCount} invoices · ${ledgerSummary.settlementsCount} settlements`}
              </p>
            </div>

            {/* Card 2: Total Expenses */}
            <div className="w-[82vw] shrink-0 snap-center p-4 bg-slate-50 border border-slate-200/80 rounded-2xl space-y-1.5 shadow-2xs">
              <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider block truncate">
                Direct Expenses ({vatViewMode === 'vat_0' ? 'VAT 0 %' : 'Incl. VAT'})
              </span>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 tracking-tight">
                {formatFinnishCurrency(displayedExpense)}
              </div>
              <p className="text-xs text-slate-500">
                {ledgerSummary.expensesCount} receipts recorded
              </p>
            </div>

            {/* Card 3: Net Profit */}
            <div className="w-[82vw] shrink-0 snap-center p-4 bg-[#EDF4FC] border border-[#BFDBFE] rounded-2xl space-y-1.5 shadow-2xs">
              <span className="text-xs font-bold text-[#003580] uppercase tracking-wider block truncate">
                Operating Profit
              </span>
              <div className="text-2xl font-bold font-mono tabular-nums text-[#003580] tracking-tight">
                {formatFinnishCurrency(ledgerSummary.operatingProfitNet)}
              </div>
              <p className="text-xs text-slate-600">
                Taxable: {formatFinnishCurrency(ledgerSummary.taxableBusinessIncome)}
              </p>
            </div>

            {/* Card 4: Safe Take-Home Pay */}
            <div className="w-[82vw] shrink-0 snap-center p-4 bg-emerald-50 border border-emerald-200 rounded-2xl space-y-1.5 shadow-2xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-emerald-800 uppercase tracking-wider block truncate">
                  Safe to Withdraw
                </span>
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse shrink-0 ml-1"></span>
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-emerald-700 tracking-tight">
                {formatFinnishCurrency(ledgerSummary.safeToWithdraw)}
              </div>
              <p className="text-xs text-emerald-800 font-medium">
                Safe estimate for private withdrawal
              </p>
            </div>
          </div>

          {/* Carousel Dot Indicators */}
          <div className="flex items-center justify-center space-x-1.5 pt-1">
            {[0, 1, 2, 3].map((idx) => (
              <button
                key={idx}
                onClick={() => scrollToIndex(idx)}
                aria-label={`Scroll to metric ${idx + 1}`}
                className={`transition-all duration-200 rounded-full ${
                  activeCardIndex === idx 
                    ? 'w-5 h-2 bg-[#003580]' 
                    : 'w-2 h-2 bg-slate-300 hover:bg-slate-400'
                }`}
              />
            ))}
          </div>
        </div>

        {/* Desktop / Tablet Grid (Hidden on Mobile) */}
        <div className="hidden sm:grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Card 1: Total Revenue */}
          <div className="p-4 bg-slate-50/70 border border-slate-200/70 rounded-2xl space-y-1.5 min-w-0">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider block truncate">
              Net Sales / Turnover ({vatViewMode === 'vat_0' ? 'VAT 0 %' : 'Incl. VAT'})
            </span>
            <div className="text-2xl xl:text-3xl font-bold font-mono tabular-nums text-slate-900 tracking-tight truncate">
              {formatFinnishCurrency(displayedIncome)}
            </div>
            <p className="text-xs text-slate-500 truncate">
              {incomeMode === 'paid_only' 
                ? `${ledgerSummary.paidInvoicesCount} paid invoices · ${ledgerSummary.settlementsCount} settlements`
                : `${ledgerSummary.invoicesCount} invoices · ${ledgerSummary.settlementsCount} settlements`}
            </p>
          </div>

          {/* Card 2: Total Expenses */}
          <div className="p-4 bg-slate-50/70 border border-slate-200/70 rounded-2xl space-y-1.5 min-w-0">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider block truncate">
              Direct Expenses ({vatViewMode === 'vat_0' ? 'VAT 0 %' : 'Incl. VAT'})
            </span>
            <div className="text-2xl xl:text-3xl font-bold font-mono tabular-nums text-slate-900 tracking-tight truncate">
              {formatFinnishCurrency(displayedExpense)}
            </div>
            <p className="text-xs text-slate-500 truncate">
              {ledgerSummary.expensesCount} receipts recorded
            </p>
          </div>

          {/* Card 3: Net Profit */}
          <div className="p-4 bg-[#EDF4FC] border border-[#BFDBFE] rounded-2xl space-y-1.5 min-w-0">
            <span className="text-xs font-bold text-[#003580] uppercase tracking-wider block truncate">
              Operating Profit (Result)
            </span>
            <div className="text-2xl xl:text-3xl font-bold font-mono tabular-nums text-[#003580] tracking-tight truncate">
              {formatFinnishCurrency(ledgerSummary.operatingProfitNet)}
            </div>
            <p className="text-xs text-slate-600 truncate">
              Taxable: {formatFinnishCurrency(ledgerSummary.taxableBusinessIncome)}
            </p>
          </div>

          {/* Card 4: Safe Take-Home Pay */}
          <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl space-y-1.5 min-w-0">
            <div className="flex items-center justify-between min-w-0">
              <span className="text-xs font-bold text-emerald-800 uppercase tracking-wider block truncate">
                Safe to Withdraw
              </span>
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse shrink-0 ml-1"></span>
            </div>
            <div className="text-2xl xl:text-3xl font-bold font-mono tabular-nums text-emerald-700 tracking-tight truncate">
              {formatFinnishCurrency(ledgerSummary.safeToWithdraw)}
            </div>
            <p className="text-xs text-emerald-800 font-medium truncate">
              Safe estimate for private withdrawal
            </p>
          </div>
        </div>

        {/* Tax Reserve Strip (How much to hold back in bank!) */}
        <div className="p-4 bg-slate-900 text-white rounded-2xl flex flex-col md:flex-row md:items-center justify-between gap-3 shadow-sm">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center space-x-2">
              <ShieldCheck className="text-blue-400 shrink-0" size={18} />
              <span className="text-xs font-bold uppercase tracking-wider text-blue-200">
                Tax Safe Reserve: Keep in bank account for tax deadlines
              </span>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              Total tax buffer to retain for Tax Administration: <strong className="font-mono tabular-nums text-white text-sm whitespace-nowrap">{formatFinnishCurrency(ledgerSummary.totalTaxReserve)}</strong>
              <span className="hidden sm:inline text-slate-400"> (VAT: {formatFinnishCurrency(ledgerSummary.vatPayable)} · Prepayments: {formatFinnishCurrency(ledgerSummary.estimatedIncomeTax)})</span>
            </p>
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
            <button
              onClick={() => setIsCalculationBreakdownOpen(!isCalculationBreakdownOpen)}
              className="flex-1 sm:flex-initial px-3 py-2 bg-white/10 hover:bg-white/20 text-white text-xs font-semibold rounded-xl transition flex items-center justify-center space-x-1.5 min-h-[40px]"
            >
              <Info size={14} />
              <span>{isCalculationBreakdownOpen ? 'Hide Math' : 'How is this calculated?'}</span>
            </button>

            <button
              onClick={() => setIsPrepaymentGuideOpen(true)}
              className="flex-1 sm:flex-initial px-3 py-2 bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold rounded-xl transition flex items-center justify-center space-x-1.5 min-h-[40px]"
            >
              <HelpCircle size={14} />
              <span>Prepayment Guide</span>
            </button>

            <button
              onClick={() => onNavigate(Tab.TAXES)}
              className="w-full sm:w-auto px-3 py-2 bg-white/10 hover:bg-white/20 text-white text-xs font-semibold rounded-xl transition flex items-center justify-center space-x-1 min-h-[40px]"
            >
              <span>Tax Deadlines</span>
              <ArrowRight size={13} />
            </button>
          </div>
        </div>

        {/* Step-by-Step Mathematical Transparency Breakdown */}
        {isCalculationBreakdownOpen && (
          <div className="p-4 sm:p-5 bg-slate-50/90 rounded-2xl border border-slate-200/80 space-y-4 animate-fadeIn text-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-2 border-b border-slate-200/80 gap-1">
              <span className="font-bold text-slate-800 uppercase tracking-wider text-[11px] flex items-center space-x-1.5">
                <span className="w-2 h-2 rounded-full bg-[#003580]"></span>
                <span>Tax Safe Engine {currentYear} · Calculation Formula</span>
              </span>
              <span className="text-[11px] text-slate-500 font-mono">
                Mode: {incomeMode === 'paid_only' ? 'Cash basis (Maksuperuste)' : 'Accrual basis (Suoriteperuste)'}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Step 1: Inflows & Direct Expenses */}
              <div className="bg-white p-4 rounded-xl border border-slate-200/70 space-y-2.5 shadow-2xs">
                <span className="font-bold text-slate-900 block text-xs border-b border-slate-100 pb-1">
                  1. Net Sales & Direct Expenses
                </span>
                <div className="flex justify-between text-slate-600">
                  <span>Customer Invoices (ALV 0 %):</span>
                  <span className="font-mono font-bold text-slate-900 tabular-nums">{formatFinnishCurrency(ledgerSummary.invoiceNetTurnover)}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Payment Gateway / POS Settlements (ALV 0 %):</span>
                  <span className="font-mono font-bold text-slate-900 tabular-nums">{formatFinnishCurrency(ledgerSummary.settlementNetTurnover)}</span>
                </div>
                {ledgerSummary.grantsAndSubsidies > 0 && (
                  <div className="flex justify-between text-slate-600">
                    <span>Grants and subsidies (Saadut tuet, ALV 0 %):</span>
                    <span className="font-mono font-bold text-slate-900 tabular-nums">{formatFinnishCurrency(ledgerSummary.grantsAndSubsidies)}</span>
                  </div>
                )}
                <div className="flex justify-between text-rose-600 pt-1.5 border-t border-slate-100">
                  <span>Materials and supplies (Aineet ja tarvikkeet):</span>
                  <span className="font-mono font-bold tabular-nums">- {formatFinnishCurrency(ledgerSummary.materialsSuppliesNet)}</span>
                </div>
                <div className="flex justify-between text-rose-600">
                  <span>Other deductible expenses (Muut kulut):</span>
                  <span className="font-mono font-bold tabular-nums">- {formatFinnishCurrency(ledgerSummary.operatingExpensesNet)}</span>
                </div>
                <div className="flex justify-between text-[#003580] font-bold pt-2 border-t border-slate-200">
                  <span>Operating Profit (Liiketulos):</span>
                  <span className="font-mono text-sm tabular-nums">{formatFinnishCurrency(ledgerSummary.operatingProfitNet)}</span>
                </div>
              </div>

              {/* Step 2: Additional Deductions & Tax Buffers */}
              <div className="bg-white p-4 rounded-xl border border-slate-200/70 space-y-2.5 shadow-2xs">
                <span className="font-bold text-slate-900 block text-xs border-b border-slate-100 pb-1">
                  2. Form 5 Deductions, Taxes & Cash Bridge
                </span>
                <div className="flex justify-between gap-2 text-emerald-700">
                  <span>Driver's log ({formatFinnishNumber(ledgerSummary.mileageKm, 0, 1)} km):</span>
                  <span className="font-mono font-bold tabular-nums shrink-0">- {formatFinnishCurrency(ledgerSummary.mileageDeduction)}</span>
                </div>
                <div className="flex justify-between gap-2 text-emerald-700">
                  <span className="min-w-0">
                    Workspace deduction (Työhuonevähennys)
                    {isHomeOfficeDefault && ledgerSummary.homeOfficeDeduction > 0 && (
                      <button
                        type="button"
                        onClick={() => onNavigate(Tab.DEDUCTIONS)}
                        className="ml-1.5 text-[11px] font-semibold text-[#003580] underline hover:text-[#002868]"
                      >
                        Tier 1 default · Edit
                      </button>
                    )}
                    :
                  </span>
                  <span className="font-mono font-bold tabular-nums shrink-0">- {formatFinnishCurrency(ledgerSummary.homeOfficeDeduction)}</span>
                </div>
                <div className="flex justify-between gap-2 text-slate-800 font-semibold pt-1.5 border-t border-slate-100">
                  <span>Business result before deduction:</span>
                  <span className="font-mono tabular-nums shrink-0">{formatFinnishCurrency(ledgerSummary.businessResult)}</span>
                </div>
                <div className="flex justify-between gap-2 text-emerald-700">
                  <span>Automatic {formatFinnishPercent(yearRates.entrepreneurDeductionRate * 100)} Entrepreneur deduction (Yrittäjävähennys):</span>
                  <span className="font-mono font-bold tabular-nums shrink-0">- {formatFinnishCurrency(ledgerSummary.yrittajaVahennys)}</span>
                </div>
                <div className="flex justify-between gap-2 text-slate-900 font-bold pt-1.5 border-t border-slate-100">
                  <span>Taxable Business Income (Form 5 base):</span>
                  <span className="font-mono tabular-nums shrink-0">{formatFinnishCurrency(ledgerSummary.taxableBusinessIncome)}</span>
                </div>
                <div className="flex justify-between gap-2 text-amber-700">
                  <span>Estimated Prepayments ({formatFinnishPercent(taxSettings.personalTaxRate)}):</span>
                  <span className="font-mono font-bold tabular-nums shrink-0">- {formatFinnishCurrency(ledgerSummary.estimatedIncomeTax)}</span>
                </div>
                <div className="flex justify-between gap-2 text-blue-700">
                  <span>VAT Balance Payable to Vero:</span>
                  <span className="font-mono font-bold tabular-nums shrink-0">- {formatFinnishCurrency(ledgerSummary.vatPayable)}</span>
                </div>

                {/* Cash Bridge: Explains Safe to Withdraw clearly even when invoices are unpaid */}
                <div className="pt-2 border-t border-slate-200 space-y-1.5">
                  <div className="flex justify-between gap-2 text-slate-600 text-[11px]">
                    <span>Cash collected in bank (paid, incl. VAT):</span>
                    <span className="font-mono font-semibold text-slate-800 tabular-nums shrink-0">{formatFinnishCurrency(ledgerSummary.actualCashCollectedGross)}</span>
                  </div>
                  <div className="flex justify-between gap-2 text-slate-600 text-[11px]">
                    <span>Expenses paid (incl. VAT):</span>
                    <span className="font-mono font-semibold text-rose-600 tabular-nums shrink-0">- {formatFinnishCurrency(ledgerSummary.totalExpensesGross)}</span>
                  </div>
                  <div className="flex justify-between gap-2 text-slate-600 text-[11px]">
                    <span>Tax Safe Reserve (Prepayments + VAT):</span>
                    <span className="font-mono font-semibold text-slate-800 tabular-nums shrink-0">- {formatFinnishCurrency(ledgerSummary.totalTaxReserve)}</span>
                  </div>
                  <div className="flex justify-between gap-2 text-emerald-800 font-bold pt-2 border-t border-emerald-200/70 bg-emerald-50/70 p-2 rounded-lg">
                    <span>Safe to Withdraw (for private withdrawal):</span>
                    <span className="font-mono text-sm tabular-nums shrink-0">{formatFinnishCurrency(ledgerSummary.safeToWithdraw)}</span>
                  </div>
                  {incomeMode === 'all_issued' && ledgerSummary.unpaidInvoicesCount > 0 && (
                    <p className="text-[11px] text-amber-800 leading-relaxed pt-0.5">
                      {ledgerSummary.unpaidInvoicesCount} unpaid invoice(s) ({formatFinnishCurrency(ledgerSummary.unpaidGrossAmount)}) are included in profit above but excluded from bank cash until marked paid.
                    </p>
                  )}
                </div>
              </div>
            </div>

            <p className="text-[11px] text-slate-500 leading-relaxed italic">
              * Note: Safe to withdraw equals collected bank cash (paid invoices, settlements net of fees, and grants) minus paid expenses and your mandatory Tax Safe Reserve (VAT + income tax buffer). Always leave the Tax Safe Reserve untouched for tax deadlines.
            </p>
          </div>
        )}
      </div>

      {/* 3. TRANSACTIONS & RECORDS CONTAINER */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        {/* Controls Bar: Segmented Tabs & Search */}
        <div className="p-3.5 sm:p-4 border-b border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-3">
          {/* Segmented Control */}
          <div className="flex items-center bg-slate-100 p-1 rounded-xl self-stretch md:self-auto overflow-x-auto">
            <button
              onClick={() => setActiveTab('invoices')}
              className={`flex-1 md:flex-initial px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-lg transition whitespace-nowrap min-h-[40px] ${
                activeTab === 'invoices' ? 'bg-white text-[#003580] shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Invoices ({invoices.length})
            </button>
            <button
              onClick={() => setActiveTab('expenses')}
              className={`flex-1 md:flex-initial px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-lg transition whitespace-nowrap min-h-[40px] ${
                activeTab === 'expenses' ? 'bg-white text-[#003580] shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Expenses ({expenses.length})
            </button>
            <button
              onClick={() => setActiveTab('settlements')}
              className={`flex-1 md:flex-initial px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-lg transition whitespace-nowrap min-h-[40px] ${
                activeTab === 'settlements' ? 'bg-white text-[#003580] shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Settlements ({settlements.length})
            </button>
          </div>

          {/* Search Input & Status Filters */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <div className="relative flex-1 sm:w-64">
              <Search className="absolute left-3.5 top-3 text-slate-400" size={16} />
              <input
                type="text"
                placeholder="Search by customer, invoice #, item..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-10 pr-3 py-2 text-base sm:text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-800 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#003580] min-h-[42px]"
              />
            </div>

            {activeTab === 'invoices' && (
              <div className="flex items-center space-x-1 self-center">
                {(['all', 'unpaid', 'paid'] as const).map((filter) => (
                  <button
                    key={filter}
                    onClick={() => setInvoiceFilter(filter)}
                    className={`px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-lg transition min-h-[40px] ${
                      invoiceFilter === filter
                        ? 'bg-[#003580] text-white shadow-xs'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {filter === 'all' ? 'All' : filter === 'unpaid' ? 'Unpaid' : 'Paid'}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* --- VIEW 1: DESKTOP TABLE (Hidden on Mobile) --- */}
        <div className="hidden md:block overflow-x-auto">
          {activeTab === 'invoices' && (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-400 uppercase text-[11px] font-semibold tracking-wider">
                  <th className="py-3 px-4">Invoice</th>
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-4">Due Date</th>
                  <th className="py-3 px-4 text-right">Amount (incl. VAT)</th>
                  <th className="py-3 px-4 text-center">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredInvoices.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-400">
                      No invoices found. Create your first invoice by clicking "New Invoice".
                    </td>
                  </tr>
                ) : (
                  filteredInvoices.map((inv) => {
                    const gross = calculateInvoiceTotals(inv).total;
                    const invYear = veroTaxEngine.extractYear(inv.invoiceDate);
                    const isCrossYear = invYear !== currentYear;
                    return (
                      <tr 
                        key={inv.id} 
                        onClick={() => setSelectedItem({ item: inv, type: 'invoice' })}
                        className="hover:bg-slate-50/80 transition cursor-pointer"
                      >
                        <td className="py-3.5 px-4 font-mono font-bold text-slate-900 whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <span>#{inv.invoiceNumber}</span>
                            {isCrossYear && (
                              <span
                                className="px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-600 font-sans text-[11px] font-semibold"
                                title={`Invoice dated in tax year ${invYear}`}
                              >
                                {invYear}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 font-semibold text-slate-800 max-w-xs min-w-0">
                          <TextReveal text={inv.recipientName} label="Customer" />
                        </td>
                        <td className="py-3.5 px-4 text-slate-600 font-mono whitespace-nowrap">
                          {formatFinnishDate(inv.dueDate)}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono font-bold text-slate-900 tabular-nums whitespace-nowrap">
                          {formatFinnishCurrency(gross)}
                        </td>
                        <td className="py-3.5 px-4 text-center">
                          <button
                            onClick={(e) => handleTogglePaid(e, inv)}
                            className={`px-2.5 py-1 rounded-full text-[11px] font-bold transition min-h-[28px] ${
                              inv.isPaid 
                                ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100' 
                                : 'bg-amber-50 text-amber-700 hover:bg-amber-100'
                            }`}
                          >
                            {inv.isPaid ? 'PAID' : 'UNPAID'}
                          </button>
                        </td>
                        <td className="py-3.5 px-4 text-right space-x-1" onClick={(e) => e.stopPropagation()}>
                          <button
                            onClick={() => handleInvoicePdf(inv)}
                            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition min-h-[32px] min-w-[32px] inline-flex items-center justify-center"
                            title="Save / Download PDF"
                          >
                            <Download size={15} />
                          </button>
                          <button
                            onClick={() => handleCopy(inv.id, 'invoice')}
                            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition min-h-[32px] min-w-[32px] inline-flex items-center justify-center"
                            title="Copy"
                          >
                            <Copy size={15} />
                          </button>
                          <button
                            onClick={() => handleEdit(inv.id, 'invoice')}
                            className="p-1.5 text-slate-400 hover:text-[#003580] hover:bg-slate-100 rounded-lg transition min-h-[32px] min-w-[32px] inline-flex items-center justify-center"
                            title="Edit"
                          >
                            <Edit3 size={15} />
                          </button>
                          <button
                            onClick={() => handleDelete(inv.id, 'invoice')}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-slate-100 rounded-lg transition min-h-[32px] min-w-[32px] inline-flex items-center justify-center"
                            title="Delete"
                          >
                            <Trash2 size={15} />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          )}

          {activeTab === 'expenses' && (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-400 uppercase text-[11px] font-semibold tracking-wider">
                  <th className="py-3 px-4">Payment Date</th>
                  <th className="py-3 px-4">Description</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4 text-right">Amount (incl. VAT)</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredExpenses.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-slate-400">
                      No expenses recorded. Add an expense by clicking "Add Expense".
                    </td>
                  </tr>
                ) : (
                  filteredExpenses.map((exp) => {
                    const total = exp.items.reduce((s, i) => s + i.amount, 0);
                    const desc = exp.items.map(i => i.description).join(', ') || 'Receipt';
                    return (
                      <tr 
                        key={exp.id} 
                        onClick={() => setSelectedItem({ item: exp, type: 'expense' })}
                        className="hover:bg-slate-50/80 transition cursor-pointer"
                      >
                        <td className="py-3.5 px-4 font-mono text-slate-600 whitespace-nowrap">
                          {formatFinnishDate(exp.paymentDate)}
                        </td>
                        <td className="py-3.5 px-4 font-semibold text-slate-900 max-w-xs min-w-0">
                          <TextReveal text={desc} label="Description" />
                        </td>
                        <td className="py-3.5 px-4 text-slate-500 whitespace-nowrap">
                          {exp.items[0]?.category.split('(')[0] || 'Expense'}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono font-bold text-slate-900 tabular-nums whitespace-nowrap">
                          {formatFinnishCurrency(total)}
                        </td>
                        <td className="py-3.5 px-4 text-right space-x-1" onClick={(e) => e.stopPropagation()}>
                          <button
                            onClick={() => handleCopy(exp.id, 'expense')}
                            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition min-h-[32px] min-w-[32px] inline-flex items-center justify-center"
                            title="Copy"
                          >
                            <Copy size={15} />
                          </button>
                          <button
                            onClick={() => handleEdit(exp.id, 'expense')}
                            className="p-1.5 text-slate-400 hover:text-[#003580] hover:bg-slate-100 rounded-lg transition min-h-[32px] min-w-[32px] inline-flex items-center justify-center"
                            title="Edit"
                          >
                            <Edit3 size={15} />
                          </button>
                          <button
                            onClick={() => handleDelete(exp.id, 'expense')}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-slate-100 rounded-lg transition min-h-[32px] min-w-[32px] inline-flex items-center justify-center"
                            title="Delete"
                          >
                            <Trash2 size={15} />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          )}

          {activeTab === 'settlements' && (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-400 uppercase text-[11px] font-semibold tracking-wider">
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Payment Gateway</th>
                  <th className="py-3 px-4">Description</th>
                  <th className="py-3 px-4 text-right">Gross Sales</th>
                  <th className="py-3 px-4 text-right">Fee (Expense)</th>
                  <th className="py-3 px-4 text-right">Net Payout</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredSettlements.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-400">
                      No sales settlements recorded.
                    </td>
                  </tr>
                ) : (
                  filteredSettlements.map((s) => (
                    <tr 
                      key={s.id} 
                      onClick={() => setSelectedItem({ item: s, type: 'settlement' })}
                      className="hover:bg-slate-50/80 transition cursor-pointer"
                    >
                      <td className="py-3.5 px-4 font-mono text-slate-600 whitespace-nowrap">
                        {formatFinnishDate(s.date)}
                      </td>
                      <td className="py-3.5 px-4 font-bold text-[#003580] whitespace-nowrap">
                        {s.provider}
                      </td>
                      <td className="py-3.5 px-4 text-slate-600 max-w-xs min-w-0">
                        <TextReveal text={s.description} label="Description" />
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-slate-900 tabular-nums whitespace-nowrap">
                        {formatFinnishCurrency(s.grossAmount)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-slate-500 tabular-nums whitespace-nowrap">
                        {formatFinnishCurrency(s.feeAmount)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono font-bold text-emerald-700 tabular-nums whitespace-nowrap">
                        {formatFinnishCurrency(s.netAmount)}
                      </td>
                      <td className="py-3.5 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                        <button
                          onClick={() => handleDelete(s.id, 'settlement')}
                          className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-slate-100 rounded-lg transition min-h-[32px] min-w-[32px] inline-flex items-center justify-center"
                          title="Delete"
                        >
                          <Trash2 size={15} />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>

        {/* --- VIEW 2: MOBILE INSET GROUPED LIST CARDS (Visible on Mobile < 768px) --- */}
        <div className="block md:hidden divide-y divide-slate-100">
          {activeTab === 'invoices' && (
            filteredInvoices.length === 0 ? (
              <div className="py-12 px-4 text-center text-slate-400 text-sm">
                No invoices yet. Tap "New Invoice" above.
              </div>
            ) : (
              filteredInvoices.map((inv) => {
                const gross = calculateInvoiceTotals(inv).total;
                return (
                  <div
                    key={inv.id}
                    onClick={() => setSelectedItem({ item: inv, type: 'invoice' })}
                    className="p-4 active:bg-slate-50 transition cursor-pointer space-y-3"
                  >
                    <div className="flex items-center justify-between min-w-0">
                      <div className="flex items-center space-x-2 min-w-0">
                        <span className="font-mono font-bold text-xs text-[#003580] bg-blue-50 px-2.5 py-1 rounded-lg shrink-0">
                          #{inv.invoiceNumber}
                        </span>
                        {veroTaxEngine.extractYear(inv.invoiceDate) !== currentYear && (
                          <span className="px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[11px] font-semibold shrink-0">
                            {veroTaxEngine.extractYear(inv.invoiceDate)}
                          </span>
                        )}
                        <span className="font-bold text-sm text-slate-900 truncate">
                          {inv.recipientName || 'Unnamed Customer'}
                        </span>
                      </div>
                      <span className="font-mono font-bold text-base text-slate-900 tabular-nums whitespace-nowrap shrink-0 ml-2">
                        {formatFinnishCurrency(gross)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <div className="flex items-center space-x-2">
                        <span>Due date:</span>
                        <span className="font-mono text-slate-700 font-medium">{formatFinnishDate(inv.dueDate)}</span>
                      </div>
                      <button
                        onClick={(e) => handleTogglePaid(e, inv)}
                        className={`px-3 py-1 rounded-full text-xs font-bold transition min-h-[32px] ${
                          inv.isPaid 
                            ? 'bg-emerald-50 text-emerald-700' 
                            : 'bg-amber-50 text-amber-700'
                        }`}
                      >
                        {inv.isPaid ? 'PAID' : 'UNPAID'}
                      </button>
                    </div>

                    <div className="flex items-center justify-end space-x-2 pt-2 border-t border-slate-100" onClick={(e) => e.stopPropagation()}>
                      <button
                        onClick={() => handleInvoicePdf(inv)}
                        className="px-3 py-2 text-slate-700 bg-slate-100 hover:bg-slate-200 active:scale-[0.98] rounded-xl text-xs font-semibold flex items-center space-x-1.5 min-h-[44px]"
                      >
                        <Download size={15} />
                        <span>PDF</span>
                      </button>
                      <button
                        onClick={() => handleEdit(inv.id, 'invoice')}
                        className="px-3.5 py-2 text-[#003580] bg-blue-50 hover:bg-blue-100 active:scale-[0.98] rounded-xl text-xs font-semibold flex items-center space-x-1.5 min-h-[44px]"
                      >
                        <Edit3 size={15} />
                        <span>Edit</span>
                      </button>
                      <button
                        onClick={() => handleDelete(inv.id, 'invoice')}
                        className="p-2.5 text-rose-500 bg-rose-50 hover:bg-rose-100 active:scale-[0.98] rounded-xl transition min-h-[44px] min-w-[44px] flex items-center justify-center"
                        title="Delete"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                );
              })
            )
          )}

          {activeTab === 'expenses' && (
            filteredExpenses.length === 0 ? (
              <div className="py-12 px-4 text-center text-slate-400 text-sm">
                No expenses yet. Tap "Add Expense" above.
              </div>
            ) : (
              filteredExpenses.map((exp) => {
                const total = exp.items.reduce((s, i) => s + i.amount, 0);
                const desc = exp.items.map(i => i.description).join(', ') || 'Receipt';
                return (
                  <div
                    key={exp.id}
                    onClick={() => setSelectedItem({ item: exp, type: 'expense' })}
                    className="p-4 active:bg-slate-50 transition cursor-pointer space-y-3"
                  >
                    <div className="flex items-center justify-between min-w-0">
                      <div className="min-w-0 pr-2">
                        <span className="font-bold text-sm text-slate-900 block truncate">
                          {desc}
                        </span>
                        <span className="text-xs text-slate-500">
                          {exp.items[0]?.category.split('(')[0] || 'Expense'}
                        </span>
                      </div>
                      <span className="font-mono font-bold text-base text-slate-900 tabular-nums whitespace-nowrap shrink-0">
                        {formatFinnishCurrency(total)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-xs text-slate-500 pt-1 border-t border-slate-50">
                      <div className="flex items-center space-x-1.5 font-mono text-slate-600">
                        <span>Payment Date:</span>
                        <span className="font-medium text-slate-800">{formatFinnishDate(exp.paymentDate)}</span>
                      </div>
                      <div className="flex items-center space-x-2" onClick={(e) => e.stopPropagation()}>
                        <button
                          onClick={() => handleEdit(exp.id, 'expense')}
                          className="px-3.5 py-2 text-[#003580] bg-blue-50 hover:bg-blue-100 active:scale-[0.98] rounded-xl text-xs font-semibold flex items-center space-x-1.5 min-h-[44px]"
                        >
                          <Edit3 size={15} />
                          <span>Edit</span>
                        </button>
                        <button
                          onClick={() => handleDelete(exp.id, 'expense')}
                          className="p-2.5 text-rose-500 bg-rose-50 hover:bg-rose-100 active:scale-[0.98] rounded-xl transition min-h-[44px] min-w-[44px] flex items-center justify-center"
                          title="Delete"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )
          )}

          {activeTab === 'settlements' && (
            filteredSettlements.length === 0 ? (
              <div className="py-12 px-4 text-center text-slate-400 text-sm">
                No sales settlements recorded.
              </div>
            ) : (
              filteredSettlements.map((s) => (
                <div
                  key={s.id}
                  onClick={() => setSelectedItem({ item: s, type: 'settlement' })}
                  className="p-4 active:bg-slate-50 transition cursor-pointer space-y-2.5"
                >
                  <div className="flex items-center justify-between min-w-0">
                    <div className="min-w-0 pr-2">
                      <span className="font-bold text-sm text-[#003580] block truncate">
                        {s.provider}
                      </span>
                      <span className="text-xs text-slate-500 truncate block">
                        {s.description}
                      </span>
                    </div>
                    <div className="text-right whitespace-nowrap shrink-0">
                      <span className="font-mono font-bold text-base text-emerald-700 tabular-nums block">
                        {formatFinnishCurrency(s.netAmount)}
                      </span>
                      <span className="text-xs text-slate-400 font-mono">
                        Gross {formatFinnishCurrency(s.grossAmount)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-xs text-slate-500 pt-1 border-t border-slate-50">
                    <span className="font-mono font-medium text-slate-700">{formatFinnishDate(s.date)}</span>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDelete(s.id, 'settlement');
                      }}
                      className="p-2.5 text-rose-500 bg-rose-50 hover:bg-rose-100 active:scale-[0.98] rounded-xl transition min-h-[44px] min-w-[44px] flex items-center justify-center"
                      title="Delete"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
              ))
            )
          )}
        </div>
      </div>

      {/* 4. APPLE-GRADE DETAIL INSPECTOR SHEET / MODAL */}
      <BottomSheet
        isOpen={!!selectedItem}
        onClose={() => setSelectedItem(null)}
        title={selectedItem?.type === 'invoice' ? `Invoice #${(selectedItem.item as Invoice).invoiceNumber}` : selectedItem?.type === 'expense' ? 'Expense Record' : (selectedItem?.item as SalesSettlement)?.provider || 'Details'}
        subtitle={selectedItem?.type === 'invoice' ? 'Invoice details and actions' : selectedItem?.type === 'expense' ? 'Receipt and expense details' : 'Settlement details'}
      >
        {selectedItem && (
          <div className="space-y-4">

            {/* Invoice Specific Detailed Inspector */}
            {selectedItem.type === 'invoice' && (() => {
              const inv = selectedItem.item as Invoice;
              const invTotals = calculateInvoiceTotals(inv);
              const gross = invTotals.total;
              return (
                <div className="space-y-4 text-xs">
                  {/* Big Number Card */}
                  <div className="p-4 bg-[#EDF4FC] rounded-2xl border border-[#BFDBFE] flex items-center justify-between">
                    <div className="space-y-1">
                      <span className="text-[11px] font-bold text-[#003580] uppercase tracking-wider block">Total Amount Due</span>
                      <div className="text-2xl font-bold font-mono text-[#003580] tabular-nums">
                        {formatFinnishCurrency(gross)}
                      </div>
                      <div className="text-[11px] font-mono text-slate-600 tabular-nums">
                        Net {formatFinnishCurrency(invTotals.exclVat)} · VAT {formatFinnishCurrency(invTotals.vat)}
                      </div>
                    </div>
                    <button
                      onClick={(e) => handleTogglePaid(e, inv)}
                      className={`px-3 py-1.5 rounded-full text-xs font-bold transition min-h-[36px] ${
                        inv.isPaid ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {inv.isPaid ? 'PAID' : 'UNPAID'}
                    </button>
                  </div>

                  {/* Metadata Inset List */}
                  <div className="bg-slate-50 rounded-2xl p-4 space-y-2 border border-slate-200/70">
                    <div className="flex justify-between items-start">
                      <span className="text-slate-500">Customer:</span>
                      <span className="font-semibold text-slate-900 text-right max-w-[220px]">
                        <TextReveal text={inv.recipientName} label="Customer" />
                      </span>
                    </div>
                    {inv.recipientBusinessId && (
                      <div className="flex justify-between">
                        <span className="text-slate-500">Business ID (Y-tunnus):</span>
                        <span className="font-mono text-slate-900">{inv.recipientBusinessId}</span>
                      </div>
                    )}
                    <div className="flex justify-between">
                      <span className="text-slate-500">Invoice Date:</span>
                      <span className="font-mono text-slate-900">{formatFinnishDate(inv.invoiceDate)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Due Date:</span>
                      <span className="font-mono font-bold text-slate-900">{formatFinnishDate(inv.dueDate)}</span>
                    </div>
                    {inv.referenceNumber && (
                      <div className="flex justify-between items-center">
                        <span className="text-slate-500">Reference Number:</span>
                        <TextReveal text={formatFinnishReference(inv.referenceNumber)} label="Reference Number" isMonospace copyable />
                      </div>
                    )}
                    {inv.senderIban && (
                      <div className="flex justify-between items-center">
                        <span className="text-slate-500">Bank Account (IBAN):</span>
                        <TextReveal text={formatFinnishIban(inv.senderIban)} label="Bank Account (IBAN)" isMonospace copyable />
                      </div>
                    )}
                  </div>

                  {/* Line Items Breakdown */}
                  <div className="space-y-2">
                    <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">Line Items ({inv.items.length})</span>
                    <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
                      {inv.items.map((item, idx) => {
                        const lineTotals = calculateInvoiceItemTotals(item, invTotals.vatIncluded);
                        return (
                        <div key={idx} className="p-3 flex justify-between items-start text-xs">
                          <div className="min-w-0 pr-2">
                            <span className="font-semibold text-slate-800 block truncate">{item.description}</span>
                            <span className="text-[11px] text-slate-500">{item.quantity} {formatInvoiceUnit(item.unit)} · VAT {formatFinnishPercent(item.vatRate)}</span>
                          </div>
                          <span className="font-mono font-bold text-slate-900 tabular-nums whitespace-nowrap">
                            {formatFinnishCurrency(lineTotals.grossTotal)}
                          </span>
                        </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Payment QR / Barcode & 1-Click Copy */}
                  <PaymentCodePanel invoice={inv} />

                  {/* Actions */}
                  <div className="flex items-center space-x-2 pt-2">
                    <button
                      onClick={() => handleInvoicePdf(inv)}
                      className="flex-1 py-2.5 bg-[#003580] hover:bg-[#002868] text-white rounded-xl font-semibold flex items-center justify-center space-x-1.5 min-h-[44px]"
                    >
                      <Download size={15} />
                      <span>Save / Download PDF</span>
                    </button>
                    <button
                      onClick={() => handleEdit(inv.id, 'invoice')}
                      className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl font-semibold flex items-center justify-center space-x-1.5 min-h-[44px]"
                    >
                      <Edit3 size={15} />
                      <span>Edit</span>
                    </button>
                  </div>
                </div>
              );
            })()}

            {/* Expense Detailed Inspector */}
            {selectedItem.type === 'expense' && (() => {
              const exp = selectedItem.item as Expense;
              const total = exp.items.reduce((s, i) => s + i.amount, 0);
              return (
                <div className="space-y-4 text-xs">
                  <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 flex items-center justify-between">
                    <div>
                      <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">Total Amount</span>
                      <div className="text-2xl font-bold font-mono text-slate-900 tabular-nums">
                        {formatFinnishCurrency(total)}
                      </div>
                    </div>
                    <span className="text-xs font-mono text-slate-500">{formatFinnishDate(exp.paymentDate)}</span>
                  </div>

                  <div className="space-y-2">
                    <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">Expense Line Items</span>
                    <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
                      {exp.items.map((i, idx) => (
                        <div key={idx} className="p-3 flex justify-between items-center text-xs">
                          <div>
                            <span className="font-semibold text-slate-800 block">{i.description}</span>
                            <span className="text-[11px] text-slate-500">{i.category} · VAT {i.vatRate || 25.5}%</span>
                          </div>
                          <span className="font-mono font-bold text-slate-900 tabular-nums">
                            {formatFinnishCurrency(i.amount)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {exp.receiptUrl && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">Receipt Voucher</span>
                        <span className="text-[11px] text-slate-400 font-mono">0 MB stored</span>
                      </div>
                      <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2.5">
                        <div className="flex items-center space-x-2 min-w-0">
                          <FileText size={15} className="text-[#003580] shrink-0" />
                          <span className="font-mono text-xs text-slate-800 truncate" title={exp.receiptUrl}>
                            {exp.receiptUrl}
                          </span>
                        </div>

                        <div className="flex items-center space-x-2 pt-1 border-t border-slate-200/60">
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await receiptFileService.openReceiptReference(exp.receiptUrl);
                              if (!res.success) {
                                if (res.error === 'NO_DIRECTORY') {
                                  setReceiptFeedback('Link your receipts folder in Expenses to view local files in 1 click.');
                                } else if (res.error === 'FILE_NOT_FOUND') {
                                  setReceiptFeedback(`File "${receiptFileService.extractFileName(exp.receiptUrl || '')}" not found in folder.`);
                                } else {
                                  setReceiptFeedback('Path copied to clipboard.');
                                  await receiptFileService.copyReceiptPath(exp.receiptUrl || '');
                                  setCopiedReceiptPath(true);
                                  setTimeout(() => setCopiedReceiptPath(false), 2000);
                                }
                                setTimeout(() => setReceiptFeedback(null), 3500);
                              }
                            }}
                            className="flex-1 py-1.5 px-3 bg-[#003580] hover:bg-[#002868] text-white text-xs font-semibold rounded-lg transition flex items-center justify-center space-x-1.5 min-h-[36px]"
                          >
                            {exp.receiptUrl.startsWith('http') ? <ExternalLink size={13} /> : <Eye size={13} />}
                            <span>{exp.receiptUrl.startsWith('http') ? 'Open Link' : 'Open Receipt'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={async () => {
                              await receiptFileService.copyReceiptPath(exp.receiptUrl || '');
                              setCopiedReceiptPath(true);
                              setTimeout(() => setCopiedReceiptPath(false), 2000);
                            }}
                            className="py-1.5 px-3 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-semibold rounded-lg transition flex items-center justify-center space-x-1.5 min-h-[36px]"
                            title="Copy path or URL to clipboard"
                          >
                            {copiedReceiptPath ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
                            <span>{copiedReceiptPath ? 'Copied!' : 'Copy Path'}</span>
                          </button>
                        </div>

                        {receiptFeedback && (
                          <div className="p-2 bg-blue-50 border border-blue-200 rounded-lg text-[11px] text-[#003580] flex items-center space-x-1.5 animate-in fade-in">
                            <Info size={13} className="shrink-0" />
                            <span>{receiptFeedback}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="flex items-center space-x-2 pt-2">
                    <button
                      onClick={() => handleEdit(exp.id, 'expense')}
                      className="flex-1 py-2.5 bg-[#003580] hover:bg-[#002868] text-white rounded-xl font-semibold flex items-center justify-center space-x-1.5 min-h-[44px]"
                    >
                      <Edit3 size={15} />
                      <span>Edit</span>
                    </button>
                    <button
                      onClick={() => handleDelete(exp.id, 'expense')}
                      className="px-4 py-2.5 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-xl font-semibold flex items-center justify-center space-x-1.5 min-h-[44px]"
                    >
                      <Trash2 size={15} />
                      <span>Delete</span>
                    </button>
                  </div>
                </div>
              );
            })()}

            {/* Settlement Detailed Inspector */}
            {selectedItem.type === 'settlement' && (() => {
              const s = selectedItem.item as SalesSettlement;
              return (
                <div className="space-y-4 text-xs">
                  <div className="p-4 bg-emerald-50 rounded-2xl border border-emerald-200 flex items-center justify-between">
                    <div>
                      <span className="text-[11px] font-bold text-emerald-800 uppercase tracking-wider block">Net Payout to Bank</span>
                      <div className="text-2xl font-bold font-mono text-emerald-700 tabular-nums">
                        {formatFinnishCurrency(s.netAmount)}
                      </div>
                    </div>
                    <span className="text-xs font-mono text-slate-500">{formatFinnishDate(s.date)}</span>
                  </div>

                  <div className="bg-slate-50 rounded-2xl p-4 space-y-2 border border-slate-200/70">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Payment Provider:</span>
                      <span className="font-bold text-[#003580]">{s.provider}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Description:</span>
                      <span className="font-medium text-slate-800">{s.description}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Gross Sales:</span>
                      <span className="font-mono tabular-nums text-slate-900">{formatFinnishCurrency(s.grossAmount)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Gateway Fee (Deductible Expense):</span>
                      <span className="font-mono tabular-nums text-slate-500">{formatFinnishCurrency(s.feeAmount)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">VAT Rate:</span>
                      <span className="font-mono">{s.vatRate}%</span>
                    </div>
                  </div>

                  <button
                    onClick={() => handleDelete(s.id, 'settlement')}
                    className="w-full py-2.5 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-xl font-semibold flex items-center justify-center space-x-1.5 min-h-[44px]"
                  >
                    <Trash2 size={15} />
                    <span>Delete Settlement</span>
                  </button>
                </div>
              );
            })()}

            {/* Audit Logs */}
            {auditLogs.length > 0 && (
              <div className="space-y-1.5 pt-2 border-t border-slate-100 text-[11px]">
                <span className="font-bold text-slate-400 uppercase tracking-wider block">Audit History</span>
                {auditLogs.map(log => (
                  <div key={log.id} className="text-slate-500 flex items-center space-x-2">
                    <span className="font-mono text-slate-400">{formatFinnishDate(log.timestamp)}</span>
                    <span>{log.details}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </BottomSheet>

      {/* Global Modals */}
      <PrepaymentGuideModal
        isOpen={isPrepaymentGuideOpen}
        onClose={() => setIsPrepaymentGuideOpen(false)}
        currentTaxRate={taxSettings.personalTaxRate}
        financialYear={currentYear}
      />

      <SalesSettlementModal
        isOpen={isSettlementModalOpen}
        onClose={() => setIsSettlementModalOpen(false)}
        onSuccess={refreshData}
      />
    </div>
  );
};

export default Dashboard;
