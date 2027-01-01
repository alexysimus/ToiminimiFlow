import { describe, expect, it } from 'vitest';
import {
  addPlainDateDays,
  diffPlainDateDays,
  formatPlainDateIso,
  getEasterSundayIso,
  getFinnishPublicHolidays,
  getLastFinnishBusinessDayOfJanuary,
  isLeapYear,
  parsePlainDateIso,
  shiftToNextFinnishBusinessDay,
  todayPlainDateIso,
} from '../finnishCalendar';
import { formatFinnishDate } from '../formatUtils';

describe('finnishCalendar location-agnostic dates and holidays', () => {
  it('validates real Gregorian calendar dates and leap years', () => {
    expect(isLeapYear(2024)).toBe(true);
    expect(isLeapYear(2027)).toBe(false);
    expect(parsePlainDateIso('2024-02-29')).toEqual({ year: 2024, month: 2, day: 29 });
    expect(parsePlainDateIso('2027-02-29')).toBeNull();
    expect(parsePlainDateIso('2027-13-01')).toBeNull();
    expect(parsePlainDateIso('2027-01-01T10:00:00Z')).toBeNull();
    expect(formatPlainDateIso({ year: 2027, month: 1, day: 5 })).toBe('2027-01-05');
  });

  it('formats local today date without UTC rollback', () => {
    // Local 2027-01-01 00:30 (in UTC+2 this is 2026-12-31T22:30Z)
    const localEarlyMorning = new Date(2027, 0, 1, 0, 30, 0);
    expect(todayPlainDateIso(localEarlyMorning)).toBe('2027-01-01');
  });

  it('computes DST-safe day diffs and date additions', () => {
    // Across Finnish spring forward (last Sunday of March 2027 = 28.3.2027)
    expect(diffPlainDateDays('2027-03-27', '2027-03-29')).toBe(2);
    // Across fall back (last Sunday of October 2027 = 31.10.2027)
    expect(diffPlainDateDays('2027-10-30', '2027-11-01')).toBe(2);
    expect(addPlainDateDays('2027-02-28', 1)).toBe('2027-03-01');
    expect(addPlainDateDays('2024-02-28', 1)).toBe('2024-02-29');
  });

  it('computes exact Easter Sunday and Finnish public holidays', () => {
    expect(getEasterSundayIso(2026)).toBe('2026-04-05');
    expect(getEasterSundayIso(2027)).toBe('2027-03-28');
    expect(getEasterSundayIso(2028)).toBe('2028-04-16');
    expect(getEasterSundayIso(2029)).toBe('2029-04-01');

    const h2027 = getFinnishPublicHolidays(2027);
    expect(h2027.has('2027-01-01')).toBe(true); // New Year
    expect(h2027.has('2027-01-06')).toBe(true); // Epiphany
    expect(h2027.has('2027-03-26')).toBe(true); // Good Friday
    expect(h2027.has('2027-03-29')).toBe(true); // Easter Monday
    expect(h2027.has('2027-05-01')).toBe(true); // May Day
    expect(h2027.has('2027-05-06')).toBe(true); // Ascension Day
    expect(h2027.has('2027-06-25')).toBe(true); // Midsummer Eve
    expect(h2027.has('2027-11-06')).toBe(true); // All Saints' Day
    expect(h2027.has('2027-12-06')).toBe(true); // Independence Day
  });

  it('shifts deadlines past both weekends and Finnish public holidays', () => {
    // 2027-02-28 is Sunday -> Monday 2027-03-01
    expect(shiftToNextFinnishBusinessDay('2027-02-28')).toBe('2027-03-01');
    // 2029-04-01 is Easter Sunday, 2029-04-02 is Easter Monday -> Tuesday 2029-04-03
    expect(shiftToNextFinnishBusinessDay('2029-04-01')).toBe('2029-04-03');
    // 2026-04-06 is Easter Monday -> Tuesday 2026-04-07
    expect(shiftToNextFinnishBusinessDay('2026-04-06')).toBe('2026-04-07');
    // 2027-01-31 is Sunday -> Friday 2027-01-29
    expect(getLastFinnishBusinessDayOfJanuary(2027)).toBe('2027-01-29');
    // 2026-01-31 is Saturday -> Friday 2026-01-30
    expect(getLastFinnishBusinessDayOfJanuary(2026)).toBe('2026-01-30');
  });

  it('formats plain ISO dates cleanly without timezone shift', () => {
    expect(formatFinnishDate('2027-02-28')).toBe('28.2.2027');
    expect(formatFinnishDate('2027-01-01')).toBe('1.1.2027');
    expect(formatFinnishDate('2026-12-31')).toBe('31.12.2026');
  });
});
