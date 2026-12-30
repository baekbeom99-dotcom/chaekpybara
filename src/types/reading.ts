export type AppMode = 'STUDENT' | 'ADMIN';

export type SessionStatus =
  | 'SETUP'
  | 'CALIBRATING'
  | 'READING'
  | 'PAUSED_AWAY'
  | 'PAUSED_MANUAL'
  | 'NOISE_EXIT'
  | 'FINISHED';

export type NoiseSeverity = 'QUIET' | 'WARNING' | 'EXIT_TRIGGERED';

export type StaffResolutionAction =
  | 'RESUME'
  | 'FINISH_KEEP_POINTS'
  | 'FORFEIT_RESET';

export interface FirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId: string;
}

export interface ReadingTimeWindow {
  start: string;
  end: string;
}

export interface AppSettings {
  pointsPerMinute: number;
  awayGraceMs: number;
  resumeStabilityMs: number;
  maxYawDeg: number;
  minPitchDeg: number;
  maxPitchDeg: number;
  noiseWarningOffset: number;
  noiseExitThreshold: number;
  noiseExitHoldMs: number;
  checkpointIntervalSec: number;
  snapshotEnabled: boolean;
  snapshotWebhookUrl: string;
  snapshotIntervalSec: number;
  eventId: string;
  firebaseConfig: FirebaseConfig | null;
  hmacSecret: string;
  teacherPin: string;
  eventTitle: string;
  allowedReadingWindows: ReadingTimeWindow[];
  studentAllowedReadingWindows?: Record<string, ReadingTimeWindow[]>;
  settingsSchemaVersion?: number;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  pointsPerMinute: 100,
  awayGraceMs: 1000,
  resumeStabilityMs: 400,
  maxYawDeg: 20,
  minPitchDeg: -42,
  maxPitchDeg: 26,
  noiseWarningOffset: 12,
  noiseExitThreshold: 72,
  noiseExitHoldMs: 400,
  checkpointIntervalSec: 120,
  snapshotEnabled: false,
  snapshotWebhookUrl: '',
  snapshotIntervalSec: 60,
  eventId: 'reading-festival-2026',
  firebaseConfig: {
    apiKey: 'AIzaSyD6ve48cdth7nKn5nFm2E1IcMkj2x8_A0A',
    authDomain: 'chaekpybara-book-2026.firebaseapp.com',
    projectId: 'chaekpybara-book-2026',
    storageBucket: 'chaekpybara-book-2026.firebasestorage.app',
    messagingSenderId: '333897151746',
    appId: '1:333897151746:web:03157d68f2b057ca9b3e1b',
  },
  hmacSecret: 'BOOK-FESTIVAL-2026-KEY',
  teacherPin: '7414',
  eventTitle: '2026 독서의 달 · 책피바라',
  allowedReadingWindows: [
    { start: '08:40', end: '09:10' },
    { start: '12:15', end: '13:00' },
  ],
  studentAllowedReadingWindows: {
    이지훈: [{ start: '16:40', end: '08:00' }],
  },
  settingsSchemaVersion: 4,
};

export interface NoiseSampleResult {
  level: number;
  baselineAverage: number;
  warningThreshold: number;
  exitThreshold: number;
  severity: NoiseSeverity;
  peakNoise: number;
  peakNoiseTime: string | null;
}

export interface HeadPoseResult {
  hasFace: boolean;
  yawDeg: number;
  pitchDeg: number;
  rollDeg: number;
  isReadingPosture: boolean;
}

export interface ReadingSession {
  sessionId: string;
  studentName: string;
  seatLabel: string;
  status: SessionStatus;
  startedAt: string;
  endedAt: string | null;
  activeReadingMs: number;
  awayPausedMs: number;
  points: number;
  pointsPerMinute: number;
  noiseBaseline: number;
  noiseWarningCount: number;
  peakNoise: number;
  peakNoiseTime: string | null;
  exitReason: string | null;
  awayStreakMs: number;
  presentStreakMs: number;
  lastUpdatedAt: string;
  seq: number;
}

export interface CheckpointPayload {
  type: 'CHECKPOINT';
  sessionId: string;
  seq: number;
  studentName: string;
  seatLabel: string;
  status: SessionStatus;
  activeReadingSec: number;
  points: number;
  noiseBaseline: number;
  noiseWarningCount: number;
  peakNoise: number;
  peakNoiseTime: string | null;
  startedAt: string;
  updatedAt: string;
}

export interface SignedQrReceipt {
  v: 1;
  sid: string;
  name: string;
  seat: string;
  sec: number;
  pts: number;
  peak: number;
  pt: string | null;
  ts: string;
  sig: string;
}

export interface KioskProduct {
  id: string;
  name: string;
  price: number;
  stock: number;
  emoji: string;
  enabled: boolean;
  comingSoon?: boolean;
}

export const DEFAULT_KIOSK_PRODUCTS: KioskProduct[] = [
  { id: 'prod-pokemon-keyring', name: '포켓몬 키링', price: 240, stock: 0, emoji: '⚡', enabled: true, comingSoon: true },
  { id: 'prod-fuggler-keyring', name: '퍼글러 키링', price: 240, stock: 0, emoji: '👾', enabled: true, comingSoon: true },
  { id: 'prod-usahana-keyring', name: '우사하나 키링', price: 240, stock: 0, emoji: '🐰', enabled: true, comingSoon: true },
  { id: 'prod-miniblock', name: '미니블럭', price: 160, stock: 0, emoji: '🧱', enabled: true, comingSoon: true },
  { id: 'prod-monchhichi-keyring', name: '몬치치 키링', price: 240, stock: 0, emoji: '🐵', enabled: true, comingSoon: true },
  { id: 'prod-keycap-diy', name: '키캡diy세트', price: 320, stock: 0, emoji: '⌨️', enabled: true, comingSoon: true },
  { id: 'prod-chiikawa-keyring', name: '먼작귀 키링', price: 240, stock: 0, emoji: '🐾', enabled: true, comingSoon: true },
];

const LEGACY_DEFAULT_PRODUCT_IDS = new Set([
  'prod-sticker',
  'prod-pencil',
  'prod-bookmark',
  'prod-snack',
  'prod-lucky',
]);

export function isLegacyDefaultCatalog(items: readonly KioskProduct[]): boolean {
  return items.length > 0 && items.every((item) => LEGACY_DEFAULT_PRODUCT_IDS.has(item.id));
}

export interface CartItem {
  productId: string;
  name: string;
  price: number;
  emoji: string;
  qty: number;
}

export interface PurchaseItemSnapshot {
  productId: string;
  name: string;
  price: number;
  qty: number;
}

export interface SpendRecord {
  id: string;
  amount: number;
  itemsSummary: string;
  items: PurchaseItemSnapshot[];
  spentAt: string;
}

export interface ClaimedSessionSnapshot {
  sec: number;
  pts: number;
  peak: number;
  updatedAt: string;
}

export interface StudentRecord {
  studentKey: string;
  studentName: string;
  earnedPoints: number;
  spentPoints: number;
  activeReadingSec: number;
  peakNoise: number;
  claimedSessions: Record<string, ClaimedSessionSnapshot>;
  spendHistory: SpendRecord[];
  updatedAt: string;
  dailyEarnedPoints?: Record<string, number>;
  activeSessionId?: string | null;
  activeStatus?: SessionStatus | null;
  activeLastHeartbeatAt?: string | null;
}
