import { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  Camera,
  LogIn,
  Mic,
  QrCode,
  ShieldCheck,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import { createWalletQrReceipt } from '../core/qrReceipt';
import {
  formatReadingWindowsSummary,
  getEffectiveReadingWindows,
  isWithinReadingWindows,
} from '../core/readingSchedule';
import {
  applyNoiseEvaluation,
  createReadingSession,
  finishSession,
  tickReadingMotion,
} from '../core/sessionMachine';
import { getStudentTodayEarnedPoints } from '../core/studentLedger';
import { buildCheckpointPayload, flushQueue, upsertPendingCheckpoint } from '../core/syncQueue';
import { useFaceReadingDetector } from '../hooks/useFaceReadingDetector';
import { useNoiseMonitor } from '../hooks/useNoiseMonitor';
import { useWakeLock } from '../hooks/useWakeLock';
import {
  fetchStudentByName,
  flushStoredSyncQueue,
  isValidFirebaseConfig,
  syncCheckpointDelta,
} from '../services/firebaseClient';
import { buildSnapshotFilename, uploadSnapshotToDrive } from '../services/driveSnapshotClient';
import {
  loadRecentStudentNames,
  loadRecentStudentNamesSync,
  recordRecentStudentName,
  saveActiveSession,
  saveSyncQueue,
} from '../services/storage';
import type {
  AppSettings,
  CheckpointPayload,
  NoiseSeverity,
  ReadingSession,
  StudentRecord,
} from '../types/reading';
import { ReadingMascot } from './CuteMascots';
import { OpeningSplash } from './OpeningSplash';
import { ReadingStage } from './ReadingStage';
import { ReceiptScreen } from './ReceiptScreen';

interface StudentKioskProps {
  settings: AppSettings;
  initialSession: ReadingSession | null;
  initialQueue: CheckpointPayload[];
  forceOpeningKey?: number;
  showInstallButton?: boolean;
  onInstallApp?: () => void;
  onOpenAdminMode: () => void;
}

export function StudentKiosk({
  settings,
  initialSession,
  initialQueue,
  forceOpeningKey = 0,
  showInstallButton = false,
  onInstallApp,
  onOpenAdminMode,
}: StudentKioskProps) {
  const [studentName, setStudentName] = useState('');
  const [loggedInName, setLoggedInName] = useState<string | null>(null);
  const [loggedInStudent, setLoggedInStudent] = useState<StudentRecord | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [walletQrDataUrl, setWalletQrDataUrl] = useState<string>('');
  const [session, setSession] = useState<ReadingSession | null>(
    initialSession && initialSession.status === 'FINISHED' ? initialSession : null
  );
  const [recoverableSession, setRecoverableSession] = useState<ReadingSession | null>(
    initialSession && initialSession.status !== 'FINISHED' ? initialSession : null
  );
  const [syncQueue, setSyncQueue] = useState<CheckpointPayload[]>(initialQueue);
  const [lastSyncError, setLastSyncError] = useState<string | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const [showOpening, setShowOpening] = useState(!initialSession);
  const [showPinModal, setShowPinModal] = useState(false);
  const [pinPurpose, setPinPurpose] = useState<'ADMIN_MODE' | 'TIME_OVERRIDE'>('ADMIN_MODE');
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [recentNames, setRecentNames] = useState<string[]>(() => loadRecentStudentNamesSync());
  const [timeOverrideUnlocked, setTimeOverrideUnlocked] = useState(false);
  const [pendingTimeAction, setPendingTimeAction] = useState<
    | { type: 'SETUP' }
    | { type: 'START'; resumeFrom?: ReadingSession; quickName?: string }
    | null
  >(null);
  const [schedulePausedReason, setSchedulePausedReason] = useState<string | null>(null);
  const [autoFinishNotice, setAutoFinishNotice] = useState<string | null>(null);

  const faceDetector = useFaceReadingDetector(settings);
  const noiseMonitor = useNoiseMonitor(settings);
  const wakeLock = useWakeLock();

  const poseRef = useRef(faceDetector.pose);
  poseRef.current = faceDetector.pose;

  const sessionRef = useRef(session);
  sessionRef.current = session;

  const finishingRef = useRef(false);
  const finalizeReadingRef = useRef<(reason?: string) => Promise<void>>(async () => {});

  const prevNoiseSeverityRef = useRef<NoiseSeverity>('QUIET');
  const lastTickRef = useRef<number>(Date.now());
  const lastHeartbeatAtRef = useRef<number>(0);
  const lastSyncedStatusRef = useRef<string | null>(null);
  const queueRef = useRef(syncQueue);
  queueRef.current = syncQueue;
  const lastSyncedSecRef = useRef<number>(-1);

  const hasFirebase = isValidFirebaseConfig(settings.firebaseConfig);

  const flushPendingSync = useCallback(async () => {
    let latestErr: string | null = null;
    if (queueRef.current.length > 0) {
      const { remaining } = await flushQueue(queueRef.current, async (payload) => {
        const res = await syncCheckpointDelta(settings.firebaseConfig, settings.eventId, payload);
        if (res.student) {
          setLoggedInStudent(res.student);
        }
        if (!res.ok && res.error) latestErr = res.error;
        if (!hasFirebase) return true;
        return res.ok;
      });

      queueRef.current = remaining;
      setSyncQueue(remaining);
      setLastSyncError(remaining.length > 0 ? latestErr : null);
      await saveSyncQueue(remaining);
    }

    if (hasFirebase) {
      const reconciled = await flushStoredSyncQueue(settings.firebaseConfig, settings.eventId);
      if (reconciled.length !== queueRef.current.length) {
        queueRef.current = reconciled;
        setSyncQueue(reconciled);
        await saveSyncQueue(reconciled);
      }
      if (loggedInName) {
        const refreshed = await fetchStudentByName(
          settings.firebaseConfig,
          settings.eventId,
          loggedInName
        );
        if (refreshed.student) {
          setLoggedInStudent(refreshed.student);
        }
      }
    }
  }, [hasFirebase, loggedInName, settings.eventId, settings.firebaseConfig]);

  const enqueueAndFlush = useCallback(
    async (targetSession: ReadingSession) => {
      const activeSec = Math.floor(targetSession.activeReadingMs / 1000);
      lastSyncedSecRef.current = activeSec;
      lastHeartbeatAtRef.current = Date.now();
      lastSyncedStatusRef.current = targetSession.status;
      const payload = buildCheckpointPayload(targetSession);
      const nextQueue = upsertPendingCheckpoint(queueRef.current, payload);
      queueRef.current = nextQueue;
      setSyncQueue(nextQueue);
      await saveSyncQueue(nextQueue);
      await flushPendingSync();
    },
    [flushPendingSync]
  );

  useEffect(() => {
    void loadRecentStudentNames().then(setRecentNames);
  }, []);

  useEffect(() => {
    if (!loggedInName || session) {
      setWalletQrDataUrl('');
      return;
    }
    let active = true;
    void (async () => {
      const signed = await createWalletQrReceipt(loggedInName, settings.hmacSecret);
      const dataUrl = await QRCode.toDataURL(JSON.stringify(signed), {
        width: 220,
        margin: 2,
        color: { dark: '#2a2c41', light: '#ffffff' },
      });
      if (active) {
        setWalletQrDataUrl(dataUrl);
      }
    })();
    return () => {
      active = false;
    };
  }, [loggedInName, session, settings.hmacSecret]);

  useEffect(() => {
    if (session?.status === 'FINISHED' && !loggedInStudent) {
      void fetchStudentByName(settings.firebaseConfig, settings.eventId, session.studentName).then(
        ({ student }) => {
          if (student) setLoggedInStudent(student);
        }
      );
    }
  }, [loggedInStudent, session?.status, session?.studentName, settings.eventId, settings.firebaseConfig]);

  // Motion & wall-clock accurate reading timer loop (500ms tick prevents slow-tablet drift)
  const isSessionActive = Boolean(
    session && (session.status === 'READING' || session.status === 'PAUSED_AWAY')
  );
  useEffect(() => {
    if (!isSessionActive) {
      return;
    }

    lastTickRef.current = Date.now();
    const timer = window.setInterval(() => {
      const now = Date.now();
      const dt = Math.min(10_000, Math.max(0, now - lastTickRef.current));
      lastTickRef.current = now;

      const activeWindows = getEffectiveReadingWindows(
        settings,
        sessionRef.current?.studentName ?? loggedInName ?? studentName
      );
      const allowedNow =
        timeOverrideUnlocked || isWithinReadingWindows(new Date(now), activeWindows);

      if (!allowedNow) {
        void finalizeReadingRef.current(
          `적립 허용 시간(${formatReadingWindowsSummary(activeWindows)})이 종료되어 활동이 자동 종료되고 포인트가 적립되었어요.`
        );
        return;
      }

      setSchedulePausedReason(null);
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
    }, 500);

    return () => window.clearInterval(timer);
  }, [isSessionActive, settings, timeOverrideUnlocked]);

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
    }
  }, [noiseMonitor.isMonitoring, noiseMonitor.noise]);

  // Local IndexedDB auto-save every 1s & minimal-traffic Firebase checkpoint (only if reading seconds grew!)
  useEffect(() => {
    if (!session || session.status === 'FINISHED') return;

    const saveTimer = window.setInterval(() => {
      if (sessionRef.current) {
        void saveActiveSession(sessionRef.current);
      }
    }, 5000);

    const syncMs = Math.min(60, Math.max(30, settings.checkpointIntervalSec)) * 1000;
    const syncTimer = window.setInterval(() => {
      const cur = sessionRef.current;
      if (!cur) return;
      const currentSec = Math.floor(cur.activeReadingMs / 1000);
      const statusChanged = cur.status !== lastSyncedStatusRef.current;
      const heartbeatDue = Date.now() - lastHeartbeatAtRef.current >= syncMs;
      // Sync when seconds grew, active/away state flipped, or heartbeat interval elapsed
      if (currentSec > lastSyncedSecRef.current || statusChanged || heartbeatDue) {
        void enqueueAndFlush(cur);
      }
    }, syncMs);

    return () => {
      window.clearInterval(saveTimer);
      window.clearInterval(syncTimer);
    };
  }, [enqueueAndFlush, session?.sessionId, session?.status, settings.checkpointIntervalSec]);

  // Auto-flush any offline-queued checkpoints on startup, online reconnect, tab focus, or every 10s while pending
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
    const retryInterval = window.setInterval(() => {
      if (queueRef.current.length > 0) {
        void flushPendingSync();
      }
    }, 10_000);
    window.addEventListener('online', onOnline);
    return () => {
      window.clearInterval(retryInterval);
      window.removeEventListener('online', onOnline);
    };
  }, [flushPendingSync, hasFirebase]);

  // Periodic lightweight camera snapshot -> Google Drive upload (retries initial frame until video is ready)
  const captureSnapshot = faceDetector.captureSnapshot;
  useEffect(() => {
    if (
      !isSessionActive ||
      !session?.sessionId ||
      !settings.snapshotEnabled ||
      !settings.snapshotWebhookUrl.trim()
    ) {
      return;
    }

    let cancelled = false;
    let initialDone = false;
    let initialAttempts = 0;
    let retryTimer: number | null = null;

    const sendSnapshot = async (): Promise<boolean> => {
      if (cancelled) return false;
      const cur = sessionRef.current;
      if (!cur || (cur.status !== 'READING' && cur.status !== 'PAUSED_AWAY')) return false;
      const imageBase64 = captureSnapshot();
      if (!imageBase64) return false;
      const capturedAt = new Date().toISOString();
      const res = await uploadSnapshotToDrive(settings.snapshotWebhookUrl, {
        eventId: settings.eventId,
        studentName: cur.studentName,
        sessionId: cur.sessionId,
        status: cur.status,
        capturedAt,
        imageBase64,
        fileName: buildSnapshotFilename(cur.studentName, capturedAt),
      });
      return res.ok;
    };

    const runInitialWithRetry = async () => {
      if (cancelled || initialDone) return;
      initialAttempts += 1;
      const ok = await sendSnapshot();
      if (ok) {
        initialDone = true;
        return;
      }
      if (!cancelled && initialAttempts < 6) {
        retryTimer = window.setTimeout(() => {
          void runInitialWithRetry();
        }, 2500);
      }
    };

    const initialTimer = window.setTimeout(() => {
      void runInitialWithRetry();
    }, 2500);

    const intervalMs = Math.max(15, settings.snapshotIntervalSec) * 1000;
    const snapTimer = window.setInterval(() => {
      void sendSnapshot();
    }, intervalMs);

    return () => {
      cancelled = true;
      window.clearTimeout(initialTimer);
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      window.clearInterval(snapTimer);
    };
  }, [
    captureSnapshot,
    isSessionActive,
    session?.sessionId,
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

  const openTimeOverrideModal = (
    action: { type: 'SETUP' } | { type: 'START'; resumeFrom?: ReadingSession; quickName?: string }
  ) => {
    setPinPurpose('TIME_OVERRIDE');
    setPendingTimeAction(action);
    setPinInput('');
    setPinError(null);
    setShowPinModal(true);
  };

  const handleEnterStudentSetup = () => {
    // Allow accessing login, checking accumulated points, and showing purchase QR anytime
    setShowOpening(false);
  };

  const handleLoginWithName = async (targetName?: string) => {
    setStartError(null);
    const trimmed = (targetName ?? studentName).trim();
    if (!trimmed) {
      setStartError('이름을 입력해 주세요.');
      return;
    }

    setStudentName(trimmed);
    setIsLoggingIn(true);
    setRecentNames((prev) => [trimmed, ...prev.filter((n) => n !== trimmed)].slice(0, 20));
    void recordRecentStudentName(trimmed).then(setRecentNames);

    try {
      const { student } = await fetchStudentByName(
        settings.firebaseConfig,
        settings.eventId,
        trimmed
      );
      setLoggedInName(trimmed);
      setLoggedInStudent(student);
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleStartReading = async (
    resumeFrom?: ReadingSession,
    quickName?: string,
    bypassTimeCheck = false
  ) => {
    setStartError(null);
    const chosenName = (quickName ?? loggedInName ?? studentName).trim();
    if (!resumeFrom && !chosenName) {
      setStartError('먼저 이름으로 로그인해 주세요.');
      return;
    }

    const effectiveWindows = getEffectiveReadingWindows(
      settings,
      chosenName || resumeFrom?.studentName
    );
    if (
      !bypassTimeCheck &&
      !timeOverrideUnlocked &&
      !isWithinReadingWindows(new Date(), effectiveWindows)
    ) {
      openTimeOverrideModal({ type: 'START', resumeFrom, quickName: chosenName });
      return;
    }

    if (chosenName) {
      setStudentName(chosenName);
      setLoggedInName(chosenName);
    }

    if (!resumeFrom && chosenName) {
      setRecentNames((prev) => [chosenName, ...prev.filter((n) => n !== chosenName)].slice(0, 20));
      void recordRecentStudentName(chosenName).then(setRecentNames);
      if (!loggedInStudent || loggedInStudent.studentName !== chosenName) {
        void fetchStudentByName(settings.firebaseConfig, settings.eventId, chosenName).then(
          ({ student }) => setLoggedInStudent(student)
        );
      }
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
          studentName: chosenName,
          seatLabel: '',
          noiseBaseline: baseline,
          pointsPerMinute: settings.pointsPerMinute,
          nowIso,
        });

    finishingRef.current = false;
    setAutoFinishNotice(null);
    lastSyncedSecRef.current = Math.floor(nextSession.activeReadingMs / 1000);
    setRecoverableSession(null);
    setSession(nextSession);
    await saveActiveSession(nextSession);
    void enqueueAndFlush(nextSession);
  };

  const handleFinishReading = async (reason?: string) => {
    if (!sessionRef.current || finishingRef.current) return;
    finishingRef.current = true;
    try {
      const currentSession = sessionRef.current;
      const finalSnap =
        settings.snapshotEnabled && settings.snapshotWebhookUrl.trim() ? captureSnapshot() : null;
      const done = finishSession(currentSession, new Date().toISOString());
      stopSensors();
      setSchedulePausedReason(null);
      setAutoFinishNotice(reason ?? null);
      setSession(done);
      await saveActiveSession(done);

      if (finalSnap) {
        const nowIso = new Date().toISOString();
        await Promise.race([
          uploadSnapshotToDrive(settings.snapshotWebhookUrl, {
            eventId: settings.eventId,
            studentName: currentSession.studentName,
            sessionId: currentSession.sessionId,
            status: 'FINISHED',
            capturedAt: nowIso,
            imageBase64: finalSnap,
            fileName: buildSnapshotFilename(`${currentSession.studentName}_완료`, nowIso),
          }),
          new Promise((resolve) => window.setTimeout(resolve, 4000)),
        ]);
      }

      await enqueueAndFlush(done);
      if (queueRef.current.length > 0 && hasFirebase) {
        window.setTimeout(() => {
          if (queueRef.current.length > 0) {
            void flushPendingSync();
          }
        }, 1500);
      }
    } finally {
      finishingRef.current = false;
    }
  };
  finalizeReadingRef.current = handleFinishReading;

  const handleStartNewStudent = async () => {
    stopSensors();
    setSession(null);
    setRecoverableSession(null);
    setStudentName('');
    setLoggedInName(null);
    setLoggedInStudent(null);
    setTimeOverrideUnlocked(false);
    setSchedulePausedReason(null);
    setAutoFinishNotice(null);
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
      if (pinPurpose === 'TIME_OVERRIDE') {
        setTimeOverrideUnlocked(true);
        const action = pendingTimeAction;
        setPendingTimeAction(null);
        if (action?.type === 'SETUP') {
          setShowOpening(false);
        } else if (action?.type === 'START') {
          setShowOpening(false);
          void handleStartReading(action.resumeFrom, action.quickName, true);
        }
      } else {
        stopSensors();
        onOpenAdminMode();
      }
    } else {
      setPinError('관리자 비밀번호(PIN)가 올바르지 않습니다.');
    }
  };

  const isAway = session?.status === 'PAUSED_AWAY';

  useEffect(() => {
    if (forceOpeningKey > 0) {
      stopSensors();
      setSession(null);
      setRecoverableSession(null);
      setStudentName('');
      setLoggedInName(null);
      setLoggedInStudent(null);
      setTimeOverrideUnlocked(false);
      setSchedulePausedReason(null);
      setShowOpening(true);
    }
  }, [forceOpeningKey, stopSensors]);

  return (
    <>
      {showOpening && !session && !recoverableSession ? (
        <OpeningSplash
          eventTitle={settings.eventTitle}
          allowedReadingWindows={settings.allowedReadingWindows}
          showInstallButton={showInstallButton}
          onInstallApp={onInstallApp}
          onEnterStudentSetup={handleEnterStudentSetup}
          onOpenAdminPin={() => {
            setPinPurpose('ADMIN_MODE');
            setPendingTimeAction(null);
            setPinInput('');
            setPinError(null);
            setShowPinModal(true);
          }}
        />
      ) : (
        <div
          className={`kiosk-shell ${
            session && session.status !== 'FINISHED' ? 'kiosk-shell--reading' : ''
          } ${isAway ? 'kiosk-shell--away' : ''}`}
        >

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

            {!loggedInName ? (
              <form
                className="field-group"
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleLoginWithName();
                }}
              >
                <label className="field-label" htmlFor="student-name-input">
                  이름으로 로그인
                </label>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <input
                    id="student-name-input"
                    type="text"
                    className="text-input"
                    style={{ flex: '1 1 180px' }}
                    placeholder="예: 김하늘"
                    value={studentName}
                    onChange={(e) => setStudentName(e.target.value)}
                  />
                  <button
                    type="submit"
                    className="pill-btn pill-btn--primary"
                    disabled={isLoggingIn}
                  >
                    <LogIn size={16} /> {isLoggingIn ? '조회 중...' : '로그인'}
                  </button>
                </div>
                {recentNames.length > 0 && (
                  <div className="quick-names-wrap">
                    <span className="field-label" style={{ fontSize: '0.8rem' }}>
                      이 태블릿에서 입력했던 이름 (터치하면 바로 로그인)
                    </span>
                    <div className="quick-names-list">
                      {recentNames.map((name) => (
                        <button
                          key={name}
                          type="button"
                          className="pill-btn quick-name-btn"
                          disabled={isLoggingIn || faceDetector.isLoading || noiseMonitor.isCalibrating}
                          onClick={() => void handleLoginWithName(name)}
                        >
                          ▶ {name}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </form>
            ) : (
              <div className="stat-tile" style={{ gap: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 800, fontSize: '1.08rem' }}>
                    <UserCheck size={18} color="#14966a" /> {loggedInName} 학생
                  </span>
                  <button
                    type="button"
                    className="pill-btn"
                    style={{ padding: '6px 12px', fontSize: '0.82rem' }}
                    onClick={() => {
                      setLoggedInName(null);
                      setLoggedInStudent(null);
                      setStartError(null);
                    }}
                  >
                    다른 이름으로 로그인
                  </button>
                </div>
                <div className="peak-stats-grid" style={{ gap: 10 }}>
                  <div className="stat-tile" style={{ background: 'var(--bg-elevated)', padding: '10px 12px' }}>
                    <span className="stat-tile__label" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <Sparkles size={13} color="#f59f00" /> 총 누적 포인트
                    </span>
                    <span className="stat-tile__value" style={{ color: '#14966a' }}>
                      {loggedInStudent?.earnedPoints ?? 0} P
                    </span>
                  </div>
                  <div className="stat-tile" style={{ background: 'var(--bg-elevated)', padding: '10px 12px' }}>
                    <span className="stat-tile__label">사용 가능 잔액</span>
                    <span className="stat-tile__value">
                      {(loggedInStudent?.earnedPoints ?? 0) - (loggedInStudent?.spentPoints ?? 0)} P
                    </span>
                  </div>
                  <div className="stat-tile" style={{ background: 'var(--bg-elevated)', padding: '10px 12px' }}>
                    <span className="stat-tile__label">오늘 적립 포인트</span>
                    <span className="stat-tile__value" style={{ fontSize: '1.15rem', color: '#14966a' }}>
                      +{loggedInStudent ? getStudentTodayEarnedPoints(loggedInStudent) : 0} P
                    </span>
                  </div>
                  <div className="stat-tile" style={{ background: 'var(--bg-elevated)', padding: '10px 12px' }}>
                    <span className="stat-tile__label">누적 독서 기록</span>
                    <span className="stat-tile__value" style={{ fontSize: '1.15rem' }}>
                      {Math.floor((loggedInStudent?.activeReadingSec ?? 0) / 60)}분{' '}
                      {(loggedInStudent?.activeReadingSec ?? 0) % 60}초
                    </span>
                  </div>
                </div>
              </div>
            )}

            {(startError || faceDetector.error || noiseMonitor.error) && (
              <div className="notice-banner notice-banner--away">
                {startError || faceDetector.error || noiseMonitor.error}
              </div>
            )}

            {loggedInName && (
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
                    : '독서 시작하기'}
              </button>
            )}
          </section>

          <aside className="panel-card">
            {loggedInName ? (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 12 }}>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <QrCode size={20} color="#f06595" />
                  <h2 style={{ margin: 0, fontSize: '1.3rem' }}>키오스크 구매 QR</h2>
                </div>
                <p style={{ margin: 0, color: 'var(--ink-muted)', fontSize: '0.88rem', lineHeight: 1.5 }}>
                  키오스크 상점 카메라에 이 QR을 비추면 <b>{loggedInName}</b> 학생의 누적 포인트로 바로 결제할 수 있어요.
                </p>
                {walletQrDataUrl ? (
                  <div
                    style={{
                      padding: 12,
                      borderRadius: 22,
                      background: '#ffffff',
                      boxShadow: 'var(--neu-raised-sm)',
                    }}
                  >
                    <img
                      src={walletQrDataUrl}
                      alt={`${loggedInName} 학생 구매용 QR 코드`}
                      style={{ width: 190, height: 190, display: 'block', borderRadius: 10 }}
                    />
                  </div>
                ) : (
                  <div style={{ width: 214, height: 214, display: 'grid', placeItems: 'center', color: 'var(--ink-muted)' }}>
                    구매 QR 생성 중...
                  </div>
                )}
                <div className="cute-badge-chip" style={{ fontSize: '0.86rem' }}>
                  사용 가능 잔액:{' '}
                  {(loggedInStudent?.earnedPoints ?? 0) - (loggedInStudent?.spentPoints ?? 0)} P
                </div>
              </div>
            ) : (
              <>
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
                      <b>실시간 소음 및 최고 소음 기록</b>
                      <div style={{ color: 'var(--ink-muted)', marginTop: 2 }}>
                        시작 시 3초간 주변 평균 소음을 재요. 평균보다 크면 경고가 뜨고, 퇴장 처리 없이 독서 중 최고 소음과 시각만 기록해요.
                      </div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                    <ShieldCheck size={20} color="#f06595" style={{ flexShrink: 0, marginTop: 2 }} />
                    <div>
                      <b>키오스크 결제 & Firebase 안전 저장</b>
                      <div style={{ color: 'var(--ink-muted)', marginTop: 2 }}>
                        로그인 화면이나 종료 영수증의 <b>QR 코드</b>를 키오스크 카메라에 스캔하면 포인트를 차감해 원하는 물건을 구입할 수 있어요.
                      </div>
                    </div>
                  </div>
                </div>
              </>
            )}
            {(() => {
              const effectiveWindows = getEffectiveReadingWindows(
                settings,
                loggedInName ?? studentName
              );
              const allowedNow =
                timeOverrideUnlocked || isWithinReadingWindows(new Date(), effectiveWindows);
              return (
                <div className="notice-banner notice-banner--quiet" style={{ fontSize: '0.84rem' }}>
                  <span>
                    적립 허용 시간: <b>{formatReadingWindowsSummary(effectiveWindows)}</b>
                    {!allowedNow &&
                      ' (현재 시간 외 — 포인트·QR 확인 가능, 독서 시작 시 관리자 PIN 필요)'}
                  </span>
                  {timeOverrideUnlocked && (
                    <span style={{ color: '#e67700' }}>관리자 비번으로 시간 외 허용됨</span>
                  )}
                </div>
              );
            })()}
          </aside>
        </main>
      )}

      {session && session.status !== 'FINISHED' && (
        <ReadingStage
          session={session}
          pose={faceDetector.pose}
          noise={noiseMonitor.noise}
          maxYawDeg={settings.maxYawDeg}
          lowPowerMode={faceDetector.lowPowerMode}
          schedulePausedReason={schedulePausedReason}
          attachVideoElement={faceDetector.attachVideoElement}
          onFinish={() => void handleFinishReading()}
        />
      )}

      {session && session.status === 'FINISHED' && (
        <ReceiptScreen
          session={session}
          studentSummary={loggedInStudent}
          autoFinishNotice={autoFinishNotice}
          hmacSecret={settings.hmacSecret}
          hasFirebase={hasFirebase}
          pendingCount={syncQueue.length}
          lastSyncError={lastSyncError}
          onRetrySync={() => void flushPendingSync()}
          onStartNewStudent={() => void handleStartNewStudent()}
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
            style={{ maxWidth: 420 }}
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleAdminPinSubmit}
          >
            <h3 style={{ margin: 0 }}>
              {pinPurpose === 'TIME_OVERRIDE'
                ? '적립 허용 시간 외 접속 확인'
                : '관리자 모드 PIN 확인'}
            </h3>
            {pinPurpose === 'TIME_OVERRIDE' && (
              <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--ink-muted)', lineHeight: 1.5 }}>
                현재 포인트 적립 허용 시간(
                <b>
                  {formatReadingWindowsSummary(
                    getEffectiveReadingWindows(
                      settings,
                      pendingTimeAction?.type === 'START'
                        ? pendingTimeAction.quickName ??
                            pendingTimeAction.resumeFrom?.studentName ??
                            loggedInName ??
                            studentName
                        : loggedInName ?? studentName
                    )
                  )}
                </b>
                )이 아닙니다. 접속하려면 관리자 비밀번호를 입력해 주세요.
              </p>
            )}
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
              <button
                type="button"
                className="pill-btn"
                onClick={() => {
                  setShowPinModal(false);
                  setPendingTimeAction(null);
                }}
              >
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
