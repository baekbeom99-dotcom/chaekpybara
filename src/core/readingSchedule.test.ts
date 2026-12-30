import { describe, expect, it } from 'vitest';
import { DEFAULT_APP_SETTINGS } from '../types/reading';
import {
  formatReadingWindowsSummary,
  getEffectiveReadingWindows,
  isWithinReadingWindows,
  parseTimeToMinutes,
} from './readingSchedule';

function makeLocalDate(hours: number, minutes: number): Date {
  return new Date(2026, 11, 17, hours, minutes, 0, 0);
}

describe('readingSchedule', () => {
  it('parses HH:MM strings safely', () => {
    expect(parseTimeToMinutes('08:40')).toBe(520);
    expect(parseTimeToMinutes('13:00')).toBe(780);
    expect(parseTimeToMinutes('24:00')).toBeNull();
    expect(parseTimeToMinutes('invalid')).toBeNull();
  });

  it('allows 08:40~09:10 and 12:15~13:00 and blocks outside hours', () => {
    const windows = DEFAULT_APP_SETTINGS.allowedReadingWindows;

    expect(isWithinReadingWindows(makeLocalDate(8, 39), windows)).toBe(false);
    expect(isWithinReadingWindows(makeLocalDate(8, 40), windows)).toBe(true);
    expect(isWithinReadingWindows(makeLocalDate(9, 10), windows)).toBe(true);
    expect(isWithinReadingWindows(makeLocalDate(9, 11), windows)).toBe(false);
    expect(isWithinReadingWindows(makeLocalDate(10, 20), windows)).toBe(false);
    expect(isWithinReadingWindows(makeLocalDate(12, 14), windows)).toBe(false);
    expect(isWithinReadingWindows(makeLocalDate(12, 15), windows)).toBe(true);
    expect(isWithinReadingWindows(makeLocalDate(13, 0), windows)).toBe(true);
    expect(isWithinReadingWindows(makeLocalDate(13, 1), windows)).toBe(false);
  });

  it('supports overnight window 16:40~다음날 08:00 for 이지훈 only', () => {
    const jhWindows = getEffectiveReadingWindows(DEFAULT_APP_SETTINGS, '이지훈');
    const otherWindows = getEffectiveReadingWindows(DEFAULT_APP_SETTINGS, '김하늘');

    expect(isWithinReadingWindows(makeLocalDate(16, 39), jhWindows)).toBe(false);
    expect(isWithinReadingWindows(makeLocalDate(16, 40), jhWindows)).toBe(true);
    expect(isWithinReadingWindows(makeLocalDate(23, 59), jhWindows)).toBe(true);
    expect(isWithinReadingWindows(makeLocalDate(0, 0), jhWindows)).toBe(true);
    expect(isWithinReadingWindows(makeLocalDate(8, 0), jhWindows)).toBe(true);
    expect(isWithinReadingWindows(makeLocalDate(8, 1), jhWindows)).toBe(false);
    expect(isWithinReadingWindows(makeLocalDate(8, 45), jhWindows)).toBe(true);

    expect(isWithinReadingWindows(makeLocalDate(20, 0), otherWindows)).toBe(false);
    expect(isWithinReadingWindows(makeLocalDate(7, 30), otherWindows)).toBe(false);
    expect(formatReadingWindowsSummary(jhWindows)).toBe(
      '08:40~09:10, 12:15~13:00, 16:40~다음날 08:00'
    );
  });

  it('formats window summary cleanly', () => {
    expect(formatReadingWindowsSummary(DEFAULT_APP_SETTINGS.allowedReadingWindows)).toBe(
      '08:40~09:10, 12:15~13:00'
    );
    expect(formatReadingWindowsSummary([])).toBe('상시 허용');
  });
});
