import { describe, expect, it } from 'vitest';
import { createReadingSession, finishSession, tickReadingMotion } from './sessionMachine';
import { DEFAULT_APP_SETTINGS } from '../types/reading';
import { createSignedQrReceipt, verifySignedQrReceipt } from './qrReceipt';

describe('qrReceipt', () => {
  it('signs and verifies a reading receipt', async () => {
    let session = createReadingSession({
      sessionId: 'S-QR-1',
      studentName: '최유진',
      seatLabel: 'D-04',
      noiseBaseline: 26,
      pointsPerMinute: 100,
      nowIso: '2026-11-20T02:00:00.000Z',
    });
    session = tickReadingMotion(session, true, 120_000, '2026-11-20T02:02:00.000Z', DEFAULT_APP_SETTINGS);
    session = finishSession(session, '2026-11-20T02:02:01.000Z');

    const receipt = await createSignedQrReceipt(session, 'EVENT-SECRET-123');
    const serialized = JSON.stringify(receipt);
    const verified = await verifySignedQrReceipt(serialized, 'EVENT-SECRET-123');

    expect(verified.valid).toBe(true);
    if (verified.valid) {
      expect(verified.receipt.pts).toBe(200);
      expect(verified.receipt.name).toBe('최유진');
    }
  });

  it('rejects tampered points or wrong secret', async () => {
    let session = createReadingSession({
      sessionId: 'S-QR-2',
      studentName: '정민호',
      seatLabel: 'A-01',
      noiseBaseline: 25,
      pointsPerMinute: 100,
      nowIso: '2026-11-20T02:00:00.000Z',
    });
    session = tickReadingMotion(session, true, 60_000, '2026-11-20T02:01:00.000Z', DEFAULT_APP_SETTINGS);
    session = finishSession(session, '2026-11-20T02:01:01.000Z');

    const receipt = await createSignedQrReceipt(session, 'EVENT-SECRET-123');
    const tampered = JSON.stringify({ ...receipt, pts: 9999 });

    const resTampered = await verifySignedQrReceipt(tampered, 'EVENT-SECRET-123');
    expect(resTampered.valid).toBe(false);

    const resWrongKey = await verifySignedQrReceipt(JSON.stringify(receipt), 'WRONG-KEY');
    expect(resWrongKey.valid).toBe(false);
  });
});
