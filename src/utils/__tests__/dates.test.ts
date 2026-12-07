import { describe, expect, it } from 'vitest';
import {
  addDaysToIsoDate,
  diffDaysInclusive,
  generateTripDays,
  isEndDateBeforeStartDate,
  parseIsoDate,
} from '../dates';

describe('timezone-safe date utilities', () => {
  it('parses valid ISO calendar dates and rejects invalid dates', () => {
    expect(parseIsoDate('2027-04-15')).toEqual({ year: 2027, month: 4, day: 15 });
    expect(parseIsoDate('2027-02-29')).toBeNull(); // not a leap year
    expect(parseIsoDate('2028-02-29')).toEqual({ year: 2028, month: 2, day: 29 }); // leap year
    expect(parseIsoDate('invalid')).toBeNull();
  });

  it('adds days across month, leap-year, and year boundaries without off-by-one drift', () => {
    expect(addDaysToIsoDate('2026-12-30', 3)).toBe('2027-01-02');
    expect(addDaysToIsoDate('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDaysToIsoDate('2028-02-28', 2)).toBe('2028-03-01');
  });

  it('supports trips longer than 7 days and preserves existing day summaries', () => {
    expect(diffDaysInclusive('2027-05-01', '2027-05-14')).toBe(14);
    expect(isEndDateBeforeStartDate('2027-05-10', '2027-05-01')).toBe(true);
    expect(isEndDateBeforeStartDate('2027-05-01', '2027-05-14')).toBe(false);

    const existing = [
      { date: '2027-05-01', label: 'Day 1', summary: 'Fly into Lisbon' },
      { date: '2027-05-02', label: 'Day 2', summary: 'Alfama walking tour' },
    ];
    const days = generateTripDays('2027-05-01', '2027-05-12', existing);
    expect(days).toHaveLength(12);
    expect(days[0]).toEqual({
      date: '2027-05-01',
      label: 'Day 1',
      summary: 'Fly into Lisbon',
    });
    expect(days[1]).toEqual({
      date: '2027-05-02',
      label: 'Day 2',
      summary: 'Alfama walking tour',
    });
    expect(days[11]).toEqual({
      date: '2027-05-12',
      label: 'Day 12',
      summary: 'Explore & group dining',
    });
  });
});
