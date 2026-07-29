/**
 * Study-activity heatmap and streak.
 *
 * Extracted from server.ts so it can be unit-tested without starting the HTTP
 * server.
 */

export interface HeatmapEntry {
  date: string;
  count: number;
}

/**
 * Build the activity heatmap and the study streak from real logs only.
 *
 * Both numbers used to be fabricated: empty days were filled with
 * `(i % 7 === 1 || i % 7 === 3 ? (i % 3) + 1 : 0)`, and the "streak" was
 * `datesSet.size` -- the total number of distinct active days, which never
 * decreases no matter how long you stop -- falling back to a hard-coded 5 when
 * there was no history at all. A study tracker that invents progress defeats
 * its own purpose, so an empty history now renders as empty.
 *
 * Takes pre-formatted date strings so the caller owns the timezone convention
 * (see src/shared/date.ts).
 *
 * @param logDates    one YYYY-MM-DD per log entry (duplicates expected)
 * @param windowDates the days to render, oldest first, last element = today
 */
export function computeHeatmapAndStreak(
  logDates: string[],
  windowDates: string[]
): { heatMapData: HeatmapEntry[]; streakCount: number } {
  const counts: Record<string, number> = {};
  for (const ds of logDates) {
    counts[ds] = (counts[ds] || 0) + 1;
  }

  const heatMapData = windowDates.map((date) => ({ date, count: counts[date] || 0 }));

  // A streak is consecutive days ending today. Today not being studied yet does
  // not break it, so start from yesterday in that case; two idle days do.
  let streakCount = 0;
  let cursor = windowDates.length - 1;
  if (cursor >= 0 && !counts[windowDates[cursor]]) {
    cursor--; // today is still open
  }
  while (cursor >= 0 && counts[windowDates[cursor]]) {
    streakCount++;
    cursor--;
  }
  return { heatMapData, streakCount };
}
