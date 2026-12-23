import type { ReadingSession, SignedQrReceipt } from '../types/reading';

const encoder = new TextEncoder();

function buildCanonicalString(receipt: Omit<SignedQrReceipt, 'sig'>): string {
  return [
    receipt.v,
    receipt.sid,
    receipt.name,
    receipt.seat,
    receipt.sec,
    receipt.pts,
    receipt.peak,
    receipt.pt ?? '',
    receipt.ts,
  ].join('|');
}

async function computeHmacHex(message: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret || 'DEFAULT-KEY'),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
  const bytes = new Uint8Array(signature);
  return Array.from(bytes.slice(0, 12))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function createSignedQrReceipt(
  session: ReadingSession,
  secret: string
): Promise<SignedQrReceipt> {
  const unsigned: Omit<SignedQrReceipt, 'sig'> = {
    v: 1,
    sid: session.sessionId,
    name: session.studentName,
    seat: session.seatLabel,
    sec: Math.floor(session.activeReadingMs / 1000),
    pts: session.points,
    peak: session.peakNoise,
    pt: session.peakNoiseTime,
    ts: session.endedAt ?? session.lastUpdatedAt,
  };

  const sig = await computeHmacHex(buildCanonicalString(unsigned), secret);
  return { ...unsigned, sig };
}

/**
 * Creates a tamper-proof zero-delta wallet QR payload for kiosk checkout
 * right from the logged-in student profile (without re-crediting session points).
 */
export async function createWalletQrReceipt(
  studentName: string,
  secret: string,
  nowIso: string = new Date().toISOString()
): Promise<SignedQrReceipt> {
  return createSignedQrReceipt(
    {
      sessionId: 'WALLET_AUTH',
      studentName: studentName.trim(),
      seatLabel: '',
      status: 'FINISHED',
      startedAt: nowIso,
      endedAt: nowIso,
      activeReadingMs: 0,
      awayPausedMs: 0,
      points: 0,
      pointsPerMinute: 100,
      noiseBaseline: 0,
      noiseWarningCount: 0,
      peakNoise: 0,
      peakNoiseTime: null,
      exitReason: null,
      awayStreakMs: 0,
      presentStreakMs: 0,
      lastUpdatedAt: nowIso,
      seq: 1,
    },
    secret
  );
}

export async function verifySignedQrReceipt(
  raw: string,
  secret: string
): Promise<{ valid: true; receipt: SignedQrReceipt } | { valid: false; reason: string }> {
  try {
    const parsed = JSON.parse(raw) as Partial<SignedQrReceipt>;
    if (
      parsed.v !== 1 ||
      typeof parsed.sid !== 'string' ||
      typeof parsed.name !== 'string' ||
      typeof parsed.seat !== 'string' ||
      typeof parsed.sec !== 'number' ||
      typeof parsed.pts !== 'number' ||
      typeof parsed.peak !== 'number' ||
      typeof parsed.ts !== 'string' ||
      typeof parsed.sig !== 'string'
    ) {
      return { valid: false, reason: '올바른 독서 포인트 영수증 형식이 아닙니다.' };
    }

    const unsigned: Omit<SignedQrReceipt, 'sig'> = {
      v: 1,
      sid: parsed.sid,
      name: parsed.name,
      seat: parsed.seat,
      sec: parsed.sec,
      pts: parsed.pts,
      peak: parsed.peak,
      pt: parsed.pt ?? null,
      ts: parsed.ts,
    };

    const expectedSig = await computeHmacHex(buildCanonicalString(unsigned), secret);
    if (expectedSig !== parsed.sig) {
      return { valid: false, reason: '서명이 일치하지 않습니다 (위변조 또는 교사 인증키 불일치).' };
    }

    return { valid: true, receipt: { ...unsigned, sig: parsed.sig } };
  } catch {
    return { valid: false, reason: 'QR 데이터를 해석할 수 없습니다.' };
  }
}
