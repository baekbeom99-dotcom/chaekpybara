import { useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import type { ReadingSession, StaffResolutionAction } from '../types/reading';
import { ReadingMascot } from './CuteMascots';

interface NoiseExitModalProps {
  session: ReadingSession;
  teacherPin: string;
  onResolve: (action: StaffResolutionAction) => void;
}

export function NoiseExitModal({ session, teacherPin, onResolve }: NoiseExitModalProps) {
  const [pinInput, setPinInput] = useState('');
  const [pinUnlocked, setPinUnlocked] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);

  const formattedPeakTime = session.peakNoiseTime
    ? new Date(session.peakNoiseTime).toLocaleTimeString('ko-KR', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : '-';

  const handleVerifyPin = (e: React.FormEvent) => {
    e.preventDefault();
    if (pinInput.trim() === teacherPin) {
      setPinUnlocked(true);
      setPinError(null);
    } else {
      setPinError('교사 비밀번호(PIN)가 일치하지 않습니다.');
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="noise-exit-title">
      <div className="modal-card modal-card--danger">
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <ReadingMascot mood="shh" size={68} />
          <div>
            <h2 id="noise-exit-title" style={{ margin: 0, fontSize: '1.5rem', color: '#dc2626' }}>
              소음 기준 초과 — 퇴장 대기
            </h2>
            <p style={{ margin: '4px 0 0', color: 'var(--ink-muted)', fontSize: '0.92rem', fontWeight: 600 }}>
              기준치를 넘는 큰 소리가 감지되어 잠시 멈췄어요. 현장 직원을 불러 주세요.
            </p>
          </div>
        </div>

        <div className="peak-stats-grid">
          <div className="stat-tile">
            <span className="stat-tile__label">기록된 최고 소음 수치</span>
            <span className="stat-tile__value" style={{ color: '#ef4444' }}>
              {session.peakNoise} / 100
            </span>
          </div>
          <div className="stat-tile">
            <span className="stat-tile__label">최고 소음 발생 시각</span>
            <span className="stat-tile__value">{formattedPeakTime}</span>
          </div>
          <div className="stat-tile">
            <span className="stat-tile__label">이름</span>
            <span className="stat-tile__value" style={{ fontSize: '1.08rem' }}>
              {session.studentName}
            </span>
          </div>
          <div className="stat-tile">
            <span className="stat-tile__label">현재까지 적립 포인트</span>
            <span className="stat-tile__value" style={{ color: '#14966a' }}>
              {session.points} P
            </span>
          </div>
        </div>

        {!pinUnlocked ? (
          <form onSubmit={handleVerifyPin} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <label className="field-label" htmlFor="staff-pin-input">
              현장 직원(교사) 확인용 PIN 입력
            </label>
            <div style={{ display: 'flex', gap: 10 }}>
              <input
                id="staff-pin-input"
                type="password"
                inputMode="numeric"
                className="text-input"
                placeholder="교사 PIN 입력 (기본 1234)"
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
              />
              <button type="submit" className="pill-btn pill-btn--primary">
                <ShieldAlert size={18} /> 직원 확인
              </button>
            </div>
            {pinError && (
              <span style={{ color: '#dc2626', fontSize: '0.86rem', fontWeight: 700 }}>{pinError}</span>
            )}
          </form>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <span className="field-label">현장 직원 판단 선택</span>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
              <button
                type="button"
                className="pill-btn pill-btn--primary"
                style={{ justifyContent: 'center', padding: '12px 10px' }}
                onClick={() => onResolve('RESUME')}
              >
                독서 계속하기
              </button>
              <button
                type="button"
                className="pill-btn"
                style={{ justifyContent: 'center', padding: '12px 10px' }}
                onClick={() => onResolve('FINISH_KEEP_POINTS')}
              >
                포인트 유지·퇴장 정산
              </button>
              <button
                type="button"
                className="pill-btn pill-btn--danger"
                style={{ justifyContent: 'center', padding: '12px 10px' }}
                onClick={() => onResolve('FORFEIT_RESET')}
              >
                포인트 몰수·종료
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
