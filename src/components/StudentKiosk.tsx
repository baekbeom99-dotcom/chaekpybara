import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Camera,
  CloudUpload,
  Download,
  Lock,
  Mic,
  ShieldCheck,
  VolumeX,
} from 'lucide-react';
import {
  applyNoiseEvaluation,
  createReadingSession,
  finishSession,
  resolveNoiseExit,
  tickReadingMotion,
} from '../core/sessionMachine';
import { buildCheckpointPayload, flushQueue, upsertPendingCheckpoint } from '../core/syncQueue';
import { useFaceReadingDetector } from '../hooks/useFaceReadingDetector';
import { useNoiseMonitor } from '../hooks/useNoiseMonitor';
import { useWakeLock } from '../hooks/useWakeLock';
import { isValidFirebaseConfig, syncCheckpointDelta } from '../services/firebaseClient';
import { buildSnapshotFilename, uploadSnapshotToDrive } from '../services/driveSnapshotClient';
import { saveActiveSession, saveSyncQueue } from '../services/storage';
import type {
  AppSettings,
  CheckpointPayload,
  NoiseSeverity,
  ReadingSession,
  StaffResolutionAction,
} from '../types/reading';
import { ReadingMascot } from './CuteMascots';
import { NoiseExitModal } from './NoiseExitModal';
import { OpeningSplash } from './OpeningSplash';
import { ReadingStage } from './ReadingStage';
import { ReceiptScreen } from './ReceiptScreen';

interface StudentKioskProps {
  settings: AppSettings;
  initialSession: ReadingSession | null;
  initialQueue: CheckpointPayload[];
  showInstallButton?: boolean;
  onInstallApp?: () => void;
  onOpenAdminMode: () => void;
}

export function StudentKiosk({
  settings,
  initialSession,
  initialQueue,
  showInstallButton = false,
  onInstallApp,
  onOpenAdminMode,
}: StudentKioskProps) {
  const [studentName, setStudentName] = useState('');
  const [session, setSession] = useState<ReadingSession | null>(
    initialSession && (initialSession.status === 'FINISHED' || initialSession.status === 'NOISE_EXIT')
      ? initialSession
      : null
  );
  const [recoverableSession, setRecoverableSession] = useState<ReadingSession | null>(
    initialSession && initialSession.status !== 'FINISHED' && initialSession.status !== 'NOISE_EXIT'
      ? initialSession
      : null
  );
  const [syncQueue, setSyncQueue] = useState<CheckpointPayload[]>(initialQueue);
  const [lastSyncError, setLastSyncError] = useState<string | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const [showOpening, setShowOpening] = useState(!initialSession);
  const [showPinModal, setShowPinModal] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);

  const faceDetector = useFaceReadingDetector(settings);
  const noiseMonitor = useNoiseMonitor(settings);
  const wakeLock = useWakeLock();

  const poseRef = useRef(faceDetector.pose);
  poseRef.current = faceDetector.pose;

  const sessionRef = useRef(session);
  sessionRef.current = session;

  const prevNoiseSeverityRef = useRef<NoiseSeverity>('QUIET');
  const queueRef = useRef(syncQueue);
  queueRef.current = syncQueue;
  const lastSyncedSecRef = useRef<number>(-1);

  const hasFirebase = isValidFirebaseConfig(settings.firebaseConfig);

  const flushPendingSync = useCallback(async () => {
    if (queueRef.current.length === 0) return;

    let latestErr: string | null = null;
    const { remaining } = await flushQueue(queueRef.current, async (payload) => {
      const res = await syncCheckpointDelta(settings.firebaseConfig, settings.eventId, payload);
      if (!res.ok && res.error) latestErr = res.error;
      // If Firebase isn't configured, local IndexedDB already persisted it, so dequeue cleanly
      if (!hasFirebase) return true;
      return res.ok;
    });

    queueRef.current = remaining;
    setSyncQueue(remaining);
    setLastSyncError(remaining.length > 0 ? latestErr : null);
    await saveSyncQueue(remaining);
  }, [hasFirebase, settings.eventId, settings.firebaseConfig]);

  const enqueueAndFlush = useCallback(
    async (targetSession: ReadingSession) => {
      const activeSec = Math.floor(targetSession.activeReadingMs / 1000);
      lastSyncedSecRef.current = activeSec;
      const payload = buildCheckpointPayload(targetSession);
      const nextQueue = upsertPendingCheckpoint(queueRef.current, payload);
      queueRef.current = nextQueue;
      setSyncQueue(nextQueue);
      await saveSyncQueue(nextQueue);
      await flushPendingSync();
    },
    [flushPendingSync]
  );

  // Motion & reading timer loop (runs every 200ms during active session)
  useEffect(() => {
    if (!session || (session.status !== 'READING' && session.status !== 'PAUSED_AWAY')) {
      return;
    }

    let lastTick = Date.now();
    const timer = window.setInterval(() => {
      const now = Date.now();
      const dt = now - lastTick;
      lastTick = now;

      setSession((prev) => {
        if (!prev || (prev.status !== 'READING' && prev.status !== 'PAUSED_AWAY')) {
          return prev;
        }
        return tickReadingMotion(
          prev,
          poseRef.current.isReadingPosture,
          dt,
          new Date(now).toISOString(),
          settings
        );
      });
    }, 200);

    return () => window.clearInterval(timer);
  }, [session?.status, settings]);

  // Apply noise updates to session
  useEffect(() => {
    if (!noiseMonitor.isMonitoring) return;
    const current = sessionRef.current;
    if (!current || (current.status !== 'READING' && current.status !== 'PAUSED_AWAY')) {
      return;
    }

    const next = applyNoiseEvaluation(
      current,
      noiseMonitor.noise,
      prevNoiseSeverityRef.current,
      new Date().toISOString()
    );
    prevNoiseSeverityRef.current = noiseMonitor.noise.severity;

    if (next !== current) {
      setSession(next);
      if (next.status === 'NOISE_EXIT') {
        void saveActiveSession(next);
        void enqueueAndFlush(next);
        if (settings.snapshotEnabled && settings.snapshotWebhookUrl.trim()) {
          const snap = faceDetector.captureSnapshot();
          if (snap) {
            const nowIso = new Date().toISOString();
            void uploadSnapshotToDrive(settings.snapshotWebhookUrl, {
              eventId: settings.eventId,
              studentName: next.studentName,
              sessionId: next.sessionId,
              status: 'NOISE_EXIT',
              capturedAt: nowIso,
              imageBase64: snap,
              fileName: buildSnapshotFilename(`${next.studentName}_소음퇴장`, nowIso),
            });
          }
        }
      }
    }
  }, [
    enqueueAndFlush,
    faceDetector,
    noiseMonitor.isMonitoring,
    noiseMonitor.noise,
    settings.eventId,
    settings.snapshotEnabled,
    settings.snapshotWebhookUrl,
  ]);

  // Local IndexedDB auto-save every 1s & minimal-traffic Firebase checkpoint (only if reading seconds grew!)
  useEffect(() => {
    if (!session || session.status === 'FINISHED') return;

    const saveTimer = window.setInterval(() => {
      if (sessionRef.current) {
        void saveActiveSession(sessionRef.current);
      }
    }, 1000);

    const syncMs = Math.max(30, settings.checkpointIntervalSec) * 1000;
    const syncTimer = window.setInterval(() => {
      const cur = sessionRef.current;
      if (!cur) return;
      const currentSec = Math.floor(cur.activeReadingMs / 1000);
      // Minimal traffic: skip network sync if reading seconds did not increase
      if (currentSec > lastSyncedSecRef.current) {
        void enqueueAndFlush(cur);
      }
    }, syncMs);

    return () => {
      window.clearInterval(saveTimer);
      window.clearInterval(syncTimer);
    };
  }, [enqueueAndFlush, session?.sessionId, session?.status, settings.checkpointIntervalSec]);

  // Auto-flush any offline-queued checkpoints on startup and when network reconnects
  useEffect(() => {
    if (!hasFirebase) return;
    if (queueRef.current.length > 0) {
      void flushPendingSync();
    }
    const onOnline = () => {
      if (queueRef.current.length > 0) {
        void flushPendingSync();
      }
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [flushPendingSync, hasFirebase]);

  // Periodic lightweight camera snapshot -> Google Drive upload (when enabled in Admin)
  useEffect(() => {
    if (
      !session ||
      (session.status !== 'READING' && session.status !== 'PAUSED_AWAY') ||
      !settings.snapshotEnabled ||
      !settings.snapshotWebhookUrl.trim()
    ) {
      return;
    }

    const sendSnapshot = () => {
      const cur = sessionRef.current;
      if (!cur || (cur.status !== 'READING' && cur.status !== 'PAUSED_AWAY')) return;
      const imageBase64 = faceDetector.captureSnapshot();
      if (!imageBase64) return;
      void uploadSnapshotToDrive(settings.snapshotWebhookUrl, {
        eventId: settings.eventId,
        studentName: cur.studentName,
        sessionId: cur.sessionId,
        status: cur.status,
        capturedAt: new Date().toISOString(),
        imageBase64,
      });
    };

    const initialTimer = window.setTimeout(sendSnapshot, 3000);
    const intervalMs = Math.max(15, settings.snapshotIntervalSec) * 1000;
    const snapTimer = window.setInterval(sendSnapshot, intervalMs);

    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(snapTimer);
    };
  }, [
    faceDetector,
    session?.sessionId,
    session?.status,
    settings.eventId,
    settings.snapshotEnabled,
    settings.snapshotIntervalSec,
    settings.snapshotWebhookUrl,
  ]);

  const stopSensors = useCallback(() => {
    faceDetector.stop();
    noiseMonitor.stop();
    void wakeLock.releaseWakeLock();
  }, [faceDetector, noiseMonitor, wakeLock]);

  const handleStartReading = async (resumeFrom?: ReadingSession) => {
    setStartError(null);
    if (!resumeFrom && !studentName.trim()) {
      setStartError('이름을 입력해 주세요.');
      return;
    }

    await wakeLock.requestWakeLock();
    const camOk = await faceDetector.start();
    if (!camOk) {
      await wakeLock.releaseWakeLock();
      return;
    }

    const baseline = await noiseMonitor.calibrateAndStart();
    if (baseline === null) {
      faceDetector.stop();
      await wakeLock.releaseWakeLock();
      return;
    }

    prevNoiseSeverityRef.current = 'QUIET';
    const nowIso = new Date().toISOString();

    const nextSession = resumeFrom
      ? {
          ...resumeFrom,
          status: 'READING' as const,
          noiseBaseline: baseline,
          awayStreakMs: 0,
          presentStreakMs: 0,
          lastUpdatedAt: nowIso,
          seq: resumeFrom.seq + 1,
        }
      : createReadingSession({
          sessionId: `R-${Date.now().toString(36).toUpperCase()}-${Math.random()
            .toString(36)
            .slice(2, 6)
            .toUpperCase()}`,
          studentName: studentName.trim(),
          seatLabel: '',
          noiseBaseline: baseline,
          pointsPerMinute: settings.pointsPerMinute,
          nowIso,
        });

    lastSyncedSecRef.current = Math.floor(nextSession.activeReadingMs / 1000);
    setRecoverableSession(null);
    setSession(nextSession);
    await saveActiveSession(nextSession);
  };

  const handleFinishReading = async () => {
    if (!sessionRef.current) return;
    const done = finishSession(sessionRef.current, new Date().toISOString());
    stopSensors();
    setSession(done);
    await saveActiveSession(done);
    await enqueueAndFlush(done);
  };

  const handleResolveNoiseExit = async (action: StaffResolutionAction) => {
    if (!sessionRef.current) return;
    const nowIso = new Date().toISOString();
    const updated = resolveNoiseExit(sessionRef.current, action, nowIso);

    if (action === 'RESUME') {
      if (!faceDetector.isReady || !noiseMonitor.isMonitoring) {
        await handleStartReading(updated);
        return;
      }
      noiseMonitor.resetExitHold();
      prevNoiseSeverityRef.current = 'QUIET';
      setSession(updated);
      await saveActiveSession(updated);
      return;
    }

    stopSensors();
    setSession(updated);
    await saveActiveSession(updated);
    await enqueueAndFlush(updated);
  };

  const handleStartNewStudent = async () => {
    stopSensors();
    setSession(null);
    setRecoverableSession(null);
    setStudentName('');
    setShowOpening(true);
    lastSyncedSecRef.current = -1;
    await saveActiveSession(null);
  };

  const handleAdminPinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (pinInput.trim() === settings.teacherPin) {
      setShowPinModal(false);
      setPinInput('');
      setPinError(null);
      stopSensors();
      onOpenAdminMode();
    } else {
      setPinError('관리자 비밀번호(PIN)가 올바르지 않습니다.');
    }
  };

  const isAway = session?.status === 'PAUSED_AWAY';

  return (
    <>
      {showOpening && !session && !recoverableSession ? (
        <OpeningSplash
          eventTitle={settings.eventTitle}
          showInstallButton={showInstallButton}
          onInstallApp={onInstallApp}
          onEnterStudentSetup={() => setShowOpening(false)}
          onOpenAdminPin={() => setShowPinModal(true)}
        />
      ) : (
        <div className={`kiosk-shell ${isAway ? 'kiosk-shell--away' : ''}`}>
          <header className="kiosk-header">
            <div className="event-badge">
              <BookOpen size={18} color="#14966a" />
              <span>{settings.eventTitle}</span>
              <span style={{ color: 'var(--ink-muted)', fontWeight: 600, fontSize: '0.84rem' }}>
                | 학생 모드 · 분당 {settings.pointsPerMinute}P
              </span>
            </div>

            <div className="header-actions">
              <span className="pill-btn" style={{ cursor: 'default' }}>
                <VolumeX size={15} /> 효과음 없음
              </span>
              {hasFirebase && (
                <span className="pill-btn" style={{ cursor: 'default' }}>
                  <CloudUpload size={15} color={syncQueue.length === 0 ? '#14966a' : '#e67700'} />
                  {syncQueue.length === 0 ? 'Firebase 연결됨' : `대기 ${syncQueue.length}`}
                </span>
              )}
              {!session && (
                <>
                  {showInstallButton && onInstallApp && (
                    <button type="button" className="pill-btn pill-btn--pink" onClick={onInstallApp}>
                      <Download size={15} /> 앱 설치
                    </button>
                  )}
                  <button type="button" className="pill-btn" onClick={() => setShowOpening(true)}>
                    포스터 보기
                  </button>
                </>
              )}
              <button type="button" className="pill-btn" onClick={() => setShowPinModal(true)}>
                <Lock size={15} /> 관리자 모드
              </button>
            </div>
          </header>

      {!session && (
        <main className="center-stage">
          <section className="panel-card">
            <div className="cute-hero-row">
              <ReadingMascot mood="happy" size={86} />
              <div>
                <span className="cute-badge-chip" style={{ marginBottom: 6 }}>
                  오늘도 즐거운 독서 시간 ✨
                </span>
                <h1 style={{ margin: 0, fontSize: '1.85rem' }}>독서 시간 측정 시작하기</h1>
                <p style={{ margin: '6px 0 0', color: 'var(--ink-muted)', lineHeight: 1.55, fontSize: '0.95rem' }}>
                  전면 카메라로 책 읽는 모습을 확인하고, 소음 측정과 함께 반짝 포인트를 모아 보세요.
                </p>
              </div>
            </div>

            {recoverableSession && (
              <div className="notice-banner notice-banner--warn" style={{ flexWrap: 'wrap' }}>
                <span>
                  이전 기록 발견: <b>{recoverableSession.studentName}</b> (
                  {recoverableSession.points}P)
                </span>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className="pill-btn pill-btn--primary"
                    onClick={() => void handleStartReading(recoverableSession)}
                  >
                    이어서 읽기
                  </button>
                  <button
                    type="button"
                    className="pill-btn"
                    onClick={() => {
                      const done = finishSession(recoverableSession, new Date().toISOString());
                      setRecoverableSession(null);
                      setSession(done);
                      void saveActiveSession(done);
                      void enqueueAndFlush(done);
                    }}
                  >
                    QR 정산하기
                  </button>
                </div>
              </div>
            )}

            <div className="field-group">
              <label className="field-label" htmlFor="student-name-input">
                이름
              </label>
              <input
                id="student-name-input"
                type="text"
                className="text-input"
                placeholder="예: 김하늘"
                value={studentName}
                onChange={(e) => setStudentName(e.target.value)}
              />
            </div>

            {(startError || faceDetector.error || noiseMonitor.error) && (
              <div className="notice-banner notice-banner--away">
                {startError || faceDetector.error || noiseMonitor.error}
              </div>
            )}

            <button
              type="button"
              className="primary-cta"
              disabled={faceDetector.isLoading || noiseMonitor.isCalibrating}
              onClick={() => void handleStartReading()}
            >
              <Camera size={20} />
              {faceDetector.isLoading
                ? '카메라와 AI 모델 준비 중...'
                : noiseMonitor.isCalibrating
                  ? `주변 평균 소음 측정 중... (${noiseMonitor.calibrationProgress}%)`
                  : '카메라·마이크 확인 후 독서 시작'}
            </button>
          </section>

          <aside className="panel-card">
            <h2 style={{ margin: 0, fontSize: '1.3rem' }}>반짝 독서 약속</h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14, fontSize: '0.95rem' }}>
              <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                <Camera size={20} color="#14966a" style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                  <b>독서 자세 자동 인식</b>
                  <div style={{ color: 'var(--ink-muted)', marginTop: 2 }}>
                    자리를 뜨거나 고개를 돌려 딴짓을 하면 <b>화면 테두리가 붉은색</b>으로 변하며 시간 측정이 멈춰요.{' '}
                    {settings.snapshotEnabled && settings.snapshotWebhookUrl.trim()
                      ? `(${Math.max(15, settings.snapshotIntervalSec)}초마다 확인용 스냅샷이 교사 드라이브에 저장돼요)`
                      : '(영상은 저장되지 않아요)'}
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                <Mic size={20} color="#e67700" style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                  <b>소음 경고 및 퇴장 기준</b>
                  <div style={{ color: 'var(--ink-muted)', marginTop: 2 }}>
                    시작 시 3초간 주변 평균 소음을 재요. 평균보다 크면 경고가 뜨고, 기준치를 넘으면 최고 소음과 시각을 기록한 뒤 선생님 확인을 기다려요.
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                <ShieldCheck size={20} color="#f06595" style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                  <b>키오스크 결제 & Firebase 안전 저장</b>
                  <div style={{ color: 'var(--ink-muted)', marginTop: 2 }}>
                    종료 시 발급되는 <b>QR 영수증</b>을 키오스크 카메라에 스캔하면 포인트를 차감해 원하는 물건을 구입할 수 있어요.
                  </div>
                </div>
              </div>
            </div>
            <div className="notice-banner notice-banner--quiet" style={{ fontSize: '0.84rem' }}>
              Firebase 연동: {hasFirebase ? `연결됨 (${settings.firebaseConfig?.projectId})` : '로컬 테스트 모드'}
            </div>
          </aside>
        </main>
      )}

      {session && session.status !== 'FINISHED' && (
        <ReadingStage
          session={session}
          pose={faceDetector.pose}
          noise={noiseMonitor.noise}
          attachVideoElement={faceDetector.attachVideoElement}
          onFinish={() => void handleFinishReading()}
        />
      )}

      {session && session.status === 'FINISHED' && (
        <ReceiptScreen
          session={session}
          hmacSecret={settings.hmacSecret}
          hasFirebase={hasFirebase}
          pendingCount={syncQueue.length}
          lastSyncError={lastSyncError}
          onRetrySync={() => void flushPendingSync()}
          onStartNewStudent={() => void handleStartNewStudent()}
        />
      )}

      {session?.status === 'NOISE_EXIT' && (
        <NoiseExitModal
          session={session}
          teacherPin={settings.teacherPin}
          onResolve={(action) => void handleResolveNoiseExit(action)}
        />
      )}

      {noiseMonitor.isCalibrating && (
        <div className="modal-backdrop">
          <div className="modal-card" style={{ maxWidth: 460, textAlign: 'center' }}>
            <Mic size={36} color="#14966a" style={{ margin: '0 auto' }} />
            <h2 style={{ margin: 0 }}>주변 평균 소음 측정 중 (3초)</h2>
            <p style={{ margin: 0, color: 'var(--ink-muted)' }}>
              잠시 조용히 기다려 주세요. 현재 행사장의 평균 소리 크기를 기준으로 삼습니다.
            </p>
            <div className="noise-bar-track" style={{ height: 18 }}>
              <div
                className="noise-bar-fill"
                style={{ width: `${noiseMonitor.calibrationProgress}%`, backgroundColor: '#14966a' }}
              />
            </div>
          </div>
        </div>
      )}

        </div>
      )}

      {showPinModal && (
        <div className="modal-backdrop" onClick={() => setShowPinModal(false)}>
          <form
            className="modal-card"
            style={{ maxWidth: 400 }}
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleAdminPinSubmit}
          >
            <h3 style={{ margin: 0 }}>관리자 모드 PIN 확인</h3>
            <input
              type="password"
              inputMode="numeric"
              autoFocus
              className="text-input"
              placeholder="관리자 PIN 입력"
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
            />
            {pinError && (
              <span style={{ color: '#dc2626', fontSize: '0.86rem', fontWeight: 700 }}>{pinError}</span>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="pill-btn" onClick={() => setShowPinModal(false)}>
                취소
              </button>
              <button type="submit" className="pill-btn pill-btn--primary">
                확인
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
