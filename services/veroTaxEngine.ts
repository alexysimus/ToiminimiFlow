import { 
  Invoice, Expense, SalesSettlement, MileageEntry, HomeOfficeDeduction, 
  TaxSettings, Form5Breakdown, TaxDeadline, ExpenseCategory,
  LedgerSummary, IncomeCalculationMode
} from '../types';
import { calculateInvoiceTotals } from './invoiceCalculations';
import {
  extractPlainYear,
  diffPlainDateDays,
  todayPlainDateIso,
  shiftToNextFinnishBusinessDay,
  getLastFinnishBusinessDayOfJanuary,
  formatPlainDateIso,
  comparePlainDates,
} from './finnishCalendar';
import {
  DEFAULT_FINANCIAL_YEAR,
  LATEST_VERIFIED_YEAR,
  SUPPORTED_TAX_YEARS,
  TAX_YEARS,
  VERO_LINKS,
  getTaxRatesForYear,
  resolveTaxYearConfig,
  getVatRatesForDateOrYear,
  getVatOptionsWithLegacy,
  type YearTaxRates,
  type VatRateOption,
  type TaxYearConfig,
  type TaxYearHighlight,
  type TaxYearStatus,
} from './taxYears';

export {
  DEFAULT_FINANCIAL_YEAR,
  LATEST_VERIFIED_YEAR,
  SUPPORTED_TAX_YEARS,
  TAX_YEARS,
  VERO_LINKS,
  getTaxRatesForYear,
  resolveTaxYearConfig,
  getVatRatesForDateOrYear,
  getVatOptionsWithLegacy,
  type YearTaxRates,
  type VatRateOption,
  type TaxYearConfig,
  type TaxYearHighlight,
  type TaxYearStatus,
};

/**
 * Shift weekends and Finnish public holidays to the next Finnish business day.
 * Re-exported alias kept for readability in tax/deadline consumers.
 */
export const shiftWeekendToNextBusinessDay = shiftToNextFinnishBusinessDay;

/**
 * Returns the last Finnish business day of January for the given year.
 * Used for interest-free additional prepayment (lisäennakko) before Feb 1 interest starts.
 */
export const getLastWeekdayOfJanuary = getLastFinnishBusinessDayOfJanuary;

/**
 * Returns the next upcoming monthly VAT return deadline (12th of the second month,
 * shifted past weekends and Finnish public holidays).
 */
export function getNextMonthlyVatDueDate(year: number, today: Date | string = todayPlainDateIso()): string {
  const todayIso = typeof today === 'string'
    ? today
    : formatPlainDateIso({ year: today.getFullYear(), month: today.getMonth() + 1, day: today.getDate() });
  // Monthly deadlines for tax year `year` run from March `year` (Jan period) through February `year + 1` (Dec period)
  for (let periodMonth = 1; periodMonth <= 12; periodMonth++) {
    const dueMonthZeroBased = periodMonth + 1;
    const dueYear = year + Math.floor(dueMonthZeroBased / 12);
    const dueMonth = (dueMonthZeroBased % 12) + 1;
    const rawDue = formatPlainDateIso({ year: dueYear, month: dueMonth, day: 12 });
    const shifted = shiftToNextFinnishBusinessDay(rawDue);
    if (comparePlainDates(shifted, todayIso) >= 0) {
      return shifted;
    }
  }
  return shiftToNextFinnishBusinessDay(formatPlainDateIso({ year: year + 1, month: 2, day: 12 }));
}

export const veroTaxEngine = {
  /**
   * Timezone-safe year extractor from ISO date string (YYYY-MM-DD)
   */
  extractYear: (dateStr?: string): number => {
    return extractPlainYear(dateStr);
  },

  /**
   * Calculate Home Office Deduction amount based on chosen tier or actual expenses
   */
  getHomeOfficeAmount: (deduction?: HomeOfficeDeduction, year?: number): number => {
    if (!deduction) return 0;
    const rates = getTaxRatesForYear(year || deduction.year || DEFAULT_FINANCIAL_YEAR);
    if (deduction.method === 'tier_1') return rates.homeOfficeTier1;
    if (deduction.method === 'tier_2') return rates.homeOfficeTier2;
    if (deduction.method === 'tier_3') return rates.homeOfficeTier3;
    if (deduction.method === 'actual') return deduction.actualAmount || 0;
    return 0;
  },

  /**
   * Calculate Mileage deduction from all trip log entries for the year
   */
  getMileageDeductionTotal: (entries: MileageEntry[], year?: number): { totalKm: number; totalDeduction: number } => {
    const targetYear = year || DEFAULT_FINANCIAL_YEAR;
    const rates = getTaxRatesForYear(targetYear);
    const filtered = entries.filter(e => veroTaxEngine.extractYear(e.date) === targetYear);

    const totalKm = filtered.reduce((sum, e) => sum + (e.kilometers || 0), 0);
    const totalDeduction = filtered.reduce((sum, e) => {
      const baseRate = e.ratePerKm || rates.mileageRate;
      const passengerAdd = (e.passengers || 0) * rates.passengerRate;
      return sum + ((e.kilometers || 0) * (baseRate + passengerAdd));
    }, 0);

    return { totalKm, totalDeduction };
  },

  /**
   * Unified Single Source of Truth for Finnish Sole Trader Accounting (year-aware: 2026 & 2027+)
   */
  calculateLedgerSummary: (
    invoices: Invoice[],
    expenses: Expense[],
    settlements: SalesSettlement[],
    mileageEntries: MileageEntry[],
    homeOffice?: HomeOfficeDeduction,
    taxSettings?: TaxSettings,
    incomeMode: IncomeCalculationMode = 'all_issued',
    yearOverride?: number
  ): LedgerSummary => {
    const settings: TaxSettings = taxSettings || {
      vatPeriod: 'year',
      personalTaxRate: 13.0,
      prepaymentTaxAssessed: 0,
      financialYear: DEFAULT_FINANCIAL_YEAR
    };
    const financialYear = yearOverride || settings.financialYear || DEFAULT_FINANCIAL_YEAR;
    const yearRates = getTaxRatesForYear(financialYear);

    // 1. Filter entities by financial year (timezone-safe)
    const yearInvoices = invoices.filter(inv => veroTaxEngine.extractYear(inv.invoiceDate) === financialYear);
    const yearSettlements = settlements.filter(s => veroTaxEngine.extractYear(s.date) === financialYear);
    const yearExpenses = expenses.filter(exp => veroTaxEngine.extractYear(exp.paymentDate) === financialYear);

    // 2. Process Sales Invoices
    const invoicesCount = yearInvoices.length;
    let paidInvoicesCount = 0;
    let unpaidInvoicesCount = 0;
    let unpaidGrossAmount = 0;
    let paidInvoicesGross = 0;

    let invoiceNetTurnover = 0;
    let invoiceGrossTurnover = 0;
    let vatCollectedFromInvoices = 0;

    yearInvoices.forEach(inv => {
      const isPaid = Boolean(inv.isPaid);
      const invTotals = calculateInvoiceTotals(inv);
      const invGross = invTotals.total;
      const invNet = invTotals.exclVat;
      const invVat = invTotals.vat;

      if (isPaid) {
        paidInvoicesCount++;
        paidInvoicesGross += invGross;
      } else {
        unpaidInvoicesCount++;
        unpaidGrossAmount += invGross;
      }

      // Check whether to include this invoice in current turnover calculation based on incomeMode
      const shouldInclude = incomeMode === 'paid_only' ? isPaid : true;
      if (shouldInclude) {
        invoiceNetTurnover += invNet;
        invoiceGrossTurnover += invGross;
        vatCollectedFromInvoices += invVat;
      }
    });

    // 3. Process Card/Terminal/Platform Settlements (Zettle, SumUp, Stripe, Wolt)
    const settlementsCount = yearSettlements.length;
    let settlementNetTurnover = 0;
    let settlementGrossTurnover = 0;
    let settlementFees = 0;
    let vatCollectedFromSettlements = 0;

    yearSettlements.forEach(s => {
      const gross = s.grossAmount || 0;
      const fee = s.feeAmount || 0;
      const vatRate = s.vatRate || 0;
      const net = vatRate > 0 ? gross / (1 + (vatRate / 100)) : gross;
      const vat = gross - net;

      settlementGrossTurnover += gross;
      settlementNetTurnover += net;
      settlementFees += fee;
      vatCollectedFromSettlements += vat;
    });

    const turnoverNet = invoiceNetTurnover + settlementNetTurnover;
    const turnoverGross = invoiceGrossTurnover + settlementGrossTurnover;

    // 4. Process Expenses and Subsidies/Grants (Starttiraha)
    const expensesCount = yearExpenses.length;
    let grantsAndSubsidies = 0;
    let materialsSuppliesNet = 0;
    let operatingExpensesNet = settlementFees; // Payment gateway fees belong to Form 5 Other deductible expenses
    let totalExpensesGross = 0;
    let vatPaidOnPurchases = 0;

    yearExpenses.forEach(exp => {
      exp.items.forEach(item => {
        const amount = item.amount || 0;
        if (item.category === ExpenseCategory.GRANT) {
          // Grants (Starttiraha) are taxable business income (Form 5 Grants and subsidies), NOT deductible business expenses, ALV 0%
          grantsAndSubsidies += amount;
        } else {
          totalExpensesGross += amount;
          const vatRate = item.vatRate !== undefined ? item.vatRate : 0;
          const net = vatRate > 0 ? amount / (1 + (vatRate / 100)) : amount;
          const vat = amount - net;

          vatPaidOnPurchases += vat;

          if (item.category === ExpenseCategory.MATERIALS) {
            materialsSuppliesNet += net;
          } else {
            operatingExpensesNet += net;
          }
        }
      });
    });

    const totalDirectExpensesNet = materialsSuppliesNet + operatingExpensesNet;
    const totalGrossIncome = turnoverGross + grantsAndSubsidies;
    const totalNetIncome = turnoverNet + grantsAndSubsidies;

    // 5. Additional Deductions (Form 5: Mileage + Home Office)
    const { totalKm: mileageKm, totalDeduction: mileageDeduction } = veroTaxEngine.getMileageDeductionTotal(mileageEntries, financialYear);
    const homeOfficeDeduction = veroTaxEngine.getHomeOfficeAmount(homeOffice, financialYear);
    const totalLisavahennykset = mileageDeduction + homeOfficeDeduction;

    // 6. Business Results & Entrepreneur deduction (Yrittäjävähennys: 5 % in 2026, 5,5 % from 2027, calculated automatically by Vero)
    const operatingProfitNet = Math.max(0, totalNetIncome - totalDirectExpensesNet);
    const businessResult = Math.max(0, operatingProfitNet - totalLisavahennykset);
    const yrittajaVahennys = businessResult > 0 ? businessResult * yearRates.entrepreneurDeductionRate : 0;
    const taxableBusinessIncome = Math.max(0, businessResult - yrittajaVahennys);

    // 7. Value Added Tax (ALV)
    const vatCollected = vatCollectedFromInvoices + vatCollectedFromSettlements;
    const isVatExempt = settings.vatPeriod === 'exempt';
    const vatBalance = vatCollected - vatPaidOnPurchases;
    const vatPayable = isVatExempt ? 0 : Math.max(0, vatBalance);
    const vatRefundable = isVatExempt ? 0 : Math.max(0, -vatBalance);

    // 8. The Toiminimi Tax Safe (Verosuoja) & Cashflow
    const personalTaxRate = typeof settings.personalTaxRate === 'number' ? settings.personalTaxRate : 13.0;
    const estimatedIncomeTax = taxableBusinessIncome * (personalTaxRate / 100);
    const totalTaxReserve = vatPayable + estimatedIncomeTax;

    // Actual bank cashflow: gross money received into business bank minus gross expenses paid and fees
    const actualCashCollectedGross = (incomeMode === 'paid_only' ? invoiceGrossTurnover : paidInvoicesGross) 
      + settlementGrossTurnover - settlementFees + grantsAndSubsidies;
    const netCashInBank = Math.max(0, actualCashCollectedGross - totalExpensesGross);
    const safeToWithdraw = Math.max(0, netCashInBank - totalTaxReserve);

    const form5: Form5Breakdown = {
      turnoverNet,
      grantsAndSubsidies,
      materialsSupplies: materialsSuppliesNet,
      operatingExpenses: operatingExpensesNet,
      mileageDeduction,
      homeOfficeDeduction,
      totalLisavahennykset,
      businessResult,
      yrittajaVahennys,
      taxableBusinessIncome
    };

    return {
      financialYear,
      incomeMode,
      invoiceNetTurnover,
      settlementNetTurnover,
      turnoverNet,
      turnoverGross,
      grantsAndSubsidies,
      totalGrossIncome,
      totalNetIncome,
      materialsSuppliesNet,
      operatingExpensesNet,
      settlementFees,
      totalDirectExpensesNet,
      totalExpensesGross,
      mileageDeduction,
      mileageKm,
      homeOfficeDeduction,
      totalLisavahennykset,
      operatingProfitNet,
      businessResult,
      yrittajaVahennys,
      taxableBusinessIncome,
      vatCollected,
      vatPaidOnPurchases,
      vatBalance,
      vatPayable,
      vatRefundable,
      isVatExempt,
      estimatedIncomeTax,
      totalTaxReserve,
      actualCashCollectedGross,
      netCashInBank,
      safeToWithdraw,
      invoicesCount,
      paidInvoicesCount,
      unpaidInvoicesCount,
      unpaidGrossAmount,
      expensesCount,
      settlementsCount,
      form5
    };
  },

  /**
   * Break down financial data into Vero Form 5 (Lomake 5) tax lines
   */
  calculateForm5: (
    invoices: Invoice[],
    expenses: Expense[],
    settlements: SalesSettlement[],
    mileageEntries: MileageEntry[],
    homeOffice?: HomeOfficeDeduction,
    year: number = DEFAULT_FINANCIAL_YEAR,
    incomeMode: IncomeCalculationMode = 'all_issued'
  ): Form5Breakdown => {
    const summary = veroTaxEngine.calculateLedgerSummary(
      invoices,
      expenses,
      settlements,
      mileageEntries,
      homeOffice,
      { vatPeriod: 'year', personalTaxRate: 13.0, prepaymentTaxAssessed: 0, financialYear: year },
      incomeMode,
      year
    );
    return summary.form5;
  },

  /**
   * Helper to determine dynamic deadline status relative to today's local calendar date
   */
  resolveDeadlineStatus: (dueDateStr: string): 'upcoming' | 'due_soon' | 'overdue' => {
    const diffDays = veroTaxEngine.getDaysRemaining(dueDateStr);
    if (diffDays < 0) return 'overdue';
    if (diffDays <= 14) return 'due_soon';
    return 'upcoming';
  },

  /**
   * Helper to calculate exact calendar days remaining until a deadline (DST-safe)
   */
  getDaysRemaining: (dueDateStr: string): number => {
    return diffPlainDateDays(todayPlainDateIso(), dueDateStr);
  },

  /**
   * Generate statutory deadlines for VAT, Ennakkovero, Form 5, and Lisäennakko
   */
  generateDeadlines: (
    settings: TaxSettings,
    year: number,
    vatBalance: number,
    estimatedIncomeTax: number
  ): TaxDeadline[] => {
    const deadlines: TaxDeadline[] = [];
    const rates = getTaxRatesForYear(year);

    // 1. Additional prepayment (Lisäennakko) - interest-free through last weekday of January
    const lisaennakkoDue = getLastWeekdayOfJanuary(year + 1);
    deadlines.push({
      id: 'lisaennakko',
      title: `Additional Prepayment ${year} (Lisäennakko)`,
      finnishTitle: `Additional Prepayment ${year} (Lisäennakko)`,
      dueDate: lisaennakkoDue,
      type: 'income_tax',
      estimatedAmount: Math.max(0, estimatedIncomeTax - (settings.prepaymentTaxAssessed || 0)),
      description: `Request and pay an additional prepayment in MyTax (OmaVero) by the end of January (${lisaennakkoDue}) to avoid ${rates.reliefInterestRate.toString().replace('.', ',')} % reduced late-payment interest (huojennettu viivästyskorko) starting Feb 1.`,
      status: veroTaxEngine.resolveDeadlineStatus(lisaennakkoDue),
      veroUrl: VERO_LINKS.ADDITIONAL_PREPAYMENT
    });

    // 2. VAT return (Arvonlisäveroilmoitus) - weekend dates shift to next business day (Monday)
    if (settings.vatPeriod === 'year') {
      const due = shiftWeekendToNextBusinessDay(`${year + 1}-02-28`);
      deadlines.push({
        id: 'vat_yearly',
        title: `VAT Return ${year} - Calendar Year`,
        finnishTitle: `VAT Return ${year} (Arvonlisäveroilmoitus - kalenterivuosi)`,
        dueDate: due,
        type: 'vat',
        estimatedAmount: vatBalance,
        description: 'Annual VAT return and payment for small business net sales (under €30,000). Submit in MyTax even if there was no activity.',
        status: veroTaxEngine.resolveDeadlineStatus(due),
        veroUrl: VERO_LINKS.VAT
      });
    } else if (settings.vatPeriod === 'quarter') {
      const q4Due = shiftWeekendToNextBusinessDay(`${year + 1}-02-12`);
      deadlines.push({
        id: 'vat_quarterly',
        title: `VAT Return Q4 ${year} - Quarterly`,
        finnishTitle: `VAT Return Q4 ${year} (Arvonlisäveroilmoitus - neljännesvuosi)`,
        dueDate: q4Due,
        type: 'vat',
        estimatedAmount: vatBalance,
        description: 'Quarterly VAT return and payment due on the 12th day of the second month following the end of the quarter in MyTax.',
        status: veroTaxEngine.resolveDeadlineStatus(q4Due),
        veroUrl: VERO_LINKS.VAT
      });
    } else if (settings.vatPeriod === 'month') {
      const mDue = getNextMonthlyVatDueDate(year);
      deadlines.push({
        id: 'vat_monthly',
        title: 'VAT Return - Monthly',
        finnishTitle: 'VAT Return (Arvonlisäveroilmoitus - kuukausi)',
        dueDate: mDue,
        type: 'vat',
        estimatedAmount: vatBalance,
        description: 'Monthly VAT return and payment due by the 12th day of the second month in MyTax.',
        status: veroTaxEngine.resolveDeadlineStatus(mDue),
        veroUrl: VERO_LINKS.VAT
      });
    }

    // 3. Business tax return (Form 5 / Lomake 5)
    const form5Due = shiftWeekendToNextBusinessDay(`${year + 1}-04-01`);
    deadlines.push({
      id: 'form5',
      title: `Business Tax Return Form 5 (${year})`,
      finnishTitle: `Business Tax Return Form 5 (${year} Elinkeinotoiminnan veroilmoitus)`,
      dueDate: form5Due,
      type: 'form5',
      description: 'Annual business tax return for business operators and self-employed persons (Form 5 / 3049). Mandatory even if there was no business activity.',
      status: veroTaxEngine.resolveDeadlineStatus(form5Due),
      veroUrl: VERO_LINKS.FORM_5_GUIDE
    });

    // 4. YEL insurance check
    const yelDue = `${year}-12-31`;
    deadlines.push({
      id: 'yel_check',
      title: 'YEL Insurance Review',
      finnishTitle: `YEL Insurance Review (${year} YEL-vakuutus)`,
      dueDate: yelDue,
      type: 'yel',
      description: `Verify that your confirmed YEL income meets the statutory minimum (approx. €${rates.yelMandatoryThreshold.toLocaleString('fi-FI')}) and reflects your actual work input.`,
      status: veroTaxEngine.resolveDeadlineStatus(yelDue),
      veroUrl: VERO_LINKS.YEL_INSURANCE
    });

    // Sort by due date ascending
    return deadlines.sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime());
  },

  getVeroLegalDisclaimer: () => {
    return 'Official Notice: Toiminimi Flow provides automated calculation aids, deadline schedules, and MyTax filing guides based on current Finnish Tax Administration (Verohallinto) statutes. This application is an informational tool and does not constitute formal legal, accounting, or tax advice. Regulations change periodically; always verify your final figures in MyTax prior to official submission.';
  }
};
