import { Invoice } from '../types';
import { calculateInvoiceTotals } from './invoiceCalculations';

export const EPC_QR_MAX_BYTES = 331;
// Generous 20-module quiet zones (ISO/IEC 15417 min is 10) for reliable mobile screen scanning.
export const CODE128_QUIET_ZONE_MODULES = 20;

// ISO/IEC 15417 Code 128 bar/space width patterns (values 0..106).
// Each value 0..105 sums to 11 modules (3 bars, 3 spaces); Stop (106) sums to 13 modules (4 bars, 3 spaces).
const CODE128_PATTERNS: readonly string[] = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213', // 0-9
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132', // 10-19
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211', // 20-29
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313', // 30-39
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331', // 40-49
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111', // 50-59
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214', // 60-69
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111', // 70-79
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141', // 80-89
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141', // 90-99
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',                               // 100-106
];

// Official IBAN lengths for common SEPA/European countries.
const IBAN_COUNTRY_LENGTHS: Readonly<Record<string, number>> = {
  AT: 20, BE: 16, BG: 22, CH: 21, CY: 28, CZ: 24, DE: 22, DK: 18,
  EE: 20, ES: 24, FI: 18, FR: 27, GB: 22, GR: 27, HR: 21, HU: 28,
  IE: 22, IS: 26, IT: 27, LI: 21, LT: 20, LU: 20, LV: 21, MC: 27,
  MT: 31, NL: 18, NO: 15, PL: 28, PT: 25, RO: 24, SE: 24, SI: 19,
  SK: 24, SM: 27,
};

const utf8Encoder = new TextEncoder();

export interface EpcQrParams {
  bic?: string;
  beneficiaryName: string;
  iban: string;
  amount: number;
  purpose?: string;
  reference?: string;
  remittanceText?: string;
  info?: string;
}

export interface EpcQrResult {
  payload: string | null;
  byteLength: number;
  warnings: string[];
}

export interface FinnishBarcodeParams {
  iban: string;
  amount: number;
  reference?: string;
  dueDate?: string;
}

export interface Code128Result {
  modules: boolean[];
  quietZoneModules: number;
  totalWidthModules: number;
  checksum: number;
  dataPairs: string[];
}

export type ReferenceType = 'rf' | 'fi' | 'unstructured' | 'none';

export interface PaymentCodeSummary {
  ibanNormalized: string;
  ibanValid: boolean;
  ibanCountry: string;
  isFinnish: boolean;
  bicNormalized: string;
  bicValid: boolean;
  beneficiaryName: string;
  hasCustomVoPName: boolean;
  referenceNormalized: string;
  referenceType: ReferenceType;
  referenceValid: boolean;
  amount: number;
  epcPayload: string | null;
  epcBytes: number;
  finnishBarcode54: string | null;
  finnishCode128: Code128Result | null;
  recommendedMode: 'finnish_barcode' | 'epc_qr';
  warnings: string[];
}

export const stripControlChars = (input: string): string => {
  if (!input) return '';
  return input.replace(/[\x00-\x1F\x7F]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
};

export const utf8ByteLength = (str: string): number => utf8Encoder.encode(str).byteLength;

/**
 * Truncate a string to fit within `maxBytes` UTF-8 bytes without splitting multi-byte code points.
 */
export const truncateUtf8Bytes = (str: string, maxBytes: number): string => {
  if (maxBytes <= 0 || !str) return '';
  if (utf8ByteLength(str) <= maxBytes) return str;

  let used = 0;
  let result = '';
  for (const ch of str) {
    const chBytes = utf8ByteLength(ch);
    if (used + chBytes > maxBytes) break;
    used += chBytes;
    result += ch;
  }
  return result.trimEnd();
};

export const normalizeIban = (iban: string): string => {
  if (!iban) return '';
  return iban.replace(/[\s\u00A0-]+/g, '').toUpperCase();
};

export const getIbanCountry = (iban: string): string => {
  const clean = normalizeIban(iban);
  return /^[A-Z]{2}/.test(clean) ? clean.slice(0, 2) : '';
};

const alphanumericToDigits = (input: string): string => {
  let out = '';
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (code >= 48 && code <= 57) {
      out += input[i];
    } else if (code >= 65 && code <= 90) {
      out += String(code - 55); // A=10 .. Z=35
    } else {
      return '';
    }
  }
  return out;
};

/**
 * Validate IBAN using ISO 13616 length checks and ISO 7064 Mod-97-10 via BigInt.
 */
export const validateIban = (iban: string): boolean => {
  const clean = normalizeIban(iban);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(clean)) return false;

  const country = clean.slice(0, 2);
  const expectedLength = IBAN_COUNTRY_LENGTHS[country];
  if (expectedLength && clean.length !== expectedLength) return false;
  if (clean.length < 15 || clean.length > 34) return false;

  const rearranged = clean.slice(4) + clean.slice(0, 4);
  const numeric = alphanumericToDigits(rearranged);
  if (!numeric) return false;

  return BigInt(numeric) % 97n === 1n;
};

export const isFinnishIban = (iban: string): boolean => {
  const clean = normalizeIban(iban);
  return clean.startsWith('FI') && clean.length === 18;
};

/**
 * Validate ISO 9362 BIC/SWIFT code (8 or 11 characters).
 */
export const validateBic = (bic: string): boolean => {
  const clean = (bic || '').replace(/[\s\u00A0]+/g, '').toUpperCase();
  return /^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(clean);
};

/**
 * Calculate domestic Finnish payment reference (viitenumero) using 7-3-1 weights.
 */
export const calculateFinnishReference = (base: string): string => {
  const digits = (base || '').replace(/\D+/g, '');
  if (!digits) return '';
  const weights = [7, 3, 1];
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    const digit = parseInt(digits[digits.length - 1 - i], 10);
    sum += digit * weights[i % 3];
  }
  const check = (10 - (sum % 10)) % 10;
  return `${digits}${check}`;
};

/**
 * Validate domestic Finnish reference number (viitenumero): 4-20 digits, valid 7-3-1 check digit.
 */
export const validateFinnishReference = (ref: string): boolean => {
  const clean = (ref || '').replace(/[\s\u00A0]+/g, '');
  if (!/^[1-9]\d{3,19}$/.test(clean)) return false;
  const base = clean.slice(0, -1);
  return calculateFinnishReference(base) === clean;
};

/**
 * Generate an ISO 11649 RF Creditor Reference from a base or domestic Finnish reference.
 */
export const calculateRfReference = (baseOrFinnishRef: string): string => {
  const clean = (baseOrFinnishRef || '').replace(/[\s\u00A0-]+/g, '').toUpperCase();
  if (!clean) return '';
  // Strip leading RF + 2 check digits if someone passes an existing RF reference.
  const body = /^RF\d{2}[A-Z0-9]{1,21}$/.test(clean) ? clean.slice(4) : clean;
  if (!/^[A-Z0-9]{1,21}$/.test(body)) return '';

  const numeric = alphanumericToDigits(`${body}RF00`);
  if (!numeric) return '';

  const check = 98n - (BigInt(numeric) % 97n);
  return `RF${String(check).padStart(2, '0')}${body}`;
};

/**
 * Validate an ISO 11649 RF Creditor Reference using ISO 7064 Mod-97-10.
 */
export const validateRfReference = (rf: string): boolean => {
  const clean = (rf || '').replace(/[\s\u00A0-]+/g, '').toUpperCase();
  if (!/^RF\d{2}[A-Z0-9]{1,21}$/.test(clean)) return false;
  const rearranged = clean.slice(4) + clean.slice(0, 4);
  const numeric = alphanumericToDigits(rearranged);
  if (!numeric) return false;
  return BigInt(numeric) % 97n === 1n;
};

export const classifyReference = (
  ref: string
): { normalized: string; type: ReferenceType; valid: boolean } => {
  const raw = (ref || '').trim();
  if (!raw) return { normalized: '', type: 'none', valid: true };

  const compact = raw.replace(/[\s\u00A0-]+/g, '').toUpperCase();
  if (compact.startsWith('RF')) {
    return {
      normalized: compact,
      type: 'rf',
      valid: validateRfReference(compact),
    };
  }

  if (/^\d+$/.test(compact)) {
    const noLeadingZeros = compact.replace(/^0+/, '');
    if (noLeadingZeros.length >= 4 && noLeadingZeros.length <= 20) {
      return {
        normalized: noLeadingZeros,
        type: 'fi',
        valid: validateFinnishReference(noLeadingZeros),
      };
    }
    return { normalized: compact, type: 'unstructured', valid: true };
  }

  return { normalized: stripControlChars(raw), type: 'unstructured', valid: true };
};

/**
 * Build a strict EPC069-12 v3.1 SEPA Credit Transfer QR payload.
 * - LF (\n) separated, max 331 UTF-8 bytes, no control-character injection.
 * - Line 10 receives ONLY a valid ISO 11649 RF Creditor Reference.
 * - Domestic Finnish numeric viitenumero or free text goes into Line 11 (unstructured).
 */
export const buildEpcQrPayload = (params: EpcQrParams): EpcQrResult => {
  const warnings: string[] = [];
  const iban = normalizeIban(params.iban);
  if (!validateIban(iban)) {
    return { payload: null, byteLength: 0, warnings: ['Valid IBAN is required for SEPA QR code.'] };
  }

  let bic = (params.bic || '').replace(/[\s\u00A0]+/g, '').toUpperCase();
  if (bic && !validateBic(bic)) {
    warnings.push('BIC/SWIFT format looks invalid; omitting BIC from SEPA QR payload.');
    bic = '';
  }

  const beneficiary = truncateUtf8Bytes(stripControlChars(params.beneficiaryName), 70);
  if (!beneficiary) {
    return { payload: null, byteLength: 0, warnings: ['Account holder / beneficiary name is required for SEPA QR code.'] };
  }

  let amountStr = '';
  if (Number.isFinite(params.amount) && params.amount > 0) {
    if (params.amount > 999999999.99) {
      warnings.push('Amount exceeds EPC QR maximum (999 999 999,99 €); amount omitted.');
    } else {
      amountStr = `EUR${params.amount.toFixed(2)}`;
    }
  }

  const purpose = stripControlChars(params.purpose || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);

  const refInfo = classifyReference(params.reference || '');
  let structuredRef = '';
  let unstructuredRef = '';

  if (refInfo.type === 'rf' && refInfo.valid) {
    structuredRef = refInfo.normalized.slice(0, 35);
  } else if (refInfo.type === 'fi' && refInfo.normalized) {
    unstructuredRef = `Ref: ${refInfo.normalized}`;
    if (!refInfo.valid) {
      warnings.push('Finnish reference check digit looks invalid; included as unstructured text.');
    }
  } else if (refInfo.type === 'rf' && !refInfo.valid) {
    unstructuredRef = `Ref: ${refInfo.normalized}`;
    warnings.push('RF reference check digits are invalid; cannot use EPC structured Line 10.');
  } else if (refInfo.type === 'unstructured' && refInfo.normalized) {
    unstructuredRef = refInfo.normalized;
  }

  if (!structuredRef && !unstructuredRef && params.remittanceText) {
    unstructuredRef = stripControlChars(params.remittanceText);
  }

  // EPC069-12 rule: Lines 10 and 11 are mutually exclusive.
  if (structuredRef) {
    unstructuredRef = '';
  }

  unstructuredRef = truncateUtf8Bytes(stripControlChars(unstructuredRef), 140);
  let info = truncateUtf8Bytes(stripControlChars(params.info || ''), 70);

  const buildLines = (name: string, unstructured: string, extraInfo: string): string[] => {
    const lines = [
      'BCD',
      '002',
      '1',
      'SCT',
      bic,
      name,
      iban,
      amountStr,
      purpose,
      structuredRef,
      unstructured,
      extraInfo,
    ];
    while (lines.length > 8 && lines[lines.length - 1] === '') {
      lines.pop();
    }
    return lines;
  };

  let lines = buildLines(beneficiary, unstructuredRef, info);
  let payload = lines.join('\n');

  // Enforce 331 UTF-8 byte ceiling safely (truncate optional trailing fields first).
  if (utf8ByteLength(payload) > EPC_QR_MAX_BYTES) {
    const excess = utf8ByteLength(payload) - EPC_QR_MAX_BYTES;
    info = truncateUtf8Bytes(info, Math.max(0, utf8ByteLength(info) - excess));
    lines = buildLines(beneficiary, unstructuredRef, info);
    payload = lines.join('\n');
  }

  if (utf8ByteLength(payload) > EPC_QR_MAX_BYTES) {
    const excess = utf8ByteLength(payload) - EPC_QR_MAX_BYTES;
    unstructuredRef = truncateUtf8Bytes(unstructuredRef, Math.max(0, utf8ByteLength(unstructuredRef) - excess));
    lines = buildLines(beneficiary, unstructuredRef, info);
    payload = lines.join('\n');
  }

  let finalName = beneficiary;
  if (utf8ByteLength(payload) > EPC_QR_MAX_BYTES) {
    const excess = utf8ByteLength(payload) - EPC_QR_MAX_BYTES;
    finalName = truncateUtf8Bytes(finalName, Math.max(1, utf8ByteLength(finalName) - excess));
    lines = buildLines(finalName, unstructuredRef, info);
    payload = lines.join('\n');
  }

  return {
    payload,
    byteLength: utf8ByteLength(payload),
    warnings,
  };
};

const formatBarcodeDueDate = (dueDate?: string): string => {
  if (!dueDate) return '000000';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dueDate.trim());
  if (!match) return '000000';
  const [, yyyy, mm, dd] = match;
  return `${yyyy.slice(2)}${mm}${dd}`;
};

/**
 * Build a 54-digit Finanssiala ry Finnish virtual bar code (virtuaaliviivakoodi).
 * Strictly returns null for non-FI IBANs (e.g. Revolut LT).
 * - Version 4: domestic numeric viitenumero
 * - Version 5: ISO 11649 RF Creditor Reference
 */
export const buildFinnishVirtualBarcode = (params: FinnishBarcodeParams): string | null => {
  const iban = normalizeIban(params.iban);
  if (!isFinnishIban(iban) || !validateIban(iban)) return null;

  const accountDigits = iban.slice(2); // 16 digits
  if (!/^\d{16}$/.test(accountDigits)) return null;

  if (!Number.isFinite(params.amount) || params.amount < 0 || params.amount > 999999.99) {
    return null;
  }

  const totalCents = Math.round(params.amount * 100 + 1e-9);
  const euros = String(Math.floor(totalCents / 100)).padStart(6, '0');
  const cents = String(totalCents % 100).padStart(2, '0');
  const due = formatBarcodeDueDate(params.dueDate);

  const refInfo = classifyReference(params.reference || '');

  if (refInfo.type === 'rf' && refInfo.valid) {
    const checkDigits = refInfo.normalized.slice(2, 4);
    const body = refInfo.normalized.slice(4);
    if (!/^\d{1,21}$/.test(body)) return null;
    const paddedBody = body.padStart(21, '0');
    const result = `5${accountDigits}${euros}${cents}${checkDigits}${paddedBody}${due}`;
    return result.length === 54 ? result : null;
  }

  if (refInfo.type === 'fi' && refInfo.valid) {
    const paddedRef = refInfo.normalized.padStart(20, '0');
    const result = `4${accountDigits}${euros}${cents}000${paddedRef}${due}`;
    return result.length === 54 ? result : null;
  }

  return null;
};

/**
 * Pure-TS Code-128 Subset C encoder (ISO/IEC 15417).
 * Accepts an even-length string of ASCII digits (e.g. 54-digit Finnish virtual bar code).
 */
export const encodeCode128C = (digits: string): Code128Result => {
  if (!/^\d+$/.test(digits) || digits.length % 2 !== 0) {
    throw new Error('Code-128C requires an even-length numeric string.');
  }

  const startValue = 105; // Start Code C
  const values: number[] = [startValue];
  const dataPairs: string[] = [];

  for (let i = 0; i < digits.length; i += 2) {
    const pair = digits.slice(i, i + 2);
    dataPairs.push(pair);
    values.push(parseInt(pair, 10));
  }

  let checksumTotal = startValue;
  for (let i = 1; i < values.length; i++) {
    checksumTotal += i * values[i];
  }
  const checksum = checksumTotal % 103;
  values.push(checksum);
  values.push(106); // Stop pattern

  const modules: boolean[] = [];
  for (const val of values) {
    const pattern = CODE128_PATTERNS[val];
    let isBar = true;
    for (let j = 0; j < pattern.length; j++) {
      const width = parseInt(pattern[j], 10);
      for (let w = 0; w < width; w++) {
        modules.push(isBar);
      }
      isBar = !isBar;
    }
  }

  return {
    modules,
    quietZoneModules: CODE128_QUIET_ZONE_MODULES,
    totalWidthModules: modules.length + CODE128_QUIET_ZONE_MODULES * 2,
    checksum,
    dataPairs,
  };
};

/**
 * Unified payment code summary for an invoice (shared by UI preview and PDF generator).
 */
export const getPaymentCodeSummary = (
  invoice: Pick<
    Invoice,
    | 'senderIban'
    | 'senderBic'
    | 'senderName'
    | 'senderAccountHolderName'
    | 'referenceNumber'
    | 'invoiceNumber'
    | 'dueDate'
    | 'items'
    | 'vatIncluded'
  >
): PaymentCodeSummary => {
  const ibanNormalized = normalizeIban(invoice.senderIban);
  const ibanCountry = getIbanCountry(ibanNormalized);
  const isFinnish = isFinnishIban(ibanNormalized);
  const ibanValid = validateIban(ibanNormalized);

  const bicNormalized = (invoice.senderBic || '').replace(/[\s\u00A0]+/g, '').toUpperCase();
  const bicValid = !bicNormalized || validateBic(bicNormalized);

  const customVoP = (invoice.senderAccountHolderName || '').trim();
  const beneficiaryName = customVoP || (invoice.senderName || '').trim();

  const refInfo = classifyReference(invoice.referenceNumber || '');
  const amount = calculateInvoiceTotals(invoice).total;

  const warnings: string[] = [];

  if (!ibanNormalized) {
    warnings.push('Add an IBAN bank account to generate payment QR/barcode.');
  } else if (!ibanValid) {
    warnings.push('IBAN checksum is invalid. Double-check all characters before sending.');
  }

  if (bicNormalized && !bicValid) {
    warnings.push('BIC/SWIFT code must be 8 or 11 characters (ISO 9362).');
  }

  if (!isFinnish && ibanValid && !customVoP) {
    warnings.push(
      'Non-FI IBAN: set Account Holder Name (VoP) to match the exact registered bank name for EU Verification of Payee.'
    );
  }

  if (refInfo.type === 'rf' && !refInfo.valid) {
    warnings.push('RF Creditor Reference check digits are invalid (ISO 11649).');
  } else if (refInfo.type === 'fi' && !refInfo.valid) {
    warnings.push('Finnish reference number (viitenumero) check digit is invalid.');
  }

  const epcResult = buildEpcQrPayload({
    bic: bicNormalized,
    beneficiaryName,
    iban: ibanNormalized,
    amount,
    reference: invoice.referenceNumber,
    remittanceText: invoice.invoiceNumber ? `Invoice ${invoice.invoiceNumber}` : undefined,
  });

  for (const w of epcResult.warnings) {
    if (!warnings.includes(w) && ibanNormalized) {
      warnings.push(w);
    }
  }

  const finnishBarcode54 = isFinnish
    ? buildFinnishVirtualBarcode({
        iban: ibanNormalized,
        amount,
        reference: invoice.referenceNumber,
        dueDate: invoice.dueDate,
      })
    : null;

  const finnishCode128 = finnishBarcode54 ? encodeCode128C(finnishBarcode54) : null;

  return {
    ibanNormalized,
    ibanValid,
    ibanCountry,
    isFinnish,
    bicNormalized,
    bicValid,
    beneficiaryName,
    hasCustomVoPName: Boolean(customVoP),
    referenceNormalized: refInfo.normalized,
    referenceType: refInfo.type,
    referenceValid: refInfo.valid,
    amount,
    epcPayload: epcResult.payload,
    epcBytes: epcResult.byteLength,
    finnishBarcode54,
    finnishCode128,
    recommendedMode: isFinnish ? 'finnish_barcode' : 'epc_qr',
    warnings,
  };
};
