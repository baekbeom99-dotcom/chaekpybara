import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  ArrowLeft,
  Camera,
  Check,
  Clock,
  Copy,
  Database,
  Download,
  History,
  Plus,
  QrCode,
  RefreshCw,
  Save,
  Search,
  Send,
  ShoppingCart,
  SlidersHorizontal,
  Store,
  Trash2,
  Users,
} from 'lucide-react';
import { DRIVE_SNAPSHOT_SCRIPT_TEMPLATE } from '../constants/driveSnapshotScript';
import { encodeSharedConfig } from '../core/configQr';
import { formatDuration } from '../core/sessionMachine';
import {
  adjustStudentStats,
  createEmptyStudentRecord,
  getStudentTodayEarnedPoints,
  isStudentCurrentlyActive,
  normalizeStudentKey,
} from '../core/studentLedger';
import {
  isValidFirebaseConfig,
  parseFirebaseConfigInput,
  testFirebaseConnection,
} from '../services/firebaseClient';
import { uploadSnapshotToDrive } from '../services/driveSnapshotClient';
import type { AppSettings, KioskProduct, StudentRecord } from '../types/reading';
import { ReadingMascot } from './CuteMascots';
import { KioskStorefront } from './KioskStorefront';

interface AdminConsoleProps {
  settings: AppSettings;
  students: StudentRecord[];
  catalog: KioskProduct[];
  dataSource: 'firebase' | 'local';
  isRefreshing: boolean;
  onRefreshStudents: () => Promise<void>;
  onRefreshCatalog: () => Promise<void>;
  onCatalogUpdated: (next: KioskProduct[]) => void;
  onSaveStudent: (student: StudentRecord) => Promise<{ ok: boolean; error?: string }>;
  onDeleteStudent: (studentKey: string) => Promise<{ ok: boolean; error?: string }>;
  onSaveCatalog: (items: KioskProduct[]) => Promise<{ ok: boolean; error?: string }>;
  onSaveSettings: (next: AppSettings) => Promise<void>;
  onBackToStudent: () => void;
  onExitToHome?: () => void;
}

type AdminTab = 'STUDENTS' | 'KIOSK' | 'CATALOG' | 'SNAPSHOT' | 'FIREBASE';

export function AdminConsole({
  settings,
  students,
  catalog,
  dataSource,
  isRefreshing,
  onRefreshStudents,
  onRefreshCatalog,
  onCatalogUpdated,
  onSaveStudent,
  onDeleteStudent,
  onSaveCatalog,
  onSaveSettings,
  onBackToStudent,
  onExitToHome,
}: AdminConsoleProps) {
  const [tab, setTab] = useState<AdminTab>('STUDENTS');
  const [searchQuery, setSearchQuery] = useState('');
  const [onlyActiveFilter, setOnlyActiveFilter] = useState(false);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [editMinutes, setEditMinutes] = useState(0);
  const [editSeconds, setEditSeconds] = useState(0);
  const [editEarned, setEditEarned] = useState(0);
  const [editSpent, setEditSpent] = useState(0);
  const [studentMsg, setStudentMsg] = useState<string | null>(null);
  const [showAddStudent, setShowAddStudent] = useState(false);
  const [newStudentName, setNewStudentName] = useState('');

  // Catalog draft
  const [catalogDraft, setCatalogDraft] = useState<KioskProduct[]>(catalog);
  const [newProdEmoji, setNewProdEmoji] = useState('🎈');
  const [newProdName, setNewProdName] = useState('');
  const [newProdPrice, setNewProdPrice] = useState(10);
  const [newProdStock, setNewProdStock] = useState(15);
  const [catalogSavedMsg, setCatalogSavedMsg] = useState<string | null>(null);

  // Settings & Firebase draft
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [firebasePaste, setFirebasePaste] = useState('');
  const [fbTestMsg, setFbTestMsg] = useState<string | null>(null);
  const [snapTestMsg, setSnapTestMsg] = useState<string | null>(null);
  const [copiedDriveScript, setCopiedDriveScript] = useState(false);
  const [configQrUrl, setConfigQrUrl] = useState('');
  const [settingsSavedMsg, setSettingsSavedMsg] = useState(false);
  const [extraStudentName, setExtraStudentName] = useState('');
  const [extraStudentStart, setExtraStudentStart] = useState('16:40');
  const [extraStudentEnd, setExtraStudentEnd] = useState('08:00');

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  useEffect(() => {
    setCatalogDraft(catalog);
  }, [catalog]);

  useEffect(() => {
    if (tab !== 'FIREBASE') return;
    let active = true;
    void (async () => {
      const url = await QRCode.toDataURL(encodeSharedConfig(draft), { width: 205, margin: 2 });
      if (active) setConfigQrUrl(url);
    })();
    return () => {
      active = false;
    };
  }, [draft, tab]);

  const nowMs = Date.now();
  const nowDate = new Date(nowMs);

  // Periodic background refresh while Admin STUDENTS tab is open so active readers stay up to date
  useEffect(() => {
    if (tab !== 'STUDENTS' || selectedKey || showAddStudent) return;
    const timer = window.setInterval(() => {
      void onRefreshStudents();
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [onRefreshStudents, selectedKey, showAddStudent, tab]);

  const activeStudents = useMemo(
    () => students.filter((s) => isStudentCurrentlyActive(s)),
    [students]
  );

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return students.filter((s) => {
      if (onlyActiveFilter && !isStudentCurrentlyActive(s)) return false;
      if (q && !s.studentName.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [onlyActiveFilter, searchQuery, students]);

  const selectedStudent = useMemo(
    () => students.find((s) => s.studentKey === selectedKey) ?? null,
    [selectedKey, students]
  );

  const totalBalance = useMemo(
    () => students.reduce((acc, s) => acc + (s.earnedPoints - s.spentPoints), 0),
    [students]
  );

  const totalTodayEarned = useMemo(
    () => students.reduce((acc, s) => acc + getStudentTodayEarnedPoints(s), 0),
    [students]
  );

  const totalReadingSec = useMemo(
    () => students.reduce((acc, s) => acc + s.activeReadingSec, 0),
    [students]
  );

  const openStudentEditor = (student: StudentRecord) => {
    setSelectedKey(student.studentKey);
    setEditMinutes(Math.floor(student.activeReadingSec / 60));
    setEditSeconds(student.activeReadingSec % 60);
    setEditEarned(student.earnedPoints);
    setEditSpent(student.spentPoints);
    setStudentMsg(null);
  };

  const handleSaveStudentChanges = async () => {
    if (!selectedStudent) return;
    const totalSec = Math.max(0, editMinutes * 60 + editSeconds);
    const updated = adjustStudentStats(
      selectedStudent,
      {
        activeReadingSec: totalSec,
        earnedPoints: editEarned,
        spentPoints: editSpent,
      },
      new Date().toISOString()
    );
    const res = await onSaveStudent(updated);
    setStudentMsg(res.ok ? '저장되었습니다!' : `저장 실패: ${res.error}`);
  };

  const handleDeleteSelectedStudent = async () => {
    if (!selectedStudent) return;
    const res = await onDeleteStudent(selectedStudent.studentKey);
    if (res.ok) {
      setSelectedKey(null);
    } else {
      setStudentMsg(`삭제 실패: ${res.error}`);
    }
  };

  const handleCreateStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newStudentName.trim();
    if (!trimmed) return;
    const key = normalizeStudentKey(trimmed);
    const existing = students.find((s) => s.studentKey === key);
    if (existing) {
      setShowAddStudent(false);
      setNewStudentName('');
      openStudentEditor(existing);
      return;
    }
    const created = createEmptyStudentRecord(trimmed, new Date().toISOString());
    await onSaveStudent(created);
    setShowAddStudent(false);
    setNewStudentName('');
    openStudentEditor(created);
  };

  const handleAddCatalogProduct = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProdName.trim()) return;
    const next: KioskProduct = {
      id: `prod-${Date.now().toString(36)}`,
      name: newProdName.trim(),
      price: Math.max(1, Number(newProdPrice) || 1),
      stock: Math.max(0, Number(newProdStock) || 0),
      emoji: newProdEmoji.trim() || '🎁',
      enabled: true,
    };
    setCatalogDraft((prev) => [...prev, next]);
    setNewProdName('');
  };

  const handleSaveCatalogAll = async () => {
    const res = await onSaveCatalog(catalogDraft);
    setCatalogSavedMsg(res.ok ? '키오스크 메뉴판이 저장되었습니다!' : `저장 실패: ${res.error}`);
    window.setTimeout(() => setCatalogSavedMsg(null), 2500);
  };

  const handleApplyFirebasePaste = () => {
    const parsed = parseFirebaseConfigInput(firebasePaste);
    if (!parsed) {
      setFbTestMsg('유효한 Firebase 설정(apiKey, projectId, appId 포함)을 찾을 수 없습니다.');
      return;
    }
    setDraft((prev) => ({ ...prev, firebaseConfig: parsed }));
    setFbTestMsg(`설정 추출 완료! 프로젝트 ID: ${parsed.projectId} (저장하기를 눌러 적용하세요)`);
  };

  const handleTestFirebase = async () => {
    setFbTestMsg('Firebase 연결 확인 중...');
    const res = await testFirebaseConnection(draft.firebaseConfig, draft.eventId);
    setFbTestMsg(res.message);
  };

  const handleTestSnapshotUpload = async () => {
    setSnapTestMsg('Google Drive 스냅샷 테스트 업로드 중...');
    // Tiny 1x1 white JPEG base64 for connection test
    const tinyJpgBase64 =
      '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
    const res = await uploadSnapshotToDrive(
      draft.snapshotWebhookUrl,
      {
        eventId: draft.eventId,
        studentName: '연결테스트',
        sessionId: 'TEST',
        status: 'READING',
        capturedAt: new Date().toISOString(),
        imageBase64: tinyJpgBase64,
      },
      { allowNoCorsFallback: false }
    );
    if (res.ok) {
      const nextDraft = {
        ...draft,
        snapshotEnabled: true,
      };
      setDraft(nextDraft);
      await onSaveSettings(nextDraft);
      setSnapTestMsg('성공! Google Drive 저장 및 Firebase 전체 태블릿 설정 반영까지 완료되었습니다.');
    } else {
      setSnapTestMsg(`업로드 실패: ${res.error ?? 'URL과 배포 권한("모든 사용자")을 확인하세요.'}`);
    }
  };

  const handleSaveAllSettings = async () => {
    await onSaveSettings(draft);
    setSettingsSavedMsg(true);
    window.setTimeout(() => setSettingsSavedMsg(false), 2000);
  };

  const handleExportCsv = () => {
    const header = '학생이름,활동상태,독서시간(초),오늘적립(P),누적포인트,사용포인트,잔여포인트,최고소음,최근갱신\n';
    const rows = students
      .map(
        (s) =>
          `${s.studentName},${isStudentCurrentlyActive(s) ? (s.activeStatus === 'PAUSED_AWAY' ? '자리이탈' : '독서중') : '종료'},${s.activeReadingSec},${getStudentTodayEarnedPoints(s)},${s.earnedPoints},${s.spentPoints},${s.earnedPoints - s.spentPoints},${s.peakNoise},${s.updatedAt}`
      )
      .join('\n');
    const blob = new Blob(['\uFEFF' + header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `reading-admin-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const fbCfg = draft.firebaseConfig ?? { apiKey: '', authDomain: '', projectId: '', appId: '' };

  return (
    <div className="kiosk-shell kiosk-shell--scrollable">
      {tab === 'KIOSK' ? (
        <header className="kiosk-exit-bar">
          <button
            type="button"
            className="pill-btn"
            onClick={() => (onExitToHome ? onExitToHome() : onBackToStudent())}
          >
            <ArrowLeft size={15} /> 나가기
          </button>
        </header>
      ) : (
        <header className="admin-header">
          <div className="admin-header-top">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <button type="button" className="pill-btn" onClick={onBackToStudent}>
                <ArrowLeft size={16} /> 학생 화면
              </button>
              <strong style={{ fontSize: '1.1rem' }}>관리자 모드</strong>
            </div>
            <span className="cute-badge-chip">
              {dataSource === 'firebase' ? 'Firebase 연동됨' : '로컬 모드'} · 학생 {students.length}명
            </span>
          </div>

          <nav className="teacher-tabs" aria-label="관리자 메뉴">
            <button
              type="button"
              className={`teacher-tab ${tab === 'STUDENTS' ? 'teacher-tab--active' : ''}`}
              onClick={() => setTab('STUDENTS')}
            >
              <Users size={15} />
              <span>학생 현황</span>
            </button>
            <button
              type="button"
              className="teacher-tab"
              onClick={() => setTab('KIOSK')}
            >
              <ShoppingCart size={15} />
              <span>키오스크 결제</span>
            </button>
            <button
              type="button"
              className={`teacher-tab ${tab === 'CATALOG' ? 'teacher-tab--active' : ''}`}
              onClick={() => setTab('CATALOG')}
            >
              <Store size={15} />
              <span>상품 관리</span>
            </button>
            <button
              type="button"
              className={`teacher-tab ${tab === 'SNAPSHOT' ? 'teacher-tab--active' : ''}`}
              onClick={() => setTab('SNAPSHOT')}
            >
              <Camera size={15} />
              <span>Drive 스냅샷</span>
            </button>
            <button
              type="button"
              className={`teacher-tab ${tab === 'FIREBASE' ? 'teacher-tab--active' : ''}`}
              onClick={() => setTab('FIREBASE')}
            >
              <Database size={15} />
              <span>Firebase · 설정</span>
            </button>
          </nav>
        </header>
      )}

      {tab === 'KIOSK' && (
        <KioskStorefront
          embedded
          settings={settings}
          catalog={catalog}
          isRefreshing={isRefreshing}
          onRefreshCatalog={onRefreshCatalog}
          onCatalogUpdated={(nextCatalog) => {
            onCatalogUpdated(nextCatalog);
            void onRefreshStudents();
          }}
        />
      )}

      {tab === 'STUDENTS' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div className="kiosk-toolbar">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: '1 1 260px', maxWidth: 380 }}>
              <div style={{ position: 'relative', flex: 1 }}>
                <Search
                  size={17}
                  color="#5d6781"
                  style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)' }}
                />
                <input
                  type="text"
                  className="text-input"
                  style={{ paddingLeft: 40 }}
                  placeholder="학생 이름 검색..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>
            </div>

            <div className="kiosk-stats-bar">
              <button
                type="button"
                className={`pill-btn ${onlyActiveFilter ? 'pill-btn--primary' : ''}`}
                onClick={() => setOnlyActiveFilter((prev) => !prev)}
              >
                <span className={`live-dot ${activeStudents.length > 0 ? 'live-dot--on' : ''}`} />
                지금 활동 중 <b>{activeStudents.length}명</b>
              </button>
              <div className="kiosk-kpi-pill">
                오늘 적립 <b style={{ color: '#14966a' }}>{totalTodayEarned} P</b>
              </div>
              <div className="kiosk-kpi-pill">
                저장소 <b>{dataSource === 'firebase' ? 'Firebase' : '로컬'}</b>
              </div>
              <div className="kiosk-kpi-pill">
                학생 <b>{students.length}명</b>
              </div>
              <div className="kiosk-kpi-pill">
                총 독서 <b>{formatDuration(totalReadingSec * 1000)}</b>
              </div>
              <div className="kiosk-kpi-pill">
                잔여 포인트 <b>{totalBalance} P</b>
              </div>
              <button
                type="button"
                className="pill-btn"
                disabled={isRefreshing}
                onClick={() => void onRefreshStudents()}
              >
                <RefreshCw size={15} /> {isRefreshing ? '조회 중...' : '새로고침'}
              </button>
              <button type="button" className="pill-btn pill-btn--primary" onClick={() => setShowAddStudent(true)}>
                <Plus size={15} /> 학생 추가
              </button>
              <button type="button" className="pill-btn" onClick={handleExportCsv}>
                <Download size={15} /> CSV
              </button>
            </div>
          </div>

          <section className="active-readers-banner" aria-label="지금 활동 중인 학생">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: '0.96rem' }}>
                <span className={`live-dot ${activeStudents.length > 0 ? 'live-dot--on' : ''}`} />
                지금 활동 중인 학생 ({activeStudents.length}명)
              </strong>
              <span style={{ fontSize: '0.8rem', color: 'var(--ink-muted)', fontWeight: 600 }}>
                최근 4분 이내 시작·독서 중 상태 기준 (30초마다 자동 갱신)
              </span>
            </div>
            {activeStudents.length === 0 ? (
              <div style={{ fontSize: '0.86rem', color: 'var(--ink-muted)', fontWeight: 600 }}>
                현재 활동 중인 학생이 없습니다.
              </div>
            ) : (
              <div className="active-readers-chips">
                {activeStudents.map((s) => {
                  const away = s.activeStatus === 'PAUSED_AWAY';
                  return (
                    <button
                      key={`active-${s.studentKey}`}
                      type="button"
                      className={`pill-btn ${away ? 'pill-btn--danger' : 'pill-btn--primary'}`}
                      style={{ padding: '6px 13px', fontSize: '0.85rem' }}
                      onClick={() => openStudentEditor(s)}
                    >
                      <span>{s.studentName}</span>
                      <span style={{ opacity: 0.9 }}>
                        {away ? '자리 이탈' : '독서 중'} · +{getStudentTodayEarnedPoints(s, nowDate)}P
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {filteredStudents.length === 0 ? (
            <section className="panel-card" style={{ alignItems: 'center', textAlign: 'center', padding: '40px 28px' }}>
              <ReadingMascot mood="happy" size={84} />
              <h3 style={{ margin: 0, fontSize: '1.35rem' }}>
                {onlyActiveFilter
                  ? '지금 활동 중인 학생이 없어요'
                  : students.length === 0
                    ? '아직 등록된 학생 데이터가 없어요'
                    : '검색된 학생이 없어요'}
              </h3>
              <p style={{ margin: 0, color: 'var(--ink-muted)', maxWidth: 460 }}>
                학생이 독서를 마치면 자동으로 기록되며, 위 <b>[+ 학생 추가]</b> 버튼으로 직접 학생을 등록·관리할 수도 있어요.
              </p>
            </section>
          ) : (
            <div className="student-wallet-grid">
              {filteredStudents.map((student) => {
                const balance = student.earnedPoints - student.spentPoints;
                const isActive = isStudentCurrentlyActive(student, nowMs);
                const isAway = isActive && student.activeStatus === 'PAUSED_AWAY';
                const todayEarned = getStudentTodayEarnedPoints(student, nowDate);
                return (
                  <button
                    key={student.studentKey}
                    type="button"
                    className={`student-wallet-card ${isActive ? 'student-wallet-card--active' : ''}`}
                    onClick={() => openStudentEditor(student)}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: 6, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: '1.2rem' }}>{student.studentName}</strong>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        {isActive && (
                          <span
                            className="cute-badge-chip"
                            style={{
                              background: isAway ? '#ffe0e4' : '#d6f5e8',
                              color: isAway ? '#c81e1e' : '#0e6f4e',
                            }}
                          >
                            {isAway ? '자리 이탈' : '독서 중'}
                          </span>
                        )}
                        <span className="cute-badge-chip">
                          <Clock size={12} /> {formatDuration(student.activeReadingSec * 1000)}
                        </span>
                      </div>
                    </div>
                    <div className="wallet-balance">{balance} P</div>
                    <div className="wallet-subrow">
                      <span style={{ color: '#14966a' }}>오늘 적립 +{todayEarned}P</span>
                      <span>누적 {student.earnedPoints}P · 사용 {student.spentPoints}P</span>
                    </div>
                    <div className="wallet-subrow" style={{ fontSize: '0.78rem' }}>
                      <span>구매 내역 {student.spendHistory.length}건</span>
                      <span>터치하여 시간·포인트 수정</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {tab === 'CATALOG' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <section className="panel-card" style={{ gap: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.3rem' }}>키오스크 메뉴판 상품 등록 & 수량 관리</h3>
                <span style={{ fontSize: '0.86rem', color: 'var(--ink-muted)' }}>
                  단일 문서(`meta/catalog`)로 저장되어 키오스크가 열릴 때 최소 1회만 읽습니다.
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                {catalogSavedMsg && (
                  <span style={{ color: '#14966a', fontWeight: 700, fontSize: '0.9rem' }}>
                    {catalogSavedMsg}
                  </span>
                )}
                <button type="button" className="pill-btn pill-btn--primary" onClick={() => void handleSaveCatalogAll()}>
                  <Save size={16} /> 메뉴판 저장
                </button>
              </div>
            </div>

            <form
              onSubmit={handleAddCatalogProduct}
              className="catalog-add-form"
            >
              <div className="field-group">
                <label className="field-label">이모지</label>
                <input
                  className="text-input"
                  value={newProdEmoji}
                  onChange={(e) => setNewProdEmoji(e.target.value)}
                />
              </div>
              <div className="field-group">
                <label className="field-label">새 상품명</label>
                <input
                  className="text-input"
                  placeholder="예: 보물 지우개"
                  value={newProdName}
                  onChange={(e) => setNewProdName(e.target.value)}
                />
              </div>
              <div className="field-group">
                <label className="field-label">가격 (P)</label>
                <input
                  type="number"
                  min={1}
                  className="text-input"
                  value={newProdPrice}
                  onChange={(e) => setNewProdPrice(Number(e.target.value))}
                />
              </div>
              <div className="field-group">
                <label className="field-label">수량</label>
                <input
                  type="number"
                  min={0}
                  className="text-input"
                  value={newProdStock}
                  onChange={(e) => setNewProdStock(Number(e.target.value))}
                />
              </div>
              <button type="submit" className="pill-btn pill-btn--pink catalog-add-submit" style={{ height: 48 }}>
                <Plus size={16} /> 추가
              </button>
            </form>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {catalogDraft.map((item, idx) => (
                <div key={item.id} className="catalog-edit-row">
                  <input
                    className="text-input catalog-emoji-input"
                    aria-label={`${item.name} 이모지`}
                    value={item.emoji}
                    onChange={(e) => {
                      const next = [...catalogDraft];
                      next[idx] = { ...item, emoji: e.target.value };
                      setCatalogDraft(next);
                    }}
                  />
                  <input
                    className="text-input catalog-name-input"
                    aria-label={`${item.name} 상품명`}
                    value={item.name}
                    onChange={(e) => {
                      const next = [...catalogDraft];
                      next[idx] = { ...item, name: e.target.value };
                      setCatalogDraft(next);
                    }}
                  />
                  <div className="catalog-edit-controls">
                    <div className="catalog-num-group">
                      <input
                        type="number"
                        min={1}
                        aria-label={`${item.name} 가격`}
                        className="text-input"
                        value={item.price}
                        onChange={(e) => {
                          const next = [...catalogDraft];
                          next[idx] = { ...item, price: Math.max(1, Number(e.target.value)) };
                          setCatalogDraft(next);
                        }}
                      />
                      <span className="field-label">P</span>
                    </div>
                    <div className="catalog-num-group">
                      <input
                        type="number"
                        min={0}
                        aria-label={`${item.name} 수량`}
                        className="text-input"
                        value={item.stock}
                        onChange={(e) => {
                          const next = [...catalogDraft];
                          next[idx] = { ...item, stock: Math.max(0, Number(e.target.value)) };
                          setCatalogDraft(next);
                        }}
                      />
                      <span className="field-label">개</span>
                    </div>
                    <div className="catalog-edit-actions">
                      <button
                        type="button"
                        className="pill-btn"
                        style={item.comingSoon ? { background: '#fff3cc', color: '#9c4a00' } : undefined}
                        onClick={() => {
                          const next = [...catalogDraft];
                          next[idx] = { ...item, comingSoon: !item.comingSoon };
                          setCatalogDraft(next);
                        }}
                      >
                        {item.comingSoon ? '입고예정' : '판매가능'}
                      </button>
                      <button
                        type="button"
                        className={`pill-btn ${item.enabled ? 'pill-btn--primary' : ''}`}
                        onClick={() => {
                          const next = [...catalogDraft];
                          next[idx] = { ...item, enabled: !item.enabled };
                          setCatalogDraft(next);
                        }}
                      >
                        {item.enabled ? '노출' : '숨김'}
                      </button>
                      <button
                        type="button"
                        className="pill-btn"
                        aria-label={`${item.name} 삭제`}
                        onClick={() => setCatalogDraft(catalogDraft.filter((p) => p.id !== item.id))}
                      >
                        <Trash2 size={15} color="#ef4444" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {tab === 'SNAPSHOT' && (
        <div className="center-stage">
          <section className="panel-card" style={{ justifyContent: 'flex-start' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '1.35rem' }}>Google Drive 스냅샷 자동 업로드</h3>
              <p style={{ margin: '6px 0 0', fontSize: '0.9rem', color: 'var(--ink-muted)', lineHeight: 1.55 }}>
                학생 카메라가 작동하는 동안 주기적으로 저용량 JPEG(`480×360`) 스냅샷을 촬영해 교사 Google Drive의 `독서행사_스냅샷` 폴더에 저장합니다. (저장 시 Firebase를 통해 모든 태블릿에 자동 적용됩니다)
              </p>
            </div>

            <div
              className={`notice-banner ${
                draft.snapshotEnabled && draft.snapshotWebhookUrl.trim()
                  ? 'notice-banner--quiet'
                  : 'notice-banner--warn'
              }`}
              style={{ fontSize: '0.86rem' }}
            >
              {!draft.snapshotWebhookUrl.trim()
                ? '현재 상태: Google Apps Script 웹 앱 URL이 비어 있어 스냅샷이 저장되지 않습니다.'
                : !draft.snapshotEnabled
                  ? '현재 상태: URL은 입력되었지만 [업로드 활성화] 체크가 꺼져 있습니다.'
                  : `현재 상태: 활성화됨 (${Math.max(15, draft.snapshotIntervalSec)}초마다 업로드 · 저장 시 모든 태블릿 공유)`}
            </div>

            <div className="stat-tile" style={{ gap: 12 }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 10, fontWeight: 700, fontSize: '0.96rem', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={draft.snapshotEnabled}
                  onChange={(e) => setDraft({ ...draft, snapshotEnabled: e.target.checked })}
                />
                독서 중 주기적 스냅샷 업로드 활성화
              </label>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span className="field-label">촬영 주기(초, 최소 15초)</span>
                <input
                  type="number"
                  min={15}
                  className="text-input"
                  style={{ width: 110, padding: '8px 12px' }}
                  value={draft.snapshotIntervalSec}
                  onChange={(e) =>
                    setDraft({ ...draft, snapshotIntervalSec: Math.max(15, Number(e.target.value) || 60) })
                  }
                />
              </div>
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="drive-webhook-url">
                Google Drive Apps Script 웹 앱 URL
              </label>
              <input
                id="drive-webhook-url"
                type="url"
                className="text-input"
                placeholder="https://script.google.com/macros/s/.../exec"
                value={draft.snapshotWebhookUrl}
                onChange={(e) => {
                  const val = e.target.value;
                  setDraft({
                    ...draft,
                    snapshotWebhookUrl: val,
                    snapshotEnabled: val.trim().startsWith('https://') ? true : draft.snapshotEnabled,
                  });
                }}
              />
            </div>

            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              <button type="button" className="pill-btn pill-btn--primary" onClick={() => void handleSaveAllSettings()}>
                <Save size={15} /> 스냅샷 설정 저장
              </button>
              <button type="button" className="pill-btn" onClick={() => void handleTestSnapshotUpload()}>
                <Send size={15} /> Drive 연결 테스트
              </button>
              {settingsSavedMsg && <span style={{ color: '#14966a', fontWeight: 700 }}>저장 완료!</span>}
            </div>

            {snapTestMsg && (
              <div className={`notice-banner ${snapTestMsg.includes('성공') ? 'notice-banner--quiet' : 'notice-banner--warn'}`}>
                {snapTestMsg}
              </div>
            )}
          </section>

          <section className="panel-card" style={{ justifyContent: 'flex-start' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
              <h3 style={{ margin: 0, fontSize: '1.25rem' }}>Google Apps Script 설치 코드</h3>
              <button
                type="button"
                className="pill-btn pill-btn--pink"
                onClick={() => {
                  void navigator.clipboard.writeText(DRIVE_SNAPSHOT_SCRIPT_TEMPLATE);
                  setCopiedDriveScript(true);
                  window.setTimeout(() => setCopiedDriveScript(false), 2000);
                }}
              >
                {copiedDriveScript ? <Check size={15} /> : <Copy size={15} />}
                {copiedDriveScript ? '복사됨!' : 'Code.gs 복사'}
              </button>
            </div>

            <ol style={{ margin: 0, paddingLeft: 20, lineHeight: 1.6, fontSize: '0.9rem', color: 'var(--ink-primary)' }}>
              <li>Google Drive에서 <b>새로 만들기 → 더보기 → Google Apps Script</b>를 엽니다.</li>
              <li>오른쪽 위 <b>[Code.gs 복사]</b> 버튼으로 아래 코드를 복사해 붙여넣고 저장합니다.</li>
              <li><b>배포 → 새 배포 → 웹 앱</b> (액세스 권한: <b>모든 사용자</b>)으로 배포한 URL을 왼쪽 입력칸에 넣으세요.</li>
            </ol>

            <pre className="code-block" style={{ maxHeight: 320 }}>{DRIVE_SNAPSHOT_SCRIPT_TEMPLATE}</pre>
          </section>
        </div>
      )}

      {tab === 'FIREBASE' && (
        <div className="center-stage">
          <section className="panel-card" style={{ justifyContent: 'flex-start' }}>
            <div className="stat-tile" style={{ gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1.15rem' }}>포인트 적립 허용 시간 설정</h3>
                  <span style={{ fontSize: '0.82rem', color: 'var(--ink-muted)', fontWeight: 600 }}>
                    설정한 시간 외에는 관리자 비밀번호를 입력해야 학생 화면 접속이 가능합니다.
                  </span>
                </div>
                <button
                  type="button"
                  className="pill-btn"
                  onClick={() =>
                    setDraft({
                      ...draft,
                      allowedReadingWindows: [
                        ...draft.allowedReadingWindows,
                        { start: '14:00', end: '15:00' },
                      ],
                    })
                  }
                >
                  <Plus size={14} /> 시간 구간 추가
                </button>
              </div>

              {draft.allowedReadingWindows.length === 0 ? (
                <div className="notice-banner notice-banner--quiet" style={{ fontSize: '0.84rem' }}>
                  등록된 시간 제한이 없습니다 (상시 적립 허용).
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {draft.allowedReadingWindows.map((win, idx) => (
                    <div key={idx} className="schedule-window-row">
                      <span className="field-label" style={{ minWidth: 52 }}>
                        구간 {idx + 1}
                      </span>
                      <input
                        type="time"
                        aria-label={`허용 시간 ${idx + 1} 시작`}
                        className="text-input"
                        value={win.start}
                        onChange={(e) => {
                          const next = [...draft.allowedReadingWindows];
                          next[idx] = { ...win, start: e.target.value };
                          setDraft({ ...draft, allowedReadingWindows: next });
                        }}
                      />
                      <span style={{ fontWeight: 700 }}>~</span>
                      <input
                        type="time"
                        aria-label={`허용 시간 ${idx + 1} 종료`}
                        className="text-input"
                        value={win.end}
                        onChange={(e) => {
                          const next = [...draft.allowedReadingWindows];
                          next[idx] = { ...win, end: e.target.value };
                          setDraft({ ...draft, allowedReadingWindows: next });
                        }}
                      />
                      <button
                        type="button"
                        className="pill-btn"
                        aria-label={`허용 시간 ${idx + 1} 삭제`}
                        onClick={() =>
                          setDraft({
                            ...draft,
                            allowedReadingWindows: draft.allowedReadingWindows.filter((_, i) => i !== idx),
                          })
                        }
                      >
                        <Trash2 size={14} color="#ef4444" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div
                style={{
                  borderTop: '1px dashed rgba(45, 42, 68, 0.14)',
                  paddingTop: 12,
                  marginTop: 4,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div>
                  <h4 style={{ margin: 0, fontSize: '0.98rem' }}>학생별 추가 허용 시간</h4>
                  <span style={{ fontSize: '0.8rem', color: 'var(--ink-muted)', fontWeight: 600 }}>
                    종료 시각이 시작보다 빠르면 다음날까지(야간) 자동 허용됩니다. 변경 후 아래 설정 저장을 눌러주세요.
                  </span>
                </div>

                {Object.entries(draft.studentAllowedReadingWindows ?? {}).map(([name, wins]) =>
                  wins.map((win, idx) => (
                    <div key={`${name}-${idx}`} className="schedule-window-row">
                      <span className="field-label" style={{ minWidth: 64 }}>
                        {name}
                      </span>
                      <input
                        type="time"
                        aria-label={`${name} 추가 허용 시간 ${idx + 1} 시작`}
                        className="text-input"
                        value={win.start}
                        onChange={(e) => {
                          const current = { ...(draft.studentAllowedReadingWindows ?? {}) };
                          const updated = [...(current[name] ?? [])];
                          updated[idx] = { ...win, start: e.target.value };
                          current[name] = updated;
                          setDraft({ ...draft, studentAllowedReadingWindows: current });
                        }}
                      />
                      <span style={{ fontWeight: 700 }}>
                        {win.end < win.start ? '~ 다음날' : '~'}
                      </span>
                      <input
                        type="time"
                        aria-label={`${name} 추가 허용 시간 ${idx + 1} 종료`}
                        className="text-input"
                        value={win.end}
                        onChange={(e) => {
                          const current = { ...(draft.studentAllowedReadingWindows ?? {}) };
                          const updated = [...(current[name] ?? [])];
                          updated[idx] = { ...win, end: e.target.value };
                          current[name] = updated;
                          setDraft({ ...draft, studentAllowedReadingWindows: current });
                        }}
                      />
                      <button
                        type="button"
                        className="pill-btn"
                        aria-label={`${name} 추가 허용 시간 ${idx + 1} 삭제`}
                        onClick={() => {
                          const current = { ...(draft.studentAllowedReadingWindows ?? {}) };
                          const remaining = (current[name] ?? []).filter((_, i) => i !== idx);
                          if (remaining.length === 0) {
                            delete current[name];
                          } else {
                            current[name] = remaining;
                          }
                          setDraft({ ...draft, studentAllowedReadingWindows: current });
                        }}
                      >
                        <Trash2 size={14} color="#ef4444" />
                      </button>
                    </div>
                  ))
                )}

                <div className="schedule-window-row">
                  <input
                    type="text"
                    className="text-input"
                    style={{ maxWidth: 110 }}
                    placeholder="학생 이름"
                    value={extraStudentName}
                    onChange={(e) => setExtraStudentName(e.target.value)}
                  />
                  <input
                    type="time"
                    className="text-input"
                    aria-label="새 학생 허용 시작 시각"
                    value={extraStudentStart}
                    onChange={(e) => setExtraStudentStart(e.target.value)}
                  />
                  <span style={{ fontWeight: 700 }}>
                    {extraStudentEnd < extraStudentStart ? '~ 다음날' : '~'}
                  </span>
                  <input
                    type="time"
                    className="text-input"
                    aria-label="새 학생 허용 종료 시각"
                    value={extraStudentEnd}
                    onChange={(e) => setExtraStudentEnd(e.target.value)}
                  />
                  <button
                    type="button"
                    className="pill-btn"
                    onClick={() => {
                      const trimmed = extraStudentName.trim();
                      if (!trimmed) return;
                      const current = { ...(draft.studentAllowedReadingWindows ?? {}) };
                      current[trimmed] = [
                        ...(current[trimmed] ?? []),
                        { start: extraStudentStart, end: extraStudentEnd },
                      ];
                      setDraft({ ...draft, studentAllowedReadingWindows: current });
                      setExtraStudentName('');
                    }}
                  >
                    <Plus size={14} /> 학생 추가
                  </button>
                </div>
              </div>
            </div>

            <h3 style={{ margin: 0 }}>Firebase Firestore 연결 & 행사 설정</h3>
            <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--ink-muted)', lineHeight: 1.55 }}>
              Firebase 콘솔 → 프로젝트 설정 → 웹 앱 추가에서 받은 <code>firebaseConfig</code> 코드 전체를 아래에 붙여넣으면 자동 입력됩니다. (상시 리스너 없이 종료·결제·긴 주기 체크포인트 시에만 최소 전송합니다)
            </p>

            <div className="field-group">
              <label className="field-label">firebaseConfig 빠른 붙여넣기 (JSON 또는 JS 코드)</label>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'stretch' }}>
                <textarea
                  rows={3}
                  className="text-input"
                  style={{ flex: '1 1 220px' }}
                  placeholder={`const firebaseConfig = {\n  apiKey: "...",\n  projectId: "...",\n  appId: "..."\n};`}
                  value={firebasePaste}
                  onChange={(e) => setFirebasePaste(e.target.value)}
                />
                <button type="button" className="pill-btn" onClick={handleApplyFirebasePaste}>
                  자동 추출
                </button>
              </div>
            </div>

            <div className="admin-form-grid-2">
              <div className="field-group">
                <label className="field-label">projectId</label>
                <input
                  className="text-input"
                  value={fbCfg.projectId}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      firebaseConfig: { ...fbCfg, projectId: e.target.value },
                    })
                  }
                />
              </div>
              <div className="field-group">
                <label className="field-label">apiKey</label>
                <input
                  className="text-input"
                  value={fbCfg.apiKey}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      firebaseConfig: { ...fbCfg, apiKey: e.target.value },
                    })
                  }
                />
              </div>
              <div className="field-group">
                <label className="field-label">appId</label>
                <input
                  className="text-input"
                  value={fbCfg.appId}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      firebaseConfig: { ...fbCfg, appId: e.target.value },
                    })
                  }
                />
              </div>
              <div className="field-group">
                <label className="field-label">행사 ID (eventId)</label>
                <input
                  className="text-input"
                  value={draft.eventId}
                  onChange={(e) => setDraft({ ...draft, eventId: e.target.value })}
                />
              </div>
            </div>

            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              <button type="button" className="pill-btn pill-btn--primary" onClick={() => void handleSaveAllSettings()}>
                <Save size={15} /> 설정 저장하기
              </button>
              <button type="button" className="pill-btn" onClick={() => void handleTestFirebase()}>
                <Send size={15} /> Firebase 연결 테스트
              </button>
              {settingsSavedMsg && <span style={{ color: '#14966a', fontWeight: 700 }}>저장 완료!</span>}
            </div>
            {fbTestMsg && (
              <div className={`notice-banner ${fbTestMsg.includes('성공') ? 'notice-banner--quiet' : 'notice-banner--warn'}`}>
                {fbTestMsg}
              </div>
            )}

            <details>
              <summary style={{ fontSize: '0.86rem', fontWeight: 700, cursor: 'pointer', color: 'var(--ink-muted)' }}>
                <SlidersHorizontal size={14} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                포인트·모션·소음·PIN 세부 설정 열기
              </summary>
              <div className="admin-form-grid-3" style={{ marginTop: 12 }}>
                <div className="field-group">
                  <label className="field-label">행사 제목</label>
                  <input className="text-input" value={draft.eventTitle} onChange={(e) => setDraft({ ...draft, eventTitle: e.target.value })} />
                </div>
                <div className="field-group">
                  <label className="field-label">분당 포인트 (P)</label>
                  <input type="number" className="text-input" value={draft.pointsPerMinute} onChange={(e) => setDraft({ ...draft, pointsPerMinute: Number(e.target.value) })} />
                </div>
                <div className="field-group">
                  <label className="field-label">관리자 PIN</label>
                  <input className="text-input" value={draft.teacherPin} onChange={(e) => setDraft({ ...draft, teacherPin: e.target.value })} />
                </div>
                <div className="field-group">
                  <label className="field-label">체크포인트 주기(초)</label>
                  <input type="number" min={30} className="text-input" value={draft.checkpointIntervalSec} onChange={(e) => setDraft({ ...draft, checkpointIntervalSec: Number(e.target.value) })} />
                </div>
                <div className="field-group">
                  <label className="field-label">소음 경고(+평균)</label>
                  <input type="number" className="text-input" value={draft.noiseWarningOffset} onChange={(e) => setDraft({ ...draft, noiseWarningOffset: Number(e.target.value) })} />
                </div>
                <div className="field-group">
                  <label className="field-label">고음 강조 기준(0~100)</label>
                  <input type="number" className="text-input" value={draft.noiseExitThreshold} onChange={(e) => setDraft({ ...draft, noiseExitThreshold: Number(e.target.value) })} />
                </div>
                <div className="field-group">
                  <label className="field-label">좌우 회전 허용 각도(°)</label>
                  <input type="number" min={10} max={45} className="text-input" value={draft.maxYawDeg} onChange={(e) => setDraft({ ...draft, maxYawDeg: Number(e.target.value) })} />
                </div>
                <div className="field-group" style={{ gridColumn: '1 / -1' }}>
                  <label className="field-label">QR 서명 비밀키</label>
                  <input className="text-input" value={draft.hmacSecret} onChange={(e) => setDraft({ ...draft, hmacSecret: e.target.value })} />
                </div>
              </div>
            </details>
          </section>

          <section className="panel-card" style={{ alignItems: 'center', justifyContent: 'center', textAlign: 'center' }}>
            <QrCode size={26} color="#f06595" />
            <h3 style={{ margin: 0 }}>Firebase 자동 연결 상태</h3>
            <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--ink-muted)', lineHeight: 1.55 }}>
              모든 학생 클라이언트는 별도의 연결 절차 없이 기본 Firebase(<b>{draft.firebaseConfig?.projectId || '미설정'}</b>)에 자동으로 연결됩니다.
            </p>
            {configQrUrl && (
              <img
                src={configQrUrl}
                alt="Firebase 설정 공유 QR"
                style={{ width: 195, height: 195, borderRadius: 16, boxShadow: 'var(--neu-raised-sm)' }}
              />
            )}
            <span className="cute-badge-chip">
              {isValidFirebaseConfig(draft.firebaseConfig) ? `자동 연결됨 (${draft.firebaseConfig?.projectId})` : '로컬 모드'}
            </span>
          </section>
        </div>
      )}

      {/* Student Detail & Adjustment Modal */}
      {selectedStudent && (
        <div className="modal-backdrop" onClick={() => setSelectedKey(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '1.5rem' }}>{selectedStudent.studentName}</h2>
                <span style={{ fontSize: '0.86rem', color: 'var(--ink-muted)', fontWeight: 700 }}>
                  독서 시간 · 누적 포인트 관리 및 구매 내역
                </span>
              </div>
              <button type="button" className="pill-btn" onClick={() => setSelectedKey(null)}>
                닫기
              </button>
            </div>

            <div className="admin-detail-stats">
              <div className="stat-tile">
                <span className="stat-tile__label">독서 시간</span>
                <span className="stat-tile__value">
                  {formatDuration((editMinutes * 60 + editSeconds) * 1000)}
                </span>
              </div>
              <div className="stat-tile">
                <span className="stat-tile__label">오늘 적립</span>
                <span className="stat-tile__value" style={{ color: '#14966a' }}>
                  {getStudentTodayEarnedPoints(selectedStudent, nowDate)} P
                </span>
              </div>
              <div className="stat-tile">
                <span className="stat-tile__label">누적 적립</span>
                <span className="stat-tile__value">{editEarned} P</span>
              </div>
              <div className="stat-tile">
                <span className="stat-tile__label">남은 잔액</span>
                <span className="stat-tile__value" style={{ color: '#14966a' }}>
                  {editEarned - editSpent} P
                </span>
              </div>
              <div className="stat-tile">
                <span className="stat-tile__label">최고 소음</span>
                <span className="stat-tile__value" style={{ color: '#dc2626' }}>
                  {selectedStudent.peakNoise}
                </span>
              </div>
            </div>

            {/* Reading Time Adjustment */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <span className="field-label">실제 독서 시간 수정</span>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <input
                  type="number"
                  min={0}
                  aria-label="독서 분"
                  className="text-input"
                  style={{ width: 90 }}
                  value={editMinutes}
                  onChange={(e) => setEditMinutes(Math.max(0, Number(e.target.value)))}
                />
                <span>분</span>
                <input
                  type="number"
                  min={0}
                  max={59}
                  aria-label="독서 초"
                  className="text-input"
                  style={{ width: 90 }}
                  value={editSeconds}
                  onChange={(e) => setEditSeconds(Math.max(0, Math.min(59, Number(e.target.value))))}
                />
                <span>초</span>
                <button type="button" className="pill-btn" onClick={() => setEditMinutes((m) => Math.max(0, m - 1))}>
                  -1분
                </button>
                <button type="button" className="pill-btn" onClick={() => setEditMinutes((m) => m + 1)}>
                  +1분
                </button>
                <button type="button" className="pill-btn" onClick={() => setEditMinutes((m) => m + 5)}>
                  +5분
                </button>
              </div>
            </div>

            {/* Accumulated Points Adjustment */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <span className="field-label">누적 적립 포인트 / 사용 포인트 수정</span>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '0.86rem', fontWeight: 700 }}>적립</span>
                <input
                  type="number"
                  min={0}
                  aria-label="누적 적립 포인트"
                  className="text-input"
                  style={{ width: 100 }}
                  value={editEarned}
                  onChange={(e) => setEditEarned(Math.max(0, Number(e.target.value)))}
                />
                <button type="button" className="pill-btn" onClick={() => setEditEarned((p) => Math.max(0, p - 10))}>
                  -10P
                </button>
                <button type="button" className="pill-btn" onClick={() => setEditEarned((p) => p + 10)}>
                  +10P
                </button>
                <span style={{ fontSize: '0.86rem', fontWeight: 700, marginLeft: 6 }}>사용</span>
                <input
                  type="number"
                  min={0}
                  aria-label="사용 포인트"
                  className="text-input"
                  style={{ width: 95 }}
                  value={editSpent}
                  onChange={(e) => setEditSpent(Math.max(0, Number(e.target.value)))}
                />
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <button type="button" className="pill-btn pill-btn--danger" onClick={() => void handleDeleteSelectedStudent()}>
                <Trash2 size={15} /> 학생 삭제
              </button>
              <button type="button" className="pill-btn pill-btn--primary" onClick={() => void handleSaveStudentChanges()}>
                <Save size={15} /> 독서시간·포인트 저장
              </button>
            </div>

            {studentMsg && (
              <div className="notice-banner notice-banner--quiet">{studentMsg}</div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <span className="field-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <History size={15} /> 키오스크 구매 · 차감 내역 ({selectedStudent.spendHistory.length}건)
              </span>
              {selectedStudent.spendHistory.length === 0 ? (
                <div className="notice-banner notice-banner--quiet">아직 차감 내역이 없습니다.</div>
              ) : (
                <div className="spend-history-list">
                  {selectedStudent.spendHistory.map((item) => (
                    <div key={item.id} className="spend-history-item">
                      <div>
                        <strong style={{ color: '#ef4444' }}>-{item.amount} P</strong>{' '}
                        <span style={{ color: 'var(--ink-muted)', fontSize: '0.84rem' }}>
                          {item.itemsSummary}
                        </span>
                      </div>
                      <span style={{ color: 'var(--ink-muted)', fontSize: '0.8rem', fontWeight: 600 }}>
                        {new Date(item.spentAt).toLocaleTimeString('ko-KR', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <div
                style={{
                  borderTop: '1px dashed rgba(45, 42, 68, 0.14)',
                  paddingTop: 12,
                  marginTop: 4,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div>
                  <h4 style={{ margin: 0, fontSize: '0.98rem' }}>학생별 추가 허용 시간</h4>
                  <span style={{ fontSize: '0.8rem', color: 'var(--ink-muted)', fontWeight: 600 }}>
                    종료 시각이 시작보다 빠르면 다음날까지(야간) 자동 허용됩니다. 변경 후 아래 설정 저장을 눌러주세요.
                  </span>
                </div>

                {Object.entries(draft.studentAllowedReadingWindows ?? {}).map(([name, wins]) =>
                  wins.map((win, idx) => (
                    <div key={`${name}-${idx}`} className="schedule-window-row">
                      <span className="field-label" style={{ minWidth: 64 }}>
                        {name}
                      </span>
                      <input
                        type="time"
                        aria-label={`${name} 추가 허용 시간 ${idx + 1} 시작`}
                        className="text-input"
                        value={win.start}
                        onChange={(e) => {
                          const current = { ...(draft.studentAllowedReadingWindows ?? {}) };
                          const updated = [...(current[name] ?? [])];
                          updated[idx] = { ...win, start: e.target.value };
                          current[name] = updated;
                          setDraft({ ...draft, studentAllowedReadingWindows: current });
                        }}
                      />
                      <span style={{ fontWeight: 700 }}>
                        {win.end < win.start ? '~ 다음날' : '~'}
                      </span>
                      <input
                        type="time"
                        aria-label={`${name} 추가 허용 시간 ${idx + 1} 종료`}
                        className="text-input"
                        value={win.end}
                        onChange={(e) => {
                          const current = { ...(draft.studentAllowedReadingWindows ?? {}) };
                          const updated = [...(current[name] ?? [])];
                          updated[idx] = { ...win, end: e.target.value };
                          current[name] = updated;
                          setDraft({ ...draft, studentAllowedReadingWindows: current });
                        }}
                      />
                      <button
                        type="button"
                        className="pill-btn"
                        aria-label={`${name} 추가 허용 시간 ${idx + 1} 삭제`}
                        onClick={() => {
                          const current = { ...(draft.studentAllowedReadingWindows ?? {}) };
                          const remaining = (current[name] ?? []).filter((_, i) => i !== idx);
                          if (remaining.length === 0) {
                            delete current[name];
                          } else {
                            current[name] = remaining;
                          }
                          setDraft({ ...draft, studentAllowedReadingWindows: current });
                        }}
                      >
                        <Trash2 size={14} color="#ef4444" />
                      </button>
                    </div>
                  ))
                )}

                <div className="schedule-window-row">
                  <input
                    type="text"
                    className="text-input"
                    style={{ maxWidth: 110 }}
                    placeholder="학생 이름"
                    value={extraStudentName}
                    onChange={(e) => setExtraStudentName(e.target.value)}
                  />
                  <input
                    type="time"
                    className="text-input"
                    aria-label="새 학생 허용 시작 시각"
                    value={extraStudentStart}
                    onChange={(e) => setExtraStudentStart(e.target.value)}
                  />
                  <span style={{ fontWeight: 700 }}>
                    {extraStudentEnd < extraStudentStart ? '~ 다음날' : '~'}
                  </span>
                  <input
                    type="time"
                    className="text-input"
                    aria-label="새 학생 허용 종료 시각"
                    value={extraStudentEnd}
                    onChange={(e) => setExtraStudentEnd(e.target.value)}
                  />
                  <button
                    type="button"
                    className="pill-btn"
                    onClick={() => {
                      const trimmed = extraStudentName.trim();
                      if (!trimmed) return;
                      const current = { ...(draft.studentAllowedReadingWindows ?? {}) };
                      current[trimmed] = [
                        ...(current[trimmed] ?? []),
                        { start: extraStudentStart, end: extraStudentEnd },
                      ];
                      setDraft({ ...draft, studentAllowedReadingWindows: current });
                      setExtraStudentName('');
                    }}
                  >
                    <Plus size={14} /> 학생 추가
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Add Student Modal */}
      {showAddStudent && (
        <div className="modal-backdrop" onClick={() => setShowAddStudent(false)}>
          <form
            className="modal-card"
            style={{ maxWidth: 420 }}
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleCreateStudent}
          >
            <h3 style={{ margin: 0 }}>새 학생 직접 추가</h3>
            <input
              type="text"
              autoFocus
              className="text-input"
              placeholder="학생 이름 입력"
              value={newStudentName}
              onChange={(e) => setNewStudentName(e.target.value)}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="pill-btn" onClick={() => setShowAddStudent(false)}>
                취소
              </button>
              <button type="submit" className="pill-btn pill-btn--primary">
                추가
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
