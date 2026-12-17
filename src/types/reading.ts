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
  settingsSchemaVersion: 2,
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
}

export const DEFAULT_KIOSK_PRODUCTS: KioskProduct[] = [
  { id: 'prod-sticker', name: '반짝 독서 스티커', price: 5, stock: 40, emoji: '🌟', enabled: true },
  { id: 'prod-pencil', name: '파스텔 연필 세트', price: 10, stock: 25, emoji: '✏️', enabled: true },
  { id: 'prod-bookmark', name: '곰돌이 책갈피', price: 15, stock: 20, emoji: '🔖', enabled: true },
  { id: 'prod-snack', name: '달콤 간식 쿠폰', price: 20, stock: 30, emoji: '🍪', enabled: true },
  { id: 'prod-lucky', name: '보물 뽑기권', price: 30, stock: 12, emoji: '🎁', enabled: true },
];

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
}
