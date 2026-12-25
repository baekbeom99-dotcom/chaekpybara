import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { CloudOff, CloudUpload, RefreshCw, RotateCcw, Sparkles } from 'lucide-react';
import { createSignedQrReceipt } from '../core/qrReceipt';
import { formatDuration } from '../core/sessionMachine';
import { applySessionDeltaToStudent, getStudentTodayEarnedPoints } from '../core/studentLedger';
import type { ReadingSession, StudentRecord } from '../types/reading';
import { ReadingMascot } from './CuteMascots';

interface ReceiptScreenProps {
  session: ReadingSession;
  studentSummary?: StudentRecord | null;
  autoFinishNotice?: string | null;
  hmacSecret: string;
  hasFirebase: boolean;
  pendingCount: number;
  lastSyncError: string | null;
  onRetrySync: () => void;
  onStartNewStudent: () => void;
}

export function ReceiptScreen({
  session,
  studentSummary = null,
  autoFinishNotice = null,
  hmacSecret,
  hasFirebase,
  pendingCount,
  lastSyncError,
  onRetrySync,
  onStartNewStudent,
}: ReceiptScreenProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [receiptJson, setReceiptJson] = useState<string>('');

  const postSessionStudent = applySessionDeltaToStudent(studentSummary, {
    studentName: session.studentName,
    sessionId: session.sessionId,
    activeReadingSec: Math.floor(session.activeReadingMs / 1000),
    points: session.points,
    peakNoise: session.peakNoise,
    nowIso: session.endedAt ?? session.lastUpdatedAt,
    status: 'FINISHED',
  });
  const totalAccumulatedPoints = postSessionStudent.earnedPoints;
  const remainingBalance = postSessionStudent.earnedPoints - postSessionStudent.spentPoints;
  const todayEarnedPoints = getStudentTodayEarnedPoints(postSessionStudent);

  useEffect(() => {
    let active = true;
    void (async () => {
      const signed = await createSignedQrReceipt(session, hmacSecret);
      const serialized = JSON.stringify(signed);
      const dataUrl = await QRCode.toDataURL(serialized, {
        width: 260,
        margin: 2,
        color: { dark: '#2a2c41', light: '#ffffff' },
      });
      if (active) {
        setReceiptJson(serialized);
        setQrDataUrl(dataUrl);
      }
    })();
    return () => {
      active = false;
    };
  }, [session, hmacSecret]);

  return (
    <div className="center-stage">
      <section className="panel-card">
        <div className="cute-hero-row">
          <ReadingMascot mood="celebrate" size={78} />
          <div>
            <span className="cute-badge-chip" style={{ marginBottom: 6 }}>
              <Sparkles size={13} /> 독서 미션 완료!
            </span>
            <h2 style={{ margin: 0, fontSize: '1.65rem' }}>포인트 영수증이 도착했어요</h2>
            <p style={{ margin: '6px 0 0', color: 'var(--ink-muted)', fontWeight: 500 }}>
              오른쪽 QR 코드를 키오스크 카메라에 비추면 장바구니 상품으로 교환할 수 있어요.
            </p>
          </div>
        </div>

        {autoFinishNotice && (
          <div className="notice-banner notice-banner--warn">{autoFinishNotice}</div>
        )}

        <div className="peak-stats-grid">
          <div className="stat-tile">
            <span className="stat-tile__label">참여 학생</span>
            <span className="stat-tile__value" style={{ fontSize: '1.18rem' }}>
              {session.studentName}
            </span>
          </div>
          <div className="stat-tile">
            <span className="stat-tile__label">실제 인정 독서 시간</span>
            <span className="stat-tile__value">{formatDuration(session.activeReadingMs)}</span>
          </div>
          <div className="stat-tile">
            <span className="stat-tile__label">이번 획득 포인트</span>
            <span className="stat-tile__value" style={{ color: '#14966a', fontSize: '1.65rem' }}>
              +{session.points} P
            </span>
          </div>
          <div className="stat-tile">
            <span className="stat-tile__label">총 누적 포인트 (잔액 {remainingBalance}P)</span>
            <span className="stat-tile__value" style={{ color: '#2a2c41', fontSize: '1.65rem' }}>
              {totalAccumulatedPoints} P
            </span>
            <span style={{ fontSize: '0.76rem', color: '#14966a', fontWeight: 700 }}>
              오늘 적립 +{todayEarnedPoints} P · 최고 소음 {session.peakNoise}
            </span>
          </div>
        </div>

        <div
          className={`notice-banner ${
            !hasFirebase
              ? 'notice-banner--quiet'
              : pendingCount === 0
                ? 'notice-banner--quiet'
                : 'notice-banner--warn'
          }`}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            {!hasFirebase ? (
              <>
                <CloudOff size={18} /> 로컬 저장 완료 (키오스크 QR 스캔으로 바로 정산 가능)
              </>
            ) : pendingCount === 0 ? (
              <>
                <CloudUpload size={18} color="#14966a" /> Firebase 클라우드 저장 완료 (최소 트래픽 전송)
              </>
            ) : (
              <>
                <CloudOff size={18} /> 오프라인 대기 {pendingCount}건 {lastSyncError ? `(${lastSyncError})` : ''}
              </>
            )}
          </span>
          {hasFirebase && pendingCount > 0 && (
            <button type="button" className="pill-btn" onClick={onRetrySync}>
              <RefreshCw size={15} /> 지금 재전송
            </button>
          )}
        </div>

        <button type="button" className="primary-cta" onClick={onStartNewStudent}>
          <RotateCcw size={20} /> 다음 친구 시작하기
        </button>
      </section>

      <section
        className="panel-card"
        style={{ alignItems: 'center', justifyContent: 'center', textAlign: 'center' }}
      >
        <h3 style={{ margin: 0, fontSize: '1.25rem' }}>키오스크 결제용 QR 영수증</h3>
        {qrDataUrl ? (
          <div
            style={{
              padding: 14,
              borderRadius: 24,
              background: '#ffffff',
              boxShadow: 'var(--neu-raised-sm)',
            }}
          >
            <img
              src={qrDataUrl}
              alt="독서 포인트 QR 영수증"
              style={{
                width: 224,
                height: 224,
                display: 'block',
                borderRadius: 12,
              }}
            />
          </div>
        ) : (
          <div style={{ width: 240, height: 240, display: 'grid', placeItems: 'center' }}>
            QR 생성 중...
          </div>
        )}
        <div style={{ fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
          세션 ID: <code>{session.sessionId}</code>
        </div>
        {receiptJson && (
          <details style={{ width: '100%', textAlign: 'left' }}>
            <summary style={{ fontSize: '0.82rem', color: 'var(--ink-muted)', cursor: 'pointer' }}>
              원본 영수증 코드 보기(카메라 스캔 불가 시)
            </summary>
            <textarea
              readOnly
              value={receiptJson}
              rows={3}
              className="text-input"
              style={{ marginTop: 8, fontSize: '0.75rem' }}
            />
          </details>
        )}
      </section>
    </div>
  );
}
