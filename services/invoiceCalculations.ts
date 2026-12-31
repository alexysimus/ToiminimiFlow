import { Invoice, InvoiceItem } from '../types';

export interface InvoiceItemTotals {
  unitPriceExclVat: number;
  unitPriceInclVat: number;
  netTotal: number;
  vatAmount: number;
  grossTotal: number;
  vatRate: number;
  vatIncluded: boolean;
}

export interface VatRateBreakdown {
  vatRate: number;
  taxableBase: number;
  vatAmount: number;
  grossTotal: number;
}

export interface InvoiceTotals {
  exclVat: number;
  vat: number;
  total: number;
  vatIncluded: boolean;
  byRate: VatRateBreakdown[];
}

/**
 * Cent-accurate currency rounding that avoids binary floating-point drift
 * (e.g. 1.005 -> 1.01 and 100 * 1.255 -> 125.50).
 */
export const roundCurrency = (value: number): number => {
  if (!Number.isFinite(value) || value === 0) return 0;
  const sign = value < 0 ? -1 : 1;
  const rounded = (sign * Math.round(Math.abs(value) * 100 + 1e-9)) / 100;
  return rounded === 0 ? 0 : rounded;
};

/**
 * Compute cent-accurate net, VAT, and gross totals for a single invoice line item.
 * Uses `item.vatIncluded` when defined, otherwise falls back to `fallbackVatIncluded`.
 */
export const calculateInvoiceItemTotals = (
  item: InvoiceItem,
  fallbackVatIncluded: boolean
): InvoiceItemTotals => {
  const vatIncluded = item.vatIncluded ?? fallbackVatIncluded;
  const quantity = item.quantity || 0;
  const unitPrice = item.unitPrice || 0;
  const vatRate = item.vatRate || 0;
  const factor = 1 + vatRate / 100;

  if (vatIncluded) {
    const grossTotal = roundCurrency(quantity * unitPrice);
    const netTotal = vatRate > 0 ? roundCurrency(grossTotal / factor) : grossTotal;
    const vatAmount = roundCurrency(grossTotal - netTotal);
    const unitPriceExclVat = vatRate > 0 ? roundCurrency(unitPrice / factor) : roundCurrency(unitPrice);

    return {
      unitPriceExclVat,
      unitPriceInclVat: roundCurrency(unitPrice),
      netTotal,
      vatAmount,
      grossTotal,
      vatRate,
      vatIncluded,
    };
  }

  const netTotal = roundCurrency(quantity * unitPrice);
  const vatAmount = vatRate > 0 ? roundCurrency(netTotal * (vatRate / 100)) : 0;
  const grossTotal = roundCurrency(netTotal + vatAmount);
  const unitPriceInclVat = vatRate > 0 ? roundCurrency(unitPrice * factor) : roundCurrency(unitPrice);

  return {
    unitPriceExclVat: roundCurrency(unitPrice),
    unitPriceInclVat,
    netTotal,
    vatAmount,
    grossTotal,
    vatRate,
    vatIncluded,
  };
};

/**
 * Compute cent-accurate invoice totals and per-rate VAT breakdown.
 * Legacy invoices without `vatIncluded` default to `true` (VAT-inclusive)
 * so existing saved records never shift retroactively.
 */
export const calculateInvoiceTotals = (
  invoice: Pick<Invoice, 'items' | 'vatIncluded'>
): InvoiceTotals => {
  const vatIncluded = invoice.vatIncluded ?? true;
  const rateMap = new Map<number, VatRateBreakdown>();

  let exclVat = 0;
  let vat = 0;
  let total = 0;

  for (const item of invoice.items || []) {
    const line = calculateInvoiceItemTotals(item, vatIncluded);
    exclVat = roundCurrency(exclVat + line.netTotal);
    vat = roundCurrency(vat + line.vatAmount);
    total = roundCurrency(total + line.grossTotal);

    const existing = rateMap.get(line.vatRate);
    if (existing) {
      existing.taxableBase = roundCurrency(existing.taxableBase + line.netTotal);
      existing.vatAmount = roundCurrency(existing.vatAmount + line.vatAmount);
      existing.grossTotal = roundCurrency(existing.grossTotal + line.grossTotal);
    } else {
      rateMap.set(line.vatRate, {
        vatRate: line.vatRate,
        taxableBase: line.netTotal,
        vatAmount: line.vatAmount,
        grossTotal: line.grossTotal,
      });
    }
  }

  const byRate = Array.from(rateMap.values()).sort((a, b) => b.vatRate - a.vatRate);

  return {
    exclVat,
    vat,
    total,
    vatIncluded,
    byRate,
  };
};
