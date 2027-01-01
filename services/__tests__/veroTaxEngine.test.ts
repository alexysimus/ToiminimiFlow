import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FINANCIAL_YEAR,
  getLastWeekdayOfJanuary,
  getNextMonthlyVatDueDate,
  getTaxRatesForYear,
  shiftWeekendToNextBusinessDay,
  VERO_CONSTANTS,
  VERO_LINKS,
  veroTaxEngine,
} from '../veroTaxEngine';
import type { Invoice, MileageEntry, TaxSettings } from '../../types';

const makeInvoice = (year: number, netAmount: number): Invoice => ({
  id: `inv-${year}`,
  invoiceNumber: `${year}-001`,
  invoiceDate: `${year}-01-15`,
  dueDate: `${year}-01-29`,
  paymentDuration: 14,
  referenceNumber: '12345 67890',
  referenceFormat: 'fi',
  vatIncluded: false,
  isPaid: true,
  paidDate: `${year}-01-20`,
  senderName: 'Tmi Esimerkki',
  senderBusinessId: '1234567-8',
  senderAddress: 'Esimerkkikatu 1, 00100 Helsinki',
  senderEmail: 'test@example.fi',
  senderPhone: '+358 40 000 0000',
  senderIban: 'FI21 1234 5600 0007 85',
  senderBic: 'NDEAFIHH',
  recipientName: 'Asiakas Oy',
  recipientBusinessId: '1234567-8',
  recipientEmail: 'billing@example.fi',
  recipientAddress: 'Testikatu 2, 00200 Helsinki',
  message: '',
  items: [
    {
      id: 'item-1',
      description: 'Consulting',
      dateOfWork: `${year}-01-10`,
      quantity: 1,
      unit: 'item',
      unitPrice: netAmount,
      vatRate: 25.5,
      vatIncluded: false,
    },
  ],
  createdAt: `${year}-01-15T10:00:00.000Z`,
});

describe('veroTaxEngine 2026 vs 2027 statutory rules', () => {
  it('defaults financial year to 2027 or later', () => {
    expect(DEFAULT_FINANCIAL_YEAR).toBeGreaterThanOrEqual(2027);
  });

  it('returns exact statutory parameters for 2026 and 2027', () => {
    const r2026 = getTaxRatesForYear(2026);
    expect(r2026.mileageRate).toBe(0.55);
    expect(r2026.trailerRate).toBe(0.09);
    expect(r2026.passengerRate).toBe(0.04);
    expect(r2026.entrepreneurDeductionRate).toBe(0.05);
    expect(r2026.yelMandatoryThreshold).toBe(9423.09);
    expect(r2026.yelUnemploymentThreshold).toBe(15481);
    expect(r2026.yelBaseRate).toBe(24.4);
    expect(r2026.reliefInterestRate).toBe(4.5);

    const r2027 = getTaxRatesForYear(2027);
    expect(r2027.mileageRate).toBe(0.58);
    expect(r2027.trailerRate).toBe(0.10);
    expect(r2027.passengerRate).toBe(0.04);
    expect(r2027.entrepreneurDeductionRate).toBe(0.055);
    expect(r2027.yelMandatoryThreshold).toBe(9758.84);
    expect(r2027.yelUnemploymentThreshold).toBe(16033);
    expect(r2027.yelBaseRate).toBe(24.4);
    expect(r2027.reliefInterestRate).toBe(4.5);
    expect(r2027.perDiemFull).toBe(55);
    expect(r2027.mealAllowance).toBe(13.75);
    expect(r2027.homeOfficeTier1).toBe(980);
    expect(r2027.homeOfficeTier2).toBe(490);
    expect(r2027.homeOfficeTier3).toBe(245);

    expect(VERO_CONSTANTS.ENTREPRENEURIAL_DEDUCTION_RATE_2027).toBe(0.055);
    expect(VERO_CONSTANTS.MILEAGE_RATE_2027).toBe(0.58);
    expect(VERO_CONSTANTS.YEL_MANDATORY_THRESHOLD_2027).toBe(9758.84);
    expect(VERO_CONSTANTS.YEL_UNEMPLOYMENT_THRESHOLD_2027).toBe(16033);
  });

  it('applies 5% entrepreneur deduction in 2026 and 5.5% in 2027 on identical profit', () => {
    const baseSettings: Omit<TaxSettings, 'financialYear'> = {
      vatPeriod: 'year',
      personalTaxRate: 20,
      prepaymentTaxAssessed: 0,
      incomeMode: 'all_issued',
    };

    const s2026 = veroTaxEngine.calculateLedgerSummary(
      [makeInvoice(2026, 10000)],
      [],
      [],
      [],
      undefined,
      { ...baseSettings, financialYear: 2026 },
      'all_issued',
      2026,
    );
    expect(s2026.businessResult).toBe(10000);
    expect(s2026.yrittajaVahennys).toBeCloseTo(500, 2);
    expect(s2026.taxableBusinessIncome).toBeCloseTo(9500, 2);

    const s2027 = veroTaxEngine.calculateLedgerSummary(
      [makeInvoice(2027, 10000)],
      [],
      [],
      [],
      undefined,
      { ...baseSettings, financialYear: 2027 },
      'all_issued',
      2027,
    );
    expect(s2027.businessResult).toBe(10000);
    expect(s2027.yrittajaVahennys).toBeCloseTo(550, 2);
    expect(s2027.taxableBusinessIncome).toBeCloseTo(9450, 2);
    expect(s2027.actualCashCollectedGross).toBeCloseTo(12550, 2);
  });

  it('tracks actualCashCollectedGross separately for unpaid invoices in accrual mode', () => {
    const unpaidInvoice: Invoice = { ...makeInvoice(2026, 1645), isPaid: false, paidDate: undefined };
    const summary = veroTaxEngine.calculateLedgerSummary(
      [unpaidInvoice],
      [],
      [],
      [],
      { year: 2026, method: 'tier_1', actualAmount: 0 },
      { vatPeriod: 'year', personalTaxRate: 13, prepaymentTaxAssessed: 0, financialYear: 2026, incomeMode: 'all_issued' },
      'all_issued',
      2026,
    );
    expect(summary.operatingProfitNet).toBeCloseTo(1645, 2);
    expect(summary.businessResult).toBeCloseTo(665, 2);
    expect(summary.yrittajaVahennys).toBeCloseTo(33.25, 2);
    expect(summary.taxableBusinessIncome).toBeCloseTo(631.75, 2);
    expect(summary.estimatedIncomeTax).toBeCloseTo(82.1275, 2);
    expect(summary.vatPayable).toBeCloseTo(419.48, 2);
    expect(summary.actualCashCollectedGross).toBe(0);
    expect(summary.safeToWithdraw).toBe(0);
  });

  it('computes home office amount using year-aware rates', () => {
    expect(veroTaxEngine.getHomeOfficeAmount({ year: 2026, method: 'tier_1', actualAmount: 0 }, 2026)).toBe(980);
    expect(veroTaxEngine.getHomeOfficeAmount({ year: 2027, method: 'tier_2', actualAmount: 0 }, 2027)).toBe(490);
    expect(veroTaxEngine.getHomeOfficeAmount({ year: 2027, method: 'tier_3', actualAmount: 0 }, 2027)).toBe(245);
    expect(veroTaxEngine.getHomeOfficeAmount({ year: 2027, method: 'actual', actualAmount: 1200 }, 2027)).toBe(1200);
  });

  it('uses year-matched mileage allowance when ratePerKm is omitted', () => {
    const entries: MileageEntry[] = [
      { id: 'm1', date: '2026-06-01', route: 'A-B', kilometers: 100, purpose: 'Client', passengers: 0, ratePerKm: 0, createdAt: '2026-06-01' },
      { id: 'm2', date: '2027-06-01', route: 'A-B', kilometers: 100, purpose: 'Client', passengers: 1, ratePerKm: 0, createdAt: '2027-06-01' },
    ];
    expect(veroTaxEngine.getMileageDeductionTotal(entries, 2026).totalDeduction).toBeCloseTo(55, 2);
    expect(veroTaxEngine.getMileageDeductionTotal(entries, 2027).totalDeduction).toBeCloseTo(62, 2); // 100 * (0.58 + 0.04)
  });

  it('shifts weekend deadlines to next business day and handles last weekday of January', () => {
    expect(shiftWeekendToNextBusinessDay('2027-02-28')).toBe('2027-03-01'); // Sunday -> Monday
    expect(shiftWeekendToNextBusinessDay('2027-02-27')).toBe('2027-03-01'); // Saturday -> Monday
    expect(shiftWeekendToNextBusinessDay('2027-04-01')).toBe('2027-04-01'); // Thursday unchanged
    expect(getLastWeekdayOfJanuary(2027)).toBe('2027-01-29'); // Jan 31, 2027 is Sunday -> Friday Jan 29
    expect(getLastWeekdayOfJanuary(2028)).toBe('2028-01-31'); // Jan 31, 2028 is Monday
  });

  it('computes dynamic monthly VAT due dates without stale hardcoded dates', () => {
    expect(getNextMonthlyVatDueDate(2027, new Date('2027-01-10T00:00:00Z'))).toBe('2027-03-12');
    expect(getNextMonthlyVatDueDate(2027, new Date('2027-04-01T00:00:00Z'))).toBe('2027-04-12');
    expect(getNextMonthlyVatDueDate(2027, new Date('2027-12-20T00:00:00Z'))).toBe('2028-01-12');
  });

  it('generates exact 2026 closing deadlines and 2027 tax year deadlines', () => {
    const dl2026 = veroTaxEngine.generateDeadlines(
      { vatPeriod: 'year', personalTaxRate: 20, prepaymentTaxAssessed: 0, financialYear: 2026 },
      2026,
      500,
      1000,
    );
    expect(dl2026.find(d => d.id === 'lisaennakko')?.dueDate).toBe('2027-01-29');
    expect(dl2026.find(d => d.id === 'vat_yearly')?.dueDate).toBe('2027-03-01');
    expect(dl2026.find(d => d.id === 'form5')?.dueDate).toBe('2027-04-01');
    expect(dl2026.find(d => d.id === 'lisaennakko')?.veroUrl).toBe(VERO_LINKS.ADDITIONAL_PREPAYMENT);

    const dl2027 = veroTaxEngine.generateDeadlines(
      { vatPeriod: 'year', personalTaxRate: 20, prepaymentTaxAssessed: 0, financialYear: 2027 },
      2027,
      500,
      1000,
    );
    expect(dl2027.find(d => d.id === 'lisaennakko')?.dueDate).toBe('2028-01-31');
    expect(dl2027.find(d => d.id === 'vat_yearly')?.dueDate).toBe('2028-02-28');
    expect(dl2027.find(d => d.id === 'form5')?.dueDate).toBe('2028-04-03'); // Apr 1, 2028 is Saturday -> Monday Apr 3
  });

  it('uses canonical https://www.vero.fi URLs with no omavero.vero.fi redirect loop', () => {
    Object.values(VERO_LINKS).forEach(url => {
      expect(url.startsWith('https://www.vero.fi/')).toBe(true);
      expect(url).not.toContain('omavero.vero.fi');
    });
    expect(VERO_LINKS.OMAVERO).toBe('https://www.vero.fi/en/e-file/mytax/');
  });
});
