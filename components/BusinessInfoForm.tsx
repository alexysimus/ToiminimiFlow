import React, { useState, useEffect } from 'react';
import { Save, Plus, Trash2, Building, ShieldCheck, CreditCard, CheckCircle2, AlertCircle, QrCode, Barcode } from 'lucide-react';
import { BusinessInfo, BankAccount, TaxSettings } from '../types';
import { storageService } from '../services/storageService';
import { caretIndexAfterAlnumCount, formatFinnishDate, formatFinnishIban, formatIbanForInput, sanitizeIbanInput } from '../services/formatUtils';
import { getIbanCountry, isFinnishIban, validateBic, validateIban } from '../services/paymentCodeService';
import { DEFAULT_FINANCIAL_YEAR, shiftWeekendToNextBusinessDay } from '../services/veroTaxEngine';

const BusinessInfoForm: React.FC = () => {
  const [info, setInfo] = useState<BusinessInfo>({
    name: '',
    businessId: '',
    address: '',
    email: '',
    phone: '',
    bankAccounts: []
  });

  const [taxSettings, setTaxSettings] = useState<TaxSettings>(storageService.getTaxSettings());
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [touchedBankFields, setTouchedBankFields] = useState<Record<string, { iban?: boolean; bic?: boolean }>>({});

  useEffect(() => {
    setInfo(storageService.getBusinessInfo());
    setTaxSettings(storageService.getTaxSettings());
    const handleYearChanged = () => setTaxSettings(storageService.getTaxSettings());
    window.addEventListener('toiminimi-year-changed', handleYearChanged);
    return () => window.removeEventListener('toiminimi-year-changed', handleYearChanged);
  }, []);

  const currentYear = taxSettings.financialYear || DEFAULT_FINANCIAL_YEAR;
  const annualVatDueFormatted = formatFinnishDate(shiftWeekendToNextBusinessDay(`${currentYear + 1}-02-28`));

  const handleSave = () => {
    const normalizedInfo: BusinessInfo = {
      ...info,
      bankAccounts: info.bankAccounts.map((acc) => ({
        ...acc,
        iban: sanitizeIbanInput(acc.iban),
      })),
    };

    const stripFields = (obj: Record<string, any>, keys: string[]) => {
      const copy = { ...obj };
      for (const k of keys) delete copy[k];
      return copy;
    };

    const savedInfo = storageService.getBusinessInfo();
    const infoChanged =
      JSON.stringify(stripFields(savedInfo, ['updatedAt'])) !==
      JSON.stringify(stripFields(normalizedInfo, ['updatedAt']));

    const savedTax = storageService.getTaxSettings();
    const taxChanged =
      JSON.stringify(stripFields(savedTax, ['updatedAt', 'incomeMode', 'financialYear'])) !==
      JSON.stringify(stripFields(taxSettings, ['updatedAt', 'incomeMode', 'financialYear']));

    if (infoChanged) {
      storageService.saveBusinessInfo(normalizedInfo);
      setInfo(normalizedInfo);
    }
    if (taxChanged) {
      storageService.saveTaxSettings({ ...taxSettings, incomeMode: savedTax.incomeMode, financialYear: savedTax.financialYear });
    }
    setSaveSuccess(true);
    setTimeout(() => setSaveSuccess(false), 3000);
  };

  const addBankAccount = () => {
    const newAcc: BankAccount = {
      id: storageService.generateId(),
      label: '',
      iban: '',
      bic: '',
      accountHolderName: ''
    };
    setInfo({ ...info, bankAccounts: [...info.bankAccounts, newAcc] });
  };

  const updateAccount = (id: string, field: keyof BankAccount, value: string) => {
    setInfo({
      ...info,
      bankAccounts: info.bankAccounts.map(acc => acc.id === id ? { ...acc, [field]: value } : acc)
    });
    if (field === 'iban' || field === 'bic') {
      setTouchedBankFields(prev => ({
        ...prev,
        [id]: { ...prev[id], [field]: false }
      }));
    }
  };

  const handleIbanChange = (id: string, e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const rawValue = input.value;
    const caret = input.selectionStart ?? rawValue.length;
    const alnumBeforeCaret = (rawValue.slice(0, caret).match(/[A-Za-z0-9]/g) || []).length;
    const cleaned = sanitizeIbanInput(rawValue);
    const formatted = formatIbanForInput(cleaned);
    const nextCaret = caretIndexAfterAlnumCount(formatted, Math.min(alnumBeforeCaret, cleaned.length));

    updateAccount(id, 'iban', cleaned);
    requestAnimationFrame(() => {
      if (document.activeElement === input) {
        input.setSelectionRange(nextCaret, nextCaret);
      }
    });
  };

  const handleIbanKeyDown = (id: string, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Backspace') return;
    const input = e.currentTarget;
    const start = input.selectionStart;
    const end = input.selectionEnd;
    if (start === null || end === null || start !== end || start <= 0) return;

    if (input.value[start - 1] === ' ') {
      e.preventDefault();
      const before = input.value.slice(0, start - 1);
      const after = input.value.slice(end);
      const alnumBefore = (before.match(/[A-Za-z0-9]/g) || []).length;
      const targetAlnumCount = Math.max(0, alnumBefore - 1);
      const combined = before.slice(0, -1) + after;
      const cleaned = sanitizeIbanInput(combined);
      const formatted = formatIbanForInput(cleaned);
      const nextCaret = caretIndexAfterAlnumCount(formatted, targetAlnumCount);

      updateAccount(id, 'iban', cleaned);
      requestAnimationFrame(() => {
        if (document.activeElement === input) {
          input.setSelectionRange(nextCaret, nextCaret);
        }
      });
    }
  };

  const markBankFieldTouched = (id: string, field: 'iban' | 'bic') => {
    setTouchedBankFields(prev => ({
      ...prev,
      [id]: { ...prev[id], [field]: true }
    }));
  };

  const removeAccount = (id: string) => {
    setInfo({ ...info, bankAccounts: info.bankAccounts.filter(acc => acc.id !== id) });
  };

  return (
    <div className="max-w-4xl mx-auto space-y-4 md:space-y-6 animate-fadeIn pb-12">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200">
        <div>
          <span className="text-[11px] font-bold text-[#003580] uppercase tracking-wider block">
            Business Profile & Tax Settings
          </span>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            Business Details
          </h1>
        </div>

        <button 
          onClick={handleSave} 
          className="flex items-center justify-center space-x-2 bg-[#003580] hover:bg-[#002868] text-white px-5 py-2.5 rounded-xl font-semibold text-xs shadow-xs transition min-h-[44px]"
        >
          <Save size={16} />
          <span>Save Changes</span>
        </button>
      </div>

      {saveSuccess && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 text-xs font-semibold flex items-center space-x-2 animate-in fade-in">
          <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
          <span>Business details and tax parameters saved successfully!</span>
        </div>
      )}

      <div className="bg-white rounded-2xl shadow-xs p-5 sm:p-6 md:p-8 border border-slate-200/80 space-y-6">
        {/* Company Info */}
        <div className="space-y-4">
          <h3 className="text-xs font-bold text-[#003580] uppercase tracking-wider flex items-center space-x-2">
            <Building className="text-[#003580]" size={16} />
            <span>Business Operator Details (Toiminimi)</span>
          </h3>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Official Business Name *</label>
              <input 
                value={info.name}
                onChange={(e) => setInfo({...info, name: e.target.value})}
                placeholder="e.g. Tmi Alex Developer"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-base sm:text-xs text-slate-900 font-semibold focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#003580] min-h-[44px]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Business ID (Y-tunnus) *</label>
              <input 
                value={info.businessId}
                onChange={(e) => setInfo({...info, businessId: e.target.value})}
                placeholder="1234567-8"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-base sm:text-xs font-mono font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#003580] min-h-[44px]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Business Email</label>
              <input 
                value={info.email}
                onChange={(e) => setInfo({...info, email: e.target.value})}
                placeholder="alex@example.fi"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-base sm:text-xs text-slate-900 font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#003580] min-h-[44px]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Postal Address & City</label>
              <input 
                value={info.address}
                onChange={(e) => setInfo({...info, address: e.target.value})}
                placeholder="Mannerheimintie 10 B, 00100 Helsinki"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-base sm:text-xs text-slate-900 font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#003580] min-h-[44px]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Phone Number</label>
              <input 
                value={info.phone}
                onChange={(e) => setInfo({...info, phone: e.target.value})}
                placeholder="+358 40 123 4567"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-base sm:text-xs text-slate-900 font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#003580] min-h-[44px]"
              />
            </div>
          </div>
        </div>

        {/* Tax Settings */}
        <div className="space-y-4 pt-4 border-t border-slate-100">
          <h3 className="text-xs font-bold text-[#003580] uppercase tracking-wider flex items-center space-x-2">
            <ShieldCheck className="text-[#003580]" size={16} />
            <span>Taxation & VAT Settings</span>
          </h3>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 sm:gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">VAT Tax Period (ALV-kausi)</label>
              <select
                value={taxSettings.vatPeriod}
                onChange={(e) => setTaxSettings({...taxSettings, vatPeriod: e.target.value as TaxSettings['vatPeriod']})}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-base sm:text-xs text-slate-900 font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#003580] min-h-[44px]"
              >
                <option value="year">Calendar Year (due {annualVatDueFormatted})</option>
                <option value="quarter">Quarterly (Due May 12, Aug 12, Nov 12, Feb 12)</option>
                <option value="month">Monthly (Due 12th of month + 2)</option>
                <option value="exempt">Not VAT-registered (&lt; €20,000 threshold)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Estimated Personal Tax Rate (%)</label>
              <div className="relative">
                <input 
                  type="number"
                  step="0.5"
                  value={taxSettings.personalTaxRate}
                  onChange={(e) => setTaxSettings({...taxSettings, personalTaxRate: parseFloat(e.target.value) || 0})}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-3.5 pr-8 py-2.5 text-base sm:text-xs font-mono font-bold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#003580] min-h-[44px]"
                />
                <span className="absolute right-3 top-2.5 text-xs font-bold text-slate-400">%</span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Assessed Prepayments (€/year)</label>
              <div className="relative">
                <input 
                  type="number"
                  step="10"
                  value={taxSettings.prepaymentTaxAssessed || ''}
                  placeholder="0.00"
                  onChange={(e) => setTaxSettings({...taxSettings, prepaymentTaxAssessed: parseFloat(e.target.value) || 0})}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-7 pr-3 py-2.5 text-base sm:text-xs font-mono font-bold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#003580] min-h-[44px]"
                />
                <span className="absolute left-3 top-2.5 text-xs font-bold text-slate-400">€</span>
              </div>
            </div>
          </div>
        </div>

        {/* Bank Accounts */}
        <div className="space-y-4 pt-4 border-t border-slate-100">
          <div className="flex justify-between items-center">
            <h3 className="text-xs font-bold text-[#003580] uppercase tracking-wider flex items-center space-x-2">
              <CreditCard className="text-[#003580]" size={16} />
              <span>Bank Accounts (IBAN)</span>
            </h3>
            <button 
              onClick={addBankAccount}
              className="text-xs flex items-center text-[#003580] hover:text-[#002255] font-semibold min-h-[40px] px-2 py-1"
            >
              <Plus size={15} className="mr-1" /> Add Account
            </button>
          </div>

          <div className="space-y-3">
            {info.bankAccounts.map((acc) => {
              const hasIban = acc.iban.trim().length > 0;
              const ibanValid = hasIban && validateIban(acc.iban);
              const ibanTouched = Boolean(touchedBankFields[acc.id]?.iban);
              const showIbanError = ibanTouched && hasIban && !ibanValid;

              const hasBic = acc.bic.trim().length > 0;
              const bicValid = !hasBic || validateBic(acc.bic);
              const bicTouched = Boolean(touchedBankFields[acc.id]?.bic);
              const showBicError = bicTouched && hasBic && !bicValid;

              const country = getIbanCountry(acc.iban);
              const isFi = isFinnishIban(acc.iban);

              return (
              <div key={acc.id} className="p-4 bg-slate-50/70 rounded-2xl border border-slate-200 relative group space-y-3">
                <div className="flex flex-wrap justify-between items-center gap-2 pb-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-slate-700">Account Details</span>
                    {ibanValid && isFi && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-100 text-[#003580] text-[11px] font-bold">
                        <Barcode size={11} />
                        FI IBAN: Finnish Barcode + SEPA QR
                      </span>
                    )}
                    {ibanValid && !isFi && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-bold">
                        <QrCode size={11} />
                        Non-FI SEPA IBAN ({country}): EU SEPA QR (EPC069-12) + RF ref
                      </span>
                    )}
                  </div>
                  <button 
                    onClick={() => removeAccount(acc.id)}
                    className="p-2 text-slate-400 hover:text-rose-600 transition min-h-[44px] min-w-[44px] flex items-center justify-end"
                    title="Remove account"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor={`bank-label-${acc.id}`} className="block text-xs font-semibold text-slate-600 mb-1">Account Label / Bank</label>
                    <input 
                      id={`bank-label-${acc.id}`}
                      placeholder="e.g. Business Account"
                      value={acc.label}
                      onChange={(e) => updateAccount(acc.id, 'label', e.target.value)}
                      className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-base sm:text-xs text-slate-900 font-medium focus:ring-1 focus:ring-[#003580] min-h-[44px]"
                    />
                  </div>
                  <div>
                    <label htmlFor={`bank-holder-${acc.id}`} className="block text-xs font-semibold text-slate-600 mb-1">
                      Account Holder Name (VoP)
                    </label>
                    <span id={`bank-holder-hint-${acc.id}`} className="block text-[11px] text-slate-500 mb-1">
                      Optional. Match exact registered bank name for EU Verification of Payee.
                    </span>
                    <input 
                      id={`bank-holder-${acc.id}`}
                      aria-describedby={`bank-holder-hint-${acc.id}`}
                      placeholder={info.name || 'Exact registered account holder name'}
                      value={acc.accountHolderName || ''}
                      onChange={(e) => updateAccount(acc.id, 'accountHolderName', e.target.value)}
                      className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-base sm:text-xs text-slate-900 font-medium focus:ring-1 focus:ring-[#003580] min-h-[44px]"
                    />
                  </div>
                  <div>
                    <label htmlFor={`bank-iban-${acc.id}`} className="block text-xs font-semibold text-slate-600 mb-1">IBAN Account Number</label>
                    <input 
                      id={`bank-iban-${acc.id}`}
                      type="text"
                      inputMode="text"
                      autoComplete="off"
                      placeholder="FI21 1234 5600 0007 85"
                      value={formatIbanForInput(acc.iban)}
                      autoCorrect="off"
                      autoCapitalize="characters"
                      spellCheck={false}
                      aria-invalid={showIbanError ? 'true' : 'false'}
                      aria-describedby={showIbanError ? `bank-iban-err-${acc.id}` : undefined}
                      onChange={(e) => handleIbanChange(acc.id, e)}
                      onKeyDown={(e) => handleIbanKeyDown(acc.id, e)}
                      onBlur={() => markBankFieldTouched(acc.id, 'iban')}
                      className={`w-full bg-white border rounded-xl px-3 py-2 text-base sm:text-xs font-mono font-medium text-slate-900 focus:ring-1 focus:ring-[#003580] min-h-[44px] ${
                        showIbanError ? 'border-rose-400 bg-rose-50/40' : ibanValid ? 'border-emerald-300' : 'border-slate-200'
                      }`}
                    />
                    {showIbanError && (
                      <p id={`bank-iban-err-${acc.id}`} className="mt-1 text-[11px] text-rose-700 flex items-center gap-1">
                        <AlertCircle size={12} className="shrink-0" />
                        <span>Check digits or country length look invalid ({formatFinnishIban(acc.iban)}).</span>
                      </p>
                    )}
                  </div>
                  <div>
                    <label htmlFor={`bank-bic-${acc.id}`} className="block text-xs font-semibold text-slate-600 mb-1">BIC / SWIFT</label>
                    <input 
                      id={`bank-bic-${acc.id}`}
                      placeholder="OKOYFIHH or REVOLT21"
                      value={acc.bic}
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      aria-invalid={showBicError ? 'true' : 'false'}
                      aria-describedby={showBicError ? `bank-bic-err-${acc.id}` : undefined}
                      onChange={(e) => updateAccount(acc.id, 'bic', e.target.value)}
                      onBlur={() => markBankFieldTouched(acc.id, 'bic')}
                      className={`w-full bg-white border rounded-xl px-3 py-2 text-base sm:text-xs font-mono font-medium text-slate-900 focus:ring-1 focus:ring-[#003580] min-h-[44px] ${
                        showBicError ? 'border-rose-400 bg-rose-50/40' : hasBic && bicValid ? 'border-emerald-300' : 'border-slate-200'
                      }`}
                    />
                    {showBicError && (
                      <p id={`bank-bic-err-${acc.id}`} className="mt-1 text-[11px] text-rose-700 flex items-center gap-1">
                        <AlertCircle size={12} className="shrink-0" />
                        <span>BIC/SWIFT must be 8 or 11 characters (ISO 9362).</span>
                      </p>
                    )}
                  </div>
                </div>
              </div>
              );
            })}
            {info.bankAccounts.length === 0 && (
              <p className="text-center py-6 text-slate-400 text-xs border border-dashed border-slate-200 rounded-2xl">
                No bank accounts saved yet. Add at least one bank account to print on sales invoices.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default BusinessInfoForm;
