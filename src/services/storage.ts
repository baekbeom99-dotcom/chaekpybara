import { openDB, type IDBPDatabase } from 'idb';
import {
  DEFAULT_APP_SETTINGS,
  DEFAULT_KIOSK_PRODUCTS,
  isLegacyDefaultCatalog,
  type AppSettings,
  type CheckpointPayload,
  type KioskProduct,
  type ReadingSession,
  type StudentRecord,
} from '../types/reading';

const DB_NAME = 'reading-event-kiosk-db';
const DB_VERSION = 3;

const STORE_KV = 'kv';
const STORE_STUDENTS = 'students';

const KEY_SETTINGS = 'settings';
const KEY_ACTIVE_SESSION = 'active_session';
const KEY_SYNC_QUEUE = 'sync_queue';
const KEY_CATALOG = 'kiosk_catalog';
const KEY_RECENT_NAMES = 'recent_student_names';
const KEY_PENDING_STUDENT_KEYS = 'pending_student_sync_keys';
const LS_RECENT_NAMES_KEY = 'chaekpybara_recent_names_v1';

// In-memory fallback for environments without IndexedDB (e.g. jsdom tests / private mode)
const memoryKv = new Map<string, unknown>();
const memoryStudents = new Map<string, StudentRecord>();

async function getDb(): Promise<IDBPDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return null;
  }
  try {
    return await openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(STORE_KV)) {
          db.createObjectStore(STORE_KV);
        }
        if (!db.objectStoreNames.contains(STORE_STUDENTS)) {
          db.createObjectStore(STORE_STUDENTS, { keyPath: 'studentKey' });
        }
      },
    });
  } catch {
    return null;
  }
}

export async function loadSettings(): Promise<AppSettings> {
  const db = await getDb();
  const saved = db
    ? ((await db.get(STORE_KV, KEY_SETTINGS)) as Partial<AppSettings> | undefined)
    : (memoryKv.get(KEY_SETTINGS) as Partial<AppSettings> | undefined);
  const needsV2Upgrade = !saved?.settingsSchemaVersion || saved.settingsSchemaVersion < 2;
  return {
    ...DEFAULT_APP_SETTINGS,
    ...(saved ?? {}),
    pointsPerMinute:
      needsV2Upgrade && (!saved?.pointsPerMinute || saved.pointsPerMinute === 10)
        ? DEFAULT_APP_SETTINGS.pointsPerMinute
        : (saved?.pointsPerMinute ?? DEFAULT_APP_SETTINGS.pointsPerMinute),
    maxYawDeg:
      needsV2Upgrade && (!saved?.maxYawDeg || saved.maxYawDeg === 32)
        ? DEFAULT_APP_SETTINGS.maxYawDeg
        : (saved?.maxYawDeg ?? DEFAULT_APP_SETTINGS.maxYawDeg),
    awayGraceMs:
      needsV2Upgrade && (!saved?.awayGraceMs || saved.awayGraceMs === 1500)
        ? DEFAULT_APP_SETTINGS.awayGraceMs
        : (saved?.awayGraceMs ?? DEFAULT_APP_SETTINGS.awayGraceMs),
    allowedReadingWindows:
      Array.isArray(saved?.allowedReadingWindows) && (saved?.settingsSchemaVersion ?? 0) >= 3
        ? saved.allowedReadingWindows
        : structuredClone(DEFAULT_APP_SETTINGS.allowedReadingWindows),
    studentAllowedReadingWindows:
      (saved?.settingsSchemaVersion ?? 0) >= 4 && saved?.studentAllowedReadingWindows !== undefined
        ? saved.studentAllowedReadingWindows
        : {
            ...structuredClone(DEFAULT_APP_SETTINGS.studentAllowedReadingWindows ?? {}),
            ...(saved?.studentAllowedReadingWindows ?? {}),
          },
    settingsSchemaVersion: DEFAULT_APP_SETTINGS.settingsSchemaVersion,
    firebaseConfig: saved?.firebaseConfig ?? DEFAULT_APP_SETTINGS.firebaseConfig,
    teacherPin:
      !saved?.teacherPin || saved.teacherPin === '1234'
        ? DEFAULT_APP_SETTINGS.teacherPin
        : saved.teacherPin,
  };
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  const db = await getDb();
  if (db) {
    await db.put(STORE_KV, settings, KEY_SETTINGS);
  } else {
    memoryKv.set(KEY_SETTINGS, settings);
  }
}

export async function loadActiveSession(): Promise<ReadingSession | null> {
  const db = await getDb();
  const sess = db
    ? ((await db.get(STORE_KV, KEY_ACTIVE_SESSION)) as ReadingSession | undefined)
    : (memoryKv.get(KEY_ACTIVE_SESSION) as ReadingSession | undefined);
  return sess ?? null;
}

export async function saveActiveSession(session: ReadingSession | null): Promise<void> {
  const db = await getDb();
  if (db) {
    if (session === null) {
      await db.delete(STORE_KV, KEY_ACTIVE_SESSION);
    } else {
      await db.put(STORE_KV, session, KEY_ACTIVE_SESSION);
    }
  } else if (session === null) {
    memoryKv.delete(KEY_ACTIVE_SESSION);
  } else {
    memoryKv.set(KEY_ACTIVE_SESSION, session);
  }
}

export async function loadSyncQueue(): Promise<CheckpointPayload[]> {
  const db = await getDb();
  const q = db
    ? ((await db.get(STORE_KV, KEY_SYNC_QUEUE)) as CheckpointPayload[] | undefined)
    : (memoryKv.get(KEY_SYNC_QUEUE) as CheckpointPayload[] | undefined);
  return q ?? [];
}

export async function saveSyncQueue(queue: CheckpointPayload[]): Promise<void> {
  const db = await getDb();
  if (db) {
    await db.put(STORE_KV, queue, KEY_SYNC_QUEUE);
  } else {
    memoryKv.set(KEY_SYNC_QUEUE, queue);
  }
}

export async function loadLocalStudents(): Promise<StudentRecord[]> {
  const db = await getDb();
  const items = db
    ? ((await db.getAll(STORE_STUDENTS)) as StudentRecord[])
    : Array.from(memoryStudents.values());
  return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function getLocalStudent(studentKey: string): Promise<StudentRecord | null> {
  const db = await getDb();
  const item = db
    ? ((await db.get(STORE_STUDENTS, studentKey)) as StudentRecord | undefined)
    : memoryStudents.get(studentKey);
  return item ?? null;
}

export async function saveLocalStudent(student: StudentRecord): Promise<void> {
  const db = await getDb();
  if (db) {
    await db.put(STORE_STUDENTS, student);
  } else {
    memoryStudents.set(student.studentKey, student);
  }
}

export async function deleteLocalStudent(studentKey: string): Promise<void> {
  const db = await getDb();
  if (db) {
    await db.delete(STORE_STUDENTS, studentKey);
  } else {
    memoryStudents.delete(studentKey);
  }
}

export async function loadLocalCatalog(): Promise<KioskProduct[]> {
  const db = await getDb();
  const items = db
    ? ((await db.get(STORE_KV, KEY_CATALOG)) as KioskProduct[] | undefined)
    : (memoryKv.get(KEY_CATALOG) as KioskProduct[] | undefined);
  if (!items || items.length === 0 || isLegacyDefaultCatalog(items)) {
    return structuredClone(DEFAULT_KIOSK_PRODUCTS);
  }
  return items;
}

export async function saveLocalCatalog(items: KioskProduct[]): Promise<void> {
  const db = await getDb();
  if (db) {
    await db.put(STORE_KV, items, KEY_CATALOG);
  } else {
    memoryKv.set(KEY_CATALOG, items);
  }
}

function mergeUniqueNames(...lists: readonly (readonly string[])[]): string[] {
  const seen = new Set<string>();
  const merged: string[] = [];
  for (const list of lists) {
    for (const raw of list) {
      if (typeof raw !== 'string') continue;
      const trimmed = raw.trim();
      if (!trimmed || seen.has(trimmed)) continue;
      seen.add(trimmed);
      merged.push(trimmed);
      if (merged.length >= 20) return merged;
    }
  }
  return merged;
}

export function loadRecentStudentNamesSync(): string[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(LS_RECENT_NAMES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? mergeUniqueNames(parsed as string[]) : [];
  } catch {
    return [];
  }
}

function saveRecentNamesLocalStorage(names: readonly string[]): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LS_RECENT_NAMES_KEY, JSON.stringify(names));
    }
  } catch {
    // Ignore quota/private-mode storage errors
  }
}

export async function loadRecentStudentNames(): Promise<string[]> {
  const syncNames = loadRecentStudentNamesSync();
  const db = await getDb();
  const idbNames = db
    ? ((await db.get(STORE_KV, KEY_RECENT_NAMES)) as string[] | undefined) ?? []
    : ((memoryKv.get(KEY_RECENT_NAMES) as string[] | undefined) ?? []);

  // Also include historical students previously recorded locally on this tablet
  const localStudents = await loadLocalStudents();
  const historicalStudentNames = localStudents.map((s) => s.studentName);

  const merged = mergeUniqueNames(idbNames, syncNames, historicalStudentNames);
  if (merged.length > 0) {
    saveRecentNamesLocalStorage(merged);
  }
  return merged;
}

export async function recordRecentStudentName(rawName: string): Promise<string[]> {
  const trimmed = rawName.trim();
  if (!trimmed) return loadRecentStudentNames();
  const existing = await loadRecentStudentNames();
  const next = mergeUniqueNames([trimmed], existing);
  saveRecentNamesLocalStorage(next);
  const db = await getDb();
  if (db) {
    await db.put(STORE_KV, next, KEY_RECENT_NAMES);
  } else {
    memoryKv.set(KEY_RECENT_NAMES, next);
  }
  return next;
}

export async function loadPendingStudentSyncKeys(): Promise<string[]> {
  const db = await getDb();
  const keys = db
    ? ((await db.get(STORE_KV, KEY_PENDING_STUDENT_KEYS)) as string[] | undefined)
    : (memoryKv.get(KEY_PENDING_STUDENT_KEYS) as string[] | undefined);
  return Array.isArray(keys) ? keys.filter((k) => typeof k === 'string' && k.length > 0) : [];
}

export async function markStudentPendingSync(studentKey: string): Promise<void> {
  if (!studentKey) return;
  const existing = await loadPendingStudentSyncKeys();
  if (existing.includes(studentKey)) return;
  const next = [...existing, studentKey];
  const db = await getDb();
  if (db) {
    await db.put(STORE_KV, next, KEY_PENDING_STUDENT_KEYS);
  } else {
    memoryKv.set(KEY_PENDING_STUDENT_KEYS, next);
  }
}

export async function clearStudentPendingSync(studentKey: string): Promise<void> {
  const existing = await loadPendingStudentSyncKeys();
  if (!existing.includes(studentKey)) return;
  const next = existing.filter((k) => k !== studentKey);
  const db = await getDb();
  if (db) {
    await db.put(STORE_KV, next, KEY_PENDING_STUDENT_KEYS);
  } else {
    memoryKv.set(KEY_PENDING_STUDENT_KEYS, next);
  }
}
