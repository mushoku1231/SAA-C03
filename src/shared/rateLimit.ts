/**
 * Staying inside the AI provider's request limits.
 *
 * OpenRouter's free tier (`*:free` models) is limited two ways at once:
 *
 *   - a per-minute cap on requests (20/min at the time of writing), and
 *   - a per-day cap on free-model requests, counted per ACCOUNT, not per model.
 *     50/day, or 1000/day once 10+ credits have been purchased. It resets at
 *     midnight UTC.
 *
 * Two consequences shape this module:
 *
 * 1. Falling back to a different `:free` model after a 429 does not help -- the
 *    day counter is shared across every free model on the key, so the retry
 *    burns another request and fails the same way. `generateAIText` therefore
 *    stops trying OpenRouter entirely once the day budget is gone, rather than
 *    walking OPENROUTER_FALLBACK_MODELS.
 *
 * 2. The bulk "prepare today's material" job issues ~10-20 requests in a row.
 *    Without spacing it trips the per-minute cap within seconds, so every call
 *    goes through one serial queue with a minimum interval.
 *
 * The counter is deliberately conservative: a request is counted before it is
 * sent, and a 429 still counts. Overcounting costs a delayed request;
 * undercounting costs a failed generation the learner is waiting on.
 *
 * Nothing here is OpenRouter-specific except the documented defaults, and
 * nothing here touches the network -- the timing policy is unit-tested in
 * test/rateLimit.test.ts with an injected clock.
 */

import { nextUtcMidnightMs, toUtcDateString } from "./date";

/**
 * Documented free-tier limits. Overridable via env in server.ts
 * (OPENROUTER_RPM / OPENROUTER_DAILY_LIMIT) because the per-day figure depends
 * on whether credits were ever purchased on the account -- the app cannot
 * discover which applies without spending a request to find out.
 */
export const OPENROUTER_FREE_LIMITS = {
  requestsPerMinute: 20,
  requestsPerDay: 50,
} as const;

/** Never wait less than this after a 429, even if the header says otherwise. */
const MIN_RETRY_WAIT_MS = 1_000;
/**
 * Never wait more than this for a single retry. A provider that asks for longer
 * is effectively telling us to stop for the day; the caller surfaces that as
 * "budget exhausted" instead of parking a job for an hour.
 */
const MAX_RETRY_WAIT_MS = 10 * 60_000;

export interface ThrottleState {
  /** The UTC day `used` belongs to. See toUtcDateString(). */
  day: string;
  /** Requests started during `day`. */
  used: number;
}

export interface ThrottleSnapshot extends ThrottleState {
  dailyLimit: number;
  /** Requests still allowed today. Never negative. */
  remaining: number;
  minIntervalMs: number;
  /** How long the next request would wait before being sent. 0 = immediately. */
  waitMs: number;
  /** Epoch ms when the day counter resets (next midnight UTC). */
  resetAtMs: number;
}

/** Thrown instead of sending a request that the day budget cannot pay for. */
export class DailyBudgetExhaustedError extends Error {
  readonly resetAtMs: number;
  constructor(used: number, dailyLimit: number, resetAtMs: number) {
    super(
      `AI daily request budget exhausted (${used}/${dailyLimit}); resets at ${new Date(
        resetAtMs
      ).toISOString()}`
    );
    this.name = "DailyBudgetExhaustedError";
    this.resetAtMs = resetAtMs;
  }
}

/** A 429 from the provider, carrying how long it asked us to wait. */
export class RateLimitedError extends Error {
  readonly retryAfterMs: number;
  /** True when the message identifies the per-DAY cap rather than per-minute. */
  readonly isDaily: boolean;
  constructor(message: string, retryAfterMs: number, isDaily: boolean) {
    super(message);
    this.name = "RateLimitedError";
    this.retryAfterMs = retryAfterMs;
    this.isDaily = isDaily;
  }
}

type HeaderLookup = { get(name: string): string | null } | Record<string, string | string[] | undefined>;

function readHeader(headers: HeaderLookup, name: string): string | null {
  if (typeof (headers as any)?.get === "function") {
    return (headers as { get(n: string): string | null }).get(name);
  }
  const record = headers as Record<string, string | string[] | undefined>;
  const hit = Object.keys(record).find((k) => k.toLowerCase() === name.toLowerCase());
  if (!hit) return null;
  const value = record[hit];
  return Array.isArray(value) ? value[0] ?? null : value ?? null;
}

/**
 * How long to wait after a 429, from whichever header the provider supplied.
 *
 * `Retry-After` may be seconds or an HTTP date; OpenRouter also returns
 * `X-RateLimit-Reset` as epoch milliseconds. Falls back to `fallbackMs` when no
 * header is usable, and always returns a value inside the clamp range so a
 * malformed header cannot park a background job indefinitely.
 */
export function parseRetryAfterMs(headers: HeaderLookup, nowMs: number, fallbackMs: number): number {
  const candidates: number[] = [];

  const retryAfter = readHeader(headers, "retry-after");
  if (retryAfter) {
    const seconds = Number(retryAfter.trim());
    if (Number.isFinite(seconds)) {
      candidates.push(seconds * 1000);
    } else {
      const asDate = Date.parse(retryAfter);
      if (Number.isFinite(asDate)) candidates.push(asDate - nowMs);
    }
  }

  const reset = readHeader(headers, "x-ratelimit-reset");
  if (reset) {
    const resetMs = Number(reset.trim());
    if (Number.isFinite(resetMs) && resetMs > 0) {
      // Epoch milliseconds when large, epoch seconds when small -- both forms
      // are seen in the wild, and a bare duration would be nonsense here.
      const asEpochMs = resetMs > 1e11 ? resetMs : resetMs * 1000;
      candidates.push(asEpochMs - nowMs);
    }
  }

  const chosen = candidates.filter((ms) => Number.isFinite(ms) && ms > 0).sort((a, b) => b - a)[0];
  const wait = chosen === undefined ? fallbackMs : chosen;
  return Math.min(Math.max(wait, MIN_RETRY_WAIT_MS), MAX_RETRY_WAIT_MS);
}

/**
 * Whether a 429 body/message is about the per-day free-model cap.
 *
 * Worth distinguishing: a per-minute 429 is worth retrying in seconds, a
 * per-day one means every further request today fails, so the job should stop
 * and say so rather than retrying 15 more times.
 */
export function isDailyLimitMessage(text: string): boolean {
  if (!text) return false;
  return /per[-\s]?day|daily|day-?limit|free-models-per-day|quota.*exceeded.*day/i.test(text);
}

export interface ThrottleOptions {
  minIntervalMs: number;
  dailyLimit: number;
  /** Injected in tests. */
  now?: () => number;
  /** Injected in tests. */
  sleep?: (ms: number) => Promise<void>;
  /** Called whenever the counter changes, so the caller can persist it. */
  onStateChange?: (state: ThrottleState) => void;
}

/**
 * One serial queue in front of a rate-limited API.
 *
 * Every call is spaced at least `minIntervalMs` apart and counted against a
 * per-UTC-day budget. Requests do not run concurrently: with a 20/min cap,
 * parallelism buys nothing and only makes the 429s harder to attribute.
 */
export class RequestThrottle {
  private readonly minIntervalMs: number;
  private dailyLimit: number;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly onStateChange?: (state: ThrottleState) => void;

  private state: ThrottleState;
  private nextAvailableAtMs = 0;
  /** Tail of the serial chain. Never rejects -- see run(). */
  private tail: Promise<void> = Promise.resolve();

  constructor(options: ThrottleOptions) {
    this.minIntervalMs = Math.max(0, options.minIntervalMs);
    this.dailyLimit = Math.max(0, options.dailyLimit);
    this.now = options.now ?? (() => Date.now());
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.onStateChange = options.onStateChange;
    this.state = { day: toUtcDateString(this.now()), used: 0 };
  }

  /**
   * Restore a counter persisted across restarts. A state from an earlier UTC
   * day is dropped rather than trusted: the provider's counter reset too.
   */
  hydrate(state: Partial<ThrottleState> | null | undefined): void {
    if (!state || typeof state.day !== "string" || typeof state.used !== "number") return;
    const today = toUtcDateString(this.now());
    if (state.day !== today) return;
    this.state = { day: today, used: Math.max(0, Math.floor(state.used)) };
  }

  snapshot(): ThrottleSnapshot {
    this.rollOverIfNeeded();
    const nowMs = this.now();
    return {
      ...this.state,
      dailyLimit: this.dailyLimit,
      remaining: Math.max(0, this.dailyLimit - this.state.used),
      minIntervalMs: this.minIntervalMs,
      waitMs: Math.max(0, this.nextAvailableAtMs - nowMs),
      resetAtMs: nextUtcMidnightMs(nowMs),
    };
  }

  /** Requests still allowed today. */
  get remaining(): number {
    this.rollOverIfNeeded();
    return Math.max(0, this.dailyLimit - this.state.used);
  }

  /**
   * Queue `fn` behind everything already waiting, honouring the interval and
   * the day budget. Rejects with DailyBudgetExhaustedError without calling `fn`
   * when the budget is gone.
   */
  run<T>(fn: () => Promise<T>): Promise<T> {
    const started = this.tail.then(() => this.execute(fn));
    // The chain must survive a failing task, or one rejection would make every
    // later call reject with the same error.
    this.tail = started.then(
      () => undefined,
      () => undefined
    );
    return started;
  }

  /**
   * Record that the provider returned 429. Pushes back the next slot for every
   * queued call, not just the one that failed -- they share the same limit.
   */
  noteRateLimited(retryAfterMs: number): void {
    this.nextAvailableAtMs = Math.max(this.nextAvailableAtMs, this.now() + Math.max(0, retryAfterMs));
  }

  /**
   * Record that the provider says the day's allowance is gone, regardless of
   * what we counted. Our count can be low: the same key may be used elsewhere,
   * and a purchased-credit account has a different cap than the default.
   */
  markDailyExhausted(): void {
    this.rollOverIfNeeded();
    this.state = { ...this.state, used: Math.max(this.state.used, this.dailyLimit) };
    this.onStateChange?.(this.state);
  }

  private rollOverIfNeeded(): void {
    const today = toUtcDateString(this.now());
    if (this.state.day !== today) {
      this.state = { day: today, used: 0 };
      this.onStateChange?.(this.state);
    }
  }

  private async execute<T>(fn: () => Promise<T>): Promise<T> {
    this.assertBudget();

    const wait = Math.max(0, this.nextAvailableAtMs - this.now());
    if (wait > 0) await this.sleep(wait);

    // The day may have rolled over, or the budget been marked exhausted by
    // another queued call, while this one was waiting.
    this.assertBudget();

    this.state = { ...this.state, used: this.state.used + 1 };
    this.onStateChange?.(this.state);
    // Spacing is measured from the start of the request: what the provider caps
    // is requests per minute, not gaps between responses.
    this.nextAvailableAtMs = this.now() + this.minIntervalMs;

    return fn();
  }

  private assertBudget(): void {
    this.rollOverIfNeeded();
    if (this.state.used >= this.dailyLimit) {
      throw new DailyBudgetExhaustedError(
        this.state.used,
        this.dailyLimit,
        nextUtcMidnightMs(this.now())
      );
    }
  }
}

/** Requests-per-minute expressed as the minimum gap between requests. */
export function intervalMsForRpm(requestsPerMinute: number): number {
  if (!Number.isFinite(requestsPerMinute) || requestsPerMinute <= 0) return 0;
  return Math.ceil(60_000 / requestsPerMinute);
}
