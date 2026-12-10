import { describe, expect, it } from 'vitest';
import { DEFAULT_APP_SETTINGS } from '../types/reading';
import {
  applyNoiseEvaluation,
  calculatePoints,
  createReadingSession,
  finishSession,
  formatDuration,
  resolveNoiseExit,
  tickReadingMotion,
} from './sessionMachine';

describe('sessionMachine', () => {
  it('formats duration as MM:SS and calculates points accurately', () => {
    expect(formatDuration(0)).toBe('00:00');
    expect(formatDuration(125_400)).toBe('02:05');
    expect(calculatePoints(60_000, 10)).toBe(10);
    expect(calculatePoints(18_000, 10)).toBe(3);
  });

  it('pauses and marks PAUSED_AWAY after awayGraceMs without reading posture, then resumes cleanly', () => {
    let session = createReadingSession({
      sessionId: 'S-1',
      studentName: '김하늘',
      seatLabel: 'A-03',
      noiseBaseline: 28,
      pointsPerMinute: 10,
      nowIso: '2026-11-20T01:00:00.000Z',
    });

    // 6s reading -> 1 point
    session = tickReadingMotion(session, true, 6000, '2026-11-20T01:00:06.000Z', DEFAULT_APP_SETTINGS);
    expect(session.status).toBe('READING');
    expect(session.activeReadingMs).toBe(6000);
    expect(session.points).toBe(1);

    // Brief 500ms look away (< 1500ms grace) stays READING
    session = tickReadingMotion(session, false, 500, '2026-11-20T01:00:06.500Z', DEFAULT_APP_SETTINGS);
    expect(session.status).toBe('READING');

    // Another 1100ms away -> total 1600ms >= 1500ms -> PAUSED_AWAY
    session = tickReadingMotion(session, false, 1100, '2026-11-20T01:00:07.600Z', DEFAULT_APP_SETTINGS);
    expect(session.status).toBe('PAUSED_AWAY');

    const frozenMs = session.activeReadingMs;
    // Staying away for 10s must NOT add reading time
    session = tickReadingMotion(session, false, 10_000, '2026-11-20T01:00:17.600Z', DEFAULT_APP_SETTINGS);
    expect(session.activeReadingMs).toBe(frozenMs);
    expect(session.awayPausedMs).toBe(10_000);

    // Return to reading posture for 500ms (>= 400ms stability) -> READING
    session = tickReadingMotion(session, true, 500, '2026-11-20T01:00:18.100Z', DEFAULT_APP_SETTINGS);
    expect(session.status).toBe('READING');
  });

  it('transitions to NOISE_EXIT with peak noise and supports staff judgment actions', () => {
    let session = createReadingSession({
      sessionId: 'S-2',
      studentName: '박서준',
      seatLabel: 'B-01',
      noiseBaseline: 30,
      pointsPerMinute: 10,
      nowIso: '2026-11-20T01:00:00.000Z',
    });

    session = tickReadingMotion(session, true, 60_000, '2026-11-20T01:01:00.000Z', DEFAULT_APP_SETTINGS);
    expect(session.points).toBe(10);

    session = applyNoiseEvaluation(
      session,
      {
        level: 84,
        baselineAverage: 30,
        warningThreshold: 42,
        exitThreshold: 72,
        severity: 'EXIT_TRIGGERED',
        peakNoise: 84,
        peakNoiseTime: '2026-11-20T01:01:05.000Z',
      },
      'WARNING',
      '2026-11-20T01:01:05.000Z'
    );

    expect(session.status).toBe('NOISE_EXIT');
    expect(session.peakNoise).toBe(84);
    expect(session.peakNoiseTime).toBe('2026-11-20T01:01:05.000Z');

    // Staff keeps points and ends session
    const kept = resolveNoiseExit(session, 'FINISH_KEEP_POINTS', '2026-11-20T01:01:20.000Z');
    expect(kept.status).toBe('FINISHED');
    expect(kept.points).toBe(10);

    // Staff forfeits points
    const forfeited = resolveNoiseExit(session, 'FORFEIT_RESET', '2026-11-20T01:01:20.000Z');
    expect(forfeited.status).toBe('FINISHED');
    expect(forfeited.points).toBe(0);
    expect(forfeited.activeReadingMs).toBe(0);

    // Staff resumes
    const resumed = resolveNoiseExit(session, 'RESUME', '2026-11-20T01:01:20.000Z');
    expect(resumed.status).toBe('READING');
    expect(resumed.points).toBe(10);
  });

  it('finalizes session on finishSession', () => {
    let session = createReadingSession({
      sessionId: 'S-3',
      studentName: '이지우',
      seatLabel: 'C-02',
      noiseBaseline: 25,
      pointsPerMinute: 10,
      nowIso: '2026-11-20T01:00:00.000Z',
    });
    session = tickReadingMotion(session, true, 30_000, '2026-11-20T01:00:30.000Z', DEFAULT_APP_SETTINGS);
    const done = finishSession(session, '2026-11-20T01:00:31.000Z');
    expect(done.status).toBe('FINISHED');
    expect(done.endedAt).toBe('2026-11-20T01:00:31.000Z');
    expect(done.points).toBe(5);
  });
});
