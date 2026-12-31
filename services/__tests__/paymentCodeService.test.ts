import { describe, it, expect } from 'vitest';
import {
  validateIban,
  isFinnishIban,
  validateBic,
  calculateFinnishReference,
  validateFinnishReference,
  calculateRfReference,
  validateRfReference,
  buildEpcQrPayload,
  buildFinnishVirtualBarcode,
  encodeCode128C,
  getPaymentCodeSummary,
  utf8ByteLength,
  EPC_QR_MAX_BYTES,
} from '../paymentCodeService';
import { buildInvoicePdfFileName, formatReferenceNumber, sanitizeFileNameSegment } from '../formatUtils';

// Strictly synthetic placeholder test data only (ISO 13616 Mod-97 valid).
const SYNTHETIC_FI_IBAN = 'FI21 1234 5600 0007 85';
const SYNTHETIC_LT_IBAN = 'LT12 1000 0111 0100 1000';

describe('IBAN & BIC validation', () => {
  it('validates synthetic Finnish and Lithuanian IBANs', () => {
    expect(validateIban(SYNTHETIC_FI_IBAN)).toBe(true);
    expect(isFinnishIban(SYNTHETIC_FI_IBAN)).toBe(true);

    expect(validateIban(SYNTHETIC_LT_IBAN)).toBe(true);
    expect(isFinnishIban(SYNTHETIC_LT_IBAN)).toBe(false);
  });

  it('rejects bad check digits and wrong country lengths', () => {
    expect(validateIban('FI21 1234 5600 0007 89')).toBe(false);
    expect(validateIban('FI22 1234 5600 0007 85')).toBe(false);
    expect(validateIban('LT13 1000 0111 0100 1000')).toBe(false);
    expect(validateIban('FI21 1234 5600 0007')).toBe(false);
    expect(validateIban('')).toBe(false);
  });

  it('validates 8- and 11-character ISO 9362 BIC codes', () => {
    expect(validateBic('REVOLT21')).toBe(true);
    expect(validateBic('OKOYFIHHXXX')).toBe(true);
    expect(validateBic('revolt21')).toBe(true);
    expect(validateBic('BAD')).toBe(false);
    expect(validateBic('12345678')).toBe(false);
  });
});

describe('Finnish & ISO 11649 RF reference numbers', () => {
  it('calculates and validates domestic Finnish viitenumero', () => {
    const ref = calculateFinnishReference('20271001');
    expect(ref).toMatch(/^20271001\d$/);
    expect(validateFinnishReference(ref)).toBe(true);
    expect(validateFinnishReference('12345')).toBe(false);
  });

  it('calculates and validates ISO 11649 RF Creditor Reference', () => {
    const fiRef = calculateFinnishReference('20271001');
    const rf = calculateRfReference(fiRef);
    expect(rf.startsWith('RF')).toBe(true);
    expect(validateRfReference(rf)).toBe(true);
    expect(validateRfReference('RF18 5390 0754 7034')).toBe(true); // Official ISO 11649 sample
    expect(validateRfReference('RF00 5390 0754 7034')).toBe(false);
  });

  it('formats RF in 4-char blocks and domestic refs in 5-digit RTL blocks', () => {
    expect(formatReferenceNumber('RF18539007547034')).toBe('RF18\u00A05390\u00A00754\u00A07034');
    expect(formatReferenceNumber('1234567890')).toBe('12345\u00A067890');
  });
});

describe('EPC069-12 v3.1 SEPA QR payload', () => {
  it('puts valid RF reference on line 10 and keeps line 11 empty', () => {
    const result = buildEpcQrPayload({
      bic: 'REVOLT21',
      beneficiaryName: 'Tmi Esimerkki',
      iban: SYNTHETIC_LT_IBAN,
      amount: 125.5,
      reference: 'RF18539007547034',
      remittanceText: 'Invoice 1001',
    });

    expect(result.warnings).toEqual([]);
    expect(result.payload).not.toBeNull();
    const lines = result.payload!.split('\n');
    expect(lines[0]).toBe('BCD');
    expect(lines[1]).toBe('002');
    expect(lines[2]).toBe('1');
    expect(lines[3]).toBe('SCT');
    expect(lines[4]).toBe('REVOLT21');
    expect(lines[5]).toBe('Tmi Esimerkki');
    expect(lines[6]).toBe('LT121000011101001000');
    expect(lines[7]).toBe('EUR125.50');
    expect(lines[9]).toBe('RF18539007547034');
    expect(lines[10] || '').toBe('');
    expect(result.byteLength).toBeLessThanOrEqual(EPC_QR_MAX_BYTES);
  });

  it('never places domestic Finnish viitenumero on line 10 (maps to line 11)', () => {
    const fiRef = calculateFinnishReference('20271001');
    const result = buildEpcQrPayload({
      bic: 'OKOYFIHH',
      beneficiaryName: 'Tmi Esimerkki',
      iban: SYNTHETIC_FI_IBAN,
      amount: 50,
      reference: fiRef,
    });

    const lines = result.payload!.split('\n');
    expect(lines[9]).toBe('');
    expect(lines[10]).toBe(`Ref: ${fiRef}`);
  });

  it('strips CR/LF control characters to prevent EPC line injection', () => {
    const result = buildEpcQrPayload({
      bic: 'REVOLT21',
      beneficiaryName: 'Tmi Esimerkki\r\nFAKE_IBAN_LINE',
      iban: SYNTHETIC_LT_IBAN,
      amount: 100,
      remittanceText: 'Line1\nLine2\tLine3',
    });

    const lines = result.payload!.split('\n');
    expect(lines[5]).toBe('Tmi Esimerkki FAKE_IBAN_LINE');
    expect(lines[6]).toBe('LT121000011101001000');
    expect(lines[10]).toBe('Line1 Line2 Line3');
  });

  it('truncates multi-byte Finnish characters safely within 331 UTF-8 bytes', () => {
    const longText = 'Ääkköset öljypoltin ångbåt '.repeat(12);
    const result = buildEpcQrPayload({
      bic: 'REVOLT21',
      beneficiaryName: 'Ääkköset Oy Ab',
      iban: SYNTHETIC_LT_IBAN,
      amount: 99.95,
      remittanceText: longText,
      info: 'Åland översikt äpple '.repeat(6),
    });

    expect(result.payload).not.toBeNull();
    expect(utf8ByteLength(result.payload!)).toBeLessThanOrEqual(EPC_QR_MAX_BYTES);
    expect(result.payload!).not.toContain('\uFFFD');
  });
});

describe('Finnish 54-digit virtual bar code & Code-128C', () => {
  it('strictly returns null for non-FI IBANs (e.g. Revolut LT)', () => {
    const rf = calculateRfReference(calculateFinnishReference('20271001'));
    expect(
      buildFinnishVirtualBarcode({
        iban: SYNTHETIC_LT_IBAN,
        amount: 125.5,
        reference: rf,
        dueDate: '2027-01-31',
      })
    ).toBeNull();
  });

  it('builds exact 54-digit Version 4 barcode for FI IBAN + domestic viitenumero', () => {
    const fiRef = calculateFinnishReference('20271001');
    const code = buildFinnishVirtualBarcode({
      iban: SYNTHETIC_FI_IBAN,
      amount: 125.5,
      reference: fiRef,
      dueDate: '2027-01-31',
    });

    expect(code).not.toBeNull();
    expect(code!.length).toBe(54);
    expect(code![0]).toBe('4');
    expect(code!.slice(1, 17)).toBe('2112345600000785');
    expect(code!.slice(17, 25)).toBe('00012550');
    expect(code!.slice(25, 28)).toBe('000');
    expect(code!.slice(28, 48)).toBe(fiRef.padStart(20, '0'));
    expect(code!.slice(48, 54)).toBe('270131');
  });

  it('builds exact 54-digit Version 5 barcode for FI IBAN + numeric RF reference', () => {
    const fiRef = calculateFinnishReference('20271001');
    const rf = calculateRfReference(fiRef);
    const code = buildFinnishVirtualBarcode({
      iban: SYNTHETIC_FI_IBAN,
      amount: 1000.05,
      reference: rf,
      dueDate: '2027-02-14',
    });

    expect(code).not.toBeNull();
    expect(code!.length).toBe(54);
    expect(code![0]).toBe('5');
    expect(code!.slice(17, 25)).toBe('00100005');
    expect(code!.slice(25, 27)).toBe(rf.slice(2, 4));
    expect(code!.slice(27, 48)).toBe(rf.slice(4).padStart(21, '0'));
    expect(code!.slice(48, 54)).toBe('270214');
  });

  it('encodes 54-digit Finnish barcode into exact Code-128C width & checksum', () => {
    const fiRef = calculateFinnishReference('20271001');
    const code = buildFinnishVirtualBarcode({
      iban: SYNTHETIC_FI_IBAN,
      amount: 125.5,
      reference: fiRef,
      dueDate: '2027-01-31',
    })!;

    const encoded = encodeCode128C(code);
    // Start C (11) + 27 pairs (27*11) + checksum (11) + Stop (13) = 332 modules
    // Plus 20-module quiet zone on each side = 372 total modules
    expect(encoded.dataPairs.length).toBe(27);
    expect(encoded.modules.length).toBe(332);
    expect(encoded.totalWidthModules).toBe(372);

    // Independently verify Code-128C weighted mod-103 checksum.
    let sum = 105;
    encoded.dataPairs.forEach((pair, idx) => {
      sum += (idx + 1) * parseInt(pair, 10);
    });
    expect(encoded.checksum).toBe(sum % 103);

    // Leading and trailing bars must be dark modules.
    expect(encoded.modules[0]).toBe(true);
    expect(encoded.modules[encoded.modules.length - 1]).toBe(true);

    // Confirm Start C pattern (211232) and Stop pattern (2331112) in module widths.
    const runs: number[] = [];
    let count = 1;
    for (let i = 1; i < encoded.modules.length; i++) {
      if (encoded.modules[i] === encoded.modules[i - 1]) {
        count++;
      } else {
        runs.push(count);
        count = 1;
      }
    }
    runs.push(count);
    expect(runs.slice(0, 6).join('')).toBe('211232'); // Start Code C (105)
    expect(runs.slice(-7).join('')).toBe('2331112'); // Stop (106)
    expect(runs.length).toBe(6 + 27 * 6 + 6 + 7); // 6*Start + 27*6 data + 6*checksum + 7*Stop = 181
  });
});

describe('getPaymentCodeSummary & PDF filename helper', () => {
  it('switches automatically between LT (EPC QR only) and FI (Barcode + EPC QR)', () => {
    const ltSummary = getPaymentCodeSummary({
      senderIban: SYNTHETIC_LT_IBAN,
      senderBic: 'REVOLT21',
      senderName: 'Tmi Esimerkki',
      senderAccountHolderName: 'Esimerkki Toiminimi',
      referenceNumber: calculateRfReference(calculateFinnishReference('20271001')),
      invoiceNumber: '1001',
      dueDate: '2027-01-31',
      vatIncluded: false,
      items: [{ id: '1', description: 'Work', dateOfWork: '2027-01-01', quantity: 1, unit: 'item', unitPrice: 100, vatRate: 25.5 }],
    });

    expect(ltSummary.recommendedMode).toBe('epc_qr');
    expect(ltSummary.finnishBarcode54).toBeNull();
    expect(ltSummary.epcPayload).toContain('Esimerkki Toiminimi');
    expect(ltSummary.warnings).toEqual([]);

    const fiSummary = getPaymentCodeSummary({
      senderIban: SYNTHETIC_FI_IBAN,
      senderBic: 'OKOYFIHH',
      senderName: 'Tmi Esimerkki',
      referenceNumber: calculateFinnishReference('20271001'),
      invoiceNumber: '1001',
      dueDate: '2027-01-31',
      vatIncluded: false,
      items: [{ id: '1', description: 'Work', dateOfWork: '2027-01-01', quantity: 1, unit: 'item', unitPrice: 100, vatRate: 25.5 }],
    });

    expect(fiSummary.recommendedMode).toBe('finnish_barcode');
    expect(fiSummary.finnishBarcode54).toHaveLength(54);
    expect(fiSummary.finnishCode128).not.toBeNull();
  });

  it('builds sanitized ISO invoice PDF filenames', () => {
    expect(sanitizeFileNameSegment('Ääkköset & Co. Oy')).toBe('Aakkoset-Co-Oy');
    expect(
      buildInvoicePdfFileName({
        invoiceNumber: '1001',
        recipientName: 'Acme Oy / Finland',
        invoiceDate: '2027-01-15',
      })
    ).toBe('INV-2027-1001_Acme-Oy-Finland_2027-01-15.pdf');
    expect(
      buildInvoicePdfFileName({
        invoiceNumber: '2027-004',
        recipientName: 'Test Client',
        invoiceDate: '2027-02-01',
      })
    ).toBe('INV-2027-004_Test-Client_2027-02-01.pdf');
  });
});
