/**
 * Single source of truth for annual Finnish sole trader (toiminimi) statutory
 * tax rates, VAT schedules, authority URLs, and plain-English release highlights.
 *
 * Updating for a new tax year (every autumn after Verohallinto publishes next-year
 * decisions): add a new entry to `TAX_YEARS` following `docs/ANNUAL_TAX_UPDATE.md`.
 */

import { extractPlainYear } from './finnishCalendar';

export type TaxYearStatus = 'verified' | 'provisional' | 'fallback';

export interface VatRateOption {
  rate: number;
  label: string;      // e.g. "25,5 % - General VAT rate"
  shortLabel: string; // e.g. "25,5 % - General"
  categoryTag: string;
  description: string;
  isStandard?: boolean;
}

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
  vatExemptionThreshold: number;
  vatAnnualFilingThreshold: number;
  vatQuarterlyFilingThreshold: number;
}

export interface TaxYearHighlight {
  title: string;
  summary: string;
  sourceUrl: string;
}

export interface TaxYearConfig {
  year: number;
  effectiveFromYear: number;
  status: TaxYearStatus;
  verifiedAt?: string;
  rates: YearTaxRates;
  vatRates: readonly VatRateOption[];
  defaultVatRate: number;
  highlights: readonly TaxYearHighlight[];
  workspaceStatuteNote: string;
  sources: {
    veroDecisions: string;
    mileage?: string;
    entrepreneurDeduction?: string;
    yel?: string;
  };
}

/**
 * Official verified canonical URLs on Vero.fi (English self-employed guidance where available).
 */
export const VERO_LINKS = Object.freeze({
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
  YEL_INSURANCE: 'https://www.vero.fi/en/businesses-and-corporations/taxes-and-charges/taxation-of-self-employed-individuals/deductions/pension-premiums-yel/',
});

const VAT_RATES_2025: readonly VatRateOption[] = [
  {
    rate: 25.5,
    label: '25,5 % - General VAT rate',
    shortLabel: '25,5 % - General',
    categoryTag: 'Services, consulting, general goods',
    description: 'General VAT rate in Finland since 1.9.2024 (IT services, consulting, general sales)',
    isStandard: true,
  },
  {
    rate: 14,
    label: '14 % - Reduced VAT rate',
    shortLabel: '14 % - Reduced',
    categoryTag: 'Food, restaurants, books, transport, accommodation',
    description: 'Reduced VAT rate effective through 31.12.2025',
  },
  {
    rate: 10,
    label: '10 % - Reduced VAT rate',
    shortLabel: '10 % - Periodicals',
    categoryTag: 'Newspapers & periodicals',
    description: 'Applies to subscribed and single-copy newspapers and magazines',
  },
  {
    rate: 0,
    label: '0 % - Zero rate / Tax-exempt',
    shortLabel: '0 % - Zero / Exempt',
    categoryTag: 'International B2B, exports, start-up grant (starttiraha)',
    description: 'VAT reverse charge B2B EU sales, export sales, and start-up grants',
  },
];

const VAT_RATES_2026_PLUS: readonly VatRateOption[] = [
  {
    rate: 25.5,
    label: '25,5 % - General VAT rate',
    shortLabel: '25,5 % - General',
    categoryTag: 'Services, consulting, general goods',
    description: 'General VAT rate in Finland since 1.9.2024 (IT services, consulting, general sales)',
    isStandard: true,
  },
  {
    rate: 13.5,
    label: '13,5 % - Reduced VAT rate',
    shortLabel: '13,5 % - Reduced',
    categoryTag: 'Food, restaurants, books, transport, accommodation',
    description: 'Effective 1.1.2026 for groceries, restaurant meals, books, passenger transport, and accommodation',
  },
  {
    rate: 10,
    label: '10 % - Reduced VAT rate',
    shortLabel: '10 % - Periodicals',
    categoryTag: 'Newspapers & periodicals',
    description: 'Applies to subscribed and single-copy newspapers and magazines',
  },
  {
    rate: 0,
    label: '0 % - Zero rate / Tax-exempt',
    shortLabel: '0 % - Zero / Exempt',
    categoryTag: 'International B2B, exports, start-up grant (starttiraha)',
    description: 'VAT reverse charge B2B EU sales, export sales, and start-up grants',
  },
];

function deepFreeze<T>(obj: T): T {
  if (obj && typeof obj === 'object' && !Object.isFrozen(obj)) {
    Object.freeze(obj);
    for (const value of Object.values(obj as Record<string, unknown>)) {
      deepFreeze(value);
    }
  }
  return obj;
}

const RAW_TAX_YEARS: Record<number, TaxYearConfig> = {
  2025: {
    year: 2025,
    effectiveFromYear: 2025,
    status: 'verified',
    verifiedAt: '2026-12-31',
    rates: {
      year: 2025,
      mileageRate: 0.59,
      trailerRate: 0.09,
      passengerRate: 0.04,
      entrepreneurDeductionRate: 0.05,
      yelMandatoryThreshold: 9208.43,
      yelUnemploymentThreshold: 15128,
      yelBaseRate: 24.1,
      yelDiscountRate: 0.22,
      reliefInterestRate: 4.5,
      homeOfficeTier1: 980,
      homeOfficeTier2: 490,
      homeOfficeTier3: 245,
      perDiemFull: 53,
      perDiemPart: 24,
      mealAllowance: 13.25,
      vatExemptionThreshold: 20000,
      vatAnnualFilingThreshold: 30000,
      vatQuarterlyFilingThreshold: 100000,
    },
    vatRates: VAT_RATES_2025,
    defaultVatRate: 25.5,
    highlights: [
      {
        title: 'Key 2025 notes for Finnish sole traders (toiminimi)',
        summary: 'Entrepreneur deduction (yrittäjävähennys) is 5,0 %, mileage allowance is 0,59 €/km, and the small-business VAT exemption threshold moved to 20 000 € on 1.1.2025.',
        sourceUrl: VERO_LINKS.BUSINESS_TAX_RETURN_FORM_5,
      },
    ],
    workspaceStatuteNote: 'Self-employed business operators (liikkeen- ja ammatinharjoittajat) can deduct formula workspace expenses on Business Tax Return Form 5.',
    sources: {
      veroDecisions: VERO_LINKS.BUSINESS_TAX_RETURN_FORM_5,
      mileage: VERO_LINKS.MILEAGE_DEDUCTION,
      entrepreneurDeduction: VERO_LINKS.ENTREPRENEUR_DEDUCTION,
      yel: VERO_LINKS.YEL_INSURANCE,
    },
  },
  2026: {
    year: 2026,
    effectiveFromYear: 2026,
    status: 'verified',
    verifiedAt: '2027-01-01',
    rates: {
      year: 2026,
      mileageRate: 0.55,
      trailerRate: 0.09,
      passengerRate: 0.04,
      entrepreneurDeductionRate: 0.05,
      yelMandatoryThreshold: 9423.09,
      yelUnemploymentThreshold: 15481,
      yelBaseRate: 24.4,
      yelDiscountRate: 0.22,
      reliefInterestRate: 4.5,
      homeOfficeTier1: 980,
      homeOfficeTier2: 490,
      homeOfficeTier3: 245,
      perDiemFull: 54,
      perDiemPart: 25,
      mealAllowance: 13.5,
      vatExemptionThreshold: 20000,
      vatAnnualFilingThreshold: 30000,
      vatQuarterlyFilingThreshold: 100000,
    },
    vatRates: VAT_RATES_2026_PLUS,
    defaultVatRate: 25.5,
    highlights: [
      {
        title: 'Key 2026 notes for Finnish sole traders (toiminimi)',
        summary: 'Entrepreneur deduction (yrittäjävähennys) is 5,0 %, mileage allowance is 0,55 €/km, YEL minimum is 9 423,09 €/yr, and the reduced VAT rate changed from 14 % to 13,5 % on 1.1.2026.',
        sourceUrl: VERO_LINKS.BUSINESS_TAX_RETURN_FORM_5,
      },
    ],
    workspaceStatuteNote: 'While wage earners (palkansaajat) can no longer claim the formula workspace deduction as of 1.1.2026, self-employed business operators (liikkeen- ja ammatinharjoittajat) retain the right to deduct workspace expenses on Business Tax Return Form 5.',
    sources: {
      veroDecisions: VERO_LINKS.BUSINESS_TAX_RETURN_FORM_5,
      mileage: VERO_LINKS.MILEAGE_DEDUCTION,
      entrepreneurDeduction: VERO_LINKS.ENTREPRENEUR_DEDUCTION,
      yel: VERO_LINKS.YEL_INSURANCE,
    },
  },
  2027: {
    year: 2027,
    effectiveFromYear: 2027,
    status: 'verified',
    verifiedAt: '2027-01-01',
    rates: {
      year: 2027,
      mileageRate: 0.58,                // Verohallinto 2027 decision (23.10.2026)
      trailerRate: 0.10,                // +0,10 €/km trailer add-on (perävaunukorotus)
      passengerRate: 0.04,              // +0,04 €/km per extra business passenger (matkustajakorotus)
      entrepreneurDeductionRate: 0.055, // 5,5 % Entrepreneur deduction (yrittäjävähennys from 2027)
      yelMandatoryThreshold: 9758.84,   // 9 758,84 €/yr (~813,24 €/mo)
      yelUnemploymentThreshold: 16033,  // 16 033 €/yr (Yrittäjäkassa / Kela)
      yelBaseRate: 24.4,                // Uniform rate across all ages
      yelDiscountRate: 0.22,            // 22 % new-entrepreneur discount for first 48 months
      reliefInterestRate: 4.5,          // Reduced late-payment interest (huojennettu viivästyskorko)
      homeOfficeTier1: 980,             // >50 % remote work
      homeOfficeTier2: 490,             // 25-50 % remote work
      homeOfficeTier3: 245,             // Occasional remote work
      perDiemFull: 55,                  // >10 h domestic trip
      perDiemPart: 25,                  // >6 h domestic trip
      mealAllowance: 13.75,             // Ateriakorvaus
      vatExemptionThreshold: 20000,     // Small business threshold (vähäisen toiminnan raja)
      vatAnnualFilingThreshold: 30000,
      vatQuarterlyFilingThreshold: 100000,
    },
    vatRates: VAT_RATES_2026_PLUS,
    defaultVatRate: 25.5,
    highlights: [
      {
        title: 'Key 2027 notes for Finnish sole traders (toiminimi)',
        summary: 'Entrepreneur deduction (yrittäjävähennys) rises from 5,0 % (2026) to 5,5 % (2027), mileage allowance to 0,58 €/km, and YEL minimum to 9 758,84 €/yr. Voluntary private pension / PS contracts are no longer tax-deductible starting 1.1.2027. Note: the 18 % corporate tax rate and 25-year loss carry-forward apply only to limited companies (osakeyhtiö), not sole traders (still progressive personal tax and 10-year losses).',
        sourceUrl: VERO_LINKS.BUSINESS_TAX_RETURN_FORM_5,
      },
    ],
    workspaceStatuteNote: 'While wage earners (palkansaajat) can no longer claim the formula workspace deduction as of 1.1.2026, self-employed business operators (liikkeen- ja ammatinharjoittajat) retain the right to deduct workspace expenses on Business Tax Return Form 5 (confirmed for 2027).',
    sources: {
      veroDecisions: VERO_LINKS.BUSINESS_TAX_RETURN_FORM_5,
      mileage: VERO_LINKS.MILEAGE_DEDUCTION,
      entrepreneurDeduction: VERO_LINKS.ENTREPRENEUR_DEDUCTION,
      yel: VERO_LINKS.YEL_INSURANCE,
    },
  },
};

export const TAX_YEARS: Readonly<Record<number, TaxYearConfig>> = deepFreeze(RAW_TAX_YEARS);

export const SUPPORTED_TAX_YEARS: readonly number[] = Object.freeze(
  Object.keys(TAX_YEARS).map(Number).sort((a, b) => a - b)
);

export const EARLIEST_REGISTERED_YEAR = SUPPORTED_TAX_YEARS[0];
export const LATEST_VERIFIED_YEAR = SUPPORTED_TAX_YEARS[SUPPORTED_TAX_YEARS.length - 1];
export const DEFAULT_FINANCIAL_YEAR = Math.max(LATEST_VERIFIED_YEAR, new Date().getFullYear());

/**
 * Resolves the full statutory configuration for any tax year.
 * Unpublished future years fall back transparently to the latest verified year
 * with `status: 'fallback'` so the UI can warn users clearly.
 */
export function resolveTaxYearConfig(year: number): TaxYearConfig {
  const safeYear = Number.isInteger(year) && year >= 1900 && year <= 2200
    ? year
    : DEFAULT_FINANCIAL_YEAR;

  const exact = TAX_YEARS[safeYear];
  if (exact) return exact;

  const fallbackYear = safeYear > LATEST_VERIFIED_YEAR
    ? LATEST_VERIFIED_YEAR
    : EARLIEST_REGISTERED_YEAR;
  const base = TAX_YEARS[fallbackYear];

  return deepFreeze({
    ...base,
    year: safeYear,
    effectiveFromYear: fallbackYear,
    status: 'fallback',
    rates: {
      ...base.rates,
      year: safeYear,
    },
  });
}

/**
 * Returns year-exact statutory numeric rates (falls back cleanly for unpublished years).
 */
export function getTaxRatesForYear(year: number): YearTaxRates {
  return resolveTaxYearConfig(year).rates;
}

/**
 * Returns VAT rate options for a specific ISO date string ("YYYY-MM-DD") or year number.
 */
export function getVatRatesForDateOrYear(dateOrYear?: string | number): readonly VatRateOption[] {
  const year = typeof dateOrYear === 'number'
    ? dateOrYear
    : extractPlainYear(dateOrYear, DEFAULT_FINANCIAL_YEAR);
  return resolveTaxYearConfig(year).vatRates;
}

/**
 * Appends a labeled legacy option when an existing record holds a historical rate
 * not present in the active year's VAT table (e.g. 24 % or 14 %).
 */
export function getVatOptionsWithLegacy(
  dateOrYear: string | number | undefined,
  currentRate: number | undefined
): VatRateOption[] {
  const base = [...getVatRatesForDateOrYear(dateOrYear)];
  if (currentRate === undefined || currentRate === null || isNaN(currentRate)) {
    return base;
  }
  if (base.some((opt) => opt.rate === currentRate)) {
    return base;
  }
  const rateText = currentRate.toString().replace('.', ',');
  return [
    ...base,
    {
      rate: currentRate,
      label: `${rateText}\u00A0% - Legacy rate`,
      shortLabel: `${rateText}\u00A0% - Legacy`,
      categoryTag: 'Historical rate',
      description: 'Preserved from the original saved record.',
    },
  ];
}
