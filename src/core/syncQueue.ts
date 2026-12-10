import type { CheckpointPayload, ReadingSession } from '../types/reading';

export function buildCheckpointPayload(session: ReadingSession): CheckpointPayload {
  return {
    type: 'CHECKPOINT',
    sessionId: session.sessionId,
    seq: session.seq,
    studentName: session.studentName,
    seatLabel: session.seatLabel,
    status: session.status,
    activeReadingSec: Math.floor(session.activeReadingMs / 1000),
    points: session.points,
    noiseBaseline: session.noiseBaseline,
    noiseWarningCount: session.noiseWarningCount,
    peakNoise: session.peakNoise,
    peakNoiseTime: session.peakNoiseTime,
    startedAt: session.startedAt,
    updatedAt: session.lastUpdatedAt,
  };
}

export function upsertPendingCheckpoint(
  queue: readonly CheckpointPayload[],
  next: CheckpointPayload
): CheckpointPayload[] {
  if (next.type !== 'CHECKPOINT') {
    return [...queue, next];
  }

  const existingIndex = queue.findIndex(
    (item) => item.type === 'CHECKPOINT' && item.sessionId === next.sessionId
  );

  if (existingIndex === -1) {
    return [...queue, next];
  }

  const existing = queue[existingIndex];
  if (next.seq < existing.seq) {
    return [...queue];
  }

  const copy = [...queue];
  copy[existingIndex] = next;
  return copy;
}

export async function flushQueue(
  queue: readonly CheckpointPayload[],
  sender: (payload: CheckpointPayload) => Promise<boolean>
): Promise<{ remaining: CheckpointPayload[]; sentCount: number }> {
  const remaining: CheckpointPayload[] = [];
  let sentCount = 0;

  for (const item of queue) {
    try {
      const ok = await sender(item);
      if (ok) {
        sentCount += 1;
      } else {
        remaining.push(item);
      }
    } catch {
      remaining.push(item);
    }
  }

  return { remaining, sentCount };
}
