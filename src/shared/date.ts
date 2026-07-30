/**
 * The single definition of "what day is it" for this app.
 *
 * Imported by BOTH `server.ts` and the React client on purpose. The day
 * boundary used to be computed in three places with two different conventions:
 * the daily queue used JST while the heatmap and the client's
 * "already reviewed today" check used UTC. Between 00:00 and 09:00 JST the two
 * disagree, so the server would hand out a new day's queue while the client
 * still matched yesterday's completion log and hid the review phase entirely.
 *
 * Re-deriving this per file is what caused the drift, so add new date logic
 * here rather than inlining it at a call site.
 */

/** Japan Standard Time. Fixed offset -- JST has no daylight saving. */
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

/**
 * The JST calendar date of an instant, as `YYYY-MM-DD`.
 *
 * Shifting the instant by the offset and then reading the UTC fields gives the
 * JST wall-clock date regardless of where the process or browser is running --
 * which matters because the server and the client must agree.
 */
export function toJstDateString(date: Date | number | string = new Date()): string {
  const ms = date instanceof Date ? date.getTime() : new Date(date).getTime();
  return new Date(ms + JST_OFFSET_MS).toISOString().slice(0, 10);
}

/** Today's date in JST, as `YYYY-MM-DD`. */
export function todayJst(): string {
  return toJstDateString(new Date());
}

/**
 * The UTC calendar date of an instant, as `YYYY-MM-DD`.
 *
 * Deliberately NOT the app's day boundary. This exists for one thing: external
 * quotas that reset at midnight UTC (OpenRouter's per-day free-model limit).
 * Counting those against the JST day would clear our counter at 00:00 JST while
 * the provider's counter keeps running until 09:00 JST -- the app would think it
 * had a fresh budget and get 429s for nine hours.
 *
 * Anything the learner sees ("today's queue", the heatmap, streaks) uses
 * toJstDateString() above.
 */
export function toUtcDateString(date: Date | number | string = new Date()): string {
  const ms = date instanceof Date ? date.getTime() : new Date(date).getTime();
  return new Date(ms).toISOString().slice(0, 10);
}

/** Epoch ms of the next midnight UTC strictly after `fromMs` -- when a UTC-day quota resets. */
export function nextUtcMidnightMs(fromMs: number = Date.now()): number {
  const d = new Date(fromMs);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 0, 0, 0);
}

/**
 * The last `days` JST dates ending today, oldest first.
 * Used for the activity heatmap window.
 */
export function recentJstDates(days: number, from: Date | number = new Date()): string[] {
  const fromMs = from instanceof Date ? from.getTime() : from;
  const dates: string[] = [];
  for (let i = days - 1; i >= 0; i--) {
    dates.push(toJstDateString(fromMs - i * 24 * 60 * 60 * 1000));
  }
  return dates;
}
