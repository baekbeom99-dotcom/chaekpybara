import type { AppSettings, ReadingTimeWindow } from '../types/reading';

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
 * Supports overnight windows (e.g., 16:40~08:00 where endMin < startMin).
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
    if (startMin === null || endMin === null) {
      continue;
    }
    if (endMin >= startMin) {
      if (currentMinutes >= startMin && currentMinutes <= endMin) {
        return true;
      }
    } else if (currentMinutes >= startMin || currentMinutes <= endMin) {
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
    .map((w) => ({
      w,
      startMin: parseTimeToMinutes(w.start),
      endMin: parseTimeToMinutes(w.end),
    }))
    .filter(
      (entry): entry is { w: ReadingTimeWindow; startMin: number; endMin: number } =>
        entry.startMin !== null && entry.endMin !== null
    )
    .map(({ w, startMin, endMin }) =>
      endMin < startMin ? `${w.start}~다음날 ${w.end}` : `${w.start}~${w.end}`
    )
    .join(', ');
}

/**
 * Combines global allowed reading windows with any per-student extra windows.
 * If global windows are empty ("상시 허용"), stays empty so all hours remain open.
 */
export function getEffectiveReadingWindows(
  settings: Pick<AppSettings, 'allowedReadingWindows' | 'studentAllowedReadingWindows'>,
  studentName?: string | null
): ReadingTimeWindow[] {
  const base = settings.allowedReadingWindows ?? [];
  if (base.length === 0) {
    return [];
  }
  const trimmed = studentName?.trim();
  const overrides = settings.studentAllowedReadingWindows;
  if (!trimmed || !overrides) {
    return base;
  }
  const direct = overrides[trimmed];
  if (Array.isArray(direct) && direct.length > 0) {
    return [...base, ...direct];
  }
  const normalized = trimmed.replace(/\s+/g, '');
  for (const [key, windows] of Object.entries(overrides)) {
    if (
      key.trim().replace(/\s+/g, '') === normalized &&
      Array.isArray(windows) &&
      windows.length > 0
    ) {
      return [...base, ...windows];
    }
  }
  return base;
}
