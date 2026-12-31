import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  formatLocalDate,
  getDaysUntil,
  parseLocalDate,
  shiftLocalDate,
  startOfToday,
  todayLocalDateString,
  toLocalDateString,
} from '../dateUtils';

describe('dateUtils', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  describe('parseLocalDate', () => {
    it('parses a date-only string to local midnight', () => {
      const date = parseLocalDate('2026-07-01');
      expect(date).not.toBeNull();
      // Built from local parts, so the local calendar date is preserved
      // regardless of the host timezone (no UTC drift).
      expect(date!.getFullYear()).toBe(2026);
      expect(date!.getMonth()).toBe(6); // July (0-indexed)
      expect(date!.getDate()).toBe(1);
      expect(date!.getHours()).toBe(0);
      expect(date!.getMinutes()).toBe(0);
    });

    it('ignores a time suffix and keeps the local calendar day', () => {
      const date = parseLocalDate('2026-07-01T15:30:00');
      expect(date!.getDate()).toBe(1);
      expect(date!.getMonth()).toBe(6);
      expect(date!.getHours()).toBe(0);
    });

    it('returns null for empty or invalid input', () => {
      expect(parseLocalDate(null)).toBeNull();
      expect(parseLocalDate(undefined)).toBeNull();
      expect(parseLocalDate('')).toBeNull();
      expect(parseLocalDate('not-a-date')).toBeNull();
    });

    it('rejects out-of-range and rollover calendar dates', () => {
      expect(parseLocalDate('2026-02-31')).toBeNull();
      expect(parseLocalDate('2026-02-29')).toBeNull(); // 2026 is not a leap year
      expect(parseLocalDate('2026-04-31')).toBeNull();
      expect(parseLocalDate('2026-13-01')).toBeNull();
      expect(parseLocalDate('2026-00-10')).toBeNull();
      expect(parseLocalDate('2026-01-00')).toBeNull();
      expect(parseLocalDate('2026-01-32')).toBeNull();
    });

    it('accepts valid leap-day dates and trims whitespace', () => {
      const leap2024 = parseLocalDate('2024-02-29');
      expect(leap2024).not.toBeNull();
      expect(leap2024!.getFullYear()).toBe(2024);
      expect(leap2024!.getMonth()).toBe(1);
      expect(leap2024!.getDate()).toBe(29);

      const leap2028 = parseLocalDate('  2028-02-29  ');
      expect(leap2028).not.toBeNull();
      expect(leap2028!.getFullYear()).toBe(2028);
      expect(leap2028!.getMonth()).toBe(1);
      expect(leap2028!.getDate()).toBe(29);
    });

    it('falls back to Date parsing for non-ISO formats and normalizes to local midnight', () => {
      const date = parseLocalDate('July 1, 2026 18:45:00');
      expect(date).not.toBeNull();
      expect(date!.getFullYear()).toBe(2026);
      expect(date!.getMonth()).toBe(6);
      expect(date!.getDate()).toBe(1);
      expect(date!.getHours()).toBe(0);
      expect(date!.getMinutes()).toBe(0);
    });
  });

  describe('getDaysUntil', () => {
    it('returns 0 for today regardless of the current time of day', () => {
      // Late evening local time — the previous (ceil-on-UTC) logic could drift.
      vi.setSystemTime(new Date(2026, 5, 30, 23, 30, 0)); // 2026-06-30 23:30 local
      expect(getDaysUntil('2026-06-30')).toBe(0);
    });

    it('counts whole calendar days into the future', () => {
      vi.setSystemTime(new Date(2026, 5, 30, 9, 0, 0)); // 2026-06-30 morning
      expect(getDaysUntil('2026-07-01')).toBe(1);
      expect(getDaysUntil('2026-07-07')).toBe(7);
    });

    it('returns negative values for past deadlines', () => {
      vi.setSystemTime(new Date(2026, 5, 30, 9, 0, 0));
      expect(getDaysUntil('2026-06-29')).toBe(-1);
      expect(getDaysUntil('2026-06-23')).toBe(-7);
    });

    it('returns null when the date is empty or invalid', () => {
      expect(getDaysUntil(null)).toBeNull();
      expect(getDaysUntil('')).toBeNull();
      expect(getDaysUntil('2026-02-31')).toBeNull();
    });

    it('honors an explicit "from" date and normalizes non-midnight times', () => {
      const from = new Date(2026, 0, 1); // 2026-01-01
      expect(getDaysUntil('2026-01-11', from)).toBe(10);

      const lateFrom = new Date(2026, 0, 1, 23, 59, 59);
      expect(getDaysUntil('2026-01-02', lateFrom)).toBe(1);
    });

    it('handles leap-year spans accurately', () => {
      // 2024 is a leap year: Feb 28 -> Mar 1 is 2 days (Feb 29 in between)
      expect(getDaysUntil('2024-03-01', new Date(2024, 1, 28))).toBe(2);
      expect(getDaysUntil('2024-02-29', new Date(2024, 1, 28))).toBe(1);
      // 2026 is not a leap year: Feb 28 -> Mar 1 is 1 day
      expect(getDaysUntil('2026-03-01', new Date(2026, 1, 28))).toBe(1);
    });

    it('counts whole days accurately across spring-forward and fall-back DST transitions', () => {
      // US spring-forward weekend (2026-03-08 is a 23h day in DST zones)
      expect(getDaysUntil('2026-03-09', new Date(2026, 2, 7))).toBe(2);
      expect(getDaysUntil('2026-03-09', new Date(2026, 2, 8))).toBe(1);
      expect(getDaysUntil('2026-03-07', new Date(2026, 2, 9))).toBe(-2);

      // US fall-back weekend (2026-11-01 is a 25h day in DST zones)
      expect(getDaysUntil('2026-11-02', new Date(2026, 9, 31))).toBe(2);
      expect(getDaysUntil('2026-11-02', new Date(2026, 10, 1))).toBe(1);
      expect(getDaysUntil('2026-10-31', new Date(2026, 10, 2))).toBe(-2);
    });
  });

  describe('startOfToday', () => {
    it('returns the current local date at midnight', () => {
      vi.setSystemTime(new Date(2026, 2, 15, 14, 22, 33));
      const today = startOfToday();
      expect(today.getFullYear()).toBe(2026);
      expect(today.getMonth()).toBe(2);
      expect(today.getDate()).toBe(15);
      expect(today.getHours()).toBe(0);
    });
  });

  describe('formatLocalDate', () => {
    it('formats a date-only string on the local calendar day', () => {
      const formatted = formatLocalDate('2026-07-01', { year: 'numeric', month: '2-digit', day: '2-digit' });
      // The day component must be 01 (no UTC roll-back to June 30).
      expect(formatted).toContain('01');
      expect(formatted).toContain('2026');
    });

    it('returns a dash for empty input', () => {
      expect(formatLocalDate(null)).toBe('-');
      expect(formatLocalDate('')).toBe('-');
    });
  });

  describe('toLocalDateString', () => {
    it('formats local calendar parts with zero padding regardless of time of day', () => {
      // Late evening local time — toISOString() would roll over to the next day in negative UTC offsets.
      const lateEvening = new Date(2026, 0, 5, 23, 59, 59);
      expect(toLocalDateString(lateEvening)).toBe('2026-01-05');

      const earlyMorning = new Date(2026, 11, 31, 0, 1, 0);
      expect(toLocalDateString(earlyMorning)).toBe('2026-12-31');
    });
  });

  describe('todayLocalDateString', () => {
    it('returns the current local calendar date even late at night', () => {
      vi.setSystemTime(new Date(2026, 5, 30, 23, 45, 0));
      expect(todayLocalDateString()).toBe('2026-06-30');
    });
  });

  describe('shiftLocalDate', () => {
    it('shifts a YYYY-MM-DD date forward and backward in local calendar time', () => {
      expect(shiftLocalDate('2026-07-01', 5)).toBe('2026-07-06');
      expect(shiftLocalDate('2026-07-01', -1)).toBe('2026-06-30');
    });

    it('handles month, year, and leap-year boundaries', () => {
      expect(shiftLocalDate('2026-12-31', 1)).toBe('2027-01-01');
      expect(shiftLocalDate('2028-02-28', 1)).toBe('2028-02-29');
      expect(shiftLocalDate('2028-03-01', -1)).toBe('2028-02-29');
    });

    it('normalizes legacy ISO timestamps to YYYY-MM-DD', () => {
      expect(shiftLocalDate('2026-07-01T00:00:00.000Z', 3)).toBe('2026-07-04');
    });

    it('returns null for empty or invalid input', () => {
      expect(shiftLocalDate(null, 3)).toBeNull();
      expect(shiftLocalDate(undefined, 3)).toBeNull();
      expect(shiftLocalDate('', 3)).toBeNull();
      expect(shiftLocalDate('invalid-date', 3)).toBeNull();
    });
  });
});
