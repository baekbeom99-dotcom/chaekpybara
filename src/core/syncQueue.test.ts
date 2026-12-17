import { describe, expect, it } from 'vitest';
import { DEFAULT_APP_SETTINGS } from '../types/reading';
import { createReadingSession, tickReadingMotion } from './sessionMachine';
import { buildCheckpointPayload, flushQueue, upsertPendingCheckpoint } from './syncQueue';

describe('syncQueue', () => {
  it('deduplicates CHECKPOINT payloads for the same sessionId by keeping latest seq', () => {
    let session = createReadingSession({
      sessionId: 'S-SYNC-1',
      studentName: '강다은',
      seatLabel: 'B-05',
      noiseBaseline: 28,
      pointsPerMinute: 100,
      nowIso: '2026-11-20T03:00:00.000Z',
    });
    const p1 = buildCheckpointPayload(session);

    session = tickReadingMotion(session, true, 30_000, '2026-11-20T03:00:30.000Z', DEFAULT_APP_SETTINGS);
    const p2 = buildCheckpointPayload({ ...session, seq: 2 });

    let queue = upsertPendingCheckpoint([], p1);
    queue = upsertPendingCheckpoint(queue, p2);
    // Out-of-order older seq should not overwrite newer seq
    queue = upsertPendingCheckpoint(queue, p1);

    expect(queue).toHaveLength(1);
    expect(queue[0].seq).toBe(2);
    expect(queue[0].points).toBe(50);
  });

  it('retains failed items when flushQueue encounters a network failure', async () => {
    const s1 = createReadingSession({
      sessionId: 'S-1',
      studentName: '하나',
      seatLabel: '1',
      noiseBaseline: 25,
      pointsPerMinute: 100,
      nowIso: '2026-11-20T03:00:00.000Z',
    });
    const s2 = createReadingSession({
      sessionId: 'S-2',
      studentName: '둘',
      seatLabel: '2',
      noiseBaseline: 25,
      pointsPerMinute: 100,
      nowIso: '2026-11-20T03:00:00.000Z',
    });

    const queue = [buildCheckpointPayload(s1), buildCheckpointPayload(s2)];
    const result = await flushQueue(queue, async (item) => item.sessionId === 'S-1');

    expect(result.sentCount).toBe(1);
    expect(result.remaining).toHaveLength(1);
    expect(result.remaining[0].sessionId).toBe('S-2');
  });
});
