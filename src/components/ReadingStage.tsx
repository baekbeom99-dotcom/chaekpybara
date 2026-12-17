import { AlertTriangle, BookOpenCheck, CheckCircle2, EyeOff, Sparkles, Volume2 } from 'lucide-react';
import { formatDuration } from '../core/sessionMachine';
import type { HeadPoseResult, NoiseSampleResult, ReadingSession } from '../types/reading';
import { ReadingMascot } from './CuteMascots';

interface ReadingStageProps {
  session: ReadingSession;
  pose: HeadPoseResult;
  noise: NoiseSampleResult;
  attachVideoElement: (el: HTMLVideoElement | null) => void;
  onFinish: () => void;
}

export function ReadingStage({
  session,
  pose,
  noise,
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
    ? '얼굴이 보이지 않아요'
    : pose.isReadingPosture
      ? `집중 독서 자세 좋아요 (좌우 ${Math.round(pose.yawDeg)}°)`
      : `고개·시선이 살짝 벗어났어요 (${Math.round(pose.yawDeg)}°)`;

  return (
    <div className="reading-grid">
      {/* Left: Large Camera Preview Stage */}
      <section className="camera-stage-card">
        <div className="camera-stage-head">
          <div className="student-chip">
            <ReadingMascot mood={isAway ? 'away' : 'happy'} size={44} />
            <span>{session.studentName}</span>
          </div>
          <div className={`status-pill ${isAway ? 'status-pill--away' : 'status-pill--reading'}`}>
            {isAway ? <EyeOff size={18} /> : <BookOpenCheck size={18} />}
            <span>{isAway ? '잠시 자리 이탈 · 시간 정지' : '집중 독서 중'}</span>
          </div>
        </div>

        <div className={`camera-hero-box ${isAway ? 'camera-hero-box--away' : ''}`}>
          <video
            ref={attachVideoElement}
            autoPlay
            playsInline
            muted
            className="camera-video"
          />
          <div className="camera-overlay-chip">{poseLabel}</div>
        </div>

        {isAway ? (
          <div className="notice-banner notice-banner--away" role="status">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <EyeOff size={18} /> 자리를 비웠거나 책에서 시선이 벗어나 시간이 멈췄어요.
            </span>
            <span>화면 테두리 붉은색 표시 중</span>
          </div>
        ) : isWarnNoise ? (
          <div className="notice-banner notice-banner--warn" role="status">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <AlertTriangle size={18} />{' '}
              {isHighNoise
                ? `큰 소리가 감지되었어요! 최고 소음(${session.peakNoise})이 기록되었어요.`
                : `평균 소리 크기(${noise.baselineAverage})보다 커요. 쉿, 조용히 읽어 볼까요?`}
            </span>
            <span>경고 {session.noiseWarningCount}회</span>
          </div>
        ) : (
          <div className="notice-banner notice-banner--quiet" role="status">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <CheckCircle2 size={18} color="#14966a" /> 조용하고 포근한 독서 시간이 이어지고 있어요.
            </span>
            <span>소음 경고 {session.noiseWarningCount}회</span>
          </div>
        )}
      </section>

      {/* Right: Points, Reading Time & Noise Meter */}
      <aside className="sensor-card">
        <div className="points-hero-well">
          <div className="points-hero-top">
            <span className="field-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Sparkles size={15} color="#f59f00" /> 현재 적립 포인트
            </span>
            <span className="cute-badge-chip">분당 {session.pointsPerMinute}P</span>
          </div>
          <div className="points-hero-top">
            <span className="points-hero-value">{session.points} P</span>
          </div>
          <div style={{ height: 1, background: 'rgba(201, 214, 227, 0.75)', margin: '4px 0' }} />
          <div className="timer-row">
            <span className="field-label">실제 독서 시간</span>
            <span className={`timer-digits ${isAway ? 'timer-digits--paused' : ''}`}>
              {formatDuration(session.activeReadingMs)}
            </span>
          </div>
          <div className="timer-row">
            <span className="sub-stat">제외된 시간</span>
            <span className="sub-stat">{formatDuration(session.awayPausedMs)}</span>
          </div>
        </div>

        <div className="noise-meter-box">
          <div className="noise-meter-head">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Volume2 size={17} color="#f06595" /> 실시간 소음 측정기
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

        <button type="button" className="finish-btn" onClick={onFinish}>
          독서 마치고 포인트 정산하기
        </button>
      </aside>
    </div>
  );
}
