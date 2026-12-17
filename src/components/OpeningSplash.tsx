import { BookOpen, Download, Lock, Play, Sparkles } from 'lucide-react';
import { formatReadingWindowsSummary } from '../core/readingSchedule';
import type { ReadingTimeWindow } from '../types/reading';

interface OpeningSplashProps {
  eventTitle: string;
  allowedReadingWindows?: readonly ReadingTimeWindow[];
  showInstallButton?: boolean;
  onInstallApp?: () => void;
  onEnterStudentSetup: () => void;
  onOpenAdminPin: () => void;
}

export function OpeningSplash({
  eventTitle,
  allowedReadingWindows = [],
  showInstallButton = false,
  onInstallApp,
  onEnterStudentSetup,
  onOpenAdminPin,
}: OpeningSplashProps) {
  const windowSummary = formatReadingWindowsSummary(allowedReadingWindows);
  return (
    <div className="kiosk-shell">
      <header className="kiosk-header">
        <div className="event-badge">
          <BookOpen size={18} color="#14966a" />
          <span>{eventTitle}</span>
        </div>

        <div className="header-actions">
          {showInstallButton && onInstallApp && (
            <button type="button" className="pill-btn pill-btn--pink" onClick={onInstallApp}>
              <Download size={15} /> 앱 설치 (PWA)
            </button>
          )}
          <button type="button" className="pill-btn" onClick={onOpenAdminPin}>
            <Lock size={15} /> 관리자 모드
          </button>
        </div>
      </header>

      <main className="opening-grid">
        <section className="opening-poster-frame">
          <img
            src={`${import.meta.env.BASE_URL}images/opening-poster.png`}
            alt="2026 독서의 달 책피바라 행사 포스터"
            className="opening-poster-img"
          />
        </section>

        <section className="panel-card opening-welcome-card">
          <div>
            <span className="cute-badge-chip" style={{ marginBottom: 10 }}>
              <Sparkles size={13} /> 2026 독서의 달 행사
            </span>
            <h1 style={{ margin: 0, fontSize: '2.1rem', lineHeight: 1.25 }}>
              책피바라와 함께
              <br />
              독서 포인트를 모아요!
            </h1>
            <p style={{ margin: '10px 0 0', color: 'var(--ink-muted)', lineHeight: 1.6, fontSize: '0.96rem' }}>
              조용히 책을 읽는 시간만큼 포인트가 차곡차곡 쌓이고, 모은 포인트로 반짝 상점에서 선물을 고를 수 있어요.
            </p>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="notice-banner notice-banner--quiet">
              <span>🔇 조용한 독서 (평균 초과 경고 · 최고 소음 기록)</span>
            </div>
            <div className="notice-banner notice-banner--quiet">
              <span>📖 자리 이탈 시 화면 테두리가 붉어지며 시간 정지</span>
            </div>
            <div className="notice-banner notice-banner--quiet">
              <span>🕒 포인트 적립 시간: {windowSummary}</span>
            </div>
            <div className="notice-banner notice-banner--quiet">
              <span>🎁 적립 포인트는 키오스크 선물 교환에 바로 사용</span>
            </div>
          </div>

          <button
            type="button"
            className="primary-cta"
            style={{ padding: '18px 24px', fontSize: '1.25rem' }}
            onClick={onEnterStudentSetup}
          >
            <Play size={20} fill="#ffffff" /> 책피바라 시작하기
          </button>
        </section>
      </main>
    </div>
  );
}
