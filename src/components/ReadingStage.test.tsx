import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createReadingSession } from '../core/sessionMachine';
import { ReadingStage } from './ReadingStage';

afterEach(cleanup);

describe('ReadingStage', () => {
  it('shows away banner and paused timer when status is PAUSED_AWAY', () => {
    const base = createReadingSession({
      sessionId: 'UI-1',
      studentName: '이서연',
      seatLabel: 'A-02',
      noiseBaseline: 25,
      pointsPerMinute: 10,
      nowIso: '2026-11-20T04:00:00.000Z',
    });
    const awaySession = {
      ...base,
      status: 'PAUSED_AWAY' as const,
      activeReadingMs: 65_000,
      awayPausedMs: 12_000,
      points: 10,
    };

    render(
      <ReadingStage
        session={awaySession}
        pose={{ hasFace: false, yawDeg: 0, pitchDeg: 0, rollDeg: 0, isReadingPosture: false }}
        noise={{
          level: 24,
          baselineAverage: 25,
          warningThreshold: 37,
          exitThreshold: 72,
          severity: 'QUIET',
          peakNoise: 24,
          peakNoiseTime: null,
        }}
        attachVideoElement={() => {}}
        onFinish={() => {}}
      />
    );

    expect(screen.getByText('01:05')).toBeTruthy();
    expect(screen.getByText(/고개를 좌우로 돌리거나 자리를 비워 독서가 중단되었어요/)).toBeTruthy();
    expect(screen.getByText(/붉은 테두리/)).toBeTruthy();
  });

  it('displays peak noise prominently without exit wording even on high noise', () => {
    const readingSession = {
      ...createReadingSession({
        sessionId: 'UI-2',
        studentName: '한도윤',
        seatLabel: 'B-03',
        noiseBaseline: 25,
        pointsPerMinute: 10,
        nowIso: '2026-11-20T04:00:00.000Z',
      }),
      points: 15,
      peakNoise: 88,
      peakNoiseTime: '2026-11-20T04:05:12.000Z',
    };

    render(
      <ReadingStage
        session={readingSession}
        pose={{ hasFace: true, isReadingPosture: true, yawDeg: 4, pitchDeg: 5, rollDeg: 0 }}
        noise={{
          level: 88,
          baselineAverage: 25,
          warningThreshold: 37,
          exitThreshold: 72,
          severity: 'EXIT_TRIGGERED',
          peakNoise: 88,
          peakNoiseTime: '2026-11-20T04:05:12.000Z',
        }}
        attachVideoElement={() => {}}
        onFinish={vi.fn()}
      />
    );

    expect(screen.getByText(/최고 소음 88/)).toBeTruthy();
    expect(screen.getByText(/최고 소음\(88\)이 기록되었어요/)).toBeTruthy();
    expect(screen.queryByText(/퇴장/)).toBeNull();
  });
});
