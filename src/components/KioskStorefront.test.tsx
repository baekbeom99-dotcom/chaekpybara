import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSignedQrReceipt } from '../core/qrReceipt';
import { createReadingSession, finishSession, tickReadingMotion } from '../core/sessionMachine';
import { DEFAULT_APP_SETTINGS, DEFAULT_KIOSK_PRODUCTS } from '../types/reading';
import { KioskStorefront } from './KioskStorefront';

afterEach(cleanup);

describe('KioskStorefront', () => {
  it('adds products to cart, scans student QR receipt, and deducts points and stock', async () => {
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

    render(
      <KioskStorefront
        settings={localSettings}
        catalog={structuredClone(DEFAULT_KIOSK_PRODUCTS)}
        isRefreshing={false}
        onRefreshCatalog={async () => {}}
        onCatalogUpdated={onCatalogUpdated}
        onBackToStudent={() => {}}
        onOpenAdminWithPin={() => {}}
      />
    );

    // Add 1x 반짝 독서 스티커 (5P) + 1x 파스텔 연필 세트 (10P) = 15P
    fireEvent.click(screen.getByRole('button', { name: /반짝 독서 스티커/ }));
    fireEvent.click(screen.getByRole('button', { name: /파스텔 연필 세트/ }));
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
