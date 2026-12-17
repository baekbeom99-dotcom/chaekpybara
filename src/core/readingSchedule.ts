import type { ReadingTimeWindow } from '../types/reading';

/**
 * Parses a "HH:MM" 24-hour string into minutes since midnight (0..1439).
 * Returns null if invalid.
 */
export function parseTimeToMinutes(hhmm: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (!Number.isInteger(hours) || !Number.isInteger(minutes)) return null;
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return hours * 60 + minutes;
}

/**
 * Checks whether `now` (in local time) falls inside at least one configured
 * reading window (inclusive of start and end minutes).
 * An empty window list allows access at all times.
 */
export function isWithinReadingWindows(
  now: Date,
  windows: readonly ReadingTimeWindow[]
): boolean {
  if (!windows || windows.length === 0) {
    return true;
  }

  const currentMinutes = now.getHours() * 60 + now.getMinutes();

  for (const w of windows) {
    const startMin = parseTimeToMinutes(w.start);
    const endMin = parseTimeToMinutes(w.end);
    if (startMin === null || endMin === null || endMin < startMin) {
      continue;
    }
    if (currentMinutes >= startMin && currentMinutes <= endMin) {
      return true;
    }
  }

  return false;
}

export function formatReadingWindowsSummary(windows: readonly ReadingTimeWindow[]): string {
  if (!windows || windows.length === 0) {
    return '상시 허용';
  }
  return windows
    .filter((w) => parseTimeToMinutes(w.start) !== null && parseTimeToMinutes(w.end) !== null)
    .map((w) => `${w.start}~${w.end}`)
    .join(', ');
}
