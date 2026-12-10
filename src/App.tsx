import { useCallback, useEffect, useState } from 'react';
import { AdminConsole } from './components/AdminConsole';
import { LandscapeGuard } from './components/LandscapeGuard';
import { StudentKiosk } from './components/StudentKiosk';
import {
  deleteStudentAdmin,
  fetchAllStudents,
  fetchKioskCatalog,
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

  useEffect(() => {
    void (async () => {
      const [s, sess, queue, localStudents, localCatalog] = await Promise.all([
        loadSettings(),
        loadActiveSession(),
        loadSyncQueue(),
        loadLocalStudents(),
        loadLocalCatalog(),
      ]);
      setSettings(s);
      setInitialSession(sess);
      setInitialQueue(queue);
      setStudents(localStudents);
      setCatalog(localCatalog);
      setLoaded(true);
    })();
  }, []);

  const refreshStudents = useCallback(
    async (targetSettings: AppSettings = settings) => {
      setIsRefreshing(true);
      try {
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

  const handleUpdateSettings = async (next: AppSettings) => {
    setSettings(next);
    await saveSettings(next);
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
      <LandscapeGuard />
      {mode === 'STUDENT' ? (
        <StudentKiosk
          settings={settings}
          initialSession={initialSession}
          initialQueue={initialQueue}
          onUpdateSettings={handleUpdateSettings}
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
        />
      )}
    </>
  );
}

export default App;
