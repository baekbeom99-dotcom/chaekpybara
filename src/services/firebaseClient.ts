import { deleteApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  runTransaction,
  setDoc,
  type Firestore,
} from 'firebase/firestore';
import {
  applySessionDeltaToStudent,
  createEmptyStudentRecord,
  executeKioskPurchase,
  normalizeStudentKey,
  type KioskPurchaseResult,
} from '../core/studentLedger';
import {
  DEFAULT_KIOSK_PRODUCTS,
  isLegacyDefaultCatalog,
  type AppSettings,
  type CartItem,
  type CheckpointPayload,
  type FirebaseConfig,
  type KioskProduct,
  type SignedQrReceipt,
  type StudentRecord,
} from '../types/reading';
import {
  clearStudentPendingSync,
  deleteLocalStudent,
  getLocalStudent,
  loadLocalCatalog,
  loadLocalStudents,
  loadPendingStudentSyncKeys,
  loadSyncQueue,
  markStudentPendingSync,
  saveLocalCatalog,
  saveLocalStudent,
  saveSettings,
  saveSyncQueue,
} from './storage';
import { flushQueue } from '../core/syncQueue';

const APP_NAME = 'reading-event-firestore';
let cachedKey = '';
let cachedDb: Firestore | null = null;

export function isValidFirebaseConfig(cfg: FirebaseConfig | null | undefined): cfg is FirebaseConfig {
  return Boolean(cfg && cfg.apiKey.trim() && cfg.projectId.trim() && cfg.appId.trim());
}

/**
 * Parses either raw JSON or a copied Firebase Console JS snippet
 * (`const firebaseConfig = { apiKey: "...", ... };`) into a FirebaseConfig.
 */
export function parseFirebaseConfigInput(raw: string): FirebaseConfig | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  try {
    const direct = JSON.parse(trimmed) as Partial<FirebaseConfig>;
    if (direct.apiKey && direct.projectId && direct.appId) {
      return {
        apiKey: String(direct.apiKey).trim(),
        authDomain: String(direct.authDomain ?? `${direct.projectId}.firebaseapp.com`).trim(),
        projectId: String(direct.projectId).trim(),
        storageBucket: direct.storageBucket ? String(direct.storageBucket).trim() : undefined,
        messagingSenderId: direct.messagingSenderId ? String(direct.messagingSenderId).trim() : undefined,
        appId: String(direct.appId).trim(),
      };
    }
  } catch {
    // Fall through to JS object literal extraction
  }

  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start === -1 || end <= start) return null;

  const block = trimmed.slice(start, end + 1);
  const extractField = (key: string): string | undefined => {
    const match = block.match(new RegExp(`${key}\\s*:\\s*['"\`]([^'"\`]+)['"\`]`));
    return match?.[1]?.trim();
  };

  const apiKey = extractField('apiKey');
  const projectId = extractField('projectId');
  const appId = extractField('appId');
  if (!apiKey || !projectId || !appId) return null;

  return {
    apiKey,
    authDomain: extractField('authDomain') ?? `${projectId}.firebaseapp.com`,
    projectId,
    storageBucket: extractField('storageBucket'),
    messagingSenderId: extractField('messagingSenderId'),
    appId,
  };
}

async function getFirestoreInstance(config: FirebaseConfig): Promise<Firestore> {
  const key = `${config.projectId}|${config.apiKey}|${config.appId}`;
  if (cachedDb && cachedKey === key) {
    return cachedDb;
  }

  const existingApp = getApps().find((a) => a.name === APP_NAME);
  if (existingApp) {
    await deleteApp(existingApp);
  }

  const app: FirebaseApp = initializeApp(config, APP_NAME);
  const db = getFirestore(app);
  cachedKey = key;
  cachedDb = db;
  return db;
}

function studentDocRef(db: Firestore, eventId: string, studentKey: string) {
  return doc(db, 'events', eventId || 'default', 'students', studentKey);
}

function catalogDocRef(db: Firestore, eventId: string) {
  return doc(db, 'events', eventId || 'default', 'meta', 'catalog');
}

function settingsDocRef(db: Firestore, eventId: string) {
  return doc(db, 'events', eventId || 'default', 'meta', 'settings');
}

type SharedEventSettings = Omit<AppSettings, 'firebaseConfig' | 'eventId'>;

function extractSharedSettings(settings: AppSettings): SharedEventSettings {
  const { firebaseConfig: _fb, eventId: _ev, ...shared } = settings;
  return shared;
}

export async function fetchEventSettings(
  config: FirebaseConfig | null,
  eventId: string,
  localSettings: AppSettings
): Promise<AppSettings> {
  if (!isValidFirebaseConfig(config)) {
    return localSettings;
  }
  try {
    const db = await getFirestoreInstance(config);
    const snap = await getDoc(settingsDocRef(db, eventId));
    if (!snap.exists()) {
      if (localSettings.snapshotWebhookUrl.trim()) {
        await setDoc(settingsDocRef(db, eventId), {
          ...extractSharedSettings(localSettings),
          updatedAt: new Date().toISOString(),
        });
      }
      return localSettings;
    }
    const remote = snap.data() as Partial<SharedEventSettings>;
    const remoteHasStudentWindows =
      (remote.settingsSchemaVersion ?? 0) >= 4 && remote.studentAllowedReadingWindows !== undefined;
    const merged: AppSettings = {
      ...localSettings,
      ...remote,
      allowedReadingWindows: Array.isArray(remote.allowedReadingWindows)
        ? remote.allowedReadingWindows
        : localSettings.allowedReadingWindows,
      studentAllowedReadingWindows: remoteHasStudentWindows
        ? remote.studentAllowedReadingWindows
        : {
            ...(localSettings.studentAllowedReadingWindows ?? {}),
            ...(remote.studentAllowedReadingWindows ?? {}),
          },
      settingsSchemaVersion: Math.max(
        remote.settingsSchemaVersion ?? 0,
        localSettings.settingsSchemaVersion ?? 0
      ),
      firebaseConfig: localSettings.firebaseConfig,
      eventId: localSettings.eventId,
    };
    await saveSettings(merged);
    return merged;
  } catch {
    return localSettings;
  }
}

export async function saveEventSettings(
  settings: AppSettings
): Promise<{ ok: boolean; error?: string }> {
  if (!isValidFirebaseConfig(settings.firebaseConfig)) {
    return { ok: true };
  }
  try {
    const db = await getFirestoreInstance(settings.firebaseConfig);
    await setDoc(settingsDocRef(db, settings.eventId), {
      ...extractSharedSettings(settings),
      updatedAt: new Date().toISOString(),
    });
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Firebase 설정 저장 실패',
    };
  }
}

function withTimeout<T>(promise: Promise<T>, timeoutMs = 10_000): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) =>
      window.setTimeout(() => reject(new Error('네트워크 응답 시간 초과')), timeoutMs)
    ),
  ]);
}

/**
 * Minimal-traffic delta sync from Student Mode:
 * 1 single transaction on `students/{studentKey}`, only called on finish/exit
 * or infrequent active-reading checkpoints.
 */
export async function syncCheckpointDelta(
  config: FirebaseConfig | null,
  eventId: string,
  payload: CheckpointPayload
): Promise<{ ok: boolean; student?: StudentRecord; error?: string }> {
  const studentKey = normalizeStudentKey(payload.studentName);
  const deltaInput = {
    studentName: payload.studentName,
    sessionId: payload.sessionId,
    activeReadingSec: payload.activeReadingSec,
    points: payload.points,
    peakNoise: payload.peakNoise,
    nowIso: payload.updatedAt,
    status: payload.status,
  };

  // Always update local cache too
  const localExisting = await getLocalStudent(studentKey);
  const localUpdated = applySessionDeltaToStudent(localExisting, deltaInput);
  await saveLocalStudent(localUpdated);

  if (!isValidFirebaseConfig(config)) {
    await markStudentPendingSync(studentKey);
    return { ok: false, student: localUpdated, error: 'Firebase 미설정 (로컬 저장됨)' };
  }

  try {
    const db = await getFirestoreInstance(config);
    const ref = studentDocRef(db, eventId, studentKey);
    const mergedRecord = await withTimeout(
      runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        const existing = snap.exists() ? (snap.data() as StudentRecord) : null;
        const merged = applySessionDeltaToStudent(existing, deltaInput);
        tx.set(ref, merged);
        return merged;
      })
    );
    await saveLocalStudent(mergedRecord);
    return { ok: true, student: mergedRecord };
  } catch (err) {
    await markStudentPendingSync(studentKey);
    return {
      ok: false,
      student: localUpdated,
      error: err instanceof Error ? err.message : 'Firebase 동기화 실패',
    };
  }
}

async function pushMissedLocalSessions(
  config: FirebaseConfig,
  eventId: string,
  localStudent: StudentRecord
): Promise<StudentRecord | null> {
  const db = await getFirestoreInstance(config);
  const ref = studentDocRef(db, eventId, localStudent.studentKey);
  const entries = Object.entries(localStudent.claimedSessions ?? {});

  if (entries.length === 0 && localStudent.earnedPoints === 0) {
    return null;
  }

  const merged = await withTimeout(
    runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      let acc = snap.exists() ? (snap.data() as StudentRecord) : null;
      for (const [sid, claim] of entries) {
        acc = applySessionDeltaToStudent(acc, {
          studentName: localStudent.studentName,
          sessionId: sid,
          activeReadingSec: claim.sec,
          points: claim.pts,
          peakNoise: claim.peak,
          nowIso: claim.updatedAt || localStudent.updatedAt,
          status:
            localStudent.activeSessionId === sid
              ? (localStudent.activeStatus ?? 'FINISHED')
              : 'FINISHED',
        });
      }
      if (!acc) {
        acc = localStudent;
      }
      tx.set(ref, acc);
      return acc;
    })
  );

  await saveLocalStudent(merged);
  return merged;
}

export async function fetchStudentByName(
  config: FirebaseConfig | null,
  eventId: string,
  studentName: string
): Promise<{ student: StudentRecord | null; source: 'firebase' | 'local' }> {
  const trimmed = studentName.trim();
  if (!trimmed) return { student: null, source: 'local' };
  const studentKey = normalizeStudentKey(trimmed);
  const local = await getLocalStudent(studentKey);

  if (!isValidFirebaseConfig(config)) {
    return { student: local, source: 'local' };
  }

  try {
    const db = await getFirestoreInstance(config);
    const snap = await getDoc(studentDocRef(db, eventId, studentKey));
    if (!snap.exists()) {
      if (local && local.earnedPoints > 0) {
        try {
          const pushed = await pushMissedLocalSessions(config, eventId, local);
          if (pushed) {
            await clearStudentPendingSync(studentKey);
            return { student: pushed, source: 'firebase' };
          }
        } catch {
          // Keep local offline copy
        }
      }
      return { student: local, source: 'firebase' };
    }
    const remote = snap.data() as StudentRecord;
    // If local cache holds unsynced offline sessions ahead of remote, push them up immediately!
    const hasMissingLocalSessions =
      local !== null &&
      Object.entries(local.claimedSessions ?? {}).some(([sid, claim]) => {
        const remoteClaim = remote.claimedSessions?.[sid];
        return !remoteClaim || claim.pts > remoteClaim.pts || claim.sec > remoteClaim.sec;
      });
    if (hasMissingLocalSessions && local) {
      try {
        const pushed = await pushMissedLocalSessions(config, eventId, local);
        if (pushed) {
          await clearStudentPendingSync(studentKey);
          return { student: pushed, source: 'firebase' };
        }
      } catch {
        return { student: local, source: 'local' };
      }
    }
    await saveLocalStudent(remote);
    return { student: remote, source: 'firebase' };
  } catch {
    return { student: local, source: 'local' };
  }
}

export async function flushStoredSyncQueue(
  config: FirebaseConfig | null,
  eventId: string
): Promise<CheckpointPayload[]> {
  const queue = await loadSyncQueue();
  let remaining: CheckpointPayload[] = queue;

  if (queue.length > 0) {
    const res = await flushQueue(queue, async (payload) => {
      const syncRes = await syncCheckpointDelta(config, eventId, payload);
      if (!isValidFirebaseConfig(config)) return true;
      return syncRes.ok;
    });
    remaining = res.remaining;
    await saveSyncQueue(remaining);
  }

  // Also reconcile any locally recorded students whose earlier offline points never reached Firestore
  if (isValidFirebaseConfig(config)) {
    const pendingKeys = await loadPendingStudentSyncKeys();
    const stillQueuedKeys = new Set(remaining.map((p) => normalizeStudentKey(p.studentName)));

    for (const studentKey of pendingKeys) {
      if (stillQueuedKeys.has(studentKey)) continue;
      const local = await getLocalStudent(studentKey);
      if (!local) {
        await clearStudentPendingSync(studentKey);
        continue;
      }
      try {
        await pushMissedLocalSessions(config, eventId, local);
        await clearStudentPendingSync(studentKey);
      } catch {
        // Leave key marked pending for next online retry
      }
    }
  }

  return remaining;
}

export async function fetchAllStudents(
  config: FirebaseConfig | null,
  eventId: string
): Promise<{ students: StudentRecord[]; source: 'firebase' | 'local'; error?: string }> {
  if (!isValidFirebaseConfig(config)) {
    const local = await loadLocalStudents();
    return { students: local, source: 'local' };
  }

  try {
    const db = await getFirestoreInstance(config);
    const colRef = collection(db, 'events', eventId || 'default', 'students');
    const snap = await getDocs(colRef);
    const list = snap.docs
      .map((d) => d.data() as StudentRecord)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return { students: list, source: 'firebase' };
  } catch (err) {
    const local = await loadLocalStudents();
    return {
      students: local,
      source: 'local',
      error: err instanceof Error ? err.message : 'Firebase 학생 목록 조회 실패',
    };
  }
}

export async function saveStudentAdmin(
  config: FirebaseConfig | null,
  eventId: string,
  student: StudentRecord
): Promise<{ ok: boolean; error?: string }> {
  await saveLocalStudent(student);
  if (!isValidFirebaseConfig(config)) {
    return { ok: true };
  }
  try {
    const db = await getFirestoreInstance(config);
    await setDoc(studentDocRef(db, eventId, student.studentKey), student);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : '저장 실패' };
  }
}

export async function deleteStudentAdmin(
  config: FirebaseConfig | null,
  eventId: string,
  studentKey: string
): Promise<{ ok: boolean; error?: string }> {
  await deleteLocalStudent(studentKey);
  if (!isValidFirebaseConfig(config)) {
    return { ok: true };
  }
  try {
    const db = await getFirestoreInstance(config);
    await deleteDoc(studentDocRef(db, eventId, studentKey));
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : '삭제 실패' };
  }
}

export async function fetchKioskCatalog(
  config: FirebaseConfig | null,
  eventId: string
): Promise<{ items: KioskProduct[]; source: 'firebase' | 'local'; error?: string }> {
  if (!isValidFirebaseConfig(config)) {
    return { items: await loadLocalCatalog(), source: 'local' };
  }

  try {
    const db = await getFirestoreInstance(config);
    const ref = catalogDocRef(db, eventId);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const defaults = structuredClone(DEFAULT_KIOSK_PRODUCTS);
      await setDoc(ref, { items: defaults, updatedAt: new Date().toISOString() });
      await saveLocalCatalog(defaults);
      return { items: defaults, source: 'firebase' };
    }
    const data = snap.data() as { items?: KioskProduct[] };
    const shouldUpgrade =
      !data.items || data.items.length === 0 || isLegacyDefaultCatalog(data.items);
    const items = shouldUpgrade ? structuredClone(DEFAULT_KIOSK_PRODUCTS) : data.items!;
    if (shouldUpgrade) {
      await setDoc(ref, { items, updatedAt: new Date().toISOString() });
    }
    await saveLocalCatalog(items);
    return { items, source: 'firebase' };
  } catch (err) {
    return {
      items: await loadLocalCatalog(),
      source: 'local',
      error: err instanceof Error ? err.message : '상품 목록 조회 실패',
    };
  }
}

export async function saveKioskCatalog(
  config: FirebaseConfig | null,
  eventId: string,
  items: KioskProduct[]
): Promise<{ ok: boolean; error?: string }> {
  await saveLocalCatalog(items);
  if (!isValidFirebaseConfig(config)) {
    return { ok: true };
  }
  try {
    const db = await getFirestoreInstance(config);
    await setDoc(catalogDocRef(db, eventId), {
      items,
      updatedAt: new Date().toISOString(),
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : '상품 저장 실패' };
  }
}

/**
 * Performs an atomic Kiosk checkout for a scanned student QR receipt:
 * 1) Claims any unsynced session points from the QR without double-counting.
 * 2) Verifies sufficient balance and product stock.
 * 3) Deducts points, appends itemized purchase history, and decrements stock.
 */
export async function checkoutKioskCartWithQr(
  config: FirebaseConfig | null,
  eventId: string,
  receipt: SignedQrReceipt,
  cart: readonly CartItem[]
): Promise<KioskPurchaseResult> {
  const nowIso = new Date().toISOString();
  const studentKey = normalizeStudentKey(receipt.name);

  if (!isValidFirebaseConfig(config)) {
    const localStudent = await getLocalStudent(studentKey);
    const localCatalog = await loadLocalCatalog();
    const res = executeKioskPurchase(localStudent, localCatalog, receipt, cart, nowIso);
    if (res.ok) {
      await saveLocalStudent(res.student);
      await saveLocalCatalog(res.catalog);
    } else if (res.studentAfterClaim) {
      await saveLocalStudent(res.studentAfterClaim);
    }
    return res;
  }

  try {
    const db = await getFirestoreInstance(config);
    const sRef = studentDocRef(db, eventId, studentKey);
    const cRef = catalogDocRef(db, eventId);

    const txResult = await runTransaction(db, async (tx) => {
      const sSnap = await tx.get(sRef);
      const cSnap = await tx.get(cRef);

      const existingStudent = sSnap.exists() ? (sSnap.data() as StudentRecord) : null;
      const catalogData = cSnap.exists()
        ? ((cSnap.data() as { items?: KioskProduct[] }).items ?? structuredClone(DEFAULT_KIOSK_PRODUCTS))
        : structuredClone(DEFAULT_KIOSK_PRODUCTS);

      const res = executeKioskPurchase(existingStudent, catalogData, receipt, cart, nowIso);
      if (!res.ok) {
        if (res.studentAfterClaim) {
          tx.set(sRef, res.studentAfterClaim);
        }
        return res;
      }

      tx.set(sRef, res.student);
      tx.set(cRef, { items: res.catalog, updatedAt: nowIso });
      return res;
    });

    if (txResult.ok) {
      await saveLocalStudent(txResult.student);
      await saveLocalCatalog(txResult.catalog);
    }
    return txResult;
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof Error ? `결제 트랜잭션 실패: ${err.message}` : 'Firebase 결제 실패',
    };
  }
}

export async function testFirebaseConnection(
  config: FirebaseConfig | null,
  eventId: string
): Promise<{ ok: boolean; message: string }> {
  if (!isValidFirebaseConfig(config)) {
    return { ok: false, message: 'apiKey, projectId, appId를 모두 입력해 주세요.' };
  }
  try {
    const db = await getFirestoreInstance(config);
    const pingRef = doc(db, 'events', eventId || 'default', 'meta', 'ping');
    await setDoc(pingRef, { ok: true, testedAt: new Date().toISOString() });
    const snap = await getDoc(pingRef);
    return snap.exists()
      ? { ok: true, message: 'Firebase Firestore 연결 및 읽기/쓰기 성공!' }
      : { ok: false, message: '문서 확인에 실패했습니다.' };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? `연결 실패: ${err.message}` : '연결 실패',
    };
  }
}

export { createEmptyStudentRecord };
