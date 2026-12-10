import type { AppSettings, FirebaseConfig } from '../types/reading';

export interface SharedConfigPayload {
  cfg: 2;
  title?: string;
  eventId?: string;
  fb: FirebaseConfig | null;
  key: string;
  ppm?: number;
  warn?: number;
  exit?: number;
  cp?: number;
  snapOn?: boolean;
  snapUrl?: string;
  snapSec?: number;
}

export function encodeSharedConfig(settings: AppSettings): string {
  const payload: SharedConfigPayload = {
    cfg: 2,
    title: settings.eventTitle,
    eventId: settings.eventId,
    fb: settings.firebaseConfig,
    key: settings.hmacSecret,
    ppm: settings.pointsPerMinute,
    warn: settings.noiseWarningOffset,
    exit: settings.noiseExitThreshold,
    cp: settings.checkpointIntervalSec,
    snapOn: settings.snapshotEnabled,
    snapUrl: settings.snapshotWebhookUrl,
    snapSec: settings.snapshotIntervalSec,
  };
  return JSON.stringify(payload);
}

export function decodeSharedConfig(raw: string): Partial<AppSettings> | null {
  try {
    const parsed = JSON.parse(raw) as Partial<SharedConfigPayload>;
    if (parsed.cfg !== 2 || typeof parsed.key !== 'string') {
      return null;
    }
    return {
      eventTitle: typeof parsed.title === 'string' && parsed.title ? parsed.title : undefined,
      eventId: typeof parsed.eventId === 'string' && parsed.eventId ? parsed.eventId : undefined,
      firebaseConfig: parsed.fb ?? null,
      hmacSecret: parsed.key,
      pointsPerMinute: typeof parsed.ppm === 'number' ? parsed.ppm : undefined,
      noiseWarningOffset: typeof parsed.warn === 'number' ? parsed.warn : undefined,
      noiseExitThreshold: typeof parsed.exit === 'number' ? parsed.exit : undefined,
      checkpointIntervalSec: typeof parsed.cp === 'number' ? parsed.cp : undefined,
      snapshotEnabled: typeof parsed.snapOn === 'boolean' ? parsed.snapOn : undefined,
      snapshotWebhookUrl: typeof parsed.snapUrl === 'string' ? parsed.snapUrl : undefined,
      snapshotIntervalSec: typeof parsed.snapSec === 'number' ? parsed.snapSec : undefined,
    };
  } catch {
    return null;
  }
}
