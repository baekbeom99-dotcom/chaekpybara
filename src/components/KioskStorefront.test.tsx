import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSignedQrReceipt } from '../core/qrReceipt';
import { createReadingSession, finishSession, tickReadingMotion } from '../core/sessionMachine';
import { saveLocalCatalog } from '../services/storage';
import { DEFAULT_APP_SETTINGS, DEFAULT_KIOSK_PRODUCTS, type KioskProduct } from '../types/reading';
import { KioskStorefront } from './KioskStorefront';

afterEach(cleanup);

describe('KioskStorefront', () => {
  it('shows coming-soon items as 입고예정 and executes QR checkout for stocked items', async () => {
    let session = createReadingSession({
      sessionId: 'R-KIOSK-1',
      studentName: '최유진',
      seatLabel: '',
      noiseBaseline: 25,
      pointsPerMinute: 100,
      nowIso: '2026-12-09T11:00:00.000Z',
    });
    session = tickReadingMotion(session, true, 120_000, '2026-12-09T11:02:00.000Z', DEFAULT_APP_SETTINGS);
    session = finishSession(session, '2026-12-09T11:02:01.000Z'); // 200P

    const localSettings = { ...DEFAULT_APP_SETTINGS, firebaseConfig: null };
    const signed = await createSignedQrReceipt(session, localSettings.hmacSecret);
    const onCatalogUpdated = vi.fn();

    const testCatalog: KioskProduct[] = [
      ...DEFAULT_KIOSK_PRODUCTS,
      { id: 'prod-sticker', name: '테스트 스티커', price: 5, stock: 10, emoji: '🌟', enabled: true },
      { id: 'prod-pencil', name: '테스트 연필', price: 10, stock: 10, emoji: '✏️', enabled: true },
    ];
    await saveLocalCatalog(testCatalog);

    render(
      <KioskStorefront
        settings={localSettings}
        catalog={testCatalog}
        isRefreshing={false}
        onRefreshCatalog={async () => {}}
        onCatalogUpdated={onCatalogUpdated}
        onBackToStudent={() => {}}
      />
    );

    // Default items are listed with 입고예정 status and disabled
    const pokemonBtn = screen.getByRole('button', { name: /포켓몬 키링/ }) as HTMLButtonElement;
    expect(pokemonBtn.disabled).toBe(true);
    expect(screen.getAllByText('입고예정').length).toBe(DEFAULT_KIOSK_PRODUCTS.length);

    // Only exit button exists in top header
    expect(screen.getByRole('button', { name: /나가기/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /관리자 모드/ })).toBeNull();

    // Add 1x 테스트 스티커 (5P) + 1x 테스트 연필 (10P) = 15P
    fireEvent.click(screen.getByRole('button', { name: /테스트 스티커/ }));
    fireEvent.click(screen.getByRole('button', { name: /테스트 연필/ }));
    expect(screen.getByText('15 P', { selector: '.points-hero-value' })).toBeTruthy();

    // Open QR checkout modal and submit signed receipt JSON
    fireEvent.click(screen.getByRole('button', { name: /QR 스캔하고 결제하기/ }));
    const codeInput = screen.getByPlaceholderText(/JSON 코드/);
    fireEvent.change(codeInput, { target: { value: JSON.stringify(signed) } });
    fireEvent.click(screen.getByRole('button', { name: '코드 적용' }));

    await waitFor(() => expect(screen.getByText(/최유진 학생, 15 P 사용!/)).toBeTruthy());
    expect(screen.getByText('185 P', { selector: '.stat-tile__value' })).toBeTruthy();
    expect(onCatalogUpdated).toHaveBeenCalledTimes(1);
  });
});
