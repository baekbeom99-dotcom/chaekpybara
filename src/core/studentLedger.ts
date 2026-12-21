import type {
  CartItem,
  KioskProduct,
  SessionStatus,
  SignedQrReceipt,
  SpendRecord,
  StudentRecord,
} from '../types/reading';

/**
 * Formats an ISO timestamp or Date into local calendar key "YYYY-MM-DD".
 */
export function toLocalDateKey(isoOrDate: string | Date): string {
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) {
    const fallback = new Date();
    return `${fallback.getFullYear()}-${String(fallback.getMonth() + 1).padStart(2, '0')}-${String(
      fallback.getDate()
    ).padStart(2, '0')}`;
  }
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function getStudentTodayEarnedPoints(
  student: StudentRecord,
  now: Date = new Date()
): number {
  const todayKey = toLocalDateKey(now);
  const recorded = student.dailyEarnedPoints?.[todayKey];
  if (typeof recorded === 'number' && Number.isFinite(recorded)) {
    return Math.max(0, recorded);
  }
  // Fallback for records created before dailyEarnedPoints was stored
  return Object.values(student.claimedSessions ?? {}).reduce((sum, claim) => {
    if (toLocalDateKey(claim.updatedAt) === todayKey) {
      return sum + Math.max(0, claim.pts);
    }
    return sum;
  }, 0);
}

export function isStudentCurrentlyActive(
  student: StudentRecord,
  nowMs: number = Date.now(),
  maxStaleMs: number = 4 * 60 * 1000
): boolean {
  if (student.activeStatus !== 'READING' && student.activeStatus !== 'PAUSED_AWAY') {
    return false;
  }
  if (!student.activeLastHeartbeatAt) {
    return false;
  }
  const hbMs = Date.parse(student.activeLastHeartbeatAt);
  if (Number.isNaN(hbMs)) {
    return false;
  }
  return nowMs - hbMs <= maxStaleMs;
}

/**
 * Produces a Firestore-safe deterministic document key for a student name.
 */
export function normalizeStudentKey(studentName: string): string {
  const trimmed = studentName.trim();
  const safe = trimmed.replace(/[/.#[\]$\\]/g, '_');
  return safe || 'unknown';
}

export function createEmptyStudentRecord(studentName: string, nowIso: string): StudentRecord {
  const trimmed = studentName.trim();
  return {
    studentKey: normalizeStudentKey(trimmed),
    studentName: trimmed,
    earnedPoints: 0,
    spentPoints: 0,
    activeReadingSec: 0,
    peakNoise: 0,
    claimedSessions: {},
    spendHistory: [],
    updatedAt: nowIso,
    dailyEarnedPoints: {},
    activeSessionId: null,
    activeStatus: null,
    activeLastHeartbeatAt: null,
  };
}

export interface SessionDeltaInput {
  studentName: string;
  sessionId: string;
  activeReadingSec: number;
  points: number;
  peakNoise: number;
  nowIso: string;
  status?: SessionStatus;
}

/**
 * Applies an idempotent session delta to a student's record.
 * Only positive deltas above the previously recorded session snapshot are added,
 * preventing double-counting across checkpoints and final QR redemption.
 */
export function applySessionDeltaToStudent(
  existing: StudentRecord | null,
  input: SessionDeltaInput
): StudentRecord {
  const base = existing ?? createEmptyStudentRecord(input.studentName, input.nowIso);
  const prevClaim = base.claimedSessions[input.sessionId];

  const prevSec = prevClaim?.sec ?? 0;
  const prevPts = prevClaim?.pts ?? 0;
  const nextSec = Math.max(prevSec, Math.max(0, Math.floor(input.activeReadingSec)));
  const nextPts = Math.max(prevPts, Math.max(0, Math.floor(input.points)));

  const deltaSec = nextSec - prevSec;
  const deltaPts = nextPts - prevPts;
  const nextPeak = Math.max(base.peakNoise, input.peakNoise, prevClaim?.peak ?? 0);

  const dayKey = toLocalDateKey(input.nowIso);
  const prevDailyMap = base.dailyEarnedPoints ?? {};
  const existingDayPts =
    typeof prevDailyMap[dayKey] === 'number'
      ? prevDailyMap[dayKey]
      : getStudentTodayEarnedPoints(base, new Date(input.nowIso));
  const nextDailyMap: Record<string, number> = {
    ...prevDailyMap,
    [dayKey]: Math.max(0, existingDayPts + deltaPts),
  };

  let nextActiveSessionId = base.activeSessionId ?? null;
  let nextActiveStatus = base.activeStatus ?? null;
  let nextActiveHeartbeat = base.activeLastHeartbeatAt ?? null;

  if (input.status === 'READING' || input.status === 'PAUSED_AWAY') {
    nextActiveSessionId = input.sessionId;
    nextActiveStatus = input.status;
    nextActiveHeartbeat = input.nowIso;
  } else if (input.status === 'FINISHED') {
    if (!nextActiveSessionId || nextActiveSessionId === input.sessionId) {
      nextActiveSessionId = null;
      nextActiveStatus = 'FINISHED';
      nextActiveHeartbeat = input.nowIso;
    }
  }

  return {
    ...base,
    earnedPoints: base.earnedPoints + deltaPts,
    activeReadingSec: base.activeReadingSec + deltaSec,
    peakNoise: nextPeak,
    dailyEarnedPoints: nextDailyMap,
    activeSessionId: nextActiveSessionId,
    activeStatus: nextActiveStatus,
    activeLastHeartbeatAt: nextActiveHeartbeat,
    claimedSessions: {
      ...base.claimedSessions,
      [input.sessionId]: {
        sec: nextSec,
        pts: nextPts,
        peak: Math.max(prevClaim?.peak ?? 0, input.peakNoise),
        updatedAt: input.nowIso,
      },
    },
    updatedAt: input.nowIso,
  };
}

export type KioskPurchaseResult =
  | {
      ok: true;
      student: StudentRecord;
      catalog: KioskProduct[];
      record: SpendRecord;
      remainingBalance: number;
    }
  | {
      ok: false;
      reason: string;
      studentAfterClaim?: StudentRecord;
    };

/**
 * Atomically claims any unsynced points from the scanned QR receipt, verifies
 * student balance and product stock, and records an itemized deduction.
 */
export function executeKioskPurchase(
  existingStudent: StudentRecord | null,
  catalog: readonly KioskProduct[],
  receipt: SignedQrReceipt,
  cart: readonly CartItem[],
  nowIso: string
): KioskPurchaseResult {
  if (cart.length === 0) {
    return { ok: false, reason: '장바구니가 비어 있습니다.' };
  }

  const studentWithReceipt = applySessionDeltaToStudent(existingStudent, {
    studentName: receipt.name,
    sessionId: receipt.sid,
    activeReadingSec: receipt.sec,
    points: receipt.pts,
    peakNoise: receipt.peak,
    nowIso,
  });

  const catalogMap = new Map(catalog.map((item) => [item.id, item]));
  let totalCost = 0;

  for (const cartItem of cart) {
    if (cartItem.qty <= 0) {
      return { ok: false, reason: '상품 수량이 올바르지 않습니다.', studentAfterClaim: studentWithReceipt };
    }
    const product = catalogMap.get(cartItem.productId);
    if (!product || !product.enabled) {
      return {
        ok: false,
        reason: `판매 중이지 않은 상품이 포함되어 있습니다: ${cartItem.name}`,
        studentAfterClaim: studentWithReceipt,
      };
    }
    if (product.comingSoon) {
      return {
        ok: false,
        reason: `'${product.name}'은(는) 입고예정 상품으로 아직 결제할 수 없습니다.`,
        studentAfterClaim: studentWithReceipt,
      };
    }
    if (product.stock < cartItem.qty) {
      return {
        ok: false,
        reason: `'${product.name}' 재고가 부족합니다 (남은 수량: ${product.stock}개).`,
        studentAfterClaim: studentWithReceipt,
      };
    }
    totalCost += product.price * cartItem.qty;
  }

  const balance = studentWithReceipt.earnedPoints - studentWithReceipt.spentPoints;
  if (totalCost > balance) {
    return {
      ok: false,
      reason: `포인트가 부족합니다 (현재 잔액: ${balance}P / 결제 필요: ${totalCost}P).`,
      studentAfterClaim: studentWithReceipt,
    };
  }

  const nextCatalog = catalog.map((product) => {
    const ordered = cart.find((c) => c.productId === product.id);
    if (!ordered) return product;
    return {
      ...product,
      stock: Math.max(0, product.stock - ordered.qty),
    };
  });

  const itemsSnapshot = cart.map((c) => {
    const prod = catalogMap.get(c.productId)!;
    return {
      productId: prod.id,
      name: prod.name,
      price: prod.price,
      qty: c.qty,
    };
  });

  const itemsSummary = itemsSnapshot.map((i) => `${i.name} x${i.qty}`).join(', ');
  const record: SpendRecord = {
    id: `ORD-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
    amount: totalCost,
    itemsSummary,
    items: itemsSnapshot,
    spentAt: nowIso,
  };

  const nextStudent: StudentRecord = {
    ...studentWithReceipt,
    spentPoints: studentWithReceipt.spentPoints + totalCost,
    spendHistory: [record, ...studentWithReceipt.spendHistory].slice(0, 40),
    updatedAt: nowIso,
  };

  return {
    ok: true,
    student: nextStudent,
    catalog: nextCatalog,
    record,
    remainingBalance: nextStudent.earnedPoints - nextStudent.spentPoints,
  };
}

export function adjustStudentStats(
  student: StudentRecord,
  patch: { activeReadingSec?: number; earnedPoints?: number; spentPoints?: number },
  nowIso: string
): StudentRecord {
  const nextEarned =
    patch.earnedPoints !== undefined
      ? Math.max(0, Math.round(patch.earnedPoints))
      : student.earnedPoints;
  const earnedDelta = nextEarned - student.earnedPoints;
  const dayKey = toLocalDateKey(nowIso);
  const prevDailyMap = student.dailyEarnedPoints ?? {};
  const existingToday = getStudentTodayEarnedPoints(student, new Date(nowIso));
  const nextDailyMap: Record<string, number> =
    earnedDelta !== 0
      ? { ...prevDailyMap, [dayKey]: Math.max(0, existingToday + earnedDelta) }
      : { ...prevDailyMap };

  return {
    ...student,
    activeReadingSec:
      patch.activeReadingSec !== undefined
        ? Math.max(0, Math.round(patch.activeReadingSec))
        : student.activeReadingSec,
    earnedPoints: nextEarned,
    spentPoints:
      patch.spentPoints !== undefined
        ? Math.max(0, Math.round(patch.spentPoints))
        : student.spentPoints,
    dailyEarnedPoints: nextDailyMap,
    updatedAt: nowIso,
  };
}
