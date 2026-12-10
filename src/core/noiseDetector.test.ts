import { describe, expect, it } from 'vitest';
import { DEFAULT_APP_SETTINGS } from '../types/reading';
import {
  calibrateBaseline,
  computeNoiseLevelFromFloatSamples,
  createNoiseMonitorState,
  stepNoiseMonitor,
} from './noiseDetector';

describe('noiseDetector', () => {
  it('computes 0 for silence and higher values for louder signals', () => {
    const silence = new Float32Array(256).fill(0);
    const soft = new Float32Array(256).fill(0.02);
    const loud = new Float32Array(256).fill(0.4);

    const sLevel = computeNoiseLevelFromFloatSamples(silence);
    const mLevel = computeNoiseLevelFromFloatSamples(soft);
    const lLevel = computeNoiseLevelFromFloatSamples(loud);

    expect(sLevel).toBe(0);
    expect(mLevel).toBeGreaterThan(20);
    expect(lLevel).toBeGreaterThan(mLevel);
    expect(lLevel).toBeLessThanOrEqual(100);
  });

  it('calibrates baseline average from ambient samples', () => {
    const baseline = calibrateBaseline([30, 32, 34, 31, 33]);
    expect(baseline).toBe(32);
  });

  it('marks noise above average + warningOffset as WARNING without triggering exit', () => {
    let state = createNoiseMonitorState(30);
    const step = stepNoiseMonitor(
      state,
      46,
      200,
      '2026-11-20T01:00:00.000Z',
      DEFAULT_APP_SETTINGS
    );

    expect(step.result.severity).toBe('WARNING');
    expect(step.result.peakNoise).toBe(46);
    expect(step.result.peakNoiseTime).toBe('2026-11-20T01:00:00.000Z');
  });

  it('triggers EXIT_TRIGGERED only after holding >= exitThreshold for noiseExitHoldMs and records peak', () => {
    let state = createNoiseMonitorState(30);

    // First brief spike (200ms < 400ms hold)
    let step = stepNoiseMonitor(
      state,
      78,
      200,
      '2026-11-20T01:00:01.000Z',
      DEFAULT_APP_SETTINGS
    );
    expect(step.result.severity).toBe('WARNING');
    state = step.state;

    // Second consecutive spike (250ms -> total 450ms >= 400ms) with higher peak 85
    step = stepNoiseMonitor(
      state,
      85,
      250,
      '2026-11-20T01:00:01.250Z',
      DEFAULT_APP_SETTINGS
    );
    expect(step.result.severity).toBe('EXIT_TRIGGERED');
    expect(step.result.peakNoise).toBe(85);
    expect(step.result.peakNoiseTime).toBe('2026-11-20T01:00:01.250Z');
  });

  it('resets hold timer when noise drops back below exitThreshold', () => {
    let state = createNoiseMonitorState(30);
    state = stepNoiseMonitor(state, 78, 250, '2026-11-20T01:00:01.000Z', DEFAULT_APP_SETTINGS).state;
    state = stepNoiseMonitor(state, 28, 200, '2026-11-20T01:00:01.200Z', DEFAULT_APP_SETTINGS).state;
    const step = stepNoiseMonitor(state, 76, 250, '2026-11-20T01:00:01.450Z', DEFAULT_APP_SETTINGS);

    expect(step.result.severity).toBe('WARNING');
  });
});
