import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { createReadingSession } from '../core/sessionMachine';
import { DEFAULT_APP_SETTINGS } from '../types/reading';
import { StudentKiosk } from './StudentKiosk';

afterEach(cleanup);

describe('StudentKiosk', () => {
  it('offers to resume an active session on reload without locking into noise exit', () => {
    const activeSession = {
      ...createReadingSession({
        sessionId: 'R-LOCK-1',
        studentName: '김하늘',
        seatLabel: '',
        noiseBaseline: 25,
        pointsPerMinute: 10,
        nowIso: '2026-12-10T01:00:00.000Z',
      }),
      peakNoise: 86,
      peakNoiseTime: '2026-12-10T01:02:00.000Z',
    };

    render(
      <StudentKiosk
        settings={DEFAULT_APP_SETTINGS}
        initialSession={activeSession}
        initialQueue={[]}
        showInstallButton
        onInstallApp={() => {}}
        onOpenAdminMode={() => {}}
      />
    );

    expect(screen.queryByText(/퇴장 대기/)).toBeNull();
    expect(screen.queryByText(/효과음 없음/)).toBeNull();
    expect(screen.queryByText(/관리자 모드/)).toBeNull();
    expect(screen.getByText('이어서 읽기')).toBeTruthy();
  });
});
