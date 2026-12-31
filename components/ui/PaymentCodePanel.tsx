import React, { useId, useMemo } from 'react';
import QRCode from 'qrcode';
import { AlertTriangle, QrCode, Barcode, ShieldCheck } from 'lucide-react';
import { Invoice } from '../../types';
import { getPaymentCodeSummary } from '../../services/paymentCodeService';
import { formatFinnishCurrency, formatFinnishIban, formatReferenceNumber } from '../../services/formatUtils';
import { CopyButton } from './CopyButton';

interface PaymentCodePanelProps {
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
  >;
}

const QR_QUIET_ZONE = 4;

export const PaymentCodePanel: React.FC<PaymentCodePanelProps> = ({ invoice }) => {
  const idPrefix = useId().replace(/:/g, '');
  const summary = useMemo(() => getPaymentCodeSummary(invoice), [
    invoice.senderIban,
    invoice.senderBic,
    invoice.senderName,
    invoice.senderAccountHolderName,
    invoice.referenceNumber,
    invoice.invoiceNumber,
    invoice.dueDate,
    invoice.items,
    invoice.vatIncluded,
  ]);

  const qrMatrix = useMemo(() => {
    if (!summary.epcPayload) return null;
    try {
      return QRCode.create(summary.epcPayload, { errorCorrectionLevel: 'M' });
    } catch {
      return null;
    }
  }, [summary.epcPayload]);

  const qrPathData = useMemo(() => {
    if (!qrMatrix) return '';
    const size = qrMatrix.modules.size;
    const data = qrMatrix.modules.data;
    const parts: string[] = [];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (data[y * size + x]) {
          parts.push(`M${x + QR_QUIET_ZONE},${y + QR_QUIET_ZONE}h1v1h-1z`);
        }
      }
    }
    return parts.join('');
  }, [qrMatrix]);

  const barcodePathData = useMemo(() => {
    if (!summary.finnishCode128) return '';
    const { modules, quietZoneModules } = summary.finnishCode128;
    const parts: string[] = [];
    let i = 0;
    while (i < modules.length) {
      if (modules[i]) {
        const start = i;
        while (i < modules.length && modules[i]) i++;
        parts.push(`M${start + quietZoneModules},0h${i - start}v52h-${i - start}z`);
      } else {
        i++;
      }
    }
    return parts.join('');
  }, [summary.finnishCode128]);

  const copyRows = [
    {
      id: `${idPrefix}-holder`,
      label: 'Account Holder (VoP)',
      display: summary.beneficiaryName || '-',
      copyValue: summary.beneficiaryName,
      mono: false,
    },
    {
      id: `${idPrefix}-iban`,
      label: 'IBAN',
      display: formatFinnishIban(summary.ibanNormalized) || '-',
      copyValue: summary.ibanNormalized,
      mono: true,
    },
    ...(summary.bicNormalized
      ? [
          {
            id: `${idPrefix}-bic`,
            label: 'BIC / SWIFT',
            display: summary.bicNormalized,
            copyValue: summary.bicNormalized,
            mono: true,
          },
        ]
      : []),
    ...(summary.referenceNormalized
      ? [
          {
            id: `${idPrefix}-ref`,
            label: summary.referenceType === 'rf' ? 'RF Reference (ISO 11649)' : 'Reference (Viitenumero)',
            display: formatReferenceNumber(summary.referenceNormalized),
            copyValue: summary.referenceNormalized,
            mono: true,
          },
        ]
      : []),
    {
      id: `${idPrefix}-amount`,
      label: 'Amount Due',
      display: formatFinnishCurrency(summary.amount),
      copyValue: formatFinnishCurrency(summary.amount, false).replace(/[\s\u00A0]+/g, ''),
      mono: true,
    },
  ];

  const qrViewSize = qrMatrix ? qrMatrix.modules.size + QR_QUIET_ZONE * 2 : 0;

  return (
    <div className="bg-slate-50/80 rounded-2xl border border-slate-200 p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {summary.isFinnish ? (
            <Barcode size={16} className="text-[#003580] shrink-0" />
          ) : (
            <QrCode size={16} className="text-[#003580] shrink-0" />
          )}
          <span className="text-xs font-bold text-[#003580] uppercase tracking-wider">
            {summary.isFinnish
              ? 'Finnish Bank Barcode + EU SEPA QR'
              : 'EU SEPA Payment QR (EPC069-12)'}
          </span>
        </div>

        <span
          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold ${
            summary.isFinnish
              ? 'bg-blue-100 text-[#003580]'
              : 'bg-emerald-100 text-emerald-800'
          }`}
        >
          <ShieldCheck size={12} />
          {summary.ibanCountry ? `${summary.ibanCountry} IBAN` : 'No IBAN'}
        </span>
      </div>

      {summary.warnings.length > 0 && (
        <div className="space-y-1.5" role="alert">
          {summary.warnings.map((warning, idx) => (
            <div
              key={idx}
              className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-800"
            >
              <AlertTriangle size={14} className="text-amber-600 shrink-0 mt-0.5" />
              <span>{warning}</span>
            </div>
          ))}
        </div>
      )}

      {/* Main layout: QR + copyable fields */}
      <div className="grid grid-cols-1 sm:grid-cols-[auto_1fr] gap-4 items-start">
        {/* Vector EPC069-12 QR Code */}
        <div className="flex flex-col items-center gap-1.5 mx-auto sm:mx-0">
          {qrMatrix ? (
            <div className="bg-white p-2 rounded-xl border border-slate-200 shadow-2xs">
              <svg
                viewBox={`0 0 ${qrViewSize} ${qrViewSize}`}
                className="w-36 h-36 sm:w-32 sm:h-32 block"
                role="img"
                aria-label="SEPA EPC069-12 payment QR code"
                shapeRendering="crispEdges"
              >
                <rect width={qrViewSize} height={qrViewSize} fill="#ffffff" />
                <path d={qrPathData} fill="#000000" />
              </svg>
            </div>
          ) : (
            <div className="w-36 h-36 sm:w-32 sm:h-32 rounded-xl border border-dashed border-slate-300 bg-white flex items-center justify-center p-3 text-center text-[11px] text-slate-400">
              Enter valid IBAN &amp; account holder to preview QR
            </div>
          )}
          <span className="text-[10px] font-medium text-slate-500 text-center max-w-[144px]">
            Scan with EU banking app
          </span>
        </div>

        {/* 1-Click Copy Payment Fields */}
        <div className="space-y-2 min-w-0">
          {copyRows.map((row) => (
            <div
              key={row.id}
              className="flex items-center justify-between gap-2 bg-white rounded-xl border border-slate-200/80 pl-3 pr-1.5 py-1 min-w-0"
            >
              <div className="min-w-0 py-1">
                <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  {row.label}
                </span>
                <span
                  id={row.id}
                  data-copy-value={row.copyValue}
                  className={`block text-xs font-semibold text-slate-900 break-anywhere ${
                    row.mono ? 'font-mono tabular-nums' : ''
                  }`}
                >
                  {row.display}
                </span>
              </div>
              {row.copyValue && (
                <CopyButton targetId={row.id} label={`Copy ${row.label}`} />
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Conditional Finnish Code-128C Barcode + 54-digit virtual barcode (FI IBAN only) */}
      {summary.isFinnish && summary.finnishBarcode54 && summary.finnishCode128 && (
        <div className="pt-3 border-t border-slate-200 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[10px] font-bold text-[#003580] uppercase tracking-wider">
              Finnish Bank Barcode (Pankkiviivakoodi · Code-128C)
            </span>
            <span className="text-[10px] text-slate-500 font-mono">
              v{summary.finnishBarcode54[0]} · 54 digits
            </span>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 px-3 py-4 overflow-x-auto">
            <svg
              viewBox={`0 0 ${summary.finnishCode128.totalWidthModules} 52`}
              className="w-full min-w-[400px] max-w-[600px] h-14 mx-auto block"
              preserveAspectRatio="xMidYMid meet"
              role="img"
              aria-label="Finnish bank payment barcode"
              shapeRendering="crispEdges"
            >
              <rect width={summary.finnishCode128.totalWidthModules} height={52} fill="#ffffff" />
              <path d={barcodePathData} fill="#000000" />
            </svg>
          </div>
          <p className="text-[10px] text-slate-500">
            For optical phone scanning, zoom in on screen, download the PDF (exact 105 mm Finanssiala spec), or copy the 54-digit string below.
          </p>
          <div className="flex items-center justify-between gap-2 bg-white rounded-xl border border-slate-200/80 pl-3 pr-1.5 py-1 min-w-0">
            <div className="min-w-0 py-1">
              <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Virtual Bar Code (Virtuaaliviivakoodi)
              </span>
              <span
                id={`${idPrefix}-vbc`}
                data-copy-value={summary.finnishBarcode54}
                className="block font-mono text-[11px] font-semibold text-slate-900 break-anywhere tabular-nums"
              >
                {summary.finnishBarcode54}
              </span>
            </div>
            <CopyButton targetId={`${idPrefix}-vbc`} label="Copy 54-digit virtual bar code" />
          </div>
        </div>
      )}

      {!summary.isFinnish && summary.ibanValid && (
        <p className="text-[11px] text-slate-500">
          Non-FI IBAN detected ({summary.ibanCountry}): Finnish 54-digit bank barcode is omitted automatically. Payers can scan the EU SEPA QR or copy the fields above.
        </p>
      )}

      {/* Expandable raw EPC payload */}
      {summary.epcPayload && (
        <details className="text-[11px] text-slate-600 pt-1">
          <summary className="cursor-pointer font-semibold text-slate-600 hover:text-[#003580] min-h-[36px] flex items-center select-none">
            Raw EPC069-12 QR payload ({summary.epcBytes} / 331 bytes)
          </summary>
          <pre className="mt-2 p-3 bg-white rounded-xl border border-slate-200 font-mono text-[10px] leading-relaxed text-slate-700 overflow-x-auto whitespace-pre">
            {summary.epcPayload}
          </pre>
        </details>
      )}
    </div>
  );
};
