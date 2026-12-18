import { AlertTriangle, BookOpenCheck, CheckCircle2, EyeOff, Sparkles, Volume2 } from 'lucide-react';
import { formatDuration } from '../core/sessionMachine';
import type { HeadPoseResult, NoiseSampleResult, ReadingSession } from '../types/reading';
import { ReadingMascot } from './CuteMascots';

interface ReadingStageProps {
  session: ReadingSession;
  pose: HeadPoseResult;
  noise: NoiseSampleResult;
  maxYawDeg?: number;
  lowPowerMode?: boolean;
  schedulePausedReason?: string | null;
  attachVideoElement: (el: HTMLVideoElement | null) => void;
  onFinish: () => void;
}

export function ReadingStage({
  session,
  pose,
  noise,
  maxYawDeg = 20,
  lowPowerMode = false,
  schedulePausedReason = null,
  attachVideoElement,
  onFinish,
}: ReadingStageProps) {
  const isAway = session.status === 'PAUSED_AWAY';
  const isWarnNoise = noise.severity !== 'QUIET';
  const isHighNoise = noise.severity === 'EXIT_TRIGGERED';

  const peakTimeLabel = session.peakNoiseTime
    ? new Date(session.peakNoiseTime).toLocaleTimeString('ko-KR', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      })
    : '';

  const barColor =
    noise.level >= noise.exitThreshold
      ? '#ef4444'
      : noise.level >= noise.warningThreshold
        ? '#f59e0b'
        : '#14966a';

  const poseLabel = !pose.hasFace
    ? '얼굴이 보이지 않아요 · 독서 중단'
    : pose.isReadingPosture
      ? `집중 독서 자세 (좌우 ${Math.round(pose.yawDeg)}°)`
      : Math.abs(pose.yawDeg) > maxYawDeg
        ? `고개를 좌우로 크게 돌렸어요 (${Math.round(pose.yawDeg)}°) · 독서 중단`
        : `고개·시선이 벗어났어요 (${Math.round(pose.pitchDeg)}°) · 독서 중단`;

  return (
    <div className="reading-grid">
      {/* Full-Height Camera Preview Stage (reaches top edge) */}
      <section className="camera-stage-card">
        <div className={`camera-hero-box ${isAway ? 'camera-hero-box--away' : ''}`}>
          <video
            ref={attachVideoElement}
            autoPlay
            playsInline
            muted
            className="camera-video"
          />
          <div className="camera-top-overlay">
            <div className="student-chip camera-student-chip">
              <ReadingMascot mood={isAway ? 'away' : 'happy'} size={30} />
              <span>{session.studentName}</span>
            </div>
            <div className={`status-pill ${isAway ? 'status-pill--away' : 'status-pill--reading'}`}>
              {isAway ? <EyeOff size={15} /> : <BookOpenCheck size={15} />}
              <span>{isAway ? '독서 중단 · 시간 정지' : '집중 독서 중'}</span>
            </div>
          </div>
          <div className="camera-overlay-chip">
            {poseLabel}
            {lowPowerMode ? ' · 절전 인식' : ''}
          </div>
        </div>

        {schedulePausedReason ? (
          <div className="notice-banner notice-banner--warn reading-stage-banner" role="status">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <AlertTriangle size={15} /> {schedulePausedReason}
            </span>
            <span>포인트 정산 가능</span>
          </div>
        ) : isAway ? (
          <div className="notice-banner notice-banner--away reading-stage-banner" role="status">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <EyeOff size={15} /> 고개를 좌우로 돌리거나 자리를 비워 독서가 중단되었어요.
            </span>
            <span>붉은 테두리</span>
          </div>
        ) : isWarnNoise ? (
          <div className="notice-banner notice-banner--warn reading-stage-banner" role="status">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <AlertTriangle size={15} />{' '}
              {isHighNoise
                ? `큰 소리 감지! 최고 소음(${session.peakNoise})이 기록되었어요.`
                : `평균(${noise.baselineAverage})보다 커요. 조용히 읽어 볼까요?`}
            </span>
            <span>경고 {session.noiseWarningCount}회</span>
          </div>
        ) : (
          <div className="notice-banner notice-banner--quiet reading-stage-banner" role="status">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <CheckCircle2 size={15} color="#14966a" /> 조용하고 바른 자세로 독서 중이에요.
            </span>
            <span>경고 {session.noiseWarningCount}회</span>
          </div>
        )}
      </section>

      {/* Compact Points, Time & Noise Dock */}
      <aside className="sensor-card">
        <div className="sensor-compact-grid">
          <div className="points-hero-well">
            <div className="points-hero-top">
              <span className="field-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Sparkles size={13} color="#f59f00" /> 적립 포인트
              </span>
              <span className="cute-badge-chip" style={{ padding: '2px 8px', fontSize: '0.72rem' }}>
                분당 {session.pointsPerMinute}P
              </span>
            </div>
            <div className="points-hero-top">
              <span className="points-hero-value">{session.points} P</span>
              <span className={`timer-digits ${isAway ? 'timer-digits--paused' : ''}`}>
                {formatDuration(session.activeReadingMs)}
              </span>
            </div>
            <div className="timer-row">
              <span className="sub-stat">독서 시간 / 제외 {formatDuration(session.awayPausedMs)}</span>
            </div>
          </div>

          <div className="noise-meter-box">
            <div className="noise-meter-head">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Volume2 size={14} color="#f06595" /> 소음 측정
              </span>
              <span style={{ color: barColor, fontVariantNumeric: 'tabular-nums' }}>
                {noise.level} / 100
              </span>
            </div>

            <div className="noise-bar-track">
              <div
                className="noise-bar-fill"
                style={{ width: `${Math.min(100, noise.level)}%`, backgroundColor: barColor }}
              />
              <div
                className="noise-marker"
                style={{ left: `${noise.warningThreshold}%`, backgroundColor: '#e67700' }}
                title={`경고 기준 (${noise.warningThreshold})`}
              />
              {session.peakNoise > 0 && (
                <div
                  className="noise-marker"
                  style={{ left: `${Math.min(100, session.peakNoise)}%`, backgroundColor: '#ef4444' }}
                  title={`최고 소음 (${session.peakNoise})`}
                />
              )}
            </div>

            <div className="noise-legend">
              <span>평균 {noise.baselineAverage}</span>
              <span style={{ color: '#c25e00' }}>경고 {noise.warningThreshold}</span>
              <span style={{ color: '#dc2626', fontWeight: 800 }}>
                최고 소음 {session.peakNoise}
                {peakTimeLabel ? ` (${peakTimeLabel})` : ''}
              </span>
            </div>
          </div>
        </div>

        <button type="button" className="finish-btn" onClick={onFinish}>
          독서 마치고 포인트 정산하기
        </button>
      </aside>
    </div>
  );
}
