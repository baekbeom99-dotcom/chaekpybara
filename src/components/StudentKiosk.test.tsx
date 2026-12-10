import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { createReadingSession } from '../core/sessionMachine';
import { DEFAULT_APP_SETTINGS } from '../types/reading';
import { StudentKiosk } from './StudentKiosk';

afterEach(cleanup);

describe('StudentKiosk', () => {
  it('restores NOISE_EXIT directly into the PIN-locked modal on reload without bypass', () => {
    const lockedSession = {
      ...createReadingSession({
        sessionId: 'R-LOCK-1',
        studentName: '김하늘',
        seatLabel: '',
        noiseBaseline: 25,
        pointsPerMinute: 10,
        nowIso: '2026-12-10T01:00:00.000Z',
      }),
      status: 'NOISE_EXIT' as const,
      peakNoise: 86,
      peakNoiseTime: '2026-12-10T01:02:00.000Z',
    };

    render(
      <StudentKiosk
        settings={DEFAULT_APP_SETTINGS}
        initialSession={lockedSession}
        initialQueue={[]}
        showInstallButton
        onInstallApp={() => {}}
        onOpenAdminMode={() => {}}
      />
    );

    expect(screen.getByText('소음 기준 초과 — 퇴장 대기')).toBeTruthy();
    expect(screen.getByText('86 / 100')).toBeTruthy();
    expect(screen.queryByText('이어서 읽기')).toBeNull();
  });
});
