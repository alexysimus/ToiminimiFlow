import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import QRCode from 'qrcode';
import { Invoice } from '../types';
import {
  formatFinnishCurrency,
  formatFinnishDate,
  formatIbanForInput,
  formatFinnishNumber,
  formatFinnishPercent,
  formatInvoiceUnit,
  formatReferenceNumber,
  buildInvoicePdfFileName,
} from './formatUtils';
import { calculateInvoiceItemTotals, calculateInvoiceTotals } from './invoiceCalculations';
import { getPaymentCodeSummary } from './paymentCodeService';
import { receiptFileService, inferYearFromFileName } from './receiptFileService';

export interface InvoicePdfOptions {
  /** Force normal browser download even when saved to Archive Folder */
  alwaysDownload?: boolean;
  /** Skip Archive Folder write and trigger browser download only */
  skipArchive?: boolean;
}

export interface InvoicePdfResult {
  fileName: string;
  savedToArchive: boolean;
  relativePath?: string;
  downloaded: boolean;
  error?: string;
}

/**
 * Draw crisp vector EPC069-12 QR code directly with PDF rectangles (infinite print sharpness).
 */
const drawVectorQrCode = (
  doc: jsPDF,
  payload: string,
  x: number,
  y: number,
  boxSizeMm: number
): boolean => {
  try {
    const qr = QRCode.create(payload, { errorCorrectionLevel: 'M' });
    const count = qr.modules.size;
    const data = qr.modules.data;
    const quietZoneModules = 4;
    const totalModules = count + quietZoneModules * 2;
    const moduleSize = boxSizeMm / totalModules;

    doc.setFillColor(255, 255, 255);
    doc.rect(x, y, boxSizeMm, boxSizeMm, 'F');
    doc.setDrawColor(210, 215, 225);
    doc.setLineWidth(0.2);
    doc.rect(x, y, boxSizeMm, boxSizeMm, 'S');

    doc.setFillColor(0, 0, 0);
    for (let row = 0; row < count; row++) {
      let col = 0;
      while (col < count) {
        if (data[row * count + col]) {
          const startCol = col;
          while (col < count && data[row * count + col]) col++;
          const runWidth = (col - startCol) * moduleSize;
          doc.rect(
            x + (startCol + quietZoneModules) * moduleSize,
            y + (row + quietZoneModules) * moduleSize,
            runWidth + 0.01,
            moduleSize + 0.01,
            'F'
          );
        } else {
          col++;
        }
      }
    }
    return true;
  } catch {
    return false;
  }
};

/**
 * Draw crisp vector Code-128C Finnish bank barcode (pankkiviivakoodi) per Finanssiala ry spec:
 * - Bar length: 70-105 mm (105 mm preferred by Finnish bank readers)
 * - Height: 10.0-12.7 mm (12 mm used)
 * - Left & right quiet zones: >= 20 mm empty unprinted space
 */
const drawVectorCode128C = (
  doc: jsPDF,
  modules: boolean[],
  barStartX: number,
  y: number,
  barLengthMm: number,
  barHeightMm: number
): void => {
  const quietZoneMm = 20;
  const moduleWidth = barLengthMm / modules.length;

  doc.setFillColor(255, 255, 255);
  doc.rect(barStartX - quietZoneMm, y, barLengthMm + quietZoneMm * 2, barHeightMm, 'F');

  doc.setFillColor(0, 0, 0);
  let i = 0;
  while (i < modules.length) {
    if (modules[i]) {
      const start = i;
      while (i < modules.length && modules[i]) i++;
      doc.rect(
        barStartX + start * moduleWidth,
        y,
        (i - start) * moduleWidth,
        barHeightMm,
        'F'
      );
    } else {
      i++;
    }
  }
};

export const generateInvoicePDF = async (
  invoice: Invoice,
  options?: InvoicePdfOptions
): Promise<InvoicePdfResult> => {
  const doc = new jsPDF();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const rightEdge = pageWidth - margin;

  const totals = calculateInvoiceTotals(invoice);
  const payment = getPaymentCodeSummary(invoice);
  const formattedRef = formatReferenceNumber(invoice.referenceNumber);
  const formattedIban = formatIbanForInput(invoice.senderIban);
  const isRfRef = payment.referenceType === 'rf';

  // --- Title ---
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  doc.setTextColor(15, 23, 42);
  doc.text('LASKU / INVOICE', margin, 25);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);

  // --- Header Details (Right side) ---
  const labelX = 122;
  const valueX = rightEdge;
  let currentY = 25;

  const addHeaderRow = (label: string, value: string) => {
    doc.setFont('helvetica', 'bold');
    doc.text(label, labelX, currentY);
    doc.setFont('helvetica', 'normal');
    doc.text(value, valueX, currentY, { align: 'right' });
    currentY += 6;
  };

  addHeaderRow('Laskunumero / Invoice No:', invoice.invoiceNumber);
  addHeaderRow('Päiväys / Date:', formatFinnishDate(invoice.invoiceDate));
  addHeaderRow('Maksuehto / Terms:', `${invoice.paymentDuration} pv / days`);
  addHeaderRow('Eräpäivä / Due Date:', formatFinnishDate(invoice.dueDate));
  addHeaderRow(
    isRfRef ? 'RF-viite / RF Ref:' : 'Viitenumero / Ref No:',
    formattedRef || '-'
  );

  // --- Receiver (Left side) ---
  doc.setFont('helvetica', 'bold');
  doc.text('Vastaanottaja / Recipient', margin, 38);
  doc.setFont('helvetica', 'normal');

  let receiverTextY = 45;
  doc.text(invoice.recipientName || '', margin, receiverTextY);
  receiverTextY += 5;

  if (invoice.recipientEmail) {
    doc.text(invoice.recipientEmail, margin, receiverTextY);
    receiverTextY += 5;
  }

  if (invoice.recipientBusinessId) {
    doc.text(`Business ID / Y-tunnus: ${invoice.recipientBusinessId}`, margin, receiverTextY);
    receiverTextY += 5;
  }

  if (invoice.recipientAddress) {
    const receiverAddrLines = doc.splitTextToSize(invoice.recipientAddress, 85);
    doc.text(receiverAddrLines, margin, receiverTextY);
    receiverTextY += receiverAddrLines.length * 5;
  }

  // --- Sender (Left side, below receiver) ---
  const senderY = Math.max(72, receiverTextY + 8);
  doc.setFont('helvetica', 'bold');
  doc.text('Myyjä / Sender', margin, senderY);
  doc.setFont('helvetica', 'normal');

  let senderTextY = senderY + 6.5;
  doc.text(invoice.senderName || '', margin, senderTextY);
  senderTextY += 5;
  if (invoice.senderEmail) {
    doc.text(invoice.senderEmail, margin, senderTextY);
    senderTextY += 5;
  }
  if (invoice.senderPhone) {
    doc.text(invoice.senderPhone, margin, senderTextY);
    senderTextY += 5;
  }
  if (invoice.senderBusinessId) {
    doc.text(`Business ID / Y-tunnus: ${invoice.senderBusinessId}`, margin, senderTextY);
    senderTextY += 5;
  }
  if (invoice.senderAddress) {
    const senderAddr = doc.splitTextToSize(invoice.senderAddress, 85);
    doc.text(senderAddr, margin, senderTextY);
    senderTextY += senderAddr.length * 5;
  }

  // --- Verohallinto / Value Added Tax Act § 209 e Line Items Table ---
  const tableData = invoice.items.map((item) => {
    const line = calculateInvoiceItemTotals(item, totals.vatIncluded);
    const qtyLabel = `${formatFinnishNumber(item.quantity, 0, 2)} ${formatInvoiceUnit(item.unit, true)}`;
    return [
      item.description || '-',
      formatFinnishDate(item.dateOfWork),
      qtyLabel,
      formatFinnishCurrency(line.unitPriceExclVat, false),
      formatFinnishCurrency(line.netTotal, false),
      formatFinnishPercent(line.vatRate, 1),
      formatFinnishCurrency(line.grossTotal, false),
    ];
  });

  autoTable(doc, {
    startY: Math.max(115, senderTextY + 8),
    head: [[
      'Kuvaus / Description',
      'Pvm / Date',
      'Määrä / Qty',
      'À-hinta alv 0 % (€)',
      'Veroton / Net (€)',
      'ALV %',
      'Yhteensä / Total (€)',
    ]],
    body: tableData,
    theme: 'plain',
    styles: {
      fontSize: 8,
      cellPadding: 2.8,
      lineColor: [225, 230, 238],
      lineWidth: 0.1,
      overflow: 'linebreak',
    },
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: 20,
      fontStyle: 'bold',
      fontSize: 7.5,
      lineWidth: 0.1,
      lineColor: [200, 210, 225],
    },
    columnStyles: {
      0: { cellWidth: 'auto' },
      1: { cellWidth: 20 },
      2: { halign: 'center', cellWidth: 18 },
      3: { halign: 'right', cellWidth: 24 },
      4: { halign: 'right', cellWidth: 24 },
      5: { halign: 'right', cellWidth: 16 },
      6: { halign: 'right', cellWidth: 25 },
    },
    margin: { left: margin, right: margin },
  });

  // --- Totals & Per-Rate VAT Breakdown ---
  let finalY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;
  const slipHeight = payment.isFinnish && payment.finnishCode128 ? 92 : 76;
  let slipY = pageHeight - slipHeight;

  const estimatedTotalsHeight = 20 + Math.max(1, totals.byRate.length) * 5.5;
  if (finalY + estimatedTotalsHeight > slipY - 10) {
    doc.addPage();
    finalY = 24;
    slipY = pageHeight - slipHeight;
  }

  doc.setFontSize(9);
  const addTotalRow = (label: string, value: string, bold = false) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.text(label, 108, finalY);
    doc.text(value, rightEdge, finalY, { align: 'right' });
    finalY += 5.5;
  };

  addTotalRow('Total excl. VAT (Veroton / ALV 0 %):', formatFinnishCurrency(totals.exclVat));
  if (totals.byRate.length > 0) {
    for (const row of totals.byRate) {
      addTotalRow(
        `VAT / ALV ${formatFinnishPercent(row.vatRate, 1)} (base ${formatFinnishCurrency(row.taxableBase)}):`,
        formatFinnishCurrency(row.vatAmount)
      );
    }
  } else {
    addTotalRow('VAT / ALV:', formatFinnishCurrency(totals.vat));
  }

  doc.setDrawColor(200, 210, 225);
  doc.line(108, finalY - 2, rightEdge, finalY - 2);
  finalY += 2;
  doc.setFontSize(10.5);
  addTotalRow('Total Payable / Maksettava:', formatFinnishCurrency(totals.total), true);
  doc.setFont('helvetica', 'normal');

  if (invoice.message && invoice.message.trim()) {
    const msgY = Math.min(finalY + 6, slipY - 18);
    if (msgY > finalY) {
      doc.setFontSize(8.5);
      doc.setTextColor(71, 85, 105);
      const msgLines = doc.splitTextToSize(invoice.message.trim(), pageWidth - margin * 2);
      doc.text(msgLines.slice(0, 3), margin, msgY);
      doc.setTextColor(15, 23, 42);
    }
  }

  // --- Bottom Payment Slip ---
  doc.setDrawColor(210, 215, 225);
  doc.setLineWidth(0.3);
  doc.line(margin, slipY, rightEdge, slipY);

  doc.setFontSize(8.5);
  const slipFieldLabelX = margin;
  const slipFieldValueX = 62;
  let fieldY = slipY + 9;

  const addSlipRow = (label: string, value: string, bold = false, mono = false) => {
    doc.setFont('helvetica', 'bold');
    doc.text(label, slipFieldLabelX, fieldY);
    doc.setFont(mono ? 'courier' : 'helvetica', bold ? 'bold' : 'normal');
    doc.text(value, slipFieldValueX, fieldY);
    fieldY += 6;
  };

  addSlipRow('Saajan tilinumero / IBAN', formattedIban || '-', true, true);
  if (payment.bicNormalized) {
    addSlipRow('BIC / SWIFT', payment.bicNormalized, false, true);
  }
  addSlipRow('Saaja / Beneficiary', payment.beneficiaryName || '-');
  addSlipRow(
    isRfRef ? 'RF-viite / RF Reference' : 'Viitenumero / Reference',
    formattedRef || '-',
    true,
    true
  );
  addSlipRow('Eräpäivä / Due Date', formatFinnishDate(invoice.dueDate));
  addSlipRow('Maksettava / Amount', formatFinnishCurrency(totals.total), true);

  // Right side: crisp vector EPC069-12 v3.1 SEPA QR Code
  const qrSizeMm = 28;
  const qrX = rightEdge - qrSizeMm;
  const qrY = slipY + 5;
  if (payment.epcPayload) {
    const drawn = drawVectorQrCode(doc, payment.epcPayload, qrX, qrY, qrSizeMm);
    if (drawn) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.8);
      doc.setTextColor(0, 53, 128);
      doc.text('EU SEPA QR (EPC069-12)', qrX + qrSizeMm / 2, qrY + qrSizeMm + 3.5, {
        align: 'center',
      });
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(71, 85, 105);
      doc.text('Scan with banking app', qrX + qrSizeMm / 2, qrY + qrSizeMm + 6.8, {
        align: 'center',
      });
      doc.setTextColor(15, 23, 42);
    }
  }

  // Conditional Finnish Bank Barcode (FI IBANs ONLY - strictly omitted for non-FI IBANs)
  // Finanssiala ry spec: 105 mm bar length, 12 mm height, >= 20 mm left/right quiet zones, centered on A4.
  if (payment.isFinnish && payment.finnishCode128 && payment.finnishBarcode54) {
    const barcodeY = slipY + 52;
    const barLengthMm = 105;
    const barHeightMm = 12;
    const barStartX = (pageWidth - barLengthMm) / 2; // Leaves 52.5 mm quiet space on each side of A4
    drawVectorCode128C(doc, payment.finnishCode128.modules, barStartX, barcodeY, barLengthMm, barHeightMm);

    doc.setFont('courier', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(15, 23, 42);
    doc.text(payment.finnishBarcode54, pageWidth / 2, barcodeY + barHeightMm + 3.5, {
      align: 'center',
    });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Finnish bank barcode (pankkiviivakoodi) · Code-128C · v${payment.finnishBarcode54[0]}`,
      pageWidth / 2,
      barcodeY + barHeightMm + 7.5,
      { align: 'center' }
    );
  } else if (!payment.isFinnish && payment.ibanValid) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `Non-FI SEPA IBAN (${payment.ibanCountry}): scan the EU SEPA QR code or copy the ${isRfRef ? 'RF reference' : 'reference'} and IBAN above. Finnish 54-digit barcode omitted.`,
      margin,
      slipY + 53
    );
  }

  // Footer note
  doc.setFontSize(7.5);
  doc.setFont('helvetica', 'italic');
  doc.setTextColor(100, 116, 139);
  doc.text('Kiitos yhteistyöstä! / Thank you for your business!', margin, pageHeight - 8);

  // Save to Archive Folder (<Year>/01_Invoices/) when actively connected this session;
  // otherwise fall back to normal browser download (zero surprise permission prompts).
  const fileName = buildInvoicePdfFileName(invoice);
  const invoiceYear = inferYearFromFileName(
    invoice.invoiceDate || fileName,
    new Date().getFullYear()
  );

  if (!options?.skipArchive && receiptFileService.isFileSystemAccessSupported()) {
    const activeHandle = await receiptFileService.queryReceiptDirectoryHandle('readwrite');
    if (activeHandle) {
      const pdfBlob = doc.output('blob');
      const writeRes = await receiptFileService.writePdfToInvoicesFolder(invoiceYear, fileName, pdfBlob);
      if (writeRes.success) {
        if (options?.alwaysDownload) {
          doc.save(fileName);
        }
        return {
          fileName: writeRes.fileName || fileName,
          savedToArchive: true,
          relativePath: writeRes.relativePath,
          downloaded: Boolean(options?.alwaysDownload),
        };
      }
      // Fallback to browser download if folder write fails
      doc.save(fileName);
      return {
        fileName,
        savedToArchive: false,
        downloaded: true,
        error: writeRes.error,
      };
    }
  }

  doc.save(fileName);
  return {
    fileName,
    savedToArchive: false,
    downloaded: true,
  };
};
