/**
 * Per-question answer statistics.
 *
 * Extracted from server.ts so the arithmetic can be unit-tested without
 * starting the HTTP server.
 */

export interface StatsNumerators {
  attempts: number;
  correctCount: number;
  totalTimeSec: number;
}

/**
 * Read the integer numerators out of a stats block, reconstructing them for
 * documents written before they were stored. Reconstruction is lossy by
 * definition (the rate was already rounded to 2dp) but it happens once; from
 * then on the counts are exact.
 */
export function readStatsNumerators(stats: any): StatsNumerators {
  const attempts = stats?.attempts || 0;
  const correctCount =
    typeof stats?.correctCount === "number"
      ? stats.correctCount
      : Math.round((stats?.correctRate || 0) * attempts);
  const totalTimeSec =
    typeof stats?.totalTimeSec === "number"
      ? stats.totalTimeSec
      : Math.round((stats?.avgTimeSec || 0) * attempts);
  return { attempts, correctCount, totalTimeSec };
}

export interface UpdatedStats {
  attempts: number;
  correctCount: number;
  totalTimeSec: number;
  correctRate: number;
  avgTimeSec: number;
  lastAsked: string;
  confidenceHistory: string[];
}

/**
 * Fold one attempt into a stats block.
 *
 * The previous version recomputed the rate from its own rounded output
 * (`(oldRate * oldAttempts + isCorrect) / newAttempts`), so error compounded
 * with every attempt. Answering 1-in-3 correctly 300 times drifted the stored
 * rate to 0.46 against a true 0.33 -- enough to flip the `correctRate < 0.5`
 * refine trigger and stop improving the questions the learner keeps missing.
 *
 * Pure: `now` is injected so the result is deterministic under test.
 */
export function updateStats(
  prevStats: any,
  result: { correct: boolean; timeSec?: number; confidence?: string },
  now: Date = new Date()
): UpdatedStats {
  const prev = readStatsNumerators(prevStats);
  const attempts = prev.attempts + 1;
  const correctCount = prev.correctCount + (result.correct ? 1 : 0);
  const totalTimeSec = prev.totalTimeSec + (result.timeSec || 0);
  const confidenceHistory = [...(prevStats?.confidenceHistory || []), result.confidence || "○"].slice(-5);

  return {
    attempts,
    correctCount,
    totalTimeSec,
    // Derived views, kept on the document so existing readers (the explorer
    // list, `sort=correctRateAsc`) keep working unchanged.
    correctRate: Math.round((correctCount / attempts) * 100) / 100,
    avgTimeSec: Math.round(totalTimeSec / attempts),
    lastAsked: now.toISOString(),
    confidenceHistory,
  };
}
