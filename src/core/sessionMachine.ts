import type {
  AppSettings,
  NoiseSampleResult,
  NoiseSeverity,
  ReadingSession,
  StaffResolutionAction,
} from '../types/reading';

export interface CreateSessionInput {
  sessionId: string;
  studentName: string;
  seatLabel: string;
  noiseBaseline: number;
  pointsPerMinute: number;
  nowIso: string;
}

export function createReadingSession(input: CreateSessionInput): ReadingSession {
  return {
    sessionId: input.sessionId,
    studentName: input.studentName.trim(),
    seatLabel: input.seatLabel.trim(),
    status: 'READING',
    startedAt: input.nowIso,
    endedAt: null,
    activeReadingMs: 0,
    awayPausedMs: 0,
    points: 0,
    pointsPerMinute: input.pointsPerMinute,
    noiseBaseline: input.noiseBaseline,
    noiseWarningCount: 0,
    peakNoise: 0,
    peakNoiseTime: null,
    exitReason: null,
    awayStreakMs: 0,
    presentStreakMs: 0,
    lastUpdatedAt: input.nowIso,
    seq: 1,
  };
}

export function calculatePoints(activeReadingMs: number, pointsPerMinute: number): number {
  const activeSeconds = Math.floor(Math.max(0, activeReadingMs) / 1000);
  return Math.floor((activeSeconds * Math.max(0, pointsPerMinute)) / 60);
}

export function formatDuration(ms: number): string {
  const totalSec = Math.floor(Math.max(0, ms) / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function tickReadingMotion(
  session: ReadingSession,
  isReadingPosture: boolean,
  dtMs: number,
  nowIso: string,
  settings: Pick<AppSettings, 'awayGraceMs' | 'resumeStabilityMs' | 'pointsPerMinute'>
): ReadingSession {
  const safeDt = Math.max(0, dtMs);
  if (session.status !== 'READING' && session.status !== 'PAUSED_AWAY') {
    return session;
  }

  if (session.status === 'READING') {
    if (isReadingPosture) {
      const nextActiveMs = session.activeReadingMs + safeDt;
      return {
        ...session,
        activeReadingMs: nextActiveMs,
        points: calculatePoints(nextActiveMs, settings.pointsPerMinute),
        awayStreakMs: 0,
        presentStreakMs: 0,
        lastUpdatedAt: nowIso,
      };
    }

    const nextAwayStreak = session.awayStreakMs + safeDt;
    if (nextAwayStreak >= settings.awayGraceMs) {
      return {
        ...session,
        status: 'PAUSED_AWAY',
        awayStreakMs: nextAwayStreak,
        presentStreakMs: 0,
        lastUpdatedAt: nowIso,
        seq: session.seq + 1,
      };
    }

    const nextActiveMs = session.activeReadingMs + safeDt;
    return {
      ...session,
      activeReadingMs: nextActiveMs,
      points: calculatePoints(nextActiveMs, settings.pointsPerMinute),
      awayStreakMs: nextAwayStreak,
      lastUpdatedAt: nowIso,
    };
  }

  // status === 'PAUSED_AWAY'
  const nextAwayPausedMs = session.awayPausedMs + safeDt;
  if (!isReadingPosture) {
    return {
      ...session,
      awayPausedMs: nextAwayPausedMs,
      presentStreakMs: 0,
      lastUpdatedAt: nowIso,
    };
  }

  const nextPresentStreak = session.presentStreakMs + safeDt;
  if (nextPresentStreak >= settings.resumeStabilityMs) {
    return {
      ...session,
      status: 'READING',
      awayPausedMs: nextAwayPausedMs,
      awayStreakMs: 0,
      presentStreakMs: 0,
      lastUpdatedAt: nowIso,
      seq: session.seq + 1,
    };
  }

  return {
    ...session,
    awayPausedMs: nextAwayPausedMs,
    presentStreakMs: nextPresentStreak,
    lastUpdatedAt: nowIso,
  };
}

export function applyNoiseEvaluation(
  session: ReadingSession,
  noiseResult: NoiseSampleResult,
  previousSeverity: NoiseSeverity,
  nowIso: string
): ReadingSession {
  if (session.status !== 'READING' && session.status !== 'PAUSED_AWAY') {
    return session;
  }

  const hasNewPeak = noiseResult.peakNoise > session.peakNoise;
  const peakNoise = hasNewPeak ? noiseResult.peakNoise : session.peakNoise;
  const peakNoiseTime = hasNewPeak ? noiseResult.peakNoiseTime : session.peakNoiseTime;

  const warningIncrement =
    noiseResult.severity === 'WARNING' && previousSeverity === 'QUIET' ? 1 : 0;

  if (noiseResult.severity === 'EXIT_TRIGGERED') {
    return {
      ...session,
      status: 'NOISE_EXIT',
      noiseWarningCount: session.noiseWarningCount + (previousSeverity === 'QUIET' ? 1 : 0),
      peakNoise,
      peakNoiseTime,
      exitReason: `소음 기준(${noiseResult.exitThreshold}) 초과 — 최고 ${peakNoise}`,
      lastUpdatedAt: nowIso,
      seq: session.seq + 1,
    };
  }

  return {
    ...session,
    noiseWarningCount: session.noiseWarningCount + warningIncrement,
    peakNoise,
    peakNoiseTime,
    lastUpdatedAt: nowIso,
  };
}

export function resolveNoiseExit(
  session: ReadingSession,
  action: StaffResolutionAction,
  nowIso: string
): ReadingSession {
  if (session.status !== 'NOISE_EXIT') {
    return session;
  }

  if (action === 'RESUME') {
    return {
      ...session,
      status: 'READING',
      exitReason: null,
      awayStreakMs: 0,
      presentStreakMs: 0,
      lastUpdatedAt: nowIso,
      seq: session.seq + 1,
    };
  }

  if (action === 'FINISH_KEEP_POINTS') {
    return {
      ...session,
      status: 'FINISHED',
      endedAt: nowIso,
      lastUpdatedAt: nowIso,
      seq: session.seq + 1,
    };
  }

  // FORFEIT_RESET
  return {
    ...session,
    status: 'FINISHED',
    activeReadingMs: 0,
    points: 0,
    endedAt: nowIso,
    lastUpdatedAt: nowIso,
    seq: session.seq + 1,
  };
}

export function finishSession(session: ReadingSession, nowIso: string): ReadingSession {
  if (session.status === 'FINISHED') {
    return session;
  }
  return {
    ...session,
    status: 'FINISHED',
    endedAt: nowIso,
    lastUpdatedAt: nowIso,
    seq: session.seq + 1,
  };
}
