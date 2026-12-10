import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createReadingSession } from '../core/sessionMachine';
import { NoiseExitModal } from './NoiseExitModal';
import { ReadingStage } from './ReadingStage';

afterEach(cleanup);

describe('ReadingStage & NoiseExitModal', () => {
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
    expect(screen.getByText(/화면 테두리 붉은색 표시 중/)).toBeTruthy();
  });

  it('requires teacher PIN in NoiseExitModal before choosing staff judgment action', () => {
    const base = createReadingSession({
      sessionId: 'UI-2',
      studentName: '한도윤',
      seatLabel: 'B-03',
      noiseBaseline: 25,
      pointsPerMinute: 10,
      nowIso: '2026-11-20T04:00:00.000Z',
    });
    const exitSession = {
      ...base,
      status: 'NOISE_EXIT' as const,
      points: 15,
      peakNoise: 88,
      peakNoiseTime: '2026-11-20T04:05:12.000Z',
    };

    const onResolve = vi.fn();
    render(<NoiseExitModal session={exitSession} teacherPin="1234" onResolve={onResolve} />);

    expect(screen.getByText('88 / 100')).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText(/교사 PIN/), { target: { value: '1234' } });
    fireEvent.click(screen.getByRole('button', { name: /직원 확인/ }));

    fireEvent.click(screen.getByRole('button', { name: /포인트 유지·퇴장 정산/ }));
    expect(onResolve).toHaveBeenCalledWith('FINISH_KEEP_POINTS');
  });
});
