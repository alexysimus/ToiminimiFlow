import React from 'react';
import { ChevronDown } from 'lucide-react';

interface TaxYearSwitcherProps {
  value: number;
  years: number[];
  onChange: (year: number) => void;
  label?: string;
}

/**
 * Single global Tax Year selector for the top app bar.
 * Displays a compact `2027 ▾` pill while wrapping a native `<select>` for
 * OS-native mobile pickers, keyboard accessibility, and 2-to-10+ year scalability.
 * Tints amber when viewing a prior tax year so past data is never mistaken for current.
 */
export const TaxYearSwitcher: React.FC<TaxYearSwitcherProps> = ({
  value,
  years,
  onChange,
  label = 'Select tax year',
}) => {
  const calendarYear = new Date().getFullYear();
  const uniqueYears = Array.from(new Set([value, ...years])).sort((a, b) => b - a);
  const isPastYear = value < calendarYear;

  return (
    <div
      title={
        isPastYear
          ? `Viewing past tax year ${value} - tap to switch year`
          : `Active tax year ${value} - tap to switch year`
      }
      className={`relative inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-xs font-bold font-mono tabular-nums transition shrink-0 min-h-[36px] focus-within:ring-2 focus-within:ring-offset-1 ${
        isPastYear
          ? 'bg-amber-50 border-amber-300 text-amber-900 hover:bg-amber-100/80 focus-within:ring-amber-500'
          : 'bg-[#EDF4FC] border-[#BFDBFE] text-[#003580] hover:bg-blue-100/70 focus-within:ring-[#003580]'
      }`}
    >
      <span aria-hidden="true">{value}</span>
      <ChevronDown size={13} className="shrink-0 opacity-75" aria-hidden="true" />
      <select
        value={value}
        onChange={(e) => {
          const next = Number(e.target.value);
          if (next !== value) onChange(next);
        }}
        aria-label={label}
        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer text-base"
      >
        {uniqueYears.map((yr) => (
          <option key={yr} value={yr}>
            Tax year {yr}
          </option>
        ))}
      </select>
    </div>
  );
};
