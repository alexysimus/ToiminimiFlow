/**
 * Location-agnostic calendar date utilities and Finnish public holiday math.
 *
 * Models YYYY-MM-DD calendar dates cleanly without local-timezone drift or
 * external runtime polyfills (keeps strict offline CSP and ES2022 compatibility).
 */

export interface PlainDateParts {
  year: number;
  month: number; // 1-12
  day: number;   // 1-31
}

const PLAIN_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

/**
 * Returns true if the given Gregorian year is a leap year.
 */
export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/**
 * Returns the number of days in a Gregorian month (1-12).
 */
export function getDaysInMonth(year: number, month: number): number {
  switch (month) {
    case 2:
      return isLeapYear(year) ? 29 : 28;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    default:
      return 31;
  }
}

/**
 * Strictly parses a date-only ISO string ("YYYY-MM-DD") and validates the calendar date.
 * Returns null for timestamps with time components or invalid dates (e.g. 2027-02-29).
 */
export function parsePlainDateIso(value?: string | null): PlainDateParts | null {
  if (!value || typeof value !== 'string') return null;
  const match = PLAIN_DATE_RE.exec(value.trim());
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (!Number.isInteger(year) || year < 1900 || year > 2200) return null;
  if (!Number.isInteger(month) || month < 1 || month > 12) return null;
  if (!Number.isInteger(day) || day < 1 || day > getDaysInMonth(year, month)) return null;

  return { year, month, day };
}

/**
 * Formats calendar date parts as zero-padded ISO "YYYY-MM-DD".
 */
export function formatPlainDateIso(parts: PlainDateParts): string {
  const y = String(parts.year).padStart(4, '0');
  const m = String(parts.month).padStart(2, '0');
  const d = String(parts.day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Returns today's calendar date in the user's local timezone as "YYYY-MM-DD".
 * Avoids the UTC rollback bug of `new Date().toISOString().split('T')[0]`
 * between midnight and 02:00/03:00 in Finland (EET/EEST).
 */
export function todayPlainDateIso(now: Date = new Date()): string {
  return formatPlainDateIso({
    year: now.getFullYear(),
    month: now.getMonth() + 1,
    day: now.getDate(),
  });
}

function toUtcEpochDay(parts: PlainDateParts): number {
  return Math.floor(Date.UTC(parts.year, parts.month - 1, parts.day) / MS_PER_DAY);
}

function fromUtcEpochDay(epochDay: number): PlainDateParts {
  const dt = new Date(epochDay * MS_PER_DAY);
  return {
    year: dt.getUTCFullYear(),
    month: dt.getUTCMonth() + 1,
    day: dt.getUTCDate(),
  };
}

/**
 * Returns day of week for a calendar date (0 = Sunday, 6 = Saturday).
 */
export function getDayOfWeek(isoDate: string): number {
  const parts = parsePlainDateIso(isoDate);
  if (!parts) return -1;
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay();
}

/**
 * Compares two plain ISO dates (-1 if a < b, 0 if equal, 1 if a > b).
 */
export function comparePlainDates(a: string, b: string): number {
  const pa = parsePlainDateIso(a);
  const pb = parsePlainDateIso(b);
  if (!pa || !pb) return a.localeCompare(b);
  const da = toUtcEpochDay(pa);
  const db = toUtcEpochDay(pb);
  return da < db ? -1 : da > db ? 1 : 0;
}

/**
 * Returns exact calendar day difference (`toIso - fromIso`), immune to DST and timezone shifts.
 */
export function diffPlainDateDays(fromIso: string, toIso: string): number {
  const from = parsePlainDateIso(fromIso);
  const to = parsePlainDateIso(toIso);
  if (!from || !to) return 0;
  return toUtcEpochDay(to) - toUtcEpochDay(from);
}

/**
 * Adds a signed integer number of calendar days to a plain ISO date string.
 */
export function addPlainDateDays(isoDate: string, days: number): string {
  const parts = parsePlainDateIso(isoDate);
  if (!parts) return isoDate;
  return formatPlainDateIso(fromUtcEpochDay(toUtcEpochDay(parts) + days));
}

/**
 * Extracts year safely from an ISO date or timestamp string without timezone drift.
 */
export function extractPlainYear(dateStr?: string, fallbackYear: number = new Date().getFullYear()): number {
  if (!dateStr) return fallbackYear;
  const match = /^(\d{4})/.exec(dateStr.trim());
  if (match) {
    const yr = Number(match[1]);
    if (Number.isInteger(yr) && yr >= 1900 && yr <= 2200) return yr;
  }
  const parsed = new Date(dateStr);
  return isNaN(parsed.getTime()) ? fallbackYear : parsed.getFullYear();
}

/**
 * Gregorian Easter Sunday via Meeus/Jones/Butcher anonymous algorithm.
 */
export function getEasterSundayIso(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return formatPlainDateIso({ year, month, day });
}

const holidayCache = new Map<number, Set<string>>();

/**
 * Returns the set of official Finnish public holidays (non-banking days) for `year`.
 * Includes fixed national holidays, Easter-based movable holidays, Midsummer Eve/Day,
 * and All Saints' Day.
 */
export function getFinnishPublicHolidays(year: number): Set<string> {
  const cached = holidayCache.get(year);
  if (cached) return cached;

  const holidays = new Set<string>([
    formatPlainDateIso({ year, month: 1, day: 1 }),   // New Year's Day (Uudenvuodenpäivä)
    formatPlainDateIso({ year, month: 1, day: 6 }),   // Epiphany (Loppiainen)
    formatPlainDateIso({ year, month: 5, day: 1 }),   // May Day (Vappu)
    formatPlainDateIso({ year, month: 12, day: 6 }),  // Independence Day (Itsenäisyyspäivä)
    formatPlainDateIso({ year, month: 12, day: 24 }), // Christmas Eve (Jouluaatto, bank holiday)
    formatPlainDateIso({ year, month: 12, day: 25 }), // Christmas Day (Joulupäivä)
    formatPlainDateIso({ year, month: 12, day: 26 }), // St. Stephen's Day (Tapaninpäivä)
  ]);

  const easter = getEasterSundayIso(year);
  holidays.add(addPlainDateDays(easter, -2)); // Good Friday (Pitkäperjantai)
  holidays.add(easter);                       // Easter Sunday (Pääsiäispäivä)
  holidays.add(addPlainDateDays(easter, 1));  // Easter Monday (Toinen pääsiäispäivä)
  holidays.add(addPlainDateDays(easter, 39)); // Ascension Day (Helatorstai)

  // Midsummer Eve (Friday between June 19 and June 25) and Midsummer Day (Saturday)
  for (let day = 19; day <= 25; day++) {
    const candidate = formatPlainDateIso({ year, month: 6, day });
    if (getDayOfWeek(candidate) === 5) {
      holidays.add(candidate);
      holidays.add(addPlainDateDays(candidate, 1));
      break;
    }
  }

  // All Saints' Day (Saturday between October 31 and November 6)
  for (let offset = 0; offset < 7; offset++) {
    const candidate = addPlainDateDays(formatPlainDateIso({ year, month: 10, day: 31 }), offset);
    if (getDayOfWeek(candidate) === 6) {
      holidays.add(candidate);
      break;
    }
  }

  holidayCache.set(year, holidays);
  return holidays;
}

/**
 * Returns true when `isoDate` is a Finnish business day (Mon-Fri and not a public holiday).
 */
export function isFinnishBusinessDay(isoDate: string): boolean {
  const parts = parsePlainDateIso(isoDate);
  if (!parts) return true;
  const dow = getDayOfWeek(isoDate);
  if (dow === 0 || dow === 6) return false;
  return !getFinnishPublicHolidays(parts.year).has(isoDate);
}

/**
 * Advances weekends and Finnish public holidays to the next Finnish business day.
 * Example: 2027-02-28 (Sun) -> 2027-03-01 (Mon).
 * Example: 2029-04-01 (Easter Sun) -> 2029-04-03 (Tue, after Easter Monday).
 */
export function shiftToNextFinnishBusinessDay(isoDate: string): string {
  if (!parsePlainDateIso(isoDate)) return isoDate;
  let current = isoDate;
  for (let guard = 0; guard < 10; guard++) {
    if (isFinnishBusinessDay(current)) return current;
    current = addPlainDateDays(current, 1);
  }
  return current;
}

/**
 * Returns the last Finnish business day of January for `year`.
 * Used for interest-free additional prepayment (lisäennakko) before reduced
 * late-payment interest (huojennettu viivästyskorko) starts on February 1.
 */
export function getLastFinnishBusinessDayOfJanuary(year: number): string {
  let current = formatPlainDateIso({ year, month: 1, day: 31 });
  for (let guard = 0; guard < 10; guard++) {
    if (isFinnishBusinessDay(current)) return current;
    current = addPlainDateDays(current, -1);
  }
  return current;
}
