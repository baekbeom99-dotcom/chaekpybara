import { useCallback, useEffect, useState } from 'react';
import { AdminConsole } from './components/AdminConsole';
import { StudentKiosk } from './components/StudentKiosk';
import { usePwaManager } from './hooks/usePwaManager';
import {
  deleteStudentAdmin,
  fetchAllStudents,
  fetchEventSettings,
  fetchKioskCatalog,
  flushStoredSyncQueue,
  saveEventSettings,
  saveKioskCatalog,
  saveStudentAdmin,
} from './services/firebaseClient';
import {
  loadActiveSession,
  loadLocalCatalog,
  loadLocalStudents,
  loadSettings,
  loadSyncQueue,
  saveSettings,
} from './services/storage';
import {
  DEFAULT_APP_SETTINGS,
  DEFAULT_KIOSK_PRODUCTS,
  type AppMode,
  type AppSettings,
  type CheckpointPayload,
  type KioskProduct,
  type ReadingSession,
  type StudentRecord,
} from './types/reading';

export function App() {
  const [loaded, setLoaded] = useState(false);
  const [mode, setMode] = useState<AppMode>('STUDENT');
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [initialSession, setInitialSession] = useState<ReadingSession | null>(null);
  const [initialQueue, setInitialQueue] = useState<CheckpointPayload[]>([]);
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [dataSource, setDataSource] = useState<'firebase' | 'local'>('local');
  const [catalog, setCatalog] = useState<KioskProduct[]>(DEFAULT_KIOSK_PRODUCTS);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [homeResetTick, setHomeResetTick] = useState(0);

  const pwa = usePwaManager();

  useEffect(() => {
    void (async () => {
      const [s, sess, queue, localStudents, localCatalog] = await Promise.all([
        loadSettings(),
        loadActiveSession(),
        loadSyncQueue(),
        loadLocalStudents(),
        loadLocalCatalog(),
      ]);
      const syncedSettings = await fetchEventSettings(s.firebaseConfig, s.eventId, s);
      const remainingQueue = await flushStoredSyncQueue(
        syncedSettings.firebaseConfig,
        syncedSettings.eventId
      );
      setSettings(syncedSettings);
      setInitialSession(sess);
      setInitialQueue(remainingQueue.length !== queue.length ? remainingQueue : queue);
      setStudents(localStudents);
      setCatalog(localCatalog);
      setLoaded(true);
    })();
  }, []);

  // Re-sync shared Firebase settings & flush any offline-pending points when tablet regains Wi-Fi or wakes from sleep
  useEffect(() => {
    if (!loaded) return;
    const syncRemoteOnWake = () => {
      void fetchEventSettings(settings.firebaseConfig, settings.eventId, settings).then((merged) => {
        if (
          merged.snapshotWebhookUrl !== settings.snapshotWebhookUrl ||
          merged.snapshotEnabled !== settings.snapshotEnabled ||
          merged.pointsPerMinute !== settings.pointsPerMinute ||
          merged.settingsSchemaVersion !== settings.settingsSchemaVersion
        ) {
          setSettings(merged);
        }
      });
      void flushStoredSyncQueue(settings.firebaseConfig, settings.eventId).then((remaining) => {
        setInitialQueue(remaining);
      });
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncRemoteOnWake();
      }
    };

    window.addEventListener('online', syncRemoteOnWake);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('online', syncRemoteOnWake);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [loaded, settings]);

  const refreshStudents = useCallback(
    async (targetSettings: AppSettings = settings) => {
      setIsRefreshing(true);
      try {
        await flushStoredSyncQueue(targetSettings.firebaseConfig, targetSettings.eventId);
        const res = await fetchAllStudents(targetSettings.firebaseConfig, targetSettings.eventId);
        setStudents(res.students);
        setDataSource(res.source);
      } finally {
        setIsRefreshing(false);
      }
    },
    [settings]
  );

  const refreshCatalog = useCallback(
    async (targetSettings: AppSettings = settings) => {
      setIsRefreshing(true);
      try {
        const res = await fetchKioskCatalog(targetSettings.firebaseConfig, targetSettings.eventId);
        setCatalog(res.items);
      } finally {
        setIsRefreshing(false);
      }
    },
    [settings]
  );

  const openAdminMode = useCallback(() => {
    setMode('ADMIN');
    void Promise.all([refreshStudents(), refreshCatalog()]);
  }, [refreshCatalog, refreshStudents]);

  const exitToHome = useCallback(() => {
    setInitialSession(null);
    setHomeResetTick((prev) => prev + 1);
    setMode('STUDENT');
  }, []);

  const handleUpdateSettings = async (next: AppSettings) => {
    setSettings(next);
    await saveSettings(next);
    await saveEventSettings(next);
  };

  const handleSaveStudent = async (student: StudentRecord) => {
    const res = await saveStudentAdmin(settings.firebaseConfig, settings.eventId, student);
    if (res.ok) {
      setStudents((prev) => {
        const idx = prev.findIndex((s) => s.studentKey === student.studentKey);
        if (idx === -1) return [student, ...prev];
        const copy = [...prev];
        copy[idx] = student;
        return copy;
      });
    }
    return res;
  };

  const handleDeleteStudent = async (studentKey: string) => {
    const res = await deleteStudentAdmin(settings.firebaseConfig, settings.eventId, studentKey);
    if (res.ok) {
      setStudents((prev) => prev.filter((s) => s.studentKey !== studentKey));
    }
    return res;
  };

  const handleSaveCatalog = async (items: KioskProduct[]) => {
    const res = await saveKioskCatalog(settings.firebaseConfig, settings.eventId, items);
    if (res.ok) {
      setCatalog(items);
    }
    return res;
  };

  if (!loaded) {
    return (
      <div className="kiosk-shell" style={{ alignItems: 'center', justifyContent: 'center' }}>
        <p style={{ fontWeight: 700, color: 'var(--ink-muted)' }}>독서행사 키오스크 불러오는 중...</p>
      </div>
    );
  }

  return (
    <>
      {mode === 'STUDENT' ? (
        <StudentKiosk
          settings={settings}
          initialSession={initialSession}
          initialQueue={initialQueue}
          forceOpeningKey={homeResetTick}
          showInstallButton={pwa.showInstallButton}
          onInstallApp={() => void pwa.installApp()}
          onOpenAdminMode={openAdminMode}
        />
      ) : (
        <AdminConsole
          settings={settings}
          students={students}
          catalog={catalog}
          dataSource={dataSource}
          isRefreshing={isRefreshing}
          onRefreshStudents={() => refreshStudents()}
          onRefreshCatalog={() => refreshCatalog()}
          onCatalogUpdated={setCatalog}
          onSaveStudent={handleSaveStudent}
          onDeleteStudent={handleDeleteStudent}
          onSaveCatalog={handleSaveCatalog}
          onSaveSettings={handleUpdateSettings}
          onBackToStudent={() => setMode('STUDENT')}
          onExitToHome={exitToHome}
        />
      )}

      {pwa.showIosGuide && (
        <div className="modal-backdrop" onClick={pwa.closeIosGuide}>
          <div className="modal-card" style={{ maxWidth: 460 }} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: 0, fontSize: '1.3rem' }}>태블릿 홈 화면에 앱 설치하기 (PWA)</h3>
            <p style={{ margin: 0, color: 'var(--ink-muted)', lineHeight: 1.6, fontSize: '0.94rem' }}>
              현재 브라우저에서 자동 설치 창이 지원되지 않거나 이미 설치 대기 중입니다. 아래 순서로 추가하면 전체화면 앱처럼 실행됩니다:
            </p>
            <ol style={{ margin: 0, paddingLeft: 20, lineHeight: 1.7, fontSize: '0.94rem' }}>
              <li>
                <b>아이패드(Safari):</b> 상단 공유 버튼(<code>□↑</code>) → <b>홈 화면에 추가</b>
              </li>
              <li>
                <b>안드로이드(Chrome):</b> 우측 상단 메뉴(<code>⋮</code>) → <b>앱 설치</b> 또는 <b>홈 화면에 추가</b>
              </li>
            </ol>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="button" className="pill-btn pill-btn--primary" onClick={pwa.closeIosGuide}>
                확인
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export default App;
