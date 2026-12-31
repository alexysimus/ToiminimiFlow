import { 
  Invoice, Expense, SalesSettlement, MileageEntry, HomeOfficeDeduction, 
  TaxSettings, Form5Breakdown, TaxDeadline, ExpenseCategory,
  LedgerSummary2026, IncomeCalculationMode
} from '../types';
import { calculateInvoiceTotals } from './invoiceCalculations';

export const DEFAULT_FINANCIAL_YEAR = Math.max(2027, new Date().getFullYear());

export interface YearTaxRates {
  year: number;
  mileageRate: number;
  trailerRate: number;
  passengerRate: number;
  entrepreneurDeductionRate: number;
  yelMandatoryThreshold: number;
  yelUnemploymentThreshold: number;
  yelBaseRate: number;
  yelDiscountRate: number;
  reliefInterestRate: number;
  homeOfficeTier1: number;
  homeOfficeTier2: number;
  homeOfficeTier3: number;
  perDiemFull: number;
  perDiemPart: number;
  mealAllowance: number;
}

/**
 * Year-aware Finnish statutory tax parameters (Verohallinto, ETK / Työeläke.fi, Kela).
 * Preserves exact 2026 rates for closing 2026 returns while applying 2027 rules by default.
 */
export function getTaxRatesForYear(year: number): YearTaxRates {
  if (year >= 2027) {
    return {
      year,
      mileageRate: 0.58,                // 0,58 €/km (Verohallinto 2027 decision, 23.10.2026)
      trailerRate: 0.10,                // +0,10 €/km trailer add-on (perävaunukorotus)
      passengerRate: 0.04,              // +0,04 €/km per extra business passenger (matkustajakorotus)
      entrepreneurDeductionRate: 0.055, // 5,5 % Entrepreneur deduction (yrittäjävähennys from 2027)
      yelMandatoryThreshold: 9758.84,   // 9 758,84 €/yr (YEL minimum 2027, ~813,24 €/mo)
      yelUnemploymentThreshold: 16033,  // 16 033 €/yr (Yrittäjäkassa / Kela threshold 2027)
      yelBaseRate: 24.4,                // 24,4 % uniform across all ages
      yelDiscountRate: 0.22,            // 22 % new-entrepreneur discount for first 48 months (~19,032 %)
      reliefInterestRate: 4.5,          // 4,5 % reduced late-payment interest (huojennettu viivästyskorko)
      homeOfficeTier1: 980,             // 980 €/yr (>50 % remote work - retained for sole traders)
      homeOfficeTier2: 490,             // 490 €/yr (25-50 % remote work)
      homeOfficeTier3: 245,             // 245 €/yr (occasional remote work)
      perDiemFull: 55,                  // 55,00 € (>10 h domestic trip, reference)
      perDiemPart: 25,                  // 25,00 € (>6 h domestic trip, reference)
      mealAllowance: 13.75              // 13,75 € (ateriakorvaus, reference)
    };
  }

  return {
    year,
    mileageRate: year === 2026 ? 0.55 : 0.59, // 2026: 0,55 €/km; 2025: 0,59 €/km
    trailerRate: 0.09,
    passengerRate: 0.04,
    entrepreneurDeductionRate: 0.05,    // 5 % Entrepreneur deduction for 2026 and earlier
    yelMandatoryThreshold: 9423.09,     // 9 423,09 €/yr (YEL minimum 2026)
    yelUnemploymentThreshold: 15481,    // 15 481 €/yr (Yrittäjäkassa / Kela threshold 2026)
    yelBaseRate: 24.4,                  // 24,4 % uniform across all ages
    yelDiscountRate: 0.22,
    reliefInterestRate: 4.5,
    homeOfficeTier1: 980,
    homeOfficeTier2: 490,
    homeOfficeTier3: 245,
    perDiemFull: 54,
    perDiemPart: 25,
    mealAllowance: 13.5
  };
}

/**
 * Shift Saturday/Sunday ISO dates (YYYY-MM-DD) to the following Monday using pure UTC math.
 */
export function shiftWeekendToNextBusinessDay(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay();
  if (day === 6) dt.setUTCDate(dt.getUTCDate() + 2);
  else if (day === 0) dt.setUTCDate(dt.getUTCDate() + 1);
  return dt.toISOString().slice(0, 10);
}

/**
 * Returns the last weekday (Mon-Fri) of January for the given year.
 * Used for interest-free additional prepayment (lisäennakko) before 4,5 % relief interest starts Feb 1.
 */
export function getLastWeekdayOfJanuary(year: number): string {
  const dt = new Date(Date.UTC(year, 0, 31));
  const day = dt.getUTCDay();
  if (day === 6) dt.setUTCDate(dt.getUTCDate() - 1);
  else if (day === 0) dt.setUTCDate(dt.getUTCDate() - 2);
  return dt.toISOString().slice(0, 10);
}

/**
 * Returns the next upcoming monthly VAT return deadline (12th of the second month, weekend-shifted).
 */
export function getNextMonthlyVatDueDate(year: number, today: Date = new Date()): string {
  const todayUtc = new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()));
  // Monthly deadlines for tax year `year` run from March `year` (Jan period) through February `year + 1` (Dec period)
  for (let periodMonth = 0; periodMonth < 12; periodMonth++) {
    const dueMonthDate = new Date(Date.UTC(year, periodMonth + 2, 12));
    const shifted = shiftWeekendToNextBusinessDay(dueMonthDate.toISOString().slice(0, 10));
    const shiftedDate = new Date(`${shifted}T00:00:00Z`);
    if (shiftedDate.getTime() >= todayUtc.getTime()) {
      return shifted;
    }
  }
  return shiftWeekendToNextBusinessDay(`${year + 1}-02-12`);
}

export const VERO_CONSTANTS = {
  MILEAGE_RATE_2027: 0.58,                // 0,58 €/km (Verohallinto decision for 2027)
  MILEAGE_RATE_2026: 0.55,                // 0,55 €/km (2026)
  MILEAGE_RATE_2025: 0.59,                // 0,59 €/km (2025)
  PASSENGER_RATE_2027: 0.04,              // +0,04 €/km per extra business passenger (matkustajakorotus)
  PASSENGER_RATE_2026: 0.04,
  TRAILER_RATE_2027: 0.10,                // +0,10 €/km with work trailer (perävaunukorotus)
  TRAILER_RATE_2026: 0.09,
  HOME_OFFICE_TIER_1: 980,                // 980 €/yr (>50% remote work - retained for sole traders)
  HOME_OFFICE_TIER_2: 490,                // 490 €/yr (25% - 50% remote work)
  HOME_OFFICE_TIER_3: 245,                // 245 €/yr (occasional remote work)
  STANDARD_VAT_RATE: 25.5,                // 25,5 % (General VAT rate in Finland since 1.9.2024)
  REDUCED_VAT_RATE_2026: 13.5,            // 13,5 % (Food, restaurants, books, transport, accommodation since 1.1.2026)
  NEWSPAPER_VAT_RATE: 10,                 // 10 % (Subscribed newspapers & periodicals)
  VAT_EXEMPTION_THRESHOLD: 20000,         // 20 000 € (Small business threshold / vähäisen toiminnan raja)
  VAT_ANNUAL_FILING_THRESHOLD: 30000,     // 30 000 € (Threshold for calendar-year VAT returns)
  VAT_QUARTERLY_FILING_THRESHOLD: 100000, // 100 000 € (Threshold for quarterly VAT returns)
  YEL_MANDATORY_THRESHOLD_2027: 9758.84,  // 9 758,84 €/yr (Statutory minimum annual YEL income 2027)
  YEL_MANDATORY_THRESHOLD: 9758.84,       // Current default (2027)
  YEL_UNEMPLOYMENT_THRESHOLD_2027: 16033, // 16 033 €/yr (Yrittäjäkassa & Kela threshold 2027)
  YEL_UNEMPLOYMENT_THRESHOLD_2026: 15481, // 15 481 €/yr (2026)
  YEL_BASE_RATE_2027: 24.4,               // 24,4 % uniform rate across all ages (22% discount first 48 mo)
  YEL_BASE_RATE_2026: 24.4,
  RELIEF_INTEREST_RATE_2027: 4.5,         // 4,5 % reduced late-payment interest (huojennettu viivästyskorko)
  ENTREPRENEURIAL_DEDUCTION_RATE_2027: 0.055, // 5,5 % Entrepreneur deduction (yrittäjävähennys, from 2027)
  ENTREPRENEURIAL_DEDUCTION_RATE: 0.055   // Current default (2027); use getTaxRatesForYear(year) for year-exact math
};

/**
 * Official verified canonical URLs on Vero.fi (English self-employed guidance where available)
 */
export const VERO_LINKS = {
  OMAVERO: 'https://www.vero.fi/en/e-file/mytax/',
  PREPAYMENT_TAX: 'https://www.vero.fi/en/businesses-and-corporations/taxes-and-charges/tax-prepayment/',
  ADDITIONAL_PREPAYMENT: 'https://www.vero.fi/en/businesses-and-corporations/taxes-and-charges/tax-prepayment/additional-prepayment/',
  VAT: 'https://www.vero.fi/en/businesses-and-corporations/taxes-and-charges/vat/',
  BUSINESS_TAX_RETURN_FORM_5: 'https://www.vero.fi/en/businesses-and-corporations/taxes-and-charges/taxation-of-self-employed-individuals/',
  FORM_5_GUIDE: 'https://www.vero.fi/en/businesses-and-corporations/taxes-and-charges/taxation-of-self-employed-individuals/instructions-for-filing/',
  ENTREPRENEUR_DEDUCTION: 'https://www.vero.fi/en/businesses-and-corporations/taxes-and-charges/taxation-of-self-employed-individuals/deductions/deduction-for-entrepreneurs/',
  MILEAGE_DEDUCTION: 'https://www.vero.fi/en/businesses-and-corporations/taxes-and-charges/taxation-of-self-employed-individuals/deductions/vehicle-expenses/',
  TEMPORARY_WORK_TRIPS: 'https://www.vero.fi/en/businesses-and-corporations/taxes-and-charges/taxation-of-self-employed-individuals/deductions/temporary-work-trips-and-the-additional-deduction/',
  HOME_OFFICE_DEDUCTION: 'https://www.vero.fi/en/businesses-and-corporations/taxes-and-charges/taxation-of-self-employed-individuals/deductions/rent-of-a-workspace/',
  YEL_INSURANCE: 'https://www.vero.fi/en/businesses-and-corporations/taxes-and-charges/taxation-of-self-employed-individuals/deductions/pension-premiums-yel/'
};

export interface VatRateOption {
  rate: number;
  label: string;
  categoryTag: string;
  description: string;
  isStandard?: boolean;
}

export const OFFICIAL_VAT_RATES: VatRateOption[] = [
  {
    rate: 25.5,
    label: '25.5 % - General VAT rate',
    categoryTag: 'Services, consulting, general goods',
    description: 'General VAT rate in Finland since 1.9.2024 (IT services, consulting, general sales)',
    isStandard: true
  },
  {
    rate: 13.5,
    label: '13.5 % - Reduced VAT rate',
    categoryTag: 'Food, restaurants, books, transport, accommodation',
    description: 'Effective 1.1.2026 (unchanged in 2027) for groceries, restaurant meals, books, passenger transport, and accommodation'
  },
  {
    rate: 10,
    label: '10 % - Reduced VAT rate',
    categoryTag: 'Newspapers & periodicals',
    description: 'Applies to subscribed and single-copy newspapers and magazines'
  },
  {
    rate: 0,
    label: '0 % - Zero rate / Tax-exempt',
    categoryTag: 'International B2B, exports, start-up grant (starttiraha)',
    description: 'VAT reverse charge B2B EU sales, export sales, and start-up grants'
  }
];

export const OFFICIAL_VAT_RATES_2026 = OFFICIAL_VAT_RATES;

export const veroTaxEngine = {
  /**
   * Timezone-safe year extractor from ISO date string (YYYY-MM-DD)
   */
  extractYear: (dateStr?: string): number => {
    if (!dateStr) return new Date().getFullYear();
    const match = dateStr.match(/^(\d{4})/);
    if (match) return parseInt(match[1], 10);
    const parsed = new Date(dateStr).getFullYear();
    return isNaN(parsed) ? new Date().getFullYear() : parsed;
  },

  /**
   * Calculate Home Office Deduction amount based on chosen tier or actual expenses
   */
  getHomeOfficeAmount: (deduction?: HomeOfficeDeduction): number => {
    if (!deduction) return 0;
    if (deduction.method === 'tier_1') return VERO_CONSTANTS.HOME_OFFICE_TIER_1;
    if (deduction.method === 'tier_2') return VERO_CONSTANTS.HOME_OFFICE_TIER_2;
    if (deduction.method === 'tier_3') return VERO_CONSTANTS.HOME_OFFICE_TIER_3;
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
  ): LedgerSummary2026 => {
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
    const homeOfficeDeduction = veroTaxEngine.getHomeOfficeAmount(homeOffice);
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
   * Helper to determine dynamic deadline status relative to today's date
   */
  resolveDeadlineStatus: (dueDateStr: string): 'upcoming' | 'due_soon' | 'overdue' => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const due = new Date(dueDateStr);
    due.setHours(0, 0, 0, 0);

    const diffDays = Math.round((due.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));

    if (diffDays < 0) return 'overdue';
    if (diffDays <= 14) return 'due_soon';
    return 'upcoming';
  },

  /**
   * Helper to calculate days remaining until a deadline
   */
  getDaysRemaining: (dueDateStr: string): number => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const due = new Date(dueDateStr);
    due.setHours(0, 0, 0, 0);
    return Math.round((due.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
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

  /**
   * "The Toiminimi Tax Safe" Cashflow Breakdown (Legacy compatibility helper)
   */
  calculateTaxSafe: (
    totalGrossIncome: number,
    totalNetIncome: number,
    totalExpensesGross: number,
    vatPayable: number,
    personalTaxRate: number
  ) => {
    const netProfit = Math.max(0, totalNetIncome - totalExpensesGross);
    const taxableProfit = netProfit * (1 - VERO_CONSTANTS.ENTREPRENEURIAL_DEDUCTION_RATE);
    const estimatedPrepaymentTax = taxableProfit * (personalTaxRate / 100);
    const totalTaxReserve = Math.max(0, vatPayable) + estimatedPrepaymentTax;
    const safeToWithdraw = Math.max(0, totalGrossIncome - totalExpensesGross - totalTaxReserve);

    return {
      netProfit,
      taxableProfit,
      estimatedPrepaymentTax,
      totalTaxReserve,
      safeToWithdraw
    };
  },

  getVeroLegalDisclaimer: () => {
    return 'Official Notice: Toiminimi Flow provides automated calculation aids, deadline schedules, and MyTax filing guides based on current Finnish Tax Administration (Verohallinto) statutes. This application is an informational tool and does not constitute formal legal, accounting, or tax advice. Regulations change periodically; always verify your final figures in MyTax prior to official submission.';
  }
};
