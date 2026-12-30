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

  it('allows checking points and purchase QR outside allowed hours, while requiring admin PIN to start reading', async () => {
    await recordRecentStudentName('이서연');
    await recordRecentStudentName('박서준');

    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date(2026, 11, 17, 10, 20, 0));

    render(
      <StudentKiosk
        settings={{ ...DEFAULT_APP_SETTINGS, firebaseConfig: null }}
        initialSession={null}
        initialQueue={[]}
        showInstallButton={false}
        onOpenAdminMode={() => {}}
      />
    );

    // Outside allowed hours: can still enter Setup, view remembered quick names, login, and view QR
    fireEvent.click(screen.getByRole('button', { name: /책피바라 시작하기/ }));
    await waitFor(() => expect(screen.getByText('독서 시간 측정 시작하기')).toBeTruthy());
    expect(screen.getByRole('button', { name: /이서연/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /박서준/ })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /이서연/ }));
    await waitFor(() => expect(screen.getByText('이서연 학생')).toBeTruthy());
    expect(screen.getByText('키오스크 구매 QR')).toBeTruthy();

    // Starting reading outside allowed hours requires admin PIN
    fireEvent.click(screen.getByRole('button', { name: /독서 시작하기/ }));
    expect(screen.getByText('적립 허용 시간 외 접속 확인')).toBeTruthy();

    fireEvent.change(screen.getByPlaceholderText('관리자 PIN 입력'), { target: { value: '7414' } });
    fireEvent.click(screen.getByRole('button', { name: '확인' }));
    await waitFor(() => expect(screen.queryByText('적립 허용 시간 외 접속 확인')).toBeNull());
  });

  it('logs in by name (or quick button) to display accumulated points and Start Reading CTA, and shows total points on finish', async () => {
    const { saveLocalStudent } = await import('../services/storage');
    const { applySessionDeltaToStudent } = await import('../core/studentLedger');
    const existing = applySessionDeltaToStudent(null, {
      studentName: '이서연',
      sessionId: 'R-OLD',
      activeReadingSec: 180,
      points: 300,
      peakNoise: 25,
      nowIso: new Date().toISOString(),
      status: 'FINISHED',
    });
    await saveLocalStudent(existing);

    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date(2026, 11, 23, 8, 50, 0));

    const localSettings = { ...DEFAULT_APP_SETTINGS, firebaseConfig: null };
    render(
      <StudentKiosk
        settings={localSettings}
        initialSession={null}
        initialQueue={[]}
        showInstallButton={false}
        onOpenAdminMode={() => {}}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /책피바라 시작하기/ }));
    const quickBtn = await waitFor(() => screen.getByRole('button', { name: /이서연/ }));
    fireEvent.click(quickBtn);

    await waitFor(() => expect(screen.getByText('이서연 학생')).toBeTruthy());
    expect(screen.getByText(/총 누적 포인트/)).toBeTruthy();
    expect(
      screen.getAllByText('300 P', { selector: '.stat-tile__value' }).length
    ).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('키오스크 구매 QR')).toBeTruthy();
    await waitFor(() => expect(screen.getByAltText('이서연 학생 구매용 QR 코드')).toBeTruthy());
    expect(screen.getByRole('button', { name: /독서 시작하기/ })).toBeTruthy();
  });

  it('shows total accumulated points on ReceiptScreen after finishing reading', () => {
    const finished = {
      ...createReadingSession({
        sessionId: 'R-FIN-1',
        studentName: '박서준',
        seatLabel: '',
        noiseBaseline: 25,
        pointsPerMinute: 100,
        nowIso: '2026-12-23T00:00:00.000Z',
      }),
      status: 'FINISHED' as const,
      activeReadingMs: 60_000,
      points: 100,
      endedAt: '2026-12-23T00:01:00.000Z',
    };

    render(
      <StudentKiosk
        settings={{ ...DEFAULT_APP_SETTINGS, firebaseConfig: null }}
        initialSession={finished}
        initialQueue={[]}
        showInstallButton={false}
        onOpenAdminMode={() => {}}
      />
    );

    expect(screen.getByText('+100 P')).toBeTruthy();
    expect(screen.getByText('100 P')).toBeTruthy();
    expect(screen.getByText(/총 누적 포인트/)).toBeTruthy();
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

  it('allows 이지훈 to start reading during 16:40~08:00 without admin PIN while blocking other students', async () => {
    await recordRecentStudentName('이지훈');
    await recordRecentStudentName('이서연');

    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date(2026, 11, 17, 20, 0, 0));

    render(
      <StudentKiosk
        settings={{ ...DEFAULT_APP_SETTINGS, firebaseConfig: null }}
        initialSession={null}
        initialQueue={[]}
        showInstallButton={false}
        onOpenAdminMode={() => {}}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /책피바라 시작하기/ }));
    await waitFor(() => expect(screen.getByRole('button', { name: /이지훈/ })).toBeTruthy());

    // Other student is still gated at 20:00
    fireEvent.click(screen.getByRole('button', { name: /이서연/ }));
    await waitFor(() => expect(screen.getByText('이서연 학생')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: /독서 시작하기/ }));
    expect(screen.getByText('적립 허용 시간 외 접속 확인')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '취소' }));

    // Log in as 이지훈: sees 16:40~다음날 08:00 in notice and can start without PIN
    fireEvent.click(screen.getByRole('button', { name: '다른 이름으로 로그인' }));
    fireEvent.click(screen.getByRole('button', { name: /이지훈/ }));
    await waitFor(() => expect(screen.getByText('이지훈 학생')).toBeTruthy());
    expect(screen.getByText(/16:40~다음날 08:00/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /독서 시작하기/ }));
    expect(screen.queryByText('적립 허용 시간 외 접속 확인')).toBeNull();
  });
});
