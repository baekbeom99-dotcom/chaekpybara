import { describe, expect, it } from 'vitest';
import { type KioskProduct, type SignedQrReceipt, type StudentRecord } from '../types/reading';
import {
  adjustStudentStats,
  applySessionDeltaToStudent,
  executeKioskPurchase,
  getStudentTodayEarnedPoints,
  isStudentCurrentlyActive,
  normalizeStudentKey,
  toLocalDateKey,
} from './studentLedger';

function makeReceipt(overrides: Partial<SignedQrReceipt> = {}): SignedQrReceipt {
  return {
    v: 1,
    sid: 'R-100',
    name: '김하늘',
    seat: '',
    sec: 120,
    pts: 20,
    peak: 35,
    pt: null,
    ts: '2026-12-09T10:00:00.000Z',
    sig: 'sig',
    ...overrides,
  };
}

describe('studentLedger', () => {
  it('applies idempotent session deltas without double counting points or reading seconds', () => {
    let student: StudentRecord | null = null;

    // First checkpoint: 60s, 10P
    student = applySessionDeltaToStudent(
      student,
      {
        studentName: '김하늘',
        sessionId: 'R-1',
        activeReadingSec: 60,
        points: 10,
        peakNoise: 28,
        nowIso: '2026-12-09T10:01:00.000Z',
      }
    );
    expect(student.activeReadingSec).toBe(60);
    expect(student.earnedPoints).toBe(10);

    // Final sync of same session: 180s, 30P -> adds only delta (+120s, +20P)
    student = applySessionDeltaToStudent(
      student,
      {
        studentName: '김하늘',
        sessionId: 'R-1',
        activeReadingSec: 180,
        points: 30,
        peakNoise: 41,
        nowIso: '2026-12-09T10:03:00.000Z',
      }
    );
    expect(student.activeReadingSec).toBe(180);
    expect(student.earnedPoints).toBe(30);
    expect(student.peakNoise).toBe(41);

    // Duplicate retry of same values -> 0 change
    const retry = applySessionDeltaToStudent(
      student,
      {
        studentName: '김하늘',
        sessionId: 'R-1',
        activeReadingSec: 180,
        points: 30,
        peakNoise: 30,
        nowIso: '2026-12-09T10:03:05.000Z',
      }
    );
    expect(retry.activeReadingSec).toBe(180);
    expect(retry.earnedPoints).toBe(30);
    expect(retry.peakNoise).toBe(41);
  });

  it('executes kiosk QR checkout atomically: claims unsynced receipt, deducts balance and stock', () => {
    const catalog: KioskProduct[] = [
      { id: 'prod-sticker', name: '반짝 독서 스티커', price: 5, stock: 40, emoji: '🌟', enabled: true },
      { id: 'prod-pencil', name: '파스텔 연필 세트', price: 10, stock: 25, emoji: '✏️', enabled: true },
      { id: 'prod-bookmark', name: '곰돌이 책갈피', price: 15, stock: 20, emoji: '🔖', enabled: true },
    ];
    const receipt = makeReceipt({ sid: 'R-200', name: '박서준', sec: 180, pts: 30 });

    const cart = [
      { productId: 'prod-sticker', name: '반짝 독서 스티커', price: 5, emoji: '🌟', qty: 2 },
      { productId: 'prod-pencil', name: '파스텔 연필 세트', price: 10, emoji: '✏️', qty: 1 },
    ]; // total = 20P

    const res = executeKioskPurchase(null, catalog, receipt, cart, '2026-12-09T10:10:00.000Z');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.student.earnedPoints).toBe(30);
      expect(res.student.spentPoints).toBe(20);
      expect(res.remainingBalance).toBe(10);
      expect(res.student.spendHistory[0].itemsSummary).toBe('반짝 독서 스티커 x2, 파스텔 연필 세트 x1');
      const sticker = res.catalog.find((p) => p.id === 'prod-sticker');
      const pencil = res.catalog.find((p) => p.id === 'prod-pencil');
      expect(sticker?.stock).toBe(38);
      expect(pencil?.stock).toBe(24);

      // Scanning same receipt again with a 15P item fails due to 10P remaining balance (no double credit!)
      const secondTry = executeKioskPurchase(
        res.student,
        res.catalog,
        receipt,
        [{ productId: 'prod-bookmark', name: '곰돌이 책갈피', price: 15, emoji: '🔖', qty: 1 }],
        '2026-12-09T10:11:00.000Z'
      );
      expect(secondTry.ok).toBe(false);
    }
  });

  it('allows admin to adjust reading time and accumulated points safely', () => {
    const base = applySessionDeltaToStudent(null, {
      studentName: '이지우',
      sessionId: 'R-3',
      activeReadingSec: 120,
      points: 20,
      peakNoise: 20,
      nowIso: '2026-12-09T10:00:00.000Z',
    });

    const edited = adjustStudentStats(
      base,
      { activeReadingSec: 300, earnedPoints: 55, spentPoints: 10 },
      '2026-12-09T10:15:00.000Z'
    );
    expect(edited.studentKey).toBe(normalizeStudentKey('이지우'));
    expect(edited.activeReadingSec).toBe(300);
    expect(edited.earnedPoints).toBe(55);
    expect(edited.spentPoints).toBe(10);
  });

  it('tracks live active status and daily earned points accurately', () => {
    const day1 = new Date(2026, 11, 20, 9, 0, 0).toISOString();
    const day2Start = new Date(2026, 11, 21, 8, 45, 0);
    const day2Iso = day2Start.toISOString();

    let student = applySessionDeltaToStudent(null, {
      studentName: '송설',
      sessionId: 'R-DAY1',
      activeReadingSec: 60,
      points: 100,
      peakNoise: 20,
      nowIso: day1,
      status: 'FINISHED',
    });
    expect(isStudentCurrentlyActive(student, day2Start.getTime())).toBe(false);
    expect(getStudentTodayEarnedPoints(student, day2Start)).toBe(0);

    student = applySessionDeltaToStudent(student, {
      studentName: '송설',
      sessionId: 'R-DAY2',
      activeReadingSec: 90,
      points: 150,
      peakNoise: 24,
      nowIso: day2Iso,
      status: 'READING',
    });

    expect(isStudentCurrentlyActive(student, day2Start.getTime() + 30_000)).toBe(true);
    expect(isStudentCurrentlyActive(student, day2Start.getTime() + 6 * 60_000)).toBe(false);
    expect(getStudentTodayEarnedPoints(student, day2Start)).toBe(150);
    expect(student.dailyEarnedPoints?.[toLocalDateKey(day2Start)]).toBe(150);

    student = applySessionDeltaToStudent(student, {
      studentName: '송설',
      sessionId: 'R-DAY2',
      activeReadingSec: 120,
      points: 200,
      peakNoise: 24,
      nowIso: new Date(2026, 11, 21, 8, 47, 0).toISOString(),
      status: 'FINISHED',
    });
    expect(isStudentCurrentlyActive(student, day2Start.getTime() + 130_000)).toBe(false);
    expect(getStudentTodayEarnedPoints(student, day2Start)).toBe(200);
  });
});
