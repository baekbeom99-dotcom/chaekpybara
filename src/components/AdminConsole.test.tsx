import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_APP_SETTINGS, DEFAULT_KIOSK_PRODUCTS, type StudentRecord } from '../types/reading';
import { AdminConsole } from './AdminConsole';

afterEach(cleanup);

describe('AdminConsole', () => {
  it('displays student reading time and points, embeds kiosk checkout tab, and saves admin adjustments', async () => {
    const student: StudentRecord = {
      studentKey: '김하늘',
      studentName: '김하늘',
      earnedPoints: 30,
      spentPoints: 10,
      activeReadingSec: 180,
      peakNoise: 28,
      claimedSessions: {},
      spendHistory: [
        {
          id: 'ORD-1',
          amount: 10,
          itemsSummary: '파스텔 연필 세트 x1',
          items: [{ productId: 'prod-pencil', name: '파스텔 연필 세트', price: 10, qty: 1 }],
          spentAt: '2026-12-09T11:10:00.000Z',
        },
      ],
      updatedAt: '2026-12-09T11:10:00.000Z',
    };

    const onSaveStudent = vi.fn(async () => ({ ok: true }));
    const onExitToHome = vi.fn();

    render(
      <AdminConsole
        settings={DEFAULT_APP_SETTINGS}
        students={[student]}
        catalog={structuredClone(DEFAULT_KIOSK_PRODUCTS)}
        dataSource="local"
        isRefreshing={false}
        onRefreshStudents={async () => {}}
        onRefreshCatalog={async () => {}}
        onCatalogUpdated={() => {}}
        onSaveStudent={onSaveStudent}
        onDeleteStudent={async () => ({ ok: true })}
        onSaveCatalog={async () => ({ ok: true })}
        onSaveSettings={async () => {}}
        onBackToStudent={() => {}}
        onExitToHome={onExitToHome}
      />
    );

    expect(screen.getByText('김하늘')).toBeTruthy();
    expect(screen.getAllByText('03:00').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('20 P').length).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getByRole('button', { name: /김하늘/ }));
    expect(screen.getByText(/파스텔 연필 세트 x1/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '+5분' }));
    fireEvent.click(screen.getByRole('button', { name: '+10P' }));
    fireEvent.click(screen.getByRole('button', { name: /독서시간·포인트 저장/ }));

    await waitFor(() => expect(onSaveStudent).toHaveBeenCalledTimes(1));
    const saved = (onSaveStudent.mock.calls[0] as unknown as [StudentRecord])[0];
    expect(saved.activeReadingSec).toBe(480);
    expect(saved.earnedPoints).toBe(40);

    fireEvent.click(screen.getByRole('button', { name: '닫기' }));
    fireEvent.click(screen.getByRole('button', { name: /Drive 스냅샷/ }));
    expect(screen.getByRole('button', { name: /Code\.gs 복사/ })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /키오스크 결제/ }));
    expect(screen.getByText('반짝 상점 메뉴판')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Drive 스냅샷/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /나가기/ }));
    expect(onExitToHome).toHaveBeenCalledTimes(1);
  });

  it('shows currently active students and points earned today', () => {
    const nowIso = new Date().toISOString();
    const d = new Date();
    const todayKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate()
    ).padStart(2, '0')}`;

    const activeStudent: StudentRecord = {
      studentKey: '정하온',
      studentName: '정하온',
      earnedPoints: 450,
      spentPoints: 100,
      activeReadingSec: 270,
      peakNoise: 32,
      claimedSessions: {},
      spendHistory: [],
      updatedAt: nowIso,
      dailyEarnedPoints: { [todayKey]: 250 },
      activeSessionId: 'R-LIVE-1',
      activeStatus: 'READING',
      activeLastHeartbeatAt: nowIso,
    };

    render(
      <AdminConsole
        settings={DEFAULT_APP_SETTINGS}
        students={[activeStudent]}
        catalog={structuredClone(DEFAULT_KIOSK_PRODUCTS)}
        dataSource="firebase"
        isRefreshing={false}
        onRefreshStudents={async () => {}}
        onRefreshCatalog={async () => {}}
        onCatalogUpdated={() => {}}
        onSaveStudent={async () => ({ ok: true })}
        onDeleteStudent={async () => ({ ok: true })}
        onSaveCatalog={async () => ({ ok: true })}
        onSaveSettings={async () => {}}
        onBackToStudent={() => {}}
      />
    );

    expect(screen.getByText(/지금 활동 중인 학생 \(1명\)/)).toBeTruthy();
    expect(screen.getByText('오늘 적립 +250P')).toBeTruthy();
    expect(screen.getByText('250 P')).toBeTruthy();
  });
});
