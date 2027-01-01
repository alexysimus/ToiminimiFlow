import React, { useState, useEffect } from 'react';
import { 
  Car, Home, Shield, Plus, Trash2, ExternalLink, 
  Info, Check, AlertCircle, HelpCircle, ArrowRight 
} from 'lucide-react';
import { storageService } from '../services/storageService';
import { VERO_LINKS, veroTaxEngine, getTaxRatesForYear, DEFAULT_FINANCIAL_YEAR } from '../services/veroTaxEngine';
import { 
  formatFinnishCurrency, formatFinnishDate, formatFinnishPercent, formatFinnishNumber, parseFinnishNumber 
} from '../services/formatUtils';
import { MileageEntry, HomeOfficeDeduction } from '../types';

export const DeductionsView: React.FC = () => {
  const [currentYear, setCurrentYear] = useState<number>(
    () => storageService.getTaxSettings().financialYear || DEFAULT_FINANCIAL_YEAR
  );
  const yearRates = getTaxRatesForYear(currentYear);
  const [mileageEntries, setMileageEntries] = useState<MileageEntry[]>([]);
  const [homeOffice, setHomeOffice] = useState<HomeOfficeDeduction>(() => storageService.getHomeOfficeDeduction(currentYear));
  
  // Trip form state
  const [date, setDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [route, setRoute] = useState<string>('');
  const [kilometers, setKilometers] = useState<string>('');
  const [purpose, setPurpose] = useState<string>('');
  const [passengers, setPassengers] = useState<number>(0);
  const [activeSection, setActiveSection] = useState<'mileage' | 'office' | 'yel'>('mileage');

  useEffect(() => {
    refreshData(currentYear);
    const handleYearChanged = (e: Event) => {
      const nextYear = (e as CustomEvent<{ year?: number }>).detail?.year || storageService.getTaxSettings().financialYear || DEFAULT_FINANCIAL_YEAR;
      setCurrentYear(nextYear);
      refreshData(nextYear);
    };
    window.addEventListener('toiminimi-year-changed', handleYearChanged);
    return () => window.removeEventListener('toiminimi-year-changed', handleYearChanged);
  }, [currentYear]);

  const refreshData = (yr: number = currentYear) => {
    setMileageEntries(storageService.getMileageEntries());
    setHomeOffice(storageService.getHomeOfficeDeduction(yr));
  };

  const handleAddTrip = (e: React.FormEvent) => {
    e.preventDefault();
    const kmNum = parseFinnishNumber(kilometers);
    if (!route.trim() || isNaN(kmNum) || kmNum <= 0) {
      alert('Please enter a valid route and number of kilometres.');
      return;
    }

    const newTrip: MileageEntry = {
      id: storageService.generateId(),
      date,
      route: route.trim(),
      kilometers: kmNum,
      purpose: purpose.trim() || 'Client meeting / business travel',
      passengers,
      ratePerKm: getTaxRatesForYear(veroTaxEngine.extractYear(date)).mileageRate,
      createdAt: new Date().toISOString()
    };

    storageService.saveMileageEntry(newTrip);
    setRoute('');
    setKilometers('');
    setPurpose('');
    setPassengers(0);
    refreshData();
  };

  const handleDeleteTrip = (id: string) => {
    if (confirm('Are you sure you want to delete this trip from the driver\'s log?')) {
      storageService.deleteMileageEntry(id);
      refreshData();
    }
  };

  const handleUpdateHomeOfficeTier = (method: HomeOfficeDeduction['method'], actualAmount?: number) => {
    if (method === homeOffice.method && actualAmount === undefined) return;
    const updated: HomeOfficeDeduction = {
      year: currentYear,
      method,
      actualAmount: actualAmount !== undefined ? actualAmount : homeOffice.actualAmount,
      notes: method === 'tier_1' 
        ? 'Full-time / over 50% remote work' 
        : method === 'tier_2' 
        ? 'Regular 25-50% remote work' 
        : 'Occasional remote work'
    };
    storageService.saveHomeOfficeDeduction(updated);
    setHomeOffice(updated);
  };

  const { totalKm, totalDeduction } = veroTaxEngine.getMileageDeductionTotal(mileageEntries, currentYear);
  const homeOfficeAmount = veroTaxEngine.getHomeOfficeAmount(homeOffice, currentYear);
  const grandTotalDeductions = totalDeduction + homeOfficeAmount;

  return (
    <div className="space-y-4 md:space-y-6 animate-fadeIn max-w-5xl mx-auto pb-12">
      {/* Top Banner Disclaimer */}
      <div className="bg-[#EDF4FC] border border-[#BFDBFE] rounded-2xl p-4 md:p-5 flex items-start space-x-3.5 shadow-xs">
        <Info className="text-[#003580] shrink-0 mt-0.5" size={20} />
        <div className="space-y-1 min-w-0">
          <h4 className="text-xs font-bold uppercase tracking-wider text-[#003580]">
            Additional Deductions (Form 5 - Lisävähennykset) · {currentYear}
          </h4>
          <p className="text-xs text-slate-600 leading-relaxed">
            Temporary business trips in a private vehicle and workspace deductions are reported under <strong>Additional deductions (Lisävähennykset)</strong> on Form 5. They reduce your taxable business income.
          </p>
        </div>
      </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        <div className="p-4 sm:p-5 bg-white border border-slate-200/80 rounded-2xl shadow-xs space-y-1 min-w-0">
          <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block truncate">
            Additional Deductions (Form 5)
          </span>
          <div className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-[#003580] tracking-tight truncate">
            {formatFinnishCurrency(grandTotalDeductions)}
          </div>
          <p className="text-xs text-slate-500 truncate">
            Deducted from taxable profit
          </p>
        </div>

        <div className="p-4 sm:p-5 bg-white border border-slate-200/80 rounded-2xl shadow-xs space-y-1 min-w-0">
          <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block truncate">
            Kilometre Allowance ({totalKm} km)
          </span>
          <div className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-slate-900 tracking-tight truncate">
            {formatFinnishCurrency(totalDeduction)}
          </div>
          <p className="text-xs text-slate-500 truncate">
            {formatFinnishCurrency(yearRates.mileageRate)}/km (Vero {currentYear} statutory rate)
          </p>
        </div>

        <div className="p-4 sm:p-5 bg-white border border-slate-200/80 rounded-2xl shadow-xs space-y-1 min-w-0">
          <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block truncate">
            Workspace Deduction (Työhuonevähennys)
          </span>
          <div className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-slate-900 tracking-tight truncate">
            {formatFinnishCurrency(homeOfficeAmount)}
          </div>
          <p className="text-xs text-slate-500 truncate">
            {homeOffice.method === 'tier_1'
              ? `Full-Time (${formatFinnishCurrency(yearRates.homeOfficeTier1)})`
              : homeOffice.method === 'tier_2'
              ? `Part-Time (${formatFinnishCurrency(yearRates.homeOfficeTier2)})`
              : `Occasional (${formatFinnishCurrency(yearRates.homeOfficeTier3)})`}
          </p>
        </div>
      </div>

      {/* Section Navigation Tabs */}
      <div className="flex items-center space-x-1 bg-slate-100 p-1 rounded-xl overflow-x-auto">
        <button
          onClick={() => setActiveSection('mileage')}
          className={`flex-1 px-4 py-2 text-xs font-semibold rounded-lg transition whitespace-nowrap min-h-[40px] flex items-center justify-center space-x-1.5 ${
            activeSection === 'mileage'
              ? 'bg-white text-[#003580] shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Car size={15} />
          <span>Driver's Log ({mileageEntries.length})</span>
        </button>

        <button
          onClick={() => setActiveSection('office')}
          className={`flex-1 px-4 py-2 text-xs font-semibold rounded-lg transition whitespace-nowrap min-h-[40px] flex items-center justify-center space-x-1.5 ${
            activeSection === 'office'
              ? 'bg-white text-[#003580] shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Home size={15} />
          <span>Workspace Deduction</span>
        </button>

        <button
          onClick={() => setActiveSection('yel')}
          className={`flex-1 px-4 py-2 text-xs font-semibold rounded-lg transition whitespace-nowrap min-h-[40px] flex items-center justify-center space-x-1.5 ${
            activeSection === 'yel'
              ? 'bg-white text-[#003580] shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Shield size={15} />
          <span>YEL Insurance</span>
        </button>
      </div>

      {/* Section 1: Mileage Log (Ajopäiväkirja) */}
      {activeSection === 'mileage' && (
        <div className="space-y-4">
          {/* Add Trip Form */}
          <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-6 shadow-xs space-y-4">
            <h3 className="text-xs font-bold text-[#003580] uppercase tracking-wider">
              Add Business Trip to Driver's Log
            </h3>

            <form onSubmit={handleAddTrip} className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Date</label>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full text-base sm:text-xs bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#003580] min-h-[44px]"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Route (From – To)</label>
                <input
                  type="text"
                  placeholder="e.g. Helsinki – Tampere – Helsinki"
                  value={route}
                  onChange={(e) => setRoute(e.target.value)}
                  className="w-full text-base sm:text-xs bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#003580] min-h-[44px]"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Distance (km)</label>
                <input
                  type="text"
                  placeholder="e.g. 42"
                  value={kilometers}
                  onChange={(e) => setKilometers(e.target.value)}
                  className="w-full text-base sm:text-xs bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-mono font-bold text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#003580] min-h-[44px]"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Business Purpose / Client</label>
                <input
                  type="text"
                  placeholder="e.g. Client consultation meeting"
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                  className="w-full text-base sm:text-xs bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#003580] min-h-[44px]"
                />
              </div>

              <div className="flex items-end sm:col-span-2 md:col-span-1">
                <button
                  type="submit"
                  className="w-full py-2 px-3 bg-[#003580] hover:bg-[#002868] text-white text-xs font-semibold rounded-xl shadow-xs transition flex items-center justify-center space-x-1.5 min-h-[44px]"
                >
                  <Plus size={16} />
                  <span>Add Trip</span>
                </button>
              </div>
            </form>
          </div>

          {/* Trips List / Table Container */}
          <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-6 shadow-xs space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Driver's Log Records ({mileageEntries.length})</h3>
                <p className="text-xs text-slate-500">Statutory travel log required for Finnish Tax Administration audits</p>
              </div>
              <div className="text-right">
                <span className="text-xs font-bold text-slate-900 font-mono tabular-nums">{formatFinnishNumber(totalKm, 1, 1)} km</span>
                <span className="text-xs text-slate-400"> · </span>
                <span className="text-xs font-bold text-[#003580] font-mono tabular-nums">{formatFinnishCurrency(totalDeduction)}</span>
              </div>
            </div>

            {mileageEntries.length === 0 ? (
              <div className="p-8 text-center text-slate-400 text-xs">
                No trips recorded. Add your first business trip using the form above.
              </div>
            ) : (
              <>
                {/* Desktop Table View */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-400 uppercase text-[11px] font-semibold">
                        <th className="py-2.5 px-3">Date</th>
                        <th className="py-2.5 px-3">Route</th>
                        <th className="py-2.5 px-3">Purpose</th>
                        <th className="py-2.5 px-3 text-right">Distance</th>
                        <th className="py-2.5 px-3 text-right">Deduction</th>
                        <th className="py-2.5 px-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {mileageEntries.map(trip => {
                        const tripRates = getTaxRatesForYear(veroTaxEngine.extractYear(trip.date));
const tripDeduction = trip.kilometers * ((trip.ratePerKm || tripRates.mileageRate) + (trip.passengers || 0) * tripRates.passengerRate);
                        return (
                          <tr key={trip.id} className="hover:bg-slate-50 transition">
                            <td className="py-3 px-3 font-mono text-slate-600 whitespace-nowrap">
                              {formatFinnishDate(trip.date)}
                            </td>
                            <td className="py-3 px-3 font-semibold text-slate-900">{trip.route}</td>
                            <td className="py-3 px-3 text-slate-500">{trip.purpose}</td>
                            <td className="py-3 px-3 text-right font-mono font-medium text-slate-800 whitespace-nowrap tabular-nums">
                              {formatFinnishNumber(trip.kilometers, 1, 1)} km
                            </td>
                            <td className="py-3 px-3 text-right font-mono font-bold text-[#003580] whitespace-nowrap tabular-nums">
                              {formatFinnishCurrency(tripDeduction)}
                            </td>
                            <td className="py-3 px-3 text-right">
                              <button
                                onClick={() => handleDeleteTrip(trip.id)}
                                className="text-slate-400 hover:text-rose-600 transition p-1.5 rounded-lg min-h-[32px] min-w-[32px]"
                              >
                                <Trash2 size={15} />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Grouped Inset Cards View */}
                <div className="block md:hidden divide-y divide-slate-100">
                  {mileageEntries.map(trip => {
                    const tripRates = getTaxRatesForYear(veroTaxEngine.extractYear(trip.date));
const tripDeduction = trip.kilometers * ((trip.ratePerKm || tripRates.mileageRate) + (trip.passengers || 0) * tripRates.passengerRate);
                    return (
                      <div key={trip.id} className="py-3.5 space-y-2">
                        <div className="flex items-center justify-between min-w-0">
                          <span className="font-semibold text-sm text-slate-900 truncate pr-2">
                            {trip.route}
                          </span>
                          <span className="font-mono font-bold text-sm sm:text-base text-[#003580] tabular-nums whitespace-nowrap">
                            {formatFinnishCurrency(tripDeduction)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-xs text-slate-500">
                          <span className="truncate max-w-[200px]">{trip.purpose}</span>
                          <span className="font-mono font-medium text-slate-700">{formatFinnishNumber(trip.kilometers, 1, 1)} km</span>
                        </div>
                        <div className="flex items-center justify-between text-xs text-slate-400 pt-1">
                          <span className="font-mono">{formatFinnishDate(trip.date)}</span>
                          <button
                            onClick={() => handleDeleteTrip(trip.id)}
                            className="p-2 text-rose-500 hover:text-rose-700 active:scale-95 min-h-[44px] min-w-[44px] flex items-center justify-end rounded-lg"
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Section 2: Home Office Deduction */}
      {activeSection === 'office' && (
        <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-6 md:p-8 shadow-xs space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="font-bold text-slate-900 text-sm sm:text-base flex items-center space-x-2">
                <Home className="text-[#003580]" size={18} />
                <span>Workspace Deduction - Formula Amounts {currentYear}</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Self-employed sole traders can claim a formula workspace deduction (<em>työhuonevähennys</em>) on Form 5 without itemizing electricity, rent, or heating receipts.
              </p>
            </div>
            <a
              href={VERO_LINKS.HOME_OFFICE_DEDUCTION}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs text-[#003580] hover:underline font-semibold flex items-center space-x-1 self-start sm:self-auto min-h-[32px]"
            >
              <span>Vero.fi Workspace Guide</span>
              <ExternalLink size={12} />
            </a>
          </div>

          {/* Statute Protection Advisory */}
          <div className="p-3.5 bg-blue-50/70 border border-blue-200/70 rounded-xl flex items-start space-x-2.5 text-xs text-blue-900">
            <Info size={16} className="text-[#003580] shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              <strong>Statute note ({currentYear}):</strong> While wage earners (<em>palkansaajat</em>) can no longer claim the formula workspace deduction as of 1.1.2026, self-employed business operators (<em>liikkeen- ja ammatinharjoittajat</em>) retain the right to deduct workspace expenses on Business Tax Return <strong>Form 5</strong> (confirmed for 2027).
            </p>
          </div>

          {/* 3 Tier Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 sm:gap-4">
            <div 
              onClick={() => handleUpdateHomeOfficeTier('tier_1')}
              className={`p-4 sm:p-5 rounded-2xl border-2 transition cursor-pointer space-y-2 relative min-h-[44px] ${
                homeOffice.method === 'tier_1'
                  ? 'border-[#003580] bg-[#EDF4FC]/40 shadow-xs'
                  : 'border-slate-200 hover:border-slate-300 bg-white'
              }`}
            >
              {homeOffice.method === 'tier_1' && (
                <div className="absolute top-3 right-3 w-5 h-5 rounded-full bg-[#003580] text-white flex items-center justify-center">
                  <Check size={12} />
                </div>
              )}
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#003580] block">
                Tier 1 · Full-Time
              </span>
              <div className="text-xl sm:text-2xl font-bold font-mono text-slate-900 tabular-nums">
                {formatFinnishCurrency(yearRates.homeOfficeTier1)} <span className="text-xs font-normal text-slate-500">/ yr</span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                The home is used continuously and primarily for business activities (more than 50% of working days).
              </p>
            </div>

            <div 
              onClick={() => handleUpdateHomeOfficeTier('tier_2')}
              className={`p-4 sm:p-5 rounded-2xl border-2 transition cursor-pointer space-y-2 relative min-h-[44px] ${
                homeOffice.method === 'tier_2'
                  ? 'border-[#003580] bg-[#EDF4FC]/40 shadow-xs'
                  : 'border-slate-200 hover:border-slate-300 bg-white'
              }`}
            >
              {homeOffice.method === 'tier_2' && (
                <div className="absolute top-3 right-3 w-5 h-5 rounded-full bg-[#003580] text-white flex items-center justify-center">
                  <Check size={12} />
                </div>
              )}
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600 block">
                Tier 2 · Regular Part-Time
              </span>
              <div className="text-xl sm:text-2xl font-bold font-mono text-slate-900 tabular-nums">
                {formatFinnishCurrency(yearRates.homeOfficeTier2)} <span className="text-xs font-normal text-slate-500">/ yr</span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Regular remote work or side business activity (approximately 2–3 days per week).
              </p>
            </div>

            <div 
              onClick={() => handleUpdateHomeOfficeTier('tier_3')}
              className={`p-4 sm:p-5 rounded-2xl border-2 transition cursor-pointer space-y-2 relative min-h-[44px] ${
                homeOffice.method === 'tier_3'
                  ? 'border-[#003580] bg-[#EDF4FC]/40 shadow-xs'
                  : 'border-slate-200 hover:border-slate-300 bg-white'
              }`}
            >
              {homeOffice.method === 'tier_3' && (
                <div className="absolute top-3 right-3 w-5 h-5 rounded-full bg-[#003580] text-white flex items-center justify-center">
                  <Check size={12} />
                </div>
              )}
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
                Tier 3 · Occasional
              </span>
              <div className="text-xl sm:text-2xl font-bold font-mono text-slate-900 tabular-nums">
                {formatFinnishCurrency(yearRates.homeOfficeTier3)} <span className="text-xs font-normal text-slate-500">/ yr</span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Occasional invoicing, bookkeeping, and administrative tasks at home (up to 1 day per week).
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Section 3: YEL */}
      {activeSection === 'yel' && (
        <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-6 md:p-8 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-100">
            <div className="flex items-center space-x-2">
              <Shield className="text-[#003580]" size={20} />
              <h3 className="font-bold text-slate-900 text-sm sm:text-base">
                Self-Employed Persons' Pension Insurance (YEL {currentYear})
              </h3>
            </div>
            <a
              href={VERO_LINKS.YEL_INSURANCE}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs text-[#003580] hover:underline font-semibold flex items-center space-x-1 self-start sm:self-auto min-h-[32px]"
            >
              <span>Vero.fi YEL Guide</span>
              <ExternalLink size={12} />
            </a>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3.5 bg-slate-50 border border-slate-200/80 rounded-xl space-y-1">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
                Statutory YEL Minimum ({currentYear})
              </span>
              <div className="text-xl font-bold font-mono text-slate-900 tabular-nums">
                {formatFinnishCurrency(yearRates.yelMandatoryThreshold)} <span className="text-xs font-normal text-slate-500">/ yr</span>
              </div>
              <p className="text-[11px] text-slate-500">
                ~{formatFinnishCurrency(yearRates.yelMandatoryThreshold / 12)} / month confirmed income threshold. Mandatory if active over 4 months.
              </p>
            </div>

            <div className="p-3.5 bg-slate-50 border border-slate-200/80 rounded-xl space-y-1">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
                Unemployment Security Threshold ({currentYear})
              </span>
              <div className="text-xl font-bold font-mono text-slate-900 tabular-nums">
                {formatFinnishCurrency(yearRates.yelUnemploymentThreshold)} <span className="text-xs font-normal text-slate-500">/ yr</span>
              </div>
              <p className="text-[11px] text-slate-500">
                Minimum confirmed work income required to qualify for Yrittäjäkassa and Kela earnings-related unemployment security.
              </p>
            </div>
          </div>

          <div className="space-y-2 text-xs text-slate-600 leading-relaxed pt-1">
            <p>
              <strong>Contribution rates:</strong> The standard YEL contribution rate is <strong>{formatFinnishPercent(yearRates.yelBaseRate)}</strong> across all age groups (the older 53-62 higher tier no longer applies). New entrepreneurs receive a statutory <strong>22 % discount</strong> for the first 48 months (bringing the effective rate to ~<strong>19,03 %</strong>).
            </p>
            <p>
              <strong>Tax deductibility:</strong> YEL premiums are 100% tax-deductible. Deduct them as other deductible expenses on <strong>Form 5</strong> if paid from your business account, or on your personal tax return if paid privately.
            </p>
          </div>
        </div>
      )}
    </div>
  );
};

export default DeductionsView;
