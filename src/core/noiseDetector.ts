import type { AppSettings, NoiseSampleResult, NoiseSeverity } from '../types/reading';

const MIN_DBFS = -75;

export interface NoiseMonitorState {
  baselineAverage: number;
  exitHoldMs: number;
  peakNoise: number;
  peakNoiseTime: string | null;
}

/**
 * Converts float32 time-domain microphone samples (-1..1) into a normalized
 * 0..100 noise scale mapped from [-75 dBFS, 0 dBFS].
 */
export function computeNoiseLevelFromFloatSamples(samples: ArrayLike<number>): number {
  if (samples.length === 0) return 0;

  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    sumSq += s * s;
  }

  const rms = Math.sqrt(sumSq / samples.length);
  if (rms <= 1e-6) return 0;

  const dbfs = 20 * Math.log10(rms);
  const clamped = Math.max(MIN_DBFS, Math.min(0, dbfs));
  return Math.round(((clamped - MIN_DBFS) / -MIN_DBFS) * 100);
}

/**
 * Computes the calibrated ambient baseline average from startup samples.
 * Clamped to [10, 75] so silent rooms still keep realistic sensitivity.
 */
export function calibrateBaseline(levels: readonly number[]): number {
  if (levels.length === 0) return 30;
  const total = levels.reduce((acc, v) => acc + v, 0);
  const avg = Math.round(total / levels.length);
  return Math.max(10, Math.min(75, avg));
}

export function createNoiseMonitorState(baselineAverage: number): NoiseMonitorState {
  return {
    baselineAverage,
    exitHoldMs: 0,
    peakNoise: 0,
    peakNoiseTime: null,
  };
}

export function computeNoiseThresholds(
  baselineAverage: number,
  settings: Pick<AppSettings, 'noiseWarningOffset' | 'noiseExitThreshold'>
): { warningThreshold: number; exitThreshold: number } {
  const exitThreshold = Math.max(20, Math.min(100, settings.noiseExitThreshold));
  const warningThreshold = Math.min(
    exitThreshold - 2,
    Math.max(10, baselineAverage + settings.noiseWarningOffset)
  );
  return { warningThreshold, exitThreshold };
}

/**
 * Advances noise monitoring state by dtMs and evaluates warning / exit status
 * while recording the highest noise level and its timestamp.
 */
export function stepNoiseMonitor(
  prevState: NoiseMonitorState,
  level: number,
  dtMs: number,
  nowIso: string,
  settings: Pick<AppSettings, 'noiseWarningOffset' | 'noiseExitThreshold' | 'noiseExitHoldMs'>
): { state: NoiseMonitorState; result: NoiseSampleResult } {
  const { warningThreshold, exitThreshold } = computeNoiseThresholds(
    prevState.baselineAverage,
    settings
  );

  const isNewPeak = level > prevState.peakNoise;
  const peakNoise = isNewPeak ? level : prevState.peakNoise;
  const peakNoiseTime = isNewPeak ? nowIso : prevState.peakNoiseTime;

  let exitHoldMs = level >= exitThreshold ? prevState.exitHoldMs + Math.max(0, dtMs) : 0;
  let severity: NoiseSeverity = 'QUIET';

  if (exitHoldMs >= settings.noiseExitHoldMs) {
    severity = 'EXIT_TRIGGERED';
  } else if (level >= warningThreshold) {
    severity = 'WARNING';
  }

  return {
    state: {
      baselineAverage: prevState.baselineAverage,
      exitHoldMs,
      peakNoise,
      peakNoiseTime,
    },
    result: {
      level,
      baselineAverage: prevState.baselineAverage,
      warningThreshold,
      exitThreshold,
      severity,
      peakNoise,
      peakNoiseTime,
    },
  };
}
