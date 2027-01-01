import { parsePlainDateIso } from './finnishCalendar';

/**
 * Finnish Localization Utilities (SFS 4175 Standard)
 * 
 * Rules:
 * - Currency: 18 255,00 € (thousands separated by non-breaking space, decimal comma, trailing €)
 * - Dates: d.m.yyyy (e.g. 2.10.2026, 15.1.2027)
 * - Percentages: 25,5 %, 13,0 % (decimal comma, space before %)
 * - Number parsing: supports both comma (,) and dot (.)
 */

export const formatFinnishCurrency = (amount: number, showSymbol: boolean = true): string => {
  if (isNaN(amount) || amount === null || amount === undefined) {
    return showSymbol ? '0,00 €' : '0,00';
  }

  const isNegative = amount < 0;
  const absAmount = Math.abs(amount);

  // Format with Finnish locale (non-breaking space for thousands, comma for decimals)
  const parts = absAmount.toFixed(2).split('.');
  const integerPart = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, '\u00A0');
  const decimalPart = parts[1];

  const formatted = `${integerPart},${decimalPart}`;
  const sign = isNegative ? '-' : '';

  return showSymbol ? `${sign}${formatted}\u00A0€` : `${sign}${formatted}`;
};

export const formatFinnishNumber = (num: number, minDecimals: number = 0, maxDecimals: number = 2): string => {
  if (isNaN(num) || num === null || num === undefined) return '0';

  return num.toLocaleString('fi-FI', {
    minimumFractionDigits: minDecimals,
    maximumFractionDigits: maxDecimals,
  });
};

export const formatFinnishPercent = (pct: number, decimals: number = 1): string => {
  if (isNaN(pct) || pct === null || pct === undefined) return '0,0\u00A0%';
  const numStr = formatFinnishNumber(pct, decimals, decimals);
  return `${numStr}\u00A0%`;
};

export const formatFinnishDate = (dateStr: string | Date | undefined): string => {
  if (!dateStr) return '';
  if (typeof dateStr === 'string') {
    const plain = parsePlainDateIso(dateStr);
    if (plain) {
      return `${plain.day}.${plain.month}.${plain.year}`;
    }
  }
  const d = typeof dateStr === 'string' ? new Date(dateStr) : dateStr;
  if (isNaN(d.getTime())) return '';
  return `${d.getDate()}.${d.getMonth() + 1}.${d.getFullYear()}`;
};

export const formatFinnishTime = (dateStr: string | Date | undefined, includeSeconds: boolean = false): string => {
  if (!dateStr) return '';
  const d = typeof dateStr === 'string' ? new Date(dateStr) : dateStr;
  if (isNaN(d.getTime())) return '';
  const hours = String(d.getHours()).padStart(2, '0');
  const minutes = String(d.getMinutes()).padStart(2, '0');
  if (includeSeconds) {
    const seconds = String(d.getSeconds()).padStart(2, '0');
    return `klo\u00A0${hours}.${minutes}.${seconds}`;
  }
  return `klo\u00A0${hours}.${minutes}`;
};

export const formatFinnishDateTime = (dateStr: string | Date | undefined): string => {
  if (!dateStr) return '';
  const d = typeof dateStr === 'string' ? new Date(dateStr) : dateStr;
  if (isNaN(d.getTime())) return '';
  return `${formatFinnishDate(d)}\u00A0${formatFinnishTime(d)}`;
};

export const formatFinnishDateRange = (startStr: string, endStr: string): string => {
  return `${formatFinnishDate(startStr)}\u00A0–\u00A0${formatFinnishDate(endStr)}`;
};

/**
 * Normalize IBAN input to canonical uppercase alphanumeric string (ISO 13616 max 34 chars).
 */
export const sanitizeIbanInput = (iban: string): string => {
  if (!iban) return '';
  return iban.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 34);
};

/**
 * Format IBAN with regular ASCII spaces in 4-character blocks for editable inputs and PDFs.
 * e.g. "FI2112345600000785" -> "FI21 1234 5600 0007 85"
 */
export const formatIbanForInput = (iban: string): string => {
  const clean = sanitizeIbanInput(iban);
  return clean.replace(/(.{4})(?=.)/g, '$1 ');
};

/**
 * Compute caret index inside a 4-char spaced IBAN string after `alnumCount`
 * alphanumeric characters.
 */
export const caretIndexAfterAlnumCount = (formatted: string, alnumCount: number): number => {
  if (alnumCount <= 0) return 0;
  let seen = 0;
  for (let i = 0; i < formatted.length; i++) {
    if (/[A-Za-z0-9]/.test(formatted[i])) {
      seen++;
      if (seen === alnumCount) return i + 1;
    }
  }
  return formatted.length;
};

/**
 * Format Finnish IBAN with non-breaking spaces in 4-character blocks
 * e.g. FI21 1234 5600 0007 85
 */
export const formatFinnishIban = (iban: string): string => {
  if (!iban) return '';
  const clean = iban.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  return clean.replace(/(.{4})/g, '$1\u00A0').trim();
};

/**
 * Format reference number:
 * - ISO 11649 RF Creditor Reference: 4-character blocks (e.g. RF18 5390 0754)
 * - Domestic Finnish viitenumero: 5-digit groups from right to left (e.g. 12345 67890)
 */
export const formatReferenceNumber = (ref: string): string => {
  if (!ref) return '';
  const compact = ref.replace(/[\s\u00A0-]+/g, '').toUpperCase();
  if (compact.startsWith('RF')) {
    return compact.replace(/(.{4})/g, '$1\u00A0').trim();
  }
  const digitsOnly = ref.replace(/[^0-9]/g, '');
  if (!digitsOnly) return ref;
  const reversed = digitsOnly.split('').reverse().join('');
  const groupedReversed = reversed.replace(/(.{5})/g, '$1\u00A0').trim();
  return groupedReversed.split('').reverse().join('');
};

/**
 * Backward-compatible alias for formatting Finnish or RF reference numbers.
 */
export const formatFinnishReference = formatReferenceNumber;

/**
 * Sanitize a string for safe ISO-compliant filenames (no spaces or reserved characters).
 */
export const sanitizeFileNameSegment = (input: string, maxLength: number = 40): string => {
  if (!input) return 'Client';
  const ascii = input
    .trim()
    .replace(/ä/g, 'a')
    .replace(/Ä/g, 'A')
    .replace(/ö/g, 'o')
    .replace(/Ö/g, 'O')
    .replace(/å/g, 'a')
    .replace(/Å/g, 'A')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '');
  const cleaned = ascii
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '');
  return (cleaned || 'Client').slice(0, maxLength);
};

/**
 * Build standard outgoing invoice PDF filename: INV-YYYY-NNN_Client_YYYY-MM-DD.pdf
 */
export const buildInvoicePdfFileName = (invoice: {
  invoiceNumber: string;
  recipientName: string;
  invoiceDate: string;
}): string => {
  const isoDate = /^\d{4}-\d{2}-\d{2}$/.test(invoice.invoiceDate || '')
    ? invoice.invoiceDate
    : new Date().toISOString().split('T')[0];
  const year = isoDate.slice(0, 4);
  const rawNum = sanitizeFileNameSegment(invoice.invoiceNumber || '001', 24);
  const invoiceCode = /^INV-/i.test(rawNum)
    ? rawNum.toUpperCase()
    : rawNum.startsWith(`${year}-`)
      ? `INV-${rawNum}`
      : `INV-${year}-${rawNum}`;
  const client = sanitizeFileNameSegment(invoice.recipientName || 'Client', 36);
  return `${invoiceCode}_${client}_${isoDate}.pdf`;
};

export const parseFinnishNumber = (input: string | number): number => {
  if (typeof input === 'number') return input;
  if (!input) return 0;
  // Replace non-breaking spaces and standard spaces, and swap comma with dot
  const sanitized = input.toString().replace(/[\s\u00A0]/g, '').replace(',', '.');
  const parsed = parseFloat(sanitized);
  return isNaN(parsed) ? 0 : parsed;
};

export const INVOICE_UNIT_OPTIONS: ReadonlyArray<{ value: string; label: string; shortLabel: string }> = [
  { value: 'item', label: 'pcs (kpl)', shortLabel: 'pcs' },
  { value: 'hour', label: 'hour (t)', shortLabel: 'h' },
  { value: 'day', label: 'day (pv)', shortLabel: 'pv' },
  { value: 'month', label: 'month (kk)', shortLabel: 'kk' },
  { value: 'km', label: 'km', shortLabel: 'km' },
];

export const formatInvoiceUnit = (unit?: string, short = false): string => {
  const match = INVOICE_UNIT_OPTIONS.find(opt => opt.value === unit);
  if (!match) return unit || 'pcs';
  return short ? match.shortLabel : match.label;
};
