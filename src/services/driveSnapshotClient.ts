import type { SessionStatus } from '../types/reading';

export interface SnapshotUploadPayload {
  eventId: string;
  studentName: string;
  sessionId: string;
  status: SessionStatus;
  capturedAt: string;
  imageBase64: string;
  fileName?: string;
}

export function buildSnapshotFilename(studentName: string, isoTimestamp: string): string {
  const safeStudent = studentName
    .trim()
    .replace(/[\\/:*?"<>|\s]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'student';

  const d = new Date(isoTimestamp);
  const pad = (n: number) => String(n).padStart(2, '0');
  const datePart = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
  const timePart = `${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;

  return `${safeStudent}_${datePart}_${timePart}.jpg`;
}

export function captureVideoSnapshotBase64(
  video: HTMLVideoElement | null,
  maxWidth = 480,
  maxHeight = 360,
  quality = 0.6
): string | null {
  if (!video || video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
    return null;
  }

  const ratio = Math.min(maxWidth / video.videoWidth, maxHeight / video.videoHeight, 1);
  const w = Math.max(1, Math.round(video.videoWidth * ratio));
  const h = Math.max(1, Math.round(video.videoHeight * ratio));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.drawImage(video, 0, 0, w, h);
  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  const commaIdx = dataUrl.indexOf(',');
  return commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : null;
}

export interface SnapshotUploadOptions {
  allowNoCorsFallback?: boolean;
  retries?: number;
  timeoutMs?: number;
}

async function postOnceWithTimeout(
  url: string,
  body: string,
  mode: RequestMode | undefined,
  timeoutMs: number
): Promise<Response> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer =
    controller && timeoutMs > 0
      ? window.setTimeout(() => controller.abort(), timeoutMs)
      : null;

  try {
    return await fetch(url, {
      method: 'POST',
      ...(mode ? { mode } : {}),
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body,
      ...(controller ? { signal: controller.signal } : {}),
    });
  } finally {
    if (timer !== null) {
      window.clearTimeout(timer);
    }
  }
}

/**
 * Uploads a compressed JPEG snapshot to the teacher's Google Apps Script Drive endpoint.
 * Retries transient network/Apps Script concurrency hiccups once cleanly.
 */
export async function uploadSnapshotToDrive(
  webhookUrl: string,
  payload: SnapshotUploadPayload,
  options: SnapshotUploadOptions = {}
): Promise<{ ok: boolean; error?: string }> {
  const trimmed = webhookUrl.trim();
  if (!trimmed) {
    return { ok: false, error: 'Google Drive 웹 앱 URL이 설정되지 않았습니다.' };
  }

  const allowNoCorsFallback = options.allowNoCorsFallback ?? true;
  const maxRetries = options.retries ?? (allowNoCorsFallback ? 1 : 0);
  const timeoutMs = options.timeoutMs ?? 12000;
  const fileName = payload.fileName ?? buildSnapshotFilename(payload.studentName, payload.capturedAt);
  const body = JSON.stringify({ ...payload, fileName });

  let lastError = '업로드 실패';

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const response = await postOnceWithTimeout(trimmed, body, undefined, timeoutMs);

      if (!response.ok) {
        lastError = `HTTP ${response.status}`;
      } else {
        try {
          const json = (await response.json()) as { ok?: boolean; error?: string };
          if (json.ok === false) {
            lastError = json.error || 'Apps Script 오류';
          } else {
            return { ok: true };
          }
        } catch {
          // Ignore opaque/non-JSON responses after Apps Script redirect
          return { ok: true };
        }
      }
    } catch (err) {
      if (allowNoCorsFallback && trimmed.startsWith('https://script.google.com/')) {
        try {
          await postOnceWithTimeout(trimmed, body, 'no-cors', timeoutMs);
          return { ok: true };
        } catch {
          // Fall through to retry/error handling
        }
      }
      lastError = err instanceof Error ? err.message : '업로드 실패';
    }

    if (attempt < maxRetries) {
      await new Promise((resolve) => window.setTimeout(resolve, 1200));
    }
  }

  return { ok: false, error: lastError };
}
