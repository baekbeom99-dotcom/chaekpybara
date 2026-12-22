import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createReadingSession } from '../core/sessionMachine';
import { recordRecentStudentName } from '../services/storage';
import { DEFAULT_APP_SETTINGS } from '../types/reading';
import { StudentKiosk } from './StudentKiosk';

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

describe('StudentKiosk', () => {
  it('offers to resume an active session on reload without locking into noise exit', () => {
    const activeSession = {
      ...createReadingSession({
        sessionId: 'R-LOCK-1',
        studentName: '김하늘',
        seatLabel: '',
        noiseBaseline: 25,
        pointsPerMinute: 100,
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

  it('requires admin PIN outside allowed reading hours and shows remembered tablet names as quick-start buttons', async () => {
    await recordRecentStudentName('이서연');
    await recordRecentStudentName('박서준');

    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date(2026, 11, 17, 10, 20, 0));

    render(
      <StudentKiosk
        settings={DEFAULT_APP_SETTINGS}
        initialSession={null}
        initialQueue={[]}
        showInstallButton={false}
        onOpenAdminMode={() => {}}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /책피바라 시작하기/ }));
    expect(screen.getByText('적립 허용 시간 외 접속 확인')).toBeTruthy();

    fireEvent.change(screen.getByPlaceholderText('관리자 PIN 입력'), { target: { value: '7414' } });
    fireEvent.click(screen.getByRole('button', { name: '확인' }));

    await waitFor(() => expect(screen.getByText('독서 시간 측정 시작하기')).toBeTruthy());
    expect(screen.getByRole('button', { name: /이서연/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /박서준/ })).toBeTruthy();
  });

  it('recovers historical student names saved locally on the tablet as quick-start buttons', async () => {
    const { saveLocalStudent } = await import('../services/storage');
    const { createEmptyStudentRecord } = await import('../core/studentLedger');
    await saveLocalStudent(createEmptyStudentRecord('최유진', '2026-12-20T09:00:00.000Z'));

    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date(2026, 11, 22, 8, 50, 0));

    render(
      <StudentKiosk
        settings={DEFAULT_APP_SETTINGS}
        initialSession={null}
        initialQueue={[]}
        showInstallButton={false}
        onOpenAdminMode={() => {}}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /책피바라 시작하기/ }));
    await waitFor(() => expect(screen.getByRole('button', { name: /최유진/ })).toBeTruthy());
  });
});
