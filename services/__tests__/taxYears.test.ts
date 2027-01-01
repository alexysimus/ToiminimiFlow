import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FINANCIAL_YEAR,
  EARLIEST_REGISTERED_YEAR,
  LATEST_VERIFIED_YEAR,
  SUPPORTED_TAX_YEARS,
  TAX_YEARS,
  getTaxRatesForYear,
  getVatOptionsWithLegacy,
  getVatRatesForDateOrYear,
  resolveTaxYearConfig,
} from '../taxYears';

describe('taxYears registry invariants', () => {
  it('covers current calendar year with verified entries', () => {
    const currentYear = new Date().getFullYear();
    expect(SUPPORTED_TAX_YEARS.length).toBeGreaterThanOrEqual(2);
    expect(LATEST_VERIFIED_YEAR).toBeGreaterThanOrEqual(Math.min(2027, currentYear));
    expect(DEFAULT_FINANCIAL_YEAR).toBeGreaterThanOrEqual(LATEST_VERIFIED_YEAR);
    expect(TAX_YEARS[currentYear]?.status).toBe('verified');
  });

  it('has valid positive rates, VAT schedules, highlights, and HTTPS URLs for every year', () => {
    for (const year of SUPPORTED_TAX_YEARS) {
      const cfg = TAX_YEARS[year];
      expect(cfg.year).toBe(year);
      expect(cfg.effectiveFromYear).toBe(year);
      expect(cfg.status).toBe('verified');
      expect(cfg.verifiedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);

      expect(cfg.rates.mileageRate).toBeGreaterThan(0);
      expect(cfg.rates.trailerRate).toBeGreaterThanOrEqual(0);
      expect(cfg.rates.passengerRate).toBeGreaterThanOrEqual(0);
      expect(cfg.rates.entrepreneurDeductionRate).toBeGreaterThan(0);
      expect(cfg.rates.entrepreneurDeductionRate).toBeLessThan(1);
      expect(cfg.rates.yelMandatoryThreshold).toBeGreaterThan(0);
      expect(cfg.rates.yelUnemploymentThreshold).toBeGreaterThan(cfg.rates.yelMandatoryThreshold);
      expect(cfg.rates.homeOfficeTier1).toBeGreaterThan(cfg.rates.homeOfficeTier2);
      expect(cfg.rates.homeOfficeTier2).toBeGreaterThan(cfg.rates.homeOfficeTier3);
      expect(cfg.rates.vatExemptionThreshold).toBeGreaterThan(0);

      // Exactly one standard VAT rate, unique rates sorted descending
      const rates = cfg.vatRates.map((v) => v.rate);
      expect(new Set(rates).size).toBe(rates.length);
      expect([...rates].sort((a, b) => b - a)).toEqual(rates);
      const standards = cfg.vatRates.filter((v) => v.isStandard);
      expect(standards).toHaveLength(1);
      expect(cfg.defaultVatRate).toBe(standards[0].rate);

      expect(cfg.highlights.length).toBeGreaterThan(0);
      expect(cfg.workspaceStatuteNote.length).toBeGreaterThan(20);
      expect(cfg.sources.veroDecisions.startsWith('https://')).toBe(true);
      for (const h of cfg.highlights) {
        expect(h.sourceUrl.startsWith('https://')).toBe(true);
      }
    }
  });

  it('freezes registry objects against accidental runtime mutation', () => {
    expect(Object.isFrozen(TAX_YEARS)).toBe(true);
    expect(Object.isFrozen(TAX_YEARS[2027])).toBe(true);
    expect(Object.isFrozen(TAX_YEARS[2027].rates)).toBe(true);
    expect(Object.isFrozen(TAX_YEARS[2027].vatRates)).toBe(true);
  });

  it('falls back transparently for unpublished future years and older years', () => {
    const future = resolveTaxYearConfig(2028);
    expect(future.status).toBe('fallback');
    expect(future.year).toBe(2028);
    expect(future.effectiveFromYear).toBe(LATEST_VERIFIED_YEAR);
    expect(future.rates.year).toBe(2028);
    expect(future.rates.entrepreneurDeductionRate).toBe(getTaxRatesForYear(LATEST_VERIFIED_YEAR).entrepreneurDeductionRate);

    const old = resolveTaxYearConfig(2023);
    expect(old.status).toBe('fallback');
    expect(old.year).toBe(2023);
    expect(old.effectiveFromYear).toBe(EARLIEST_REGISTERED_YEAR);
  });

  it('resolves date-specific VAT schedules and preserves legacy rates', () => {
    expect(getVatRatesForDateOrYear('2025-06-15').map((v) => v.rate)).toEqual([25.5, 14, 10, 0]);
    expect(getVatRatesForDateOrYear('2026-01-01').map((v) => v.rate)).toEqual([25.5, 13.5, 10, 0]);
    expect(getVatRatesForDateOrYear('2027-03-01').map((v) => v.rate)).toEqual([25.5, 13.5, 10, 0]);

    const withLegacy = getVatOptionsWithLegacy('2027-01-15', 24);
    expect(withLegacy).toHaveLength(5);
    expect(withLegacy[4].rate).toBe(24);
    expect(withLegacy[4].label).toContain('Legacy');

    const withoutDup = getVatOptionsWithLegacy('2027-01-15', 25.5);
    expect(withoutDup).toHaveLength(4);
  });
});
