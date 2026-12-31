import { describe, expect, it } from 'vitest';
import {
  calculateInvoiceItemTotals,
  calculateInvoiceTotals,
  roundCurrency,
} from '../invoiceCalculations';
import { InvoiceItem } from '../../types';

const makeItem = (overrides: Partial<InvoiceItem>): InvoiceItem => ({
  id: 'item-1',
  description: 'Consulting service',
  dateOfWork: '2027-01-15',
  quantity: 1,
  unit: 'item',
  unitPrice: 100,
  vatRate: 25.5,
  ...overrides,
});

describe('roundCurrency', () => {
  it('rounds standard decimals and half-cent edge cases cleanly', () => {
    expect(roundCurrency(1.005)).toBe(1.01);
    expect(roundCurrency(100 * 1.255)).toBe(125.5);
    expect(roundCurrency(79.6812749)).toBe(79.68);
    expect(roundCurrency(0)).toBe(0);
    expect(roundCurrency(-0)).toBe(0);
    expect(roundCurrency(-1.005)).toBe(-1.01);
  });
});

describe('calculateInvoiceItemTotals', () => {
  it('adds 25.5% VAT on top when vatIncluded is false', () => {
    const result = calculateInvoiceItemTotals(
      makeItem({ quantity: 1, unitPrice: 100, vatRate: 25.5 }),
      false
    );
    expect(result.unitPriceExclVat).toBe(100);
    expect(result.unitPriceInclVat).toBe(125.5);
    expect(result.netTotal).toBe(100);
    expect(result.vatAmount).toBe(25.5);
    expect(result.grossTotal).toBe(125.5);
  });

  it('extracts 25.5% VAT when vatIncluded is true', () => {
    const result = calculateInvoiceItemTotals(
      makeItem({ quantity: 1, unitPrice: 100, vatRate: 25.5 }),
      true
    );
    expect(result.unitPriceInclVat).toBe(100);
    expect(result.unitPriceExclVat).toBe(79.68);
    expect(result.netTotal).toBe(79.68);
    expect(result.vatAmount).toBe(20.32);
    expect(result.grossTotal).toBe(100);
  });

  it('handles 0% VAT identically in both modes', () => {
    const excl = calculateInvoiceItemTotals(makeItem({ unitPrice: 250, vatRate: 0 }), false);
    const incl = calculateInvoiceItemTotals(makeItem({ unitPrice: 250, vatRate: 0 }), true);
    expect(excl.unitPriceExclVat).toBe(incl.unitPriceExclVat);
    expect(excl.unitPriceInclVat).toBe(incl.unitPriceInclVat);
    expect(excl.netTotal).toBe(250);
    expect(excl.vatAmount).toBe(0);
    expect(excl.grossTotal).toBe(250);
    expect(incl.netTotal).toBe(250);
    expect(incl.vatAmount).toBe(0);
    expect(incl.grossTotal).toBe(250);
  });
});

describe('calculateInvoiceTotals', () => {
  it('defaults legacy invoices without vatIncluded to true (VAT-inclusive)', () => {
    const totals = calculateInvoiceTotals({
      items: [makeItem({ quantity: 1, unitPrice: 125.5, vatRate: 25.5 })],
    });
    expect(totals.vatIncluded).toBe(true);
    expect(totals.exclVat).toBe(100);
    expect(totals.vat).toBe(25.5);
    expect(totals.total).toBe(125.5);
  });

  it('computes mixed VAT rates (25.5%, 13.5%, 0%) sorted descending', () => {
    const totals = calculateInvoiceTotals({
      vatIncluded: false,
      items: [
        makeItem({ id: 'a', quantity: 2, unitPrice: 100, vatRate: 25.5 }),
        makeItem({ id: 'b', quantity: 1, unitPrice: 50, vatRate: 13.5 }),
        makeItem({ id: 'c', quantity: 1, unitPrice: 80, vatRate: 0 }),
        makeItem({ id: 'd', quantity: 1, unitPrice: 40, vatRate: 25.5 }),
      ],
    });

    expect(totals.vatIncluded).toBe(false);
    expect(totals.exclVat).toBe(370);
    expect(totals.vat).toBe(67.95);
    expect(totals.total).toBe(437.95);
    expect(totals.byRate).toEqual([
      { vatRate: 25.5, taxableBase: 240, vatAmount: 61.2, grossTotal: 301.2 },
      { vatRate: 13.5, taxableBase: 50, vatAmount: 6.75, grossTotal: 56.75 },
      { vatRate: 0, taxableBase: 80, vatAmount: 0, grossTotal: 80 },
    ]);
  });

  it('handles fractional quantities cleanly', () => {
    const totals = calculateInvoiceTotals({
      vatIncluded: false,
      items: [makeItem({ quantity: 1.5, unitPrice: 85, vatRate: 25.5 })],
    });
    expect(totals.exclVat).toBe(127.5);
    expect(totals.vat).toBe(32.51);
    expect(totals.total).toBe(160.01);
  });

  it('handles empty item arrays cleanly', () => {
    const totals = calculateInvoiceTotals({ vatIncluded: false, items: [] });
    expect(totals).toEqual({
      exclVat: 0,
      vat: 0,
      total: 0,
      vatIncluded: false,
      byRate: [],
    });
  });

  it('supports mixed per-item vatIncluded modes on the same invoice', () => {
    const totals = calculateInvoiceTotals({
      vatIncluded: true, // legacy invoice-level fallback
      items: [
        makeItem({ id: 'excl', quantity: 1, unitPrice: 100, vatRate: 25.5, vatIncluded: false }),
        makeItem({ id: 'incl', quantity: 1, unitPrice: 100, vatRate: 25.5, vatIncluded: true }),
        makeItem({ id: 'fallback', quantity: 1, unitPrice: 125.5, vatRate: 25.5 }), // uses invoice fallback (true)
      ],
    });

    expect(totals.exclVat).toBe(279.68);
    expect(totals.vat).toBe(71.32);
    expect(totals.total).toBe(351);
    expect(totals.byRate).toEqual([
      { vatRate: 25.5, taxableBase: 279.68, vatAmount: 71.32, grossTotal: 351 },
    ]);
  });
});
